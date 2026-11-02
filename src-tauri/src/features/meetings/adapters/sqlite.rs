//! SQLite adapter for `MeetingRepository`. Row types stay private to this module.

use crate::features::meetings::domain::{
    Meeting, MeetingEvent, MeetingId, MeetingSegment, MeetingStatus,
};
use crate::features::meetings::ports::{
    MeetingDetail, MeetingRepository, NewMeeting, StatusChange,
};
use crate::features::notes::adapters::sqlite::{NoteInsert, insert_note};
use crate::features::notes::domain::{MarkdownContent, NoteId, NoteKind};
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
    paused_at: Option<i64>,
    started_at: Option<i64>,
    ended_at: Option<i64>,
    note_id: Option<String>,
    recording_file: Option<String>,
    active_ms: i64,
    running_since: Option<i64>,
    is_muted: i64,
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
            paused_at: row.get(3)?,
            started_at: row.get(4)?,
            ended_at: row.get(5)?,
            note_id: row.get(6)?,
            recording_file: row.get(7)?,
            active_ms: row.get(8)?,
            running_since: row.get(9)?,
            is_muted: row.get(10)?,
            created_at: row.get(11)?,
            updated_at: row.get(12)?,
            version: row.get(13)?,
        })
    }

    fn into_domain(self) -> Result<Meeting, AppError> {
        Ok(Meeting {
            id: MeetingId::from_stored(self.id),
            title: self.title,
            status: MeetingStatus::from_stored(&self.status, self.paused_at.is_some())?,
            started_at: self.started_at,
            ended_at: self.ended_at,
            note_id: self.note_id.map(NoteId::from_stored),
            recording_file: self.recording_file,
            active_ms: self.active_ms,
            running_since: self.running_since,
            is_muted: self.is_muted != 0,
            created_at: self.created_at,
            updated_at: self.updated_at,
            version: self.version,
        })
    }
}

/// Meeting columns, in `MeetingRow::from_row` order. The title is the note's
/// title (the note is the meeting's only title); `meetings.title` is the
/// fallback for a row whose note is missing.
const SELECT_MEETING: &str = "SELECT m.id, COALESCE(n.title, m.title), m.status, m.paused_at, \
     m.started_at, m.ended_at, m.note_id, m.recording_file, m.active_ms, m.running_since, \
     m.is_muted, m.created_at, m.updated_at, m.version \
     FROM meetings m LEFT JOIN notes n ON n.id = m.note_id";

fn load_meeting_by_id(conn: &Connection, id: &str) -> Result<Option<Meeting>, AppError> {
    conn.query_row(
        &format!("{SELECT_MEETING} WHERE m.id = ?1"),
        params![id],
        MeetingRow::from_row,
    )
    .optional()?
    .map(MeetingRow::into_domain)
    .transpose()
}

fn load_meeting_by_note(conn: &Connection, note_id: &str) -> Result<Option<Meeting>, AppError> {
    conn.query_row(
        &format!("{SELECT_MEETING} WHERE m.note_id = ?1 LIMIT 1"),
        params![note_id],
        MeetingRow::from_row,
    )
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

fn with_segments(
    conn: &Connection,
    meeting: Option<Meeting>,
) -> Result<Option<MeetingDetail>, AppError> {
    match meeting {
        None => Ok(None),
        Some(meeting) => {
            let segments = load_segments(conn, meeting.id.as_str())?;
            Ok(Some(MeetingDetail { meeting, segments }))
        }
    }
}

/// The conditional UPDATE for one event. Each statement only matches the states
/// that allow the event (see `domain::next_status`); `?1` is the meeting id and
/// `?2` the time of the event.
fn transition_sql(event: MeetingEvent) -> &'static str {
    match event {
        MeetingEvent::Start => {
            "UPDATE meetings SET status = 'recording', started_at = ?2, ended_at = NULL, \
             recording_file = ?3, paused_at = NULL, active_ms = 0, running_since = ?2, \
             version = version + 1, updated_at = ?2 WHERE id = ?1 AND status = 'draft'"
        }
        MeetingEvent::Pause => {
            "UPDATE meetings SET paused_at = ?2, \
             active_ms = active_ms + MAX(0, ?2 - COALESCE(running_since, ?2)), running_since = NULL, \
             version = version + 1, updated_at = ?2 \
             WHERE id = ?1 AND status = 'recording' AND paused_at IS NULL"
        }
        MeetingEvent::Resume => {
            "UPDATE meetings SET paused_at = NULL, running_since = ?2, \
             version = version + 1, updated_at = ?2 \
             WHERE id = ?1 AND status = 'recording' AND paused_at IS NOT NULL"
        }
        MeetingEvent::ToggleMute => {
            "UPDATE meetings SET is_muted = 1 - is_muted, version = version + 1, updated_at = ?2 \
             WHERE id = ?1 AND status = 'recording'"
        }
        MeetingEvent::Stop => {
            "UPDATE meetings SET status = 'ended', ended_at = ?2, \
             active_ms = active_ms + CASE WHEN paused_at IS NULL \
                 THEN MAX(0, ?2 - COALESCE(running_since, ?2)) ELSE 0 END, \
             running_since = NULL, paused_at = NULL, version = version + 1, updated_at = ?2 \
             WHERE id = ?1 AND status = 'recording'"
        }
    }
}

impl MeetingRepository for SqliteMeetingRepository {
    fn get(&self, id: &MeetingId) -> Result<Option<MeetingDetail>, AppError> {
        self.database.with_connection(|conn| {
            let meeting = load_meeting_by_id(conn, id.as_str())?;
            with_segments(conn, meeting)
        })
    }

    fn get_for_note(&self, note_id: &NoteId) -> Result<Option<MeetingDetail>, AppError> {
        self.database.with_connection(|conn| {
            let meeting = load_meeting_by_note(conn, note_id.as_str())?;
            with_segments(conn, meeting)
        })
    }

    fn create(&self, meeting: NewMeeting) -> Result<Meeting, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            insert_note(
                &tx,
                &NoteInsert {
                    id: &meeting.note_id,
                    title: &meeting.title,
                    content: &MarkdownContent::parse(String::new())?,
                    kind: NoteKind::Meeting,
                    group_id: None,
                    parent_id: None,
                    now: meeting.now,
                },
            )?;
            tx.execute(
                "INSERT INTO meetings (id, title, status, started_at, ended_at, note_id, \
                 active_ms, running_since, paused_at, is_muted, created_at, updated_at, version) \
                 VALUES (?1, ?2, 'draft', NULL, NULL, ?3, 0, NULL, NULL, 0, ?4, ?4, 1)",
                params![
                    meeting.id.as_str(),
                    meeting.title.as_str(),
                    meeting.note_id.as_str(),
                    meeting.now
                ],
            )?;
            let created = load_meeting_by_id(&tx, meeting.id.as_str())?;
            tx.commit()?;
            created.ok_or_else(|| AppError::internal("The created meeting could not be read back."))
        })
    }

    fn transition(
        &self,
        id: &MeetingId,
        event: MeetingEvent,
        now: i64,
        recording_file: Option<&str>,
    ) -> Result<StatusChange, AppError> {
        if event == MeetingEvent::Start && recording_file.is_none() {
            return Err(AppError::internal("A recording needs a file name."));
        }
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let changed = match (event, recording_file) {
                (MeetingEvent::Start, Some(file)) => {
                    tx.execute(transition_sql(event), params![id.as_str(), now, file])?
                }
                _ => tx.execute(transition_sql(event), params![id.as_str(), now])?,
            };
            // Zero rows: the meeting is missing or its state does not allow the event.
            let outcome = match (changed, load_meeting_by_id(&tx, id.as_str())?) {
                (_, None) => StatusChange::NotFound,
                (0, Some(current)) => StatusChange::InvalidState(current.status),
                (_, Some(updated)) => StatusChange::Changed(updated),
            };
            tx.commit()?;
            Ok(outcome)
        })
    }

    fn end_interrupted_recordings(&self, now: i64) -> Result<usize, AppError> {
        self.database.with_connection(|conn| {
            // The time since the last resume is unknown after a crash, so only the
            // closed segments count (a lower bound for the elapsed time).
            let changed = conn.execute(
                "UPDATE meetings SET status = 'ended', ended_at = ?1, paused_at = NULL, \
                 running_since = NULL, version = version + 1, updated_at = ?1 \
                 WHERE status = 'recording'",
                params![now],
            )?;
            Ok(changed)
        })
    }
}
