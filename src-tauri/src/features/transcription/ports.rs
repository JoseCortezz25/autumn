//! Ports of the transcription feature: persistence of jobs and segments, the
//! speech engine, and the model files. The worker depends only on these, so its
//! logic is tested with fakes and never loads a real model.

use super::domain::{FailureCode, JobEvent, JobState};
use super::model::ModelSpec;
use crate::ipc::error::AppError;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Stored job, as read back by the use cases and the status command.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TranscriptionJob {
    pub meeting_id: String,
    pub state: JobState,
    pub progress: u8,
    pub bytes_done: i64,
    pub bytes_total: Option<i64>,
    pub model_id: Option<String>,
    pub language: Option<String>,
    pub error_code: Option<FailureCode>,
    pub requested_at: i64,
    pub updated_at: i64,
}

/// Fields the worker may change while it owns a job.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RunningFields {
    pub progress: Option<u8>,
    /// `(bytes_done, bytes_total)`; the total is `None` when unknown.
    pub bytes: Option<(i64, Option<i64>)>,
    pub model_id: Option<String>,
}

/// Extra changes applied together with a transition.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TransitionPatch {
    pub model_id: Option<String>,
    pub language: Option<String>,
    pub error_code: Option<FailureCode>,
    /// Deletes the job's segments in the same transaction (failed, cancelled, restarted).
    pub clear_segments: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ApplyOutcome {
    Applied(TranscriptionJob),
    /// The job exists but its state does not allow the event.
    Rejected(JobState),
    Missing,
}

/// The job the worker claimed, with what it needs to find the audio.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClaimedJob {
    pub meeting_id: String,
    /// Recording file name (no directory), `None` only for a row without audio.
    pub recording_file: Option<String>,
}

/// One transcript line from the engine, in milliseconds of the recording.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawSegment {
    pub start_ms: i64,
    pub end_ms: i64,
    pub text: String,
}

pub trait TranscriptionRepository: Send + Sync {
    fn get_job(&self, meeting_id: &str) -> Result<Option<TranscriptionJob>, AppError>;
    /// Queues the meeting. A new job is inserted as `queued`; a failed or cancelled
    /// job is requeued; any other job is returned unchanged (idempotent).
    fn request(&self, meeting_id: &str, now: i64) -> Result<TranscriptionJob, AppError>;
    fn apply(
        &self,
        meeting_id: &str,
        event: JobEvent,
        now: i64,
        patch: TransitionPatch,
    ) -> Result<ApplyOutcome, AppError>;
    /// Moves the oldest queued job to `preparing_model` and clears its old segments.
    fn claim_next(&self, now: i64) -> Result<Option<ClaimedJob>, AppError>;
    /// Updates running fields only while the job is still in `expected`.
    fn update_running(
        &self,
        meeting_id: &str,
        expected: JobState,
        now: i64,
        fields: RunningFields,
    ) -> Result<bool, AppError>;
    /// Writes segments in one transaction, only while the job is `transcribing`.
    fn append_segments(
        &self,
        meeting_id: &str,
        first_position: i64,
        segments: &[RawSegment],
    ) -> Result<bool, AppError>;
    /// Startup: running jobs (left by a crash or quit) start over as queued.
    fn recover_interrupted(&self, now: i64) -> Result<usize, AppError>;
}

/// Callbacks the engine calls while it works. Shared and `'static` because the
/// whisper callbacks require it; implementations keep their own state behind locks.
#[derive(Clone)]
pub struct EngineHooks {
    pub on_loaded: Arc<dyn Fn() + Send + Sync>,
    pub on_progress: Arc<dyn Fn(u8) + Send + Sync>,
    pub on_segment: Arc<dyn Fn(RawSegment) + Send + Sync>,
    /// Polled by the engine; `true` aborts decoding.
    pub is_cancelled: Arc<dyn Fn() -> bool + Send + Sync>,
}

pub trait SpeechEngine: Send + Sync {
    /// Transcribes 16 kHz mono samples. Returns the detected language code, if any.
    fn transcribe(
        &self,
        model_path: &Path,
        audio: &[f32],
        hooks: EngineHooks,
    ) -> Result<Option<String>, FailureCode>;
}

pub trait ModelSource: Send + Sync {
    /// The model file path when it is present and its SHA-256 matches; `None` when it must be downloaded.
    fn installed(&self, model: &ModelSpec) -> Result<Option<PathBuf>, FailureCode>;
    /// Downloads, verifies and installs the model. A failed or partial file is discarded.
    fn download(
        &self,
        model: &ModelSpec,
        on_progress: &dyn Fn(i64, Option<i64>),
        is_cancelled: &dyn Fn() -> bool,
    ) -> Result<PathBuf, FailureCode>;
}
