//! SQLite adapter for `TranscriptionRepository`. Every transition reads the
//! current state inside the transaction, asks `domain::next_state`, and updates
//! only while the state is still the one it read.

use crate::features::transcription::domain::{FailureCode, JobEvent, JobState, next_state};
use crate::features::transcription::ports::{
    ApplyOutcome, ClaimedJob, RunningFields, TranscriptSegment, TranscriptionJob,
    TranscriptionRepository, TransitionPatch, recording_tracks,
};
use crate::ipc::error::AppError;
use crate::persistence::Database;
use rusqlite::{Connection, OptionalExtension, Row, Transaction, params};
use std::sync::Arc;

/// Segments are written in batches of this size, one transaction each.
pub const SEGMENT_BATCH_SIZE: usize = 10;

pub struct SqliteTranscriptionRepository {
    database: Arc<Database>,
}

impl SqliteTranscriptionRepository {
    pub fn new(database: Arc<Database>) -> Self {
        Self { database }
    }
}

const SELECT_JOB: &str = "SELECT meeting_id, state, progress, bytes_done, bytes_total, model_id, \
     language, error_code, requested_at, updated_at FROM transcription_jobs WHERE meeting_id = ?1";

struct JobRow {
    meeting_id: String,
    state: String,
    progress: i64,
    bytes_done: i64,
    bytes_total: Option<i64>,
    model_id: Option<String>,
    language: Option<String>,
    error_code: Option<String>,
    requested_at: i64,
    updated_at: i64,
}

impl JobRow {
    fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            meeting_id: row.get(0)?,
            state: row.get(1)?,
            progress: row.get(2)?,
            bytes_done: row.get(3)?,
            bytes_total: row.get(4)?,
            model_id: row.get(5)?,
            language: row.get(6)?,
            error_code: row.get(7)?,
            requested_at: row.get(8)?,
            updated_at: row.get(9)?,
        })
    }

    fn into_job(self) -> Result<TranscriptionJob, AppError> {
        Ok(TranscriptionJob {
            meeting_id: self.meeting_id,
            state: JobState::from_stored(&self.state)?,
            progress: u8::try_from(self.progress)
                .map_err(|_| AppError::internal("A stored progress is not valid."))?,
            bytes_done: self.bytes_done,
            bytes_total: self.bytes_total,
            model_id: self.model_id,
            language: self.language,
            error_code: self
                .error_code
                .as_deref()
                .map(FailureCode::from_stored)
                .transpose()?,
            requested_at: self.requested_at,
            updated_at: self.updated_at,
        })
    }
}

fn load_job(conn: &Connection, meeting_id: &str) -> Result<Option<TranscriptionJob>, AppError> {
    conn.query_row(SELECT_JOB, params![meeting_id], JobRow::from_row)
        .optional()?
        .map(JobRow::into_job)
        .transpose()
}

fn write_state(
    tx: &Transaction<'_>,
    meeting_id: &str,
    from: JobState,
    to: JobState,
    now: i64,
    patch: &TransitionPatch,
) -> Result<bool, AppError> {
    // The guard `state = from` makes a concurrent change lose cleanly.
    let changed = tx.execute(
        "UPDATE transcription_jobs SET state = ?2, updated_at = ?3, \
         progress = CASE WHEN ?2 = 'done' THEN 100 ELSE progress END, \
         model_id = COALESCE(?4, model_id), language = COALESCE(?5, language), \
         error_code = ?6 \
         WHERE meeting_id = ?1 AND state = ?7",
        params![
            meeting_id,
            to.as_str(),
            now,
            patch.model_id,
            patch.language,
            patch.error_code.map(FailureCode::as_str),
            from.as_str(),
        ],
    )?;
    if changed == 1 && patch.clear_segments {
        tx.execute(
            "DELETE FROM meeting_segments WHERE meeting_id = ?1",
            params![meeting_id],
        )?;
    }
    Ok(changed == 1)
}

fn apply_in(
    tx: &Transaction<'_>,
    meeting_id: &str,
    event: JobEvent,
    now: i64,
    patch: &TransitionPatch,
) -> Result<ApplyOutcome, AppError> {
    let Some(current) = load_job(tx, meeting_id)? else {
        return Ok(ApplyOutcome::Missing);
    };
    let Some(to) = next_state(current.state, event) else {
        return Ok(ApplyOutcome::Rejected(current.state));
    };
    if !write_state(tx, meeting_id, current.state, to, now, patch)? {
        return Ok(ApplyOutcome::Rejected(current.state));
    }
    let job = load_job(tx, meeting_id)?
        .ok_or_else(|| AppError::internal("The transcription job disappeared."))?;
    Ok(ApplyOutcome::Applied(job))
}

impl TranscriptionRepository for SqliteTranscriptionRepository {
    fn get_job(&self, meeting_id: &str) -> Result<Option<TranscriptionJob>, AppError> {
        self.database
            .with_connection(|conn| load_job(conn, meeting_id))
    }

    fn request(&self, meeting_id: &str, now: i64) -> Result<TranscriptionJob, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let job = match load_job(&tx, meeting_id)? {
                None => {
                    tx.execute(
                        "INSERT INTO transcription_jobs (meeting_id, state, requested_at, updated_at) \
                         VALUES (?1, 'queued', ?2, ?2)",
                        params![meeting_id, now],
                    )?;
                    load_job(&tx, meeting_id)?
                }
                Some(existing) if existing.state.is_terminal() => {
                    let patch = TransitionPatch {
                        clear_segments: true,
                        ..TransitionPatch::default()
                    };
                    match apply_in(&tx, meeting_id, JobEvent::Requeue, now, &patch)? {
                        ApplyOutcome::Applied(job) => Some(job),
                        _ => Some(existing),
                    }
                }
                Some(existing) => Some(existing),
            };
            tx.commit()?;
            job.ok_or_else(|| AppError::internal("The transcription job could not be read back."))
        })
    }

    fn apply(
        &self,
        meeting_id: &str,
        event: JobEvent,
        now: i64,
        patch: TransitionPatch,
    ) -> Result<ApplyOutcome, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let outcome = apply_in(&tx, meeting_id, event, now, &patch)?;
            tx.commit()?;
            Ok(outcome)
        })
    }

    fn claim_next(&self, now: i64) -> Result<Option<ClaimedJob>, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let next: Option<(String, Option<String>, Option<String>)> = tx
                .query_row(
                    "SELECT j.meeting_id, m.recording_file, m.system_recording_file \
                     FROM transcription_jobs j JOIN meetings m ON m.id = j.meeting_id \
                     WHERE j.state = 'queued' ORDER BY j.requested_at ASC, j.meeting_id ASC LIMIT 1",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
                )
                .optional()?;
            let claimed = match next {
                None => None,
                Some((meeting_id, microphone_file, system_file)) => {
                    let patch = TransitionPatch {
                        clear_segments: true,
                        ..TransitionPatch::default()
                    };
                    match apply_in(&tx, &meeting_id, JobEvent::Claim, now, &patch)? {
                        ApplyOutcome::Applied(_) => Some(ClaimedJob {
                            meeting_id,
                            tracks: recording_tracks(microphone_file, system_file),
                        }),
                        _ => None,
                    }
                }
            };
            tx.commit()?;
            Ok(claimed)
        })
    }

    fn update_running(
        &self,
        meeting_id: &str,
        expected: JobState,
        now: i64,
        fields: RunningFields,
    ) -> Result<bool, AppError> {
        self.database.with_connection(|conn| {
            let (bytes_done, bytes_total) = match fields.bytes {
                Some((done, total)) => (Some(done), Some(total)),
                None => (None, None),
            };
            let changed = conn.execute(
                "UPDATE transcription_jobs SET updated_at = ?3, \
                 progress = COALESCE(?4, progress), \
                 bytes_done = COALESCE(?5, bytes_done), \
                 bytes_total = CASE WHEN ?6 THEN ?7 ELSE bytes_total END, \
                 model_id = COALESCE(?8, model_id) \
                 WHERE meeting_id = ?1 AND state = ?2",
                params![
                    meeting_id,
                    expected.as_str(),
                    now,
                    fields.progress.map(i64::from),
                    bytes_done,
                    bytes_total.is_some(),
                    bytes_total.flatten(),
                    fields.model_id,
                ],
            )?;
            Ok(changed == 1)
        })
    }

    fn append_segments(
        &self,
        meeting_id: &str,
        first_position: i64,
        segments: &[TranscriptSegment],
    ) -> Result<bool, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let state: Option<String> = tx
                .query_row(
                    "SELECT state FROM transcription_jobs WHERE meeting_id = ?1",
                    params![meeting_id],
                    |row| row.get(0),
                )
                .optional()?;
            if state.as_deref() != Some(JobState::Transcribing.as_str()) {
                return Ok(false);
            }
            for (offset, segment) in segments.iter().enumerate() {
                let position = first_position + offset as i64;
                tx.execute(
                    "INSERT INTO meeting_segments \
                     (meeting_id, position, start_ms, end_ms, speaker, source, text) \
                     VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6)",
                    params![
                        meeting_id,
                        position,
                        segment.start_ms,
                        segment.end_ms,
                        segment.source.as_str(),
                        segment.text
                    ],
                )?;
            }
            tx.commit()?;
            Ok(true)
        })
    }

    fn recover_interrupted(&self, now: i64) -> Result<usize, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            // Running states are fixed SQL text, never input.
            tx.execute(
                "DELETE FROM meeting_segments WHERE meeting_id IN (SELECT meeting_id FROM \
                 transcription_jobs WHERE state IN ('preparing_model', 'downloading_model', \
                 'loading_model', 'transcribing'))",
                [],
            )?;
            let changed = tx.execute(
                "UPDATE transcription_jobs SET state = 'queued', progress = 0, bytes_done = 0, \
                 bytes_total = NULL, error_code = NULL, updated_at = ?1 \
                 WHERE state IN ('preparing_model', 'downloading_model', 'loading_model', 'transcribing')",
                params![now],
            )?;
            tx.commit()?;
            Ok(changed)
        })
    }
}
