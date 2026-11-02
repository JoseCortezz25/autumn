//! Transcription job states and the transitions between them. Pure: no I/O.
//! Every stored transition goes through `next_state`, so the database and the
//! worker can never disagree about what is allowed.

use crate::ipc::error::AppError;

/// Lifecycle of one meeting's transcription, as shown to the user.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JobState {
    Queued,
    PreparingModel,
    DownloadingModel,
    LoadingModel,
    Transcribing,
    Done,
    Failed,
    Cancelled,
}

impl JobState {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Queued => "queued",
            Self::PreparingModel => "preparing_model",
            Self::DownloadingModel => "downloading_model",
            Self::LoadingModel => "loading_model",
            Self::Transcribing => "transcribing",
            Self::Done => "done",
            Self::Failed => "failed",
            Self::Cancelled => "cancelled",
        }
    }

    pub fn from_stored(raw: &str) -> Result<Self, AppError> {
        Ok(match raw {
            "queued" => Self::Queued,
            "preparing_model" => Self::PreparingModel,
            "downloading_model" => Self::DownloadingModel,
            "loading_model" => Self::LoadingModel,
            "transcribing" => Self::Transcribing,
            "done" => Self::Done,
            "failed" => Self::Failed,
            "cancelled" => Self::Cancelled,
            _ => {
                return Err(AppError::internal(
                    "A stored transcription state is not valid.",
                ));
            }
        })
    }

    /// Done, failed and cancelled jobs wait for the user (or stay finished).
    pub const fn is_terminal(self) -> bool {
        matches!(self, Self::Done | Self::Failed | Self::Cancelled)
    }
}

/// Stable failure codes stored in `transcription_jobs.error_code` and shown per message.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FailureCode {
    ModelUnavailable,
    DownloadFailed,
    AudioUnreadable,
    TranscriptionFailed,
    StorageError,
    Cancelled,
}

impl FailureCode {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::ModelUnavailable => "model_unavailable",
            Self::DownloadFailed => "download_failed",
            Self::AudioUnreadable => "audio_unreadable",
            Self::TranscriptionFailed => "transcription_failed",
            Self::StorageError => "storage_error",
            Self::Cancelled => "cancelled",
        }
    }

    pub fn from_stored(raw: &str) -> Result<Self, AppError> {
        Ok(match raw {
            "model_unavailable" => Self::ModelUnavailable,
            "download_failed" => Self::DownloadFailed,
            "audio_unreadable" => Self::AudioUnreadable,
            "transcription_failed" => Self::TranscriptionFailed,
            "storage_error" => Self::StorageError,
            "cancelled" => Self::Cancelled,
            _ => {
                return Err(AppError::internal(
                    "A stored transcription error is not valid.",
                ));
            }
        })
    }
}

/// Events that move a job. Progress updates are not events: they keep the state.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JobEvent {
    /// The worker takes the oldest queued job.
    Claim,
    /// The model file is missing and must be downloaded.
    StartDownload,
    /// The model file is present and verified, or its download finished.
    ModelReady,
    /// The model is loaded and decoding starts.
    StartTranscription,
    Finish,
    Fail,
    Cancel,
    /// A finished, failed or cancelled job is queued again by an explicit start.
    Requeue,
}

/// The state an event leads to, or `None` when the event is not allowed in `state`.
pub fn next_state(state: JobState, event: JobEvent) -> Option<JobState> {
    use JobEvent as E;
    use JobState as S;
    match (state, event) {
        (S::Queued, E::Claim) => Some(S::PreparingModel),
        (S::PreparingModel, E::StartDownload) => Some(S::DownloadingModel),
        (S::PreparingModel | S::DownloadingModel, E::ModelReady) => Some(S::LoadingModel),
        (S::LoadingModel, E::StartTranscription) => Some(S::Transcribing),
        (S::Transcribing, E::Finish) => Some(S::Done),
        (s, E::Fail | E::Cancel) if !s.is_terminal() => Some(match event {
            E::Fail => S::Failed,
            _ => S::Cancelled,
        }),
        (S::Done | S::Failed | S::Cancelled, E::Requeue) => Some(S::Queued),
        _ => None,
    }
}

/// Validation error for an event refused in `state`.
pub fn invalid_transition(state: JobState) -> AppError {
    AppError::validation(match state {
        JobState::Done => "This meeting is already transcribed.",
        JobState::Queued
        | JobState::PreparingModel
        | JobState::DownloadingModel
        | JobState::LoadingModel
        | JobState::Transcribing => "The transcription is already in progress.",
        JobState::Failed | JobState::Cancelled => "The transcription cannot be changed right now.",
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ipc::error::ErrorCode;

    const ALL_STATES: [JobState; 8] = [
        JobState::Queued,
        JobState::PreparingModel,
        JobState::DownloadingModel,
        JobState::LoadingModel,
        JobState::Transcribing,
        JobState::Done,
        JobState::Failed,
        JobState::Cancelled,
    ];

    #[test]
    fn the_download_path_walks_queued_to_done() {
        let mut state = JobState::Queued;
        for (event, expected) in [
            (JobEvent::Claim, JobState::PreparingModel),
            (JobEvent::StartDownload, JobState::DownloadingModel),
            (JobEvent::ModelReady, JobState::LoadingModel),
            (JobEvent::StartTranscription, JobState::Transcribing),
            (JobEvent::Finish, JobState::Done),
        ] {
            state = next_state(state, event).expect("allowed");
            assert_eq!(state, expected);
        }
    }

    #[test]
    fn a_present_model_skips_the_download() {
        assert_eq!(
            next_state(JobState::PreparingModel, JobEvent::ModelReady),
            Some(JobState::LoadingModel)
        );
    }

    #[test]
    fn fail_and_cancel_apply_to_every_running_or_queued_state() {
        for state in ALL_STATES.into_iter().filter(|s| !s.is_terminal()) {
            assert_eq!(next_state(state, JobEvent::Fail), Some(JobState::Failed));
            assert_eq!(
                next_state(state, JobEvent::Cancel),
                Some(JobState::Cancelled)
            );
        }
    }

    #[test]
    fn terminal_states_refuse_fail_and_cancel_and_claim() {
        for state in [JobState::Done, JobState::Failed, JobState::Cancelled] {
            assert_eq!(next_state(state, JobEvent::Fail), None, "{state:?}");
            assert_eq!(next_state(state, JobEvent::Cancel), None, "{state:?}");
            assert_eq!(next_state(state, JobEvent::Claim), None, "{state:?}");
        }
    }

    #[test]
    fn only_failed_and_cancelled_can_be_requeued() {
        for state in ALL_STATES {
            let allowed = matches!(
                state,
                JobState::Done | JobState::Failed | JobState::Cancelled
            );
            assert_eq!(
                next_state(state, JobEvent::Requeue).is_some(),
                allowed,
                "{state:?}"
            );
        }
    }

    #[test]
    fn out_of_order_events_are_rejected_with_validation_failed() {
        assert_eq!(next_state(JobState::Queued, JobEvent::Finish), None);
        assert_eq!(next_state(JobState::Transcribing, JobEvent::Claim), None);
        assert_eq!(
            next_state(JobState::LoadingModel, JobEvent::StartDownload),
            None
        );
        assert_eq!(
            invalid_transition(JobState::Done).code,
            ErrorCode::ValidationFailed
        );
    }

    #[test]
    fn stored_names_round_trip() {
        for state in ALL_STATES {
            assert_eq!(JobState::from_stored(state.as_str()).expect("state"), state);
        }
        for code in [
            FailureCode::ModelUnavailable,
            FailureCode::DownloadFailed,
            FailureCode::AudioUnreadable,
            FailureCode::TranscriptionFailed,
            FailureCode::StorageError,
            FailureCode::Cancelled,
        ] {
            assert_eq!(FailureCode::from_stored(code.as_str()).expect("code"), code);
        }
        assert!(JobState::from_stored("unknown").is_err());
    }
}
