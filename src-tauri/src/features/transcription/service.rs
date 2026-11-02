//! Transcription use cases shared by UI commands and (later) MCP tools.
//! Starting only queues; the worker thread does the work.

use super::domain::{JobEvent, JobState, invalid_transition};
use super::ports::{ApplyOutcome, TranscriptionJob, TranscriptionRepository, TransitionPatch};
use super::worker::TranscriptionWorker;
use crate::features::meetings::domain::{MeetingId, MeetingStatus};
use crate::features::meetings::ports::MeetingRepository;
use crate::ipc::error::AppError;
use crate::persistence::now_millis;

/// Queues the transcription of an ended meeting with a recording. Idempotent:
/// a queued, running or finished job is returned unchanged.
pub fn start_transcription(
    meetings: &dyn MeetingRepository,
    repository: &dyn TranscriptionRepository,
    worker: &TranscriptionWorker,
    meeting_id: &str,
) -> Result<TranscriptionJob, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    let detail = meetings
        .get(&id)?
        .ok_or_else(|| AppError::not_found("The meeting does not exist."))?;
    if detail.meeting.status != MeetingStatus::Ended {
        return Err(AppError::validation(
            "The meeting must end before it can be transcribed.",
        ));
    }
    if detail.meeting.recording_file.is_none() {
        return Err(AppError::validation(
            "This meeting has no recording to transcribe.",
        ));
    }
    let job = repository.request(id.as_str(), now_millis())?;
    if job.state == JobState::Queued {
        worker.wake();
    }
    Ok(job)
}

/// The stored job of a meeting, or `None` when it was never transcribed.
pub fn get_transcription_status(
    repository: &dyn TranscriptionRepository,
    meeting_id: &str,
) -> Result<Option<TranscriptionJob>, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    repository.get_job(id.as_str())
}

/// Cancels a queued or running job. The state is written first; a running job
/// then stops at its next checkpoint and keeps no partial segments.
pub fn cancel_transcription(
    repository: &dyn TranscriptionRepository,
    worker: &TranscriptionWorker,
    meeting_id: &str,
) -> Result<TranscriptionJob, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    let patch = TransitionPatch {
        clear_segments: true,
        ..TransitionPatch::default()
    };
    match repository.apply(id.as_str(), JobEvent::Cancel, now_millis(), patch)? {
        ApplyOutcome::Applied(job) => {
            worker.request_cancel(id.as_str());
            Ok(job)
        }
        ApplyOutcome::Rejected(state) => Err(invalid_transition(state)),
        ApplyOutcome::Missing => Err(AppError::not_found("There is no transcription to cancel.")),
    }
}

/// Startup: jobs left running by a crash start over as queued, then the worker picks them up.
pub fn recover_interrupted_jobs(
    repository: &dyn TranscriptionRepository,
    worker: &TranscriptionWorker,
) -> Result<usize, AppError> {
    let count = repository.recover_interrupted(now_millis())?;
    if count > 0 {
        worker.wake();
    }
    Ok(count)
}
