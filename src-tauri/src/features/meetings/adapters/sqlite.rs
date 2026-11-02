//! SQLite adapter for `MeetingRepository`. Row types stay private to this module.

use crate::features::meetings::domain::{
    Meeting, MeetingId, MeetingSegment, MeetingStatus, MeetingTitle,
};
use crate::features::meetings::ports::{
    MeetingDetail, MeetingRepository, NewMeeting, RenameMeetingOutcome,
};
use crate::features::notes::adapters::sqlite::{delete_note, insert_note, rename_note};
use crate::features::notes::domain::{MarkdownContent, NoteId, NoteTitle};
use crate::ipc::error::AppError;
use crate::persistence::Database;
use rusqlite::{Connection, OptionalExtension, Row, params};
use std::sync::Arc;

pub struct SqliteMeetingRepository {
    database: Arc<Database>,
}

impl SqliteMeetingRepository {
    pub fn new(database: Arc<Database>) -> Self {
        Self { database }
    }
}

struct MeetingRow {
    id: String,
    title: String,
    status: String,
    started_at: Option<i64>,
    ended_at: Option<i64>,
    note_id: Option<String>,
    created_at: i64,
    updated_at: i64,
    version: i64,
}

impl MeetingRow {
    fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get(0)?,
            title: row.get(1)?,
            status: row.get(2)?,
            started_at: row.get(3)?,
            ended_at: row.get(4)?,
            note_id: row.get(5)?,
            created_at: row.get(6)?,
            updated_at: row.get(7)?,
            version: row.get(8)?,
        })
    }

    fn into_domain(self) -> Result<Meeting, AppError> {
        Ok(Meeting {
            id: MeetingId::from_stored(self.id),
            title: self.title,
            status: MeetingStatus::from_stored(&self.status)?,
            started_at: self.started_at,
            ended_at: self.ended_at,
            note_id: self.note_id.map(NoteId::from_stored),
            created_at: self.created_at,
            updated_at: self.updated_at,
            version: self.version,
        })
    }
}

const SELECT_MEETING_BY_ID: &str = "SELECT id, title, status, started_at, ended_at, note_id, \
     created_at, updated_at, version FROM meetings WHERE id = ?1";

const SELECT_MEETINGS: &str = "SELECT id, title, status, started_at, ended_at, note_id, \
     created_at, updated_at, version FROM meetings ORDER BY created_at DESC, id DESC";

fn load_meeting(conn: &Connection, id: &str) -> Result<Option<Meeting>, AppError> {
    conn.query_row(SELECT_MEETING_BY_ID, params![id], MeetingRow::from_row)
        .optional()?
        .map(MeetingRow::into_domain)
        .transpose()
}

fn load_segments(conn: &Connection, meeting_id: &str) -> Result<Vec<MeetingSegment>, AppError> {
    let mut statement = conn.prepare(
        "SELECT position, start_ms, end_ms, speaker, text FROM meeting_segments \
         WHERE meeting_id = ?1 ORDER BY position ASC",
    )?;
    let segments = statement
        .query_map(params![meeting_id], |row| {
            Ok(MeetingSegment {
                position: row.get(0)?,
                start_ms: row.get(1)?,
                end_ms: row.get(2)?,
                speaker: row.get(3)?,
                text: row.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(segments)
}

impl MeetingRepository for SqliteMeetingRepository {
    fn list(&self) -> Result<Vec<Meeting>, AppError> {
        self.database.with_connection(|conn| {
            let mut statement = conn.prepare(SELECT_MEETINGS)?;
            let rows = statement
                .query_map([], MeetingRow::from_row)?
                .collect::<Result<Vec<_>, _>>()?;
            rows.into_iter().map(MeetingRow::into_domain).collect()
        })
    }

    fn get(&self, id: &MeetingId) -> Result<Option<MeetingDetail>, AppError> {
        self.database.with_connection(|conn| {
            let Some(meeting) = load_meeting(conn, id.as_str())? else {
                return Ok(None);
            };
            let segments = load_segments(conn, id.as_str())?;
            Ok(Some(MeetingDetail { meeting, segments }))
        })
    }

    fn create(&self, meeting: NewMeeting) -> Result<Meeting, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let note_title = NoteTitle::parse(meeting.title.as_str())?;
            insert_note(
                &tx,
                &meeting.note_id,
                &note_title,
                &MarkdownContent::parse(String::new())?,
                None,
                None,
                meeting.now,
            )?;
            tx.execute(
                "INSERT INTO meetings (id, title, status, started_at, ended_at, note_id, \
                 created_at, updated_at, version) \
                 VALUES (?1, ?2, 'draft', NULL, NULL, ?3, ?4, ?4, 1)",
                params![
                    meeting.id.as_str(),
                    meeting.title.as_str(),
                    meeting.note_id.as_str(),
                    meeting.now
                ],
            )?;
            let created = load_meeting(&tx, meeting.id.as_str())?;
            tx.commit()?;
            created.ok_or_else(|| AppError::internal("The created meeting could not be read back."))
        })
    }

    fn rename(
        &self,
        id: &MeetingId,
        expected_version: i64,
        title: &MeetingTitle,
        now: i64,
    ) -> Result<RenameMeetingOutcome, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let current: Option<(i64, Option<String>)> = tx
                .query_row(
                    "SELECT version, note_id FROM meetings WHERE id = ?1",
                    params![id.as_str()],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()?;
            let Some((current_version, note_id)) = current else {
                return Ok(RenameMeetingOutcome::NotFound);
            };
            if current_version != expected_version {
                return Ok(RenameMeetingOutcome::VersionMismatch);
            }
            tx.execute(
                "UPDATE meetings SET title = ?2, version = version + 1, updated_at = ?3 \
                 WHERE id = ?1 AND version = ?4",
                params![id.as_str(), title.as_str(), now, expected_version],
            )?;
            // The meeting's note follows its title while it still exists.
            if let Some(note_id) = note_id {
                let note_title = NoteTitle::parse(title.as_str())?;
                rename_note(&tx, &NoteId::from_stored(note_id), &note_title, now)?;
            }
            let renamed = load_meeting(&tx, id.as_str())?;
            tx.commit()?;
            Ok(renamed.map_or(
                RenameMeetingOutcome::NotFound,
                RenameMeetingOutcome::Renamed,
            ))
        })
    }

    fn delete(&self, id: &MeetingId) -> Result<bool, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let current: Option<Option<String>> = tx
                .query_row(
                    "SELECT note_id FROM meetings WHERE id = ?1",
                    params![id.as_str()],
                    |row| row.get(0),
                )
                .optional()?;
            let Some(note_id) = current else {
                return Ok(false);
            };
            // Segments go with the meeting through ON DELETE CASCADE.
            tx.execute("DELETE FROM meetings WHERE id = ?1", params![id.as_str()])?;
            if let Some(note_id) = note_id {
                delete_note(&tx, &NoteId::from_stored(note_id))?;
            }
            tx.commit()?;
            Ok(true)
        })
    }
}
