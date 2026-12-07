//! Tauri input adapter for databases.

use super::dto::{
    AddDatabaseColumnRequest, ChangeDatabaseColumnTypeRequest, CreateDatabaseFromTableRequest,
    CreateDatabaseRequest, CreateDatabaseRowRequest, DatabaseDto, DatabaseRowDto, DatabaseRowsDto,
    DatabaseRowsRequest, DatabaseSummaryDto, DeleteDatabaseColumnRequest, DeleteDatabaseRequest,
    DeletedRowsDto, GetDatabaseRequest, MoveRowToDatabaseRequest, RenameDatabaseColumnRequest,
    RenameDatabaseRequest, RenameDatabaseRowRequest, RenameDatabaseSelectOptionRequest,
    ReorderDatabaseColumnsRequest, ReorderDatabaseRowRequest, UnlinkRowRequest,
    UpdateDatabaseColumnOptionsRequest, UpdateDatabaseViewRequest, UpdateRowPropertiesRequest,
};
use super::service::{self, ColumnDefinition, SortRequest, TableRowDefinition};
use crate::app_state::AppState;
use crate::features::meetings::service as meeting_service;
use crate::features::notes::domain::NotePlacement;
use crate::features::notes::dto::{NoteDto, NotePlacementDto};
use crate::ipc::error::AppErrorDto;
use crate::ipc::run_blocking;
use tauri::State;

#[tauri::command]
pub async fn create_database(
    state: State<'_, AppState>,
    request: CreateDatabaseRequest,
) -> Result<DatabaseDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        let columns = request
            .columns
            .into_iter()
            .map(|column| ColumnDefinition {
                name: column.name,
                column_type: column.column_type,
                options: column.options,
                option_colors: column.option_colors,
            })
            .collect();
        service::create_database(&repository, &request.host_note_id, &request.name, columns)
            .map(DatabaseDto::from)
    })
    .await
}

/// Creates a database, its text columns and its rows from a Markdown table in one
/// transaction. Like `create_database`, it emits no event: the caller refreshes.
#[tauri::command]
pub async fn create_database_from_table(
    state: State<'_, AppState>,
    request: CreateDatabaseFromTableRequest,
) -> Result<DatabaseDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        let rows: Vec<TableRowDefinition> = request
            .rows
            .into_iter()
            .map(|row| TableRowDefinition {
                title: row.title,
                values: row.values,
            })
            .collect();
        service::create_database_from_table(
            &repository,
            &request.host_note_id,
            &request.name,
            &request.columns,
            &rows,
        )
        .map(DatabaseDto::from)
    })
    .await
}

#[tauri::command]
pub async fn list_databases(
    state: State<'_, AppState>,
) -> Result<Vec<DatabaseSummaryDto>, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::list_databases(&repository).map(|summaries| {
            summaries
                .into_iter()
                .map(DatabaseSummaryDto::from)
                .collect()
        })
    })
    .await
}

#[tauri::command]
pub async fn get_database(
    state: State<'_, AppState>,
    request: GetDatabaseRequest,
) -> Result<DatabaseDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::get_database(&repository, &request.database_id).map(DatabaseDto::from)
    })
    .await
}

#[tauri::command]
pub async fn list_database_rows(
    state: State<'_, AppState>,
    request: GetDatabaseRequest,
) -> Result<DatabaseRowsDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::list_database_rows(&repository, &request.database_id).map(|snapshot| {
            DatabaseRowsDto {
                database: DatabaseDto::from(snapshot.database),
                rows: snapshot
                    .rows
                    .into_iter()
                    .map(DatabaseRowDto::from)
                    .collect(),
            }
        })
    })
    .await
}

#[tauri::command]
pub async fn create_database_row(
    state: State<'_, AppState>,
    request: CreateDatabaseRowRequest,
) -> Result<NoteDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        let anchor = request
            .anchor
            .as_ref()
            .map(|anchor| (anchor.note_id.as_str(), placement_of(anchor.placement)));
        service::create_database_row(
            &repository,
            &request.database_id,
            request.title.as_deref(),
            anchor,
        )
        .map(NoteDto::from)
    })
    .await
}

fn placement_of(placement: NotePlacementDto) -> NotePlacement {
    match placement {
        NotePlacementDto::Before => NotePlacement::Before,
        NotePlacementDto::After => NotePlacement::After,
    }
}

/// Moves a row in its database's manual order. Like other row writes it emits no
/// event: the caller refetches.
#[tauri::command]
pub async fn reorder_database_row(
    state: State<'_, AppState>,
    request: ReorderDatabaseRowRequest,
) -> Result<NoteDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::reorder_database_row(
            &repository,
            &request.database_id,
            &request.note_id,
            request.expected_version,
            &request.anchor.note_id,
            placement_of(request.anchor.placement),
        )
        .map(NoteDto::from)
    })
    .await
}

/// Duplicates rows of one database in one transaction; resolves to the copies.
#[tauri::command]
pub async fn duplicate_database_rows(
    state: State<'_, AppState>,
    request: DatabaseRowsRequest,
) -> Result<Vec<NoteDto>, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::duplicate_database_rows(&repository, &request.database_id, &request.note_ids)
            .map(|copies| copies.into_iter().map(NoteDto::from).collect())
    })
    .await
}

/// Permanently deletes rows of one database in one transaction.
#[tauri::command]
pub async fn delete_database_rows(
    state: State<'_, AppState>,
    request: DatabaseRowsRequest,
) -> Result<DeletedRowsDto, AppErrorDto> {
    let repository = state.database_repository();
    let meetings = state.meeting_repository();
    let recorder = state.meeting_recorder();
    let worker = state.transcription_worker();
    run_blocking(move || {
        meeting_service::delete_notes_with_their_recordings(
            &meetings,
            recorder.recordings_dir(),
            &request.note_ids,
            &|id| worker.request_cancel(id.as_str()),
            || service::delete_database_rows(&repository, &request.database_id, &request.note_ids),
        )
        .map(|ids| DeletedRowsDto {
            deleted_note_ids: ids.into_iter().map(|id| id.as_str().to_owned()).collect(),
        })
    })
    .await
}

#[tauri::command]
pub async fn update_row_properties(
    state: State<'_, AppState>,
    request: UpdateRowPropertiesRequest,
) -> Result<NoteDto, AppErrorDto> {
    let notes = state.note_repository();
    let databases = state.database_repository();
    run_blocking(move || {
        service::update_row_properties(
            &notes,
            &databases,
            &request.note_id,
            request.properties,
            request.expected_version,
        )
        .map(NoteDto::from)
    })
    .await
}

#[tauri::command]
pub async fn move_row_to_database(
    state: State<'_, AppState>,
    request: MoveRowToDatabaseRequest,
) -> Result<NoteDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::move_row_to_database(
            &repository,
            &request.note_id,
            &request.target_database_id,
            request.expected_version,
        )
        .map(NoteDto::from)
    })
    .await
}

#[tauri::command]
pub async fn unlink_row(
    state: State<'_, AppState>,
    request: UnlinkRowRequest,
) -> Result<NoteDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::unlink_row(&repository, &request.note_id, request.expected_version)
            .map(NoteDto::from)
    })
    .await
}

#[tauri::command]
pub async fn delete_database(
    state: State<'_, AppState>,
    request: DeleteDatabaseRequest,
) -> Result<(), AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || service::delete_database(&repository, &request.database_id)).await
}

#[tauri::command]
pub async fn add_database_column(
    state: State<'_, AppState>,
    request: AddDatabaseColumnRequest,
) -> Result<DatabaseDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::add_database_column(
            &repository,
            &request.database_id,
            request.expected_schema_version,
            &ColumnDefinition {
                name: request.name,
                column_type: request.column_type,
                options: request.options,
                option_colors: request.option_colors,
            },
            request.position,
        )
        .map(DatabaseDto::from)
    })
    .await
}

#[tauri::command]
pub async fn rename_database_column(
    state: State<'_, AppState>,
    request: RenameDatabaseColumnRequest,
) -> Result<DatabaseDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::rename_database_column(
            &repository,
            &request.database_id,
            request.expected_schema_version,
            &request.column_id,
            &request.name,
        )
        .map(DatabaseDto::from)
    })
    .await
}

#[tauri::command]
pub async fn change_database_column_type(
    state: State<'_, AppState>,
    request: ChangeDatabaseColumnTypeRequest,
) -> Result<DatabaseDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::change_database_column_type(
            &repository,
            &request.database_id,
            request.expected_schema_version,
            &request.column_id,
            &request.column_type,
            request.options.as_deref(),
            request.option_colors.as_ref(),
        )
        .map(DatabaseDto::from)
    })
    .await
}

#[tauri::command]
pub async fn update_database_column_options(
    state: State<'_, AppState>,
    request: UpdateDatabaseColumnOptionsRequest,
) -> Result<DatabaseDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::update_database_column_options(
            &repository,
            &request.database_id,
            request.expected_schema_version,
            &request.column_id,
            &request.options,
            request.option_colors.as_ref(),
        )
        .map(DatabaseDto::from)
    })
    .await
}

#[tauri::command]
pub async fn rename_database_select_option(
    state: State<'_, AppState>,
    request: RenameDatabaseSelectOptionRequest,
) -> Result<DatabaseDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::rename_database_select_option(
            &repository,
            &request.database_id,
            request.expected_schema_version,
            &request.column_id,
            &request.name,
            &request.new_name,
        )
        .map(DatabaseDto::from)
    })
    .await
}

#[tauri::command]
pub async fn delete_database_column(
    state: State<'_, AppState>,
    request: DeleteDatabaseColumnRequest,
) -> Result<DatabaseDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::delete_database_column(
            &repository,
            &request.database_id,
            request.expected_schema_version,
            &request.column_id,
        )
        .map(DatabaseDto::from)
    })
    .await
}

#[tauri::command]
pub async fn reorder_database_columns(
    state: State<'_, AppState>,
    request: ReorderDatabaseColumnsRequest,
) -> Result<DatabaseDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::reorder_database_columns(
            &repository,
            &request.database_id,
            request.expected_schema_version,
            &request.column_ids,
        )
        .map(DatabaseDto::from)
    })
    .await
}

#[tauri::command]
pub async fn rename_database(
    state: State<'_, AppState>,
    request: RenameDatabaseRequest,
) -> Result<DatabaseDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::rename_database(
            &repository,
            &request.database_id,
            request.expected_schema_version,
            &request.name,
        )
        .map(DatabaseDto::from)
    })
    .await
}

#[tauri::command]
pub async fn update_database_view(
    state: State<'_, AppState>,
    request: UpdateDatabaseViewRequest,
) -> Result<DatabaseDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        let sort = request.sort.as_ref().map(|sort| SortRequest {
            key: &sort.key,
            direction: &sort.direction,
        });
        let column_widths: Vec<(&str, i64)> = request
            .column_widths
            .iter()
            .map(|(key, width)| (key.as_str(), *width))
            .collect();
        service::update_database_view(
            &repository,
            &request.database_id,
            request.expected_view_version,
            &request.hidden_column_ids,
            sort,
            &column_widths,
        )
        .map(DatabaseDto::from)
    })
    .await
}

#[tauri::command]
pub async fn rename_database_row(
    state: State<'_, AppState>,
    request: RenameDatabaseRowRequest,
) -> Result<NoteDto, AppErrorDto> {
    let repository = state.database_repository();
    run_blocking(move || {
        service::rename_database_row(
            &repository,
            &request.note_id,
            &request.title,
            request.expected_version,
        )
        .map(NoteDto::from)
    })
    .await
}
