//! Tauri input adapter for meetings.

use super::MEETING_CHANGED_EVENT;
use super::adapters::audio_capture;
use super::dto::{
    CreateMeetingRequest, MeetingChangedDto, MeetingDetailDto, MeetingDto, MeetingIdRequest,
    MeetingLevelDto, NoteIdRequest, RenameMeetingRequest, StartRecordingRequest, ToggleMuteRequest,
    UpdateMeetingNotesRequest,
};
use super::service;
use crate::app_state::{AppState, MAIN_WINDOW_LABEL};
use crate::features::meeting_popup::{self, MEETING_POPUP_WINDOW_LABEL};
use crate::ipc::error::AppErrorDto;
use crate::ipc::run_blocking;
use tauri::{AppHandle, Emitter, State};

/// Creates a draft meeting hosted by an existing note. The note's content is
/// not touched: the editor inserts the marker after this returns.
#[tauri::command]
pub async fn create_meeting(
    state: State<'_, AppState>,
    request: CreateMeetingRequest,
) -> Result<MeetingDto, AppErrorDto> {
    let repository = state.meeting_repository();
    run_blocking(move || {
        service::create_meeting(
            &repository,
            &request.note_id,
            request.title.as_deref(),
            request.kind.map(Into::into),
        )
        .map(MeetingDto::from)
    })
    .await
}

/// The meetings hosted by a note, oldest first (with or without a marker).
#[tauri::command]
pub async fn list_meetings_for_note(
    state: State<'_, AppState>,
    request: NoteIdRequest,
) -> Result<Vec<MeetingDto>, AppErrorDto> {
    let repository = state.meeting_repository();
    run_blocking(move || {
        service::list_meetings_for_note(&repository, &request.note_id)
            .map(|meetings| meetings.into_iter().map(MeetingDto::from).collect())
    })
    .await
}

#[tauri::command]
pub async fn get_meeting(
    state: State<'_, AppState>,
    request: MeetingIdRequest,
) -> Result<MeetingDto, AppErrorDto> {
    let repository = state.meeting_repository();
    run_blocking(move || {
        service::get_meeting(&repository, &request.meeting_id).map(MeetingDto::from)
    })
    .await
}

/// One meeting with its transcript segments (the meeting block).
#[tauri::command]
pub async fn get_meeting_detail(
    state: State<'_, AppState>,
    request: MeetingIdRequest,
) -> Result<MeetingDetailDto, AppErrorDto> {
    let repository = state.meeting_repository();
    run_blocking(move || {
        service::get_meeting_detail(&repository, &request.meeting_id).map(MeetingDetailDto::from)
    })
    .await
}

#[tauri::command]
pub async fn rename_meeting(
    app: AppHandle,
    state: State<'_, AppState>,
    request: RenameMeetingRequest,
) -> Result<MeetingDto, AppErrorDto> {
    let repository = state.meeting_repository();
    let meeting_id = request.meeting_id.clone();
    let result = run_blocking(move || {
        service::rename_meeting(&repository, &request.meeting_id, &request.title)
            .map(MeetingDto::from)
    })
    .await;
    // The popup shows the title.
    if result.is_ok() {
        announce_change(&app, &meeting_id);
    }
    result
}

#[tauri::command]
pub async fn update_meeting_notes(
    app: AppHandle,
    state: State<'_, AppState>,
    request: UpdateMeetingNotesRequest,
) -> Result<MeetingDto, AppErrorDto> {
    let repository = state.meeting_repository();
    let meeting_id = request.meeting_id.clone();
    let result = run_blocking(move || {
        service::update_meeting_notes(
            &repository,
            &request.meeting_id,
            request.notes,
            request.expected_notes_version,
        )
        .map(MeetingDto::from)
    })
    .await;
    // Another block (a second marker, the other pane) shows the same notes.
    if result.is_ok() {
        announce_change(&app, &meeting_id);
    }
    result
}

/// Deletes a meeting (transcript, transcription job and recording files).
/// Refused while it is recording, paused or starting. The host note keeps
/// its marker, which then shows a missing meeting.
#[tauri::command]
pub async fn delete_meeting(
    app: AppHandle,
    state: State<'_, AppState>,
    request: MeetingIdRequest,
) -> Result<(), AppErrorDto> {
    let repository = state.meeting_repository();
    let recorder = state.meeting_recorder();
    let worker = state.transcription_worker();
    let meeting_id = request.meeting_id.clone();
    let result = run_blocking(move || {
        service::delete_meeting(&repository, &recorder, &request.meeting_id, &|id| {
            worker.request_cancel(id.as_str());
        })
    })
    .await;
    match &result {
        Ok(()) => announce_change(&app, &meeting_id),
        Err(error) => eprintln!("{}", service::delete_failure_log(&meeting_id, &error.code)),
    }
    result
}

/// Every lifecycle command below announces the change to the main window and
/// the popup, whatever window issued it and whether or not it succeeded: a stop
/// whose file write failed may still have ended the meeting, and both must
/// re-read it either way. It also re-applies the popup visibility rule, so the
/// popup hides as soon as a recording ends.
#[tauri::command]
pub async fn start_meeting_recording(
    app: AppHandle,
    state: State<'_, AppState>,
    request: StartRecordingRequest,
) -> Result<MeetingDto, AppErrorDto> {
    let repository = state.meeting_repository();
    let recorder = state.meeting_recorder();
    let meeting_id = request.meeting_id.clone();
    let result = run_blocking(move || {
        service::start_recording(
            &repository,
            &recorder,
            &request.meeting_id,
            request.kind.into(),
            audio_capture::open_meeting_captures,
        )
        .map(MeetingDto::from)
    })
    .await;
    announce_change(&app, &meeting_id);
    result
}

#[tauri::command]
pub async fn pause_meeting_recording(
    app: AppHandle,
    state: State<'_, AppState>,
    request: MeetingIdRequest,
) -> Result<MeetingDto, AppErrorDto> {
    let repository = state.meeting_repository();
    let recorder = state.meeting_recorder();
    let meeting_id = request.meeting_id.clone();
    let result = run_blocking(move || {
        service::pause_recording(&repository, &recorder, &request.meeting_id).map(MeetingDto::from)
    })
    .await;
    announce_change(&app, &meeting_id);
    result
}

#[tauri::command]
pub async fn resume_meeting_recording(
    app: AppHandle,
    state: State<'_, AppState>,
    request: MeetingIdRequest,
) -> Result<MeetingDto, AppErrorDto> {
    let repository = state.meeting_repository();
    let recorder = state.meeting_recorder();
    let meeting_id = request.meeting_id.clone();
    let result = run_blocking(move || {
        service::resume_recording(&repository, &recorder, &request.meeting_id).map(MeetingDto::from)
    })
    .await;
    announce_change(&app, &meeting_id);
    result
}

/// Mutes or unmutes one source (`microphone` or `system`) of the running recording.
#[tauri::command]
pub async fn toggle_meeting_mute(
    app: AppHandle,
    state: State<'_, AppState>,
    request: ToggleMuteRequest,
) -> Result<MeetingDto, AppErrorDto> {
    let repository = state.meeting_repository();
    let recorder = state.meeting_recorder();
    let meeting_id = request.meeting_id.clone();
    let result = run_blocking(move || {
        service::toggle_mute(
            &repository,
            &recorder,
            &request.meeting_id,
            request.source.into(),
        )
        .map(MeetingDto::from)
    })
    .await;
    announce_change(&app, &meeting_id);
    result
}

/// The one stop command: the page and the floating popup both call it.
#[tauri::command]
pub async fn stop_meeting_recording(
    app: AppHandle,
    state: State<'_, AppState>,
    request: MeetingIdRequest,
) -> Result<MeetingDto, AppErrorDto> {
    let repository = state.meeting_repository();
    let recorder = state.meeting_recorder();
    let transcripts = state.transcription_repository();
    let worker = state.transcription_worker();
    let meeting_id = request.meeting_id.clone();
    let handle = app.clone();
    let result = run_blocking(move || {
        // The popup hides once the recording is no longer live, not after the
        // finalize below: it draws nothing for an ended meeting.
        let meeting =
            service::stop_recording_then(&repository, &recorder, &request.meeting_id, || {
                meeting_popup::sync_meeting_popup(&handle)
            })?;
        // Transcription starts by itself once the recording ends. A failure to
        // queue it must not fail the stop: the user can still start it by hand.
        let _ = crate::features::transcription::service::start_transcription(
            &repository,
            &transcripts,
            &worker,
            &request.meeting_id,
        );
        Ok(MeetingDto::from(meeting))
    })
    .await;
    announce_change(&app, &meeting_id);
    result
}

/// Voice-meter levels of the recording, one per track. Polled by the popup and
/// the meeting note while recording.
#[tauri::command]
pub async fn get_meeting_recording_level(
    state: State<'_, AppState>,
    request: MeetingIdRequest,
) -> Result<MeetingLevelDto, AppErrorDto> {
    let recorder = state.meeting_recorder();
    run_blocking(move || {
        service::recording_levels(&recorder, &request.meeting_id).map(MeetingLevelDto::from)
    })
    .await
}

pub(crate) fn announce_change(app: &AppHandle, meeting_id: &str) {
    for label in [MAIN_WINDOW_LABEL, MEETING_POPUP_WINDOW_LABEL] {
        let payload = MeetingChangedDto {
            meeting_id: meeting_id.to_owned(),
        };
        if let Err(error) = app.emit_to(label, MEETING_CHANGED_EVENT, payload) {
            eprintln!("[notacion] failed to emit {MEETING_CHANGED_EVENT}: {error}");
        }
    }
    meeting_popup::sync_meeting_popup(app);
}
