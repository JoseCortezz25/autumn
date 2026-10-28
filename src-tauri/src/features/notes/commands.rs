//! Tauri input adapter for notes.

use super::domain::NoteSummary;
use super::dto::{
    CreateNoteRequest, DeleteNoteRequest, GetNoteRequest, MoveNoteToGroupRequest, NoteDto,
    NoteSummaryDto, SearchNotesRequest, UpdateNoteRequest,
};
use super::service::{self, CreateNoteInput, UpdateNoteInput};
use crate::app_state::AppState;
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
        service::create_note(
            &repository,
            CreateNoteInput {
                title: request.title.as_deref(),
                content: request.content,
                group_id: request.group_id.as_deref(),
            },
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
    run_blocking(move || service::delete_note(&repository, &request.note_id)).await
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
