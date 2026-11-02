//! The transcription worker: one dedicated thread owned by Rust. It runs one job
//! at a time, in request order, and keeps running whatever the window does.
//!
//! A job goes queued -> preparing_model -> (downloading_model) -> loading_model ->
//! transcribing -> done. Every state change is one conditional database update
//! (see `domain::next_state`). Cancel and failure clear the job's segments in the
//! same transaction, so no partial transcript is ever shown or reused.

use super::adapters::sqlite::SEGMENT_BATCH_SIZE;
use super::domain::{FailureCode, JobEvent, JobState};
use super::model::{Hardware, ModelSpec, select_model};
use super::ports::{
    ApplyOutcome, ClaimedJob, EngineHooks, ModelSource, RawSegment, RunningFields, SpeechEngine,
    TranscriptionRepository, TransitionPatch,
};
use crate::features::meetings::recording::safe_recording_path;
use crate::persistence::now_millis;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// Longest a segment's text may be (the `meeting_segments` limit).
pub const MAX_SEGMENT_CHARS: usize = 4000;
const IDLE_WAIT: Duration = Duration::from_secs(30);
const RETRY_WAIT: Duration = Duration::from_secs(2);

type AudioLoader = dyn Fn(&Path) -> Result<Vec<f32>, FailureCode> + Send + Sync;

/// Everything the worker needs. Built once at startup; tests build it with fakes.
#[derive(Clone)]
pub struct TranscriptionDeps {
    pub repository: Arc<dyn TranscriptionRepository>,
    pub engine: Arc<dyn SpeechEngine>,
    pub models: Arc<dyn ModelSource>,
    pub load_audio: Arc<AudioLoader>,
    pub hardware: Hardware,
    pub recordings_dir: PathBuf,
}

/// The job the worker is running, so a cancel can reach it.
pub struct ActiveJob {
    pub meeting_id: String,
    pub cancel: Arc<AtomicBool>,
}

pub type ActiveSlot = Arc<Mutex<Option<ActiveJob>>>;

/// Handle held by the app state. Dropping it does not stop the thread; the
/// thread ends with the process.
pub struct TranscriptionWorker {
    wake: Sender<()>,
    active: ActiveSlot,
}

impl TranscriptionWorker {
    /// Starts the worker thread.
    pub fn spawn(deps: TranscriptionDeps) -> Self {
        let (wake, wake_rx) = channel::<()>();
        let active: ActiveSlot = Arc::new(Mutex::new(None));
        let thread_active = active.clone();
        if std::thread::Builder::new()
            .name("transcription-worker".into())
            .spawn(move || run_loop(&deps, &thread_active, &wake_rx))
            .is_err()
        {
            eprintln!("[notacion] the transcription worker could not start");
        }
        Self { wake, active }
    }

    /// Tells the worker that a job may be waiting.
    pub fn wake(&self) {
        let _ = self.wake.send(());
    }

    /// Stops the running job of `meeting_id`, if it is the one running. The caller
    /// writes the `cancelled` state first; this only makes the work stop early.
    pub fn request_cancel(&self, meeting_id: &str) {
        if let Ok(slot) = self.active.lock()
            && let Some(active) = slot.as_ref()
            && active.meeting_id == meeting_id
        {
            active.cancel.store(true, Ordering::SeqCst);
        }
    }
}

fn run_loop(deps: &TranscriptionDeps, active: &ActiveSlot, wake_rx: &Receiver<()>) {
    loop {
        match deps.repository.claim_next(now_millis()) {
            Ok(Some(job)) => process_claimed(deps, active, job),
            Ok(None) => {
                let _ = wake_rx.recv_timeout(IDLE_WAIT);
            }
            Err(_) => {
                eprintln!("[notacion] the transcription queue could not be read");
                let _ = wake_rx.recv_timeout(RETRY_WAIT);
            }
        }
    }
}

/// Runs one claimed job to a terminal state (or stops quietly when cancelled).
pub fn process_claimed(deps: &TranscriptionDeps, active: &ActiveSlot, job: ClaimedJob) {
    let cancel = Arc::new(AtomicBool::new(false));
    if let Ok(mut slot) = active.lock() {
        *slot = Some(ActiveJob {
            meeting_id: job.meeting_id.clone(),
            cancel: cancel.clone(),
        });
    }
    // Registered before reading the state again: a cancel that raced the claim is seen here.
    let still_claimed = matches!(
        deps.repository.get_job(&job.meeting_id),
        Ok(Some(stored)) if stored.state == JobState::PreparingModel
    );
    if still_claimed {
        let context = JobContext {
            deps,
            meeting_id: &job.meeting_id,
            cancel: &cancel,
        };
        if let Err(code) = execute(&context, job.recording_file.as_deref())
            && code != FailureCode::Cancelled
        {
            let patch = TransitionPatch {
                error_code: Some(code),
                clear_segments: true,
                ..TransitionPatch::default()
            };
            let _ = deps
                .repository
                .apply(&job.meeting_id, JobEvent::Fail, now_millis(), patch);
        }
    }
    if let Ok(mut slot) = active.lock() {
        *slot = None;
    }
}

struct JobContext<'a> {
    deps: &'a TranscriptionDeps,
    meeting_id: &'a str,
    cancel: &'a Arc<AtomicBool>,
}

impl JobContext<'_> {
    fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::SeqCst)
    }

    fn check_running(&self) -> Result<(), FailureCode> {
        if self.is_cancelled() {
            Err(FailureCode::Cancelled)
        } else {
            Ok(())
        }
    }

    /// Applies a transition. A refused transition means the job was cancelled
    /// meanwhile, so the work stops as cancelled.
    fn advance(&self, event: JobEvent, patch: TransitionPatch) -> Result<(), FailureCode> {
        match self
            .deps
            .repository
            .apply(self.meeting_id, event, now_millis(), patch)
        {
            Ok(ApplyOutcome::Applied(_)) => Ok(()),
            Ok(ApplyOutcome::Rejected(_) | ApplyOutcome::Missing) => Err(FailureCode::Cancelled),
            Err(_) => Err(FailureCode::StorageError),
        }
    }

    fn set_running(&self, expected: JobState, fields: RunningFields) -> Result<bool, FailureCode> {
        self.deps
            .repository
            .update_running(self.meeting_id, expected, now_millis(), fields)
            .map_err(|_| FailureCode::StorageError)
    }
}

fn execute(context: &JobContext<'_>, recording_file: Option<&str>) -> Result<(), FailureCode> {
    let file_name = recording_file.ok_or(FailureCode::AudioUnreadable)?;
    let path = safe_recording_path(&context.deps.recordings_dir, file_name)
        .map_err(|_| FailureCode::AudioUnreadable)?;
    let audio = (context.deps.load_audio)(&path)?;
    context.check_running()?;

    let model = select_model(context.deps.hardware);
    context.set_running(
        JobState::PreparingModel,
        RunningFields {
            model_id: Some(model.id.to_owned()),
            ..RunningFields::default()
        },
    )?;
    let model_path = prepare_model(context, &model)?;

    context.advance(JobEvent::ModelReady, TransitionPatch::default())?;
    let sink = Arc::new(TranscriptSink::new(context));
    let engine_sink = sink.clone();
    let hooks = EngineHooks {
        on_loaded: Arc::new(move || engine_sink.on_loaded()),
        on_progress: {
            let sink = sink.clone();
            Arc::new(move |percent| sink.on_progress(percent))
        },
        on_segment: {
            let sink = sink.clone();
            Arc::new(move |segment| sink.on_segment(segment))
        },
        is_cancelled: {
            let sink = sink.clone();
            Arc::new(move || sink.should_stop())
        },
    };
    let language = match context.deps.engine.transcribe(&model_path, &audio, hooks) {
        Ok(language) => language,
        Err(code) => {
            return Err(sink.failure().unwrap_or(if context.is_cancelled() {
                FailureCode::Cancelled
            } else {
                code
            }));
        }
    };
    sink.finish()?;
    context.advance(
        JobEvent::Finish,
        TransitionPatch {
            language,
            ..TransitionPatch::default()
        },
    )
}

/// Returns the verified model file, downloading it first when it is missing.
fn prepare_model(context: &JobContext<'_>, model: &ModelSpec) -> Result<PathBuf, FailureCode> {
    if let Some(path) = context.deps.models.installed(model)? {
        return Ok(path);
    }
    context.check_running()?;
    context.advance(JobEvent::StartDownload, TransitionPatch::default())?;
    let progress = |done: i64, total: Option<i64>| {
        let percent = match total {
            Some(total) if total > 0 => (done.saturating_mul(100) / total).clamp(0, 100),
            _ => 0,
        };
        let _ = context.set_running(
            JobState::DownloadingModel,
            RunningFields {
                progress: u8::try_from(percent).ok(),
                bytes: Some((done, total)),
                model_id: None,
            },
        );
    };
    let is_cancelled = || context.is_cancelled();
    context
        .deps
        .models
        .download(model, &progress, &is_cancelled)
}

/// Receives engine events for one job: moves the job to `transcribing` once the
/// model is loaded, writes segments in batches, and records progress. Any storage
/// problem or a cancel stops the engine through `should_stop`.
struct TranscriptSink {
    repository: Arc<dyn TranscriptionRepository>,
    meeting_id: String,
    cancel: Arc<AtomicBool>,
    failure: Mutex<Option<FailureCode>>,
    batch: Mutex<SegmentBatch>,
}

#[derive(Default)]
struct SegmentBatch {
    first_position: i64,
    pending: Vec<RawSegment>,
    written: i64,
}

impl TranscriptSink {
    fn new(context: &JobContext<'_>) -> Self {
        Self {
            repository: context.deps.repository.clone(),
            meeting_id: context.meeting_id.to_owned(),
            cancel: context.cancel.clone(),
            failure: Mutex::new(None),
            batch: Mutex::new(SegmentBatch::default()),
        }
    }

    fn stop_with(&self, code: FailureCode) {
        if let Ok(mut failure) = self.failure.lock()
            && failure.is_none()
        {
            *failure = Some(code);
        }
        self.cancel.store(true, Ordering::SeqCst);
    }

    fn failure(&self) -> Option<FailureCode> {
        self.failure.lock().ok().and_then(|failure| *failure)
    }

    fn should_stop(&self) -> bool {
        self.cancel.load(Ordering::SeqCst)
    }

    fn on_loaded(&self) {
        match self.repository.apply(
            &self.meeting_id,
            JobEvent::StartTranscription,
            now_millis(),
            TransitionPatch::default(),
        ) {
            Ok(ApplyOutcome::Applied(_)) => {}
            Ok(_) => self.cancel.store(true, Ordering::SeqCst),
            Err(_) => self.stop_with(FailureCode::StorageError),
        }
    }

    fn on_progress(&self, percent: u8) {
        match self.repository.update_running(
            &self.meeting_id,
            JobState::Transcribing,
            now_millis(),
            RunningFields {
                progress: Some(percent),
                ..RunningFields::default()
            },
        ) {
            Ok(true) => {}
            Ok(false) => self.cancel.store(true, Ordering::SeqCst),
            Err(_) => self.stop_with(FailureCode::StorageError),
        }
    }

    fn on_segment(&self, segment: RawSegment) {
        let Some(segment) = clean_segment(segment) else {
            return;
        };
        let Ok(mut batch) = self.batch.lock() else {
            self.stop_with(FailureCode::StorageError);
            return;
        };
        batch.pending.push(segment);
        if batch.pending.len() >= SEGMENT_BATCH_SIZE {
            self.flush(&mut batch);
        }
    }

    /// Writes the pending batch in one transaction. Called with the batch lock held.
    fn flush(&self, batch: &mut SegmentBatch) {
        if batch.pending.is_empty() {
            return;
        }
        let count = batch.pending.len() as i64;
        match self.repository.append_segments(
            &self.meeting_id,
            batch.first_position,
            &batch.pending,
        ) {
            Ok(true) => {
                batch.first_position += count;
                batch.written += count;
                batch.pending.clear();
            }
            Ok(false) => self.cancel.store(true, Ordering::SeqCst),
            Err(_) => self.stop_with(FailureCode::StorageError),
        }
    }

    /// Writes what is left after the engine returns, and reports a stored failure.
    fn finish(&self) -> Result<(), FailureCode> {
        if let Some(code) = self.failure() {
            return Err(code);
        }
        let mut batch = self.batch.lock().map_err(|_| FailureCode::StorageError)?;
        self.flush(&mut batch);
        match self.failure() {
            Some(code) => Err(code),
            None if self.should_stop() => Err(FailureCode::Cancelled),
            None => Ok(()),
        }
    }
}

/// Trims the engine text and enforces the segment limits. Empty text is dropped.
pub fn clean_segment(segment: RawSegment) -> Option<RawSegment> {
    let text: String = segment
        .text
        .trim()
        .chars()
        .take(MAX_SEGMENT_CHARS)
        .collect();
    if text.is_empty() {
        return None;
    }
    let start_ms = segment.start_ms.max(0);
    let end_ms = segment.end_ms.max(start_ms);
    Some(RawSegment {
        start_ms,
        end_ms,
        text,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::meetings::adapters::sqlite::SqliteMeetingRepository;
    use crate::features::meetings::domain::{MeetingEvent, MeetingId};
    use crate::features::meetings::ports::{MeetingRepository, NewMeeting, StatusChange};
    use crate::features::notes::domain::{NoteId, NoteTitle};
    use crate::features::transcription::adapters::sqlite::SqliteTranscriptionRepository;
    use crate::features::transcription::domain::next_state;
    use crate::features::transcription::model::{BASE, Hardware, LARGE_V3_TURBO};
    use crate::features::transcription::ports::TranscriptionJob;
    use crate::persistence::Database;
    use std::sync::atomic::AtomicUsize;

    /// Engine double: emits scripted segments and progress, optionally cancelling mid-run.
    struct FakeEngine {
        segments: Vec<RawSegment>,
        fail_with: Option<FailureCode>,
        language: Option<String>,
        /// Runs once after the first segment, to simulate a cancel from the UI.
        on_first_segment: Option<Arc<dyn Fn() + Send + Sync>>,
        calls: AtomicUsize,
    }

    impl FakeEngine {
        fn new(segments: Vec<RawSegment>) -> Self {
            Self {
                segments,
                fail_with: None,
                language: Some("es".to_owned()),
                on_first_segment: None,
                calls: AtomicUsize::new(0),
            }
        }
    }

    impl SpeechEngine for FakeEngine {
        fn transcribe(
            &self,
            _model_path: &Path,
            _audio: &[f32],
            hooks: EngineHooks,
        ) -> Result<Option<String>, FailureCode> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            (hooks.on_loaded)();
            if let Some(code) = self.fail_with {
                return Err(code);
            }
            let total = self.segments.len().max(1);
            for (index, segment) in self.segments.iter().enumerate() {
                if (hooks.is_cancelled)() {
                    break;
                }
                (hooks.on_segment)(segment.clone());
                if index == 0
                    && let Some(callback) = &self.on_first_segment
                {
                    callback();
                }
                (hooks.on_progress)(((index + 1) * 100 / total) as u8);
            }
            Ok(self.language.clone())
        }
    }

    struct FakeModels {
        installed: bool,
        download_calls: Arc<AtomicUsize>,
    }

    impl ModelSource for FakeModels {
        fn installed(&self, _model: &ModelSpec) -> Result<Option<PathBuf>, FailureCode> {
            Ok(self.installed.then(|| PathBuf::from("/fake/model.bin")))
        }

        fn download(
            &self,
            _model: &ModelSpec,
            on_progress: &dyn Fn(i64, Option<i64>),
            _is_cancelled: &dyn Fn() -> bool,
        ) -> Result<PathBuf, FailureCode> {
            self.download_calls.fetch_add(1, Ordering::SeqCst);
            on_progress(50, Some(100));
            on_progress(100, Some(100));
            Ok(PathBuf::from("/fake/downloaded.bin"))
        }
    }

    struct Fixture {
        database: Arc<Database>,
        repository: Arc<SqliteTranscriptionRepository>,
    }

    impl Fixture {
        fn new() -> Self {
            let database = Arc::new(Database::open_in_memory().expect("database"));
            Self {
                repository: Arc::new(SqliteTranscriptionRepository::new(database.clone())),
                database,
            }
        }

        /// An ended meeting with a recording file, ready to transcribe.
        fn ended_meeting(&self, title: &str, now: i64) -> String {
            let meetings = SqliteMeetingRepository::new(self.database.clone());
            let id = MeetingId::generate();
            meetings
                .create(NewMeeting {
                    id: id.clone(),
                    title: NoteTitle::parse(title).expect("title"),
                    note_id: NoteId::generate(),
                    now,
                })
                .expect("create");
            let file = format!("{}.wav", id.as_str());
            meetings
                .transition(&id, MeetingEvent::Start, now, Some(&file))
                .expect("start");
            match meetings
                .transition(&id, MeetingEvent::Stop, now + 1, None)
                .expect("stop")
            {
                StatusChange::Changed(_) => {}
                _ => panic!("stop refused"),
            }
            id.as_str().to_owned()
        }

        fn deps(&self, engine: FakeEngine, models: FakeModels) -> TranscriptionDeps {
            TranscriptionDeps {
                repository: self.repository.clone(),
                engine: Arc::new(engine),
                models: Arc::new(models),
                load_audio: Arc::new(|_| Ok(vec![0.0; 16_000])),
                hardware: Hardware {
                    total_memory_bytes: 16 * 1024 * 1024 * 1024,
                    physical_cores: 8,
                },
                recordings_dir: PathBuf::from("/fake/recordings"),
            }
        }

        fn segment_count(&self, meeting_id: &str) -> i64 {
            self.database
                .with_connection(|conn| {
                    Ok(conn.query_row(
                        "SELECT COUNT(*) FROM meeting_segments WHERE meeting_id = ?1",
                        [meeting_id],
                        |row| row.get(0),
                    )?)
                })
                .expect("count")
        }
    }

    fn installed() -> FakeModels {
        FakeModels {
            installed: true,
            download_calls: Arc::new(AtomicUsize::new(0)),
        }
    }

    fn segment(index: i64) -> RawSegment {
        RawSegment {
            start_ms: index * 1000,
            end_ms: index * 1000 + 900,
            text: format!("line {index}"),
        }
    }

    fn run_next(deps: &TranscriptionDeps) -> Option<ClaimedJob> {
        let active: ActiveSlot = Arc::new(Mutex::new(None));
        let claimed = deps.repository.claim_next(now_millis()).expect("claim")?;
        process_claimed(deps, &active, claimed.clone());
        Some(claimed)
    }

    fn stored(fixture: &Fixture, meeting_id: &str) -> TranscriptionJob {
        fixture
            .repository
            .get_job(meeting_id)
            .expect("read")
            .expect("job exists")
    }

    #[test]
    fn a_finished_job_stores_segments_language_and_the_model() {
        let fixture = Fixture::new();
        let id = fixture.ended_meeting("Retro", 1_000);
        fixture.repository.request(&id, 2_000).expect("request");
        let deps = fixture.deps(FakeEngine::new((0..25).map(segment).collect()), installed());

        run_next(&deps).expect("claimed");

        let job = stored(&fixture, &id);
        assert_eq!(job.state, JobState::Done);
        assert_eq!(job.progress, 100);
        assert_eq!(job.language.as_deref(), Some("es"));
        assert_eq!(job.model_id.as_deref(), Some(LARGE_V3_TURBO.id));
        assert_eq!(job.error_code, None);
        assert_eq!(fixture.segment_count(&id), 25);
    }

    #[test]
    fn segments_are_numbered_in_order_across_batches() {
        let fixture = Fixture::new();
        let id = fixture.ended_meeting("Order", 1_000);
        fixture.repository.request(&id, 2_000).expect("request");
        let deps = fixture.deps(
            FakeEngine::new(
                (0..(SEGMENT_BATCH_SIZE as i64 * 2 + 3))
                    .map(segment)
                    .collect(),
            ),
            installed(),
        );
        run_next(&deps).expect("claimed");
        let positions: Vec<i64> = fixture
            .database
            .with_connection(|conn| {
                let mut statement = conn.prepare(
                    "SELECT position FROM meeting_segments WHERE meeting_id = ?1 ORDER BY position",
                )?;
                let rows = statement
                    .query_map([id.as_str()], |row| row.get(0))?
                    .collect::<Result<Vec<_>, _>>()?;
                Ok(rows)
            })
            .expect("positions");
        assert_eq!(
            positions,
            (0..(SEGMENT_BATCH_SIZE as i64 * 2 + 3)).collect::<Vec<_>>()
        );
    }

    #[test]
    fn a_missing_model_is_downloaded_before_loading() {
        let fixture = Fixture::new();
        let id = fixture.ended_meeting("Download", 1_000);
        fixture.repository.request(&id, 2_000).expect("request");
        let downloads = Arc::new(AtomicUsize::new(0));
        let models = FakeModels {
            installed: false,
            download_calls: downloads.clone(),
        };
        let deps = fixture.deps(FakeEngine::new(vec![segment(0)]), models);
        run_next(&deps).expect("claimed");
        let job = stored(&fixture, &id);
        assert_eq!(job.state, JobState::Done);
        assert_eq!(downloads.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn an_engine_failure_fails_the_job_and_removes_partial_segments() {
        let fixture = Fixture::new();
        let id = fixture.ended_meeting("Broken", 1_000);
        fixture.repository.request(&id, 2_000).expect("request");
        let mut engine = FakeEngine::new(vec![segment(0), segment(1)]);
        engine.fail_with = Some(FailureCode::TranscriptionFailed);
        let deps = fixture.deps(engine, installed());
        run_next(&deps).expect("claimed");

        let job = stored(&fixture, &id);
        assert_eq!(job.state, JobState::Failed);
        assert_eq!(job.error_code, Some(FailureCode::TranscriptionFailed));
        assert_eq!(fixture.segment_count(&id), 0);
    }

    #[test]
    fn a_cancel_during_the_run_stops_the_engine_and_keeps_cancelled() {
        let fixture = Fixture::new();
        let id = fixture.ended_meeting("Cancel", 1_000);
        fixture.repository.request(&id, 2_000).expect("request");
        let active: ActiveSlot = Arc::new(Mutex::new(None));
        let mut engine = FakeEngine::new((0..5).map(segment).collect());
        let repository = fixture.repository.clone();
        let cancel_id = id.clone();
        let active_for_cancel = active.clone();
        engine.on_first_segment = Some(Arc::new(move || {
            // What the cancel use case does: write the state, then stop the running work.
            let _ = repository.apply(
                &cancel_id,
                JobEvent::Cancel,
                now_millis(),
                TransitionPatch {
                    clear_segments: true,
                    ..TransitionPatch::default()
                },
            );
            if let Ok(slot) = active_for_cancel.lock()
                && let Some(job) = slot.as_ref()
            {
                job.cancel.store(true, Ordering::SeqCst);
            }
        }));
        let deps = fixture.deps(engine, installed());
        let claimed = deps
            .repository
            .claim_next(now_millis())
            .expect("claim")
            .expect("job");
        process_claimed(&deps, &active, claimed);

        let job = stored(&fixture, &id);
        assert_eq!(job.state, JobState::Cancelled);
        assert_eq!(fixture.segment_count(&id), 0);
    }

    #[test]
    fn a_job_cancelled_while_queued_is_never_claimed() {
        let fixture = Fixture::new();
        let id = fixture.ended_meeting("Queued cancel", 1_000);
        fixture.repository.request(&id, 2_000).expect("request");
        fixture
            .repository
            .apply(&id, JobEvent::Cancel, 2_100, TransitionPatch::default())
            .expect("cancel");
        let deps = fixture.deps(FakeEngine::new(vec![segment(0)]), installed());
        assert!(run_next(&deps).is_none());
        assert_eq!(stored(&fixture, &id).state, JobState::Cancelled);
    }

    #[test]
    fn queued_jobs_run_in_request_order_one_at_a_time() {
        let fixture = Fixture::new();
        let first = fixture.ended_meeting("First", 1_000);
        let second = fixture.ended_meeting("Second", 1_000);
        fixture.repository.request(&second, 3_000).expect("second");
        fixture.repository.request(&first, 2_000).expect("first");
        let deps = fixture.deps(FakeEngine::new(vec![segment(0)]), installed());

        let order: Vec<String> = [run_next(&deps), run_next(&deps)]
            .into_iter()
            .map(|claimed| claimed.expect("claimed").meeting_id)
            .collect();
        assert_eq!(order, vec![first, second]);
        assert!(run_next(&deps).is_none());
    }

    #[test]
    fn a_job_is_run_once_and_never_again() {
        let fixture = Fixture::new();
        let id = fixture.ended_meeting("Once", 1_000);
        fixture.repository.request(&id, 2_000).expect("request");
        let engine = Arc::new(FakeEngine::new(vec![segment(0)]));
        let deps = TranscriptionDeps {
            engine: engine.clone(),
            ..fixture.deps(FakeEngine::new(vec![]), installed())
        };
        run_next(&deps).expect("claimed");
        assert!(run_next(&deps).is_none());
        assert_eq!(engine.calls.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn a_small_machine_chooses_base_and_the_model_is_recorded() {
        let fixture = Fixture::new();
        let id = fixture.ended_meeting("Small machine", 1_000);
        fixture.repository.request(&id, 2_000).expect("request");
        let mut deps = fixture.deps(FakeEngine::new(vec![segment(0)]), installed());
        deps.hardware = Hardware {
            total_memory_bytes: 4 * 1024 * 1024 * 1024,
            physical_cores: 4,
        };
        run_next(&deps).expect("claimed");
        assert_eq!(stored(&fixture, &id).model_id.as_deref(), Some(BASE.id));
    }

    #[test]
    fn recovery_restarts_running_jobs_cleanly() {
        let fixture = Fixture::new();
        let id = fixture.ended_meeting("Crashed", 1_000);
        fixture.repository.request(&id, 2_000).expect("request");
        fixture
            .repository
            .apply(
                &id,
                JobEvent::Claim,
                2_100,
                TransitionPatch {
                    clear_segments: true,
                    ..TransitionPatch::default()
                },
            )
            .expect("claim");
        fixture
            .repository
            .apply(&id, JobEvent::ModelReady, 2_200, TransitionPatch::default())
            .expect("ready");
        fixture
            .repository
            .apply(
                &id,
                JobEvent::StartTranscription,
                2_300,
                TransitionPatch::default(),
            )
            .expect("start");
        fixture
            .repository
            .append_segments(&id, 0, &[segment(0)])
            .expect("segment");

        assert_eq!(
            fixture
                .repository
                .recover_interrupted(3_000)
                .expect("recover"),
            1
        );
        let job = stored(&fixture, &id);
        assert_eq!(job.state, JobState::Queued);
        assert_eq!(fixture.segment_count(&id), 0);
        assert_eq!(
            next_state(JobState::Queued, JobEvent::Claim),
            Some(JobState::PreparingModel)
        );
    }

    #[test]
    fn segments_are_refused_unless_the_job_is_transcribing() {
        let fixture = Fixture::new();
        let id = fixture.ended_meeting("Guard", 1_000);
        fixture.repository.request(&id, 2_000).expect("request");
        assert!(
            !fixture
                .repository
                .append_segments(&id, 0, &[segment(0)])
                .expect("refused")
        );
        assert_eq!(fixture.segment_count(&id), 0);
    }

    #[test]
    fn segment_text_is_trimmed_bounded_and_empty_text_is_dropped() {
        assert_eq!(
            clean_segment(RawSegment {
                start_ms: -5,
                end_ms: -1,
                text: "  hi  ".into()
            }),
            Some(RawSegment {
                start_ms: 0,
                end_ms: 0,
                text: "hi".into()
            })
        );
        assert_eq!(
            clean_segment(RawSegment {
                start_ms: 0,
                end_ms: 1,
                text: "   ".into()
            }),
            None
        );
        let long = "a".repeat(MAX_SEGMENT_CHARS + 10);
        let clipped = clean_segment(RawSegment {
            start_ms: 0,
            end_ms: 1,
            text: long,
        })
        .expect("kept");
        assert_eq!(clipped.text.chars().count(), MAX_SEGMENT_CHARS);
    }

    #[test]
    fn request_is_idempotent_and_requeues_failed_jobs_only() {
        let fixture = Fixture::new();
        let id = fixture.ended_meeting("Requests", 1_000);
        let first = fixture.repository.request(&id, 2_000).expect("first");
        let again = fixture.repository.request(&id, 9_000).expect("again");
        assert_eq!(first.state, JobState::Queued);
        assert_eq!(again.requested_at, 2_000);

        fixture
            .repository
            .apply(
                &id,
                JobEvent::Fail,
                3_000,
                TransitionPatch {
                    error_code: Some(FailureCode::DownloadFailed),
                    ..TransitionPatch::default()
                },
            )
            .expect("fail");
        let retried = fixture.repository.request(&id, 4_000).expect("retry");
        assert_eq!(retried.state, JobState::Queued);
        assert_eq!(retried.error_code, None);
        // The retried job is the next one the worker claims.
        let claimed = fixture
            .repository
            .claim_next(5_000)
            .expect("claim")
            .expect("claimable");
        assert_eq!(claimed.meeting_id, id);

        // A cancelled job is retried the same way.
        fixture
            .repository
            .apply(
                &id,
                JobEvent::Cancel,
                6_000,
                TransitionPatch {
                    clear_segments: true,
                    ..TransitionPatch::default()
                },
            )
            .expect("cancel");
        let retried_after_cancel = fixture.repository.request(&id, 7_000).expect("retry");
        assert_eq!(retried_after_cancel.state, JobState::Queued);
    }

    #[test]
    fn apply_reports_missing_and_refused_transitions() {
        let fixture = Fixture::new();
        let unknown = MeetingId::generate();
        assert_eq!(
            fixture
                .repository
                .apply(
                    unknown.as_str(),
                    JobEvent::Cancel,
                    1,
                    TransitionPatch::default()
                )
                .expect("missing"),
            ApplyOutcome::Missing
        );
        let id = fixture.ended_meeting("Refused", 1_000);
        fixture.repository.request(&id, 2_000).expect("request");
        assert_eq!(
            fixture
                .repository
                .apply(&id, JobEvent::Finish, 3, TransitionPatch::default())
                .expect("refused"),
            ApplyOutcome::Rejected(JobState::Queued)
        );
    }
}
