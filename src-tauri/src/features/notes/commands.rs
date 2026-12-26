//! Tauri input adapter for notes.

use super::domain::NotePlacement;
use super::domain::NoteSummary;
use super::dto::{
    BacklinkDto, CreateNoteRequest, DeleteNoteRequest, GetBacklinksRequest, GetNoteRequest,
    GetNoteStatsRequest, MoveNoteToGroupRequest, MoveNoteToParentRequest, NoteDto, NoteGraphDto,
    NotePlacementDto, NoteStatsDto, NoteSummaryDto, NoteTitleDto, PinNoteRequest,
    ReorderNoteRequest, ResolveNoteLinkRequest, ResolveNoteLinkResponse, SearchNotesRequest,
    SetNoteIconRequest, UnpinNoteRequest, UpdateNoteRequest,
};
use super::service::{self, CreateNoteInput, UpdateNoteInput};
use crate::app_state::AppState;
use crate::features::meetings::service as meeting_service;
use crate::ipc::error::AppErrorDto;
use crate::ipc::run_blocking;
use tauri::State;

fn to_summaries(notes: Vec<NoteSummary>) -> Vec<NoteSummaryDto> {
    notes.into_iter().map(NoteSummaryDto::from).collect()
}

#[tauri::command]
pub async fn list_notes(state: State<'_, AppState>) -> Result<Vec<NoteSummaryDto>, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || service::list_notes(&repository).map(to_summaries)).await
}

#[tauri::command]
pub async fn search_notes(
    state: State<'_, AppState>,
    request: SearchNotesRequest,
) -> Result<Vec<NoteSummaryDto>, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || service::search_notes(&repository, &request.query).map(to_summaries)).await
}

#[tauri::command]
pub async fn get_note(
    state: State<'_, AppState>,
    request: GetNoteRequest,
) -> Result<NoteDto, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || service::get_note(&repository, &request.note_id).map(NoteDto::from)).await
}

#[tauri::command]
pub async fn create_note(
    state: State<'_, AppState>,
    request: CreateNoteRequest,
) -> Result<NoteDto, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || {
        service::create_note_with_marker(
            &repository,
            CreateNoteInput {
                title: request.title.as_deref(),
                content: request.content,
                group_id: request.group_id.as_deref(),
                parent_id: request.parent_id.as_deref(),
                icon: request.icon.as_deref(),
                icon_color: request.icon_color.as_deref(),
            },
            request.page_marker.map(Into::into).unwrap_or_default(),
        )
        .map(NoteDto::from)
    })
    .await
}

#[tauri::command]
pub async fn update_note(
    state: State<'_, AppState>,
    request: UpdateNoteRequest,
) -> Result<NoteDto, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || {
        service::update_note(
            &repository,
            UpdateNoteInput {
                note_id: &request.note_id,
                title: &request.title,
                content: request.content,
                expected_version: request.expected_version,
            },
        )
        .map(NoteDto::from)
    })
    .await
}

#[tauri::command]
pub async fn delete_note(
    state: State<'_, AppState>,
    request: DeleteNoteRequest,
) -> Result<(), AppErrorDto> {
    let repository = state.note_repository();
    let meetings = state.meeting_repository();
    let recorder = state.meeting_recorder();
    let worker = state.transcription_worker();
    run_blocking(move || {
        // The meetings hosted by the deleted notes go with them (contract
        // §14); their transcriptions stop and their recording files are
        // removed after the commit.
        meeting_service::delete_notes_with_their_recordings(
            &meetings,
            recorder.recordings_dir(),
            std::slice::from_ref(&request.note_id),
            &|id| worker.request_cancel(id.as_str()),
            || service::delete_note(&repository, &request.note_id),
        )
    })
    .await
}

#[tauri::command]
pub async fn move_note_to_group(
    state: State<'_, AppState>,
    request: MoveNoteToGroupRequest,
) -> Result<NoteDto, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || {
        service::move_note_to_group(&repository, &request.note_id, request.group_id.as_deref())
            .map(NoteDto::from)
    })
    .await
}

#[tauri::command]
pub async fn reorder_note(
    state: State<'_, AppState>,
    request: ReorderNoteRequest,
) -> Result<NoteDto, AppErrorDto> {
    let repository = state.note_repository();
    let placement = match request.placement {
        NotePlacementDto::Before => NotePlacement::Before,
        NotePlacementDto::After => NotePlacement::After,
    };
    run_blocking(move || {
        service::reorder_note(
            &repository,
            &request.note_id,
            &request.anchor_note_id,
            placement,
        )
        .map(NoteDto::from)
    })
    .await
}

#[tauri::command]
pub async fn move_note_to_parent(
    state: State<'_, AppState>,
    request: MoveNoteToParentRequest,
) -> Result<NoteDto, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || {
        service::move_note_to_parent(
            &repository,
            &request.note_id,
            request.expected_version,
            request.parent_id.as_deref(),
        )
        .map(NoteDto::from)
    })
    .await
}

/// Pins a note to the sidebar. Metadata only: `version` and `updated_at`
/// stay, so an open editor never gets a `conflict` from it. The UI re-reads
/// the list afterwards, as for every command it sends.
#[tauri::command]
pub async fn pin_note(
    state: State<'_, AppState>,
    request: PinNoteRequest,
) -> Result<NoteDto, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || service::pin_note(&repository, &request.note_id).map(NoteDto::from)).await
}

#[tauri::command]
pub async fn unpin_note(
    state: State<'_, AppState>,
    request: UnpinNoteRequest,
) -> Result<NoteDto, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || service::unpin_note(&repository, &request.note_id).map(NoteDto::from))
        .await
}

/// Updates a note's icon and tint color. Metadata only: `version` and
/// `updated_at` stay unchanged, so open editors never see a `conflict`.
#[tauri::command]
pub async fn set_note_icon(
    state: State<'_, AppState>,
    request: SetNoteIconRequest,
) -> Result<NoteDto, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || {
        service::set_note_icon(
            &repository,
            &request.note_id,
            request.icon.as_deref(),
            request.icon_color.as_deref(),
        )
        .map(NoteDto::from)
    })
    .await
}

#[tauri::command]
pub async fn list_note_titles(
    state: State<'_, AppState>,
) -> Result<Vec<NoteTitleDto>, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || {
        service::list_note_titles(&repository)
            .map(|titles| titles.into_iter().map(NoteTitleDto::from).collect())
    })
    .await
}

#[tauri::command]
pub async fn resolve_note_link(
    state: State<'_, AppState>,
    request: ResolveNoteLinkRequest,
) -> Result<ResolveNoteLinkResponse, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || {
        service::resolve_note_link(&repository, &request.title).map(|id| ResolveNoteLinkResponse {
            note_id: id.map(|id| id.as_str().to_owned()),
        })
    })
    .await
}

#[tauri::command]
pub async fn get_backlinks(
    state: State<'_, AppState>,
    request: GetBacklinksRequest,
) -> Result<Vec<BacklinkDto>, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || {
        service::get_backlinks(&repository, &request.note_id)
            .map(|backlinks| backlinks.into_iter().map(BacklinkDto::from).collect())
    })
    .await
}

#[tauri::command]
pub async fn get_note_graph(state: State<'_, AppState>) -> Result<NoteGraphDto, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || service::get_note_graph(&repository).map(NoteGraphDto::from)).await
}

#[tauri::command]
pub async fn get_note_stats(
    state: State<'_, AppState>,
    request: GetNoteStatsRequest,
) -> Result<NoteStatsDto, AppErrorDto> {
    let repository = state.note_repository();
    run_blocking(move || {
        service::get_note_stats(&repository, request.tz_offset_minutes).map(NoteStatsDto::from)
    })
    .await
}
