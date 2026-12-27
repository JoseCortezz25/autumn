//! SQLite adapter for `MeetingRepository`. Row types stay private to this module.

use crate::features::meetings::domain::{
    AudioSource, Meeting, MeetingEvent, MeetingId, MeetingKind, MeetingNotes, MeetingSegment,
    MeetingStatus,
};
use crate::features::meetings::markers::{
    leading_meeting_marker_ids, meeting_marker, prepend_meeting_marker,
};
use crate::features::meetings::ports::{
    CreateMeetingOutcome, DeleteMeetingOutcome, MeetingDetail, MeetingRepository, NewMeeting,
    RecordingFiles, StatusChange, UpdateMeetingNotesOutcome,
};
use crate::features::notes::adapters::sqlite::{NoteInsert, insert_note, write_link_index};
use crate::features::notes::domain::{
    MAX_NOTE_CONTENT_BYTES, MarkdownContent, NoteId, NoteTitle, random_note_icon,
};
use crate::ipc::error::AppError;
use crate::persistence::Database;
use rusqlite::{Connection, OptionalExtension, Row, Transaction, params};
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
    kind: String,
    paused_at: Option<i64>,
    started_at: Option<i64>,
    ended_at: Option<i64>,
    note_id: String,
    recording_file: Option<String>,
    system_recording_file: Option<String>,
    active_ms: i64,
    running_since: Option<i64>,
    is_microphone_muted: i64,
    is_system_muted: i64,
    created_at: i64,
    updated_at: i64,
    version: i64,
    notes: String,
    notes_version: i64,
}

impl MeetingRow {
    fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get(0)?,
            title: row.get(1)?,
            status: row.get(2)?,
            kind: row.get(3)?,
            paused_at: row.get(4)?,
            started_at: row.get(5)?,
            ended_at: row.get(6)?,
            note_id: row.get(7)?,
            recording_file: row.get(8)?,
            system_recording_file: row.get(9)?,
            active_ms: row.get(10)?,
            running_since: row.get(11)?,
            is_microphone_muted: row.get(12)?,
            is_system_muted: row.get(13)?,
            created_at: row.get(14)?,
            updated_at: row.get(15)?,
            version: row.get(16)?,
            notes: row.get(17)?,
            notes_version: row.get(18)?,
        })
    }

    fn into_domain(self) -> Result<Meeting, AppError> {
        Ok(Meeting {
            id: MeetingId::from_stored(self.id),
            title: self.title,
            status: MeetingStatus::from_stored(&self.status, self.paused_at.is_some())?,
            kind: MeetingKind::from_stored(&self.kind)?,
            started_at: self.started_at,
            ended_at: self.ended_at,
            note_id: NoteId::from_stored(self.note_id),
            notes: self.notes,
            notes_version: self.notes_version,
            recording_file: self.recording_file,
            system_recording_file: self.system_recording_file,
            active_ms: self.active_ms,
            running_since: self.running_since,
            is_microphone_muted: self.is_microphone_muted != 0,
            is_system_muted: self.is_system_muted != 0,
            created_at: self.created_at,
            updated_at: self.updated_at,
            version: self.version,
        })
    }
}

/// Meeting columns, in `MeetingRow::from_row` order. Rows without a host note
/// (left by versions before v7, contract §14) are never read: every query
/// filters on `HOSTED`.
const SELECT_MEETING: &str = "SELECT m.id, m.title, m.status, m.kind, m.paused_at, \
     m.started_at, m.ended_at, m.note_id, m.recording_file, m.system_recording_file, \
     m.active_ms, m.running_since, m.is_microphone_muted, m.is_system_muted, \
     m.created_at, m.updated_at, m.version, m.notes, m.notes_version \
     FROM meetings m";

const HOSTED: &str = "m.note_id IS NOT NULL";

fn load_meeting_by_id(conn: &Connection, id: &str) -> Result<Option<Meeting>, AppError> {
    conn.query_row(
        &format!("{SELECT_MEETING} WHERE m.id = ?1 AND {HOSTED}"),
        params![id],
        MeetingRow::from_row,
    )
    .optional()?
    .map(MeetingRow::into_domain)
    .transpose()
}

fn load_meetings_by_note(conn: &Connection, note_id: &str) -> Result<Vec<Meeting>, AppError> {
    let mut statement = conn.prepare(&format!(
        "{SELECT_MEETING} WHERE m.note_id = ?1 ORDER BY m.created_at ASC, m.rowid ASC"
    ))?;
    let rows = statement
        .query_map(params![note_id], MeetingRow::from_row)?
        .collect::<Result<Vec<_>, _>>()?;
    rows.into_iter().map(MeetingRow::into_domain).collect()
}

fn note_exists(conn: &Connection, note_id: &str) -> Result<bool, AppError> {
    Ok(conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM notes WHERE id = ?1)",
        params![note_id],
        |row| row.get(0),
    )?)
}

/// The note and every note below it (`parent_id` chain): the notes a delete
/// of `?1` removes through `ON DELETE CASCADE`.
const NOTE_TREE: &str = "WITH RECURSIVE tree(id) AS ( \
       SELECT ?1 \
       UNION SELECT n.id FROM notes n JOIN tree t ON n.parent_id = t.id \
     )";

/// True when a meeting hosted by `note_id` or one of its descendants is
/// recording or paused. Deleting such a note would delete a live recording, so
/// every note delete checks this first, in its own transaction.
pub(crate) fn has_live_meeting_in_note_tree(
    conn: &Connection,
    note_id: &str,
) -> Result<bool, AppError> {
    Ok(conn.query_row(
        &format!(
            "{NOTE_TREE} SELECT EXISTS (SELECT 1 FROM meetings m JOIN tree t ON m.note_id = t.id \
             WHERE m.status = 'recording')"
        ),
        params![note_id],
        |row| row.get(0),
    )?)
}

/// Error for a note delete refused by `has_live_meeting_in_note_tree`.
pub(crate) fn live_meeting_in_note_error() -> AppError {
    AppError::validation("Stop the recording before deleting this note.")
}

fn load_segments(conn: &Connection, meeting_id: &str) -> Result<Vec<MeetingSegment>, AppError> {
    let mut statement = conn.prepare(
        "SELECT position, start_ms, end_ms, speaker, source, text FROM meeting_segments \
         WHERE meeting_id = ?1 ORDER BY position ASC",
    )?;
    let rows = statement
        .query_map(params![meeting_id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    rows.into_iter()
        .map(|(position, start_ms, end_ms, speaker, source, text)| {
            Ok(MeetingSegment {
                position,
                start_ms,
                end_ms,
                speaker,
                source: AudioSource::from_stored(&source)?,
                text,
            })
        })
        .collect()
}

fn insert_meeting(conn: &Connection, meeting: &NewMeeting) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO meetings (id, title, status, kind, started_at, ended_at, note_id, \
         active_ms, running_since, paused_at, is_microphone_muted, is_system_muted, \
         notes, notes_version, created_at, updated_at, version) \
         VALUES (?1, ?2, 'draft', ?3, NULL, NULL, ?4, 0, NULL, NULL, 0, 0, '', 1, ?5, ?5, 1)",
        params![
            meeting.id.as_str(),
            meeting.title.as_str(),
            meeting.kind.as_str(),
            meeting.note_id.as_str(),
            meeting.now
        ],
    )?;
    Ok(())
}

fn read_back(conn: &Connection, id: &MeetingId) -> Result<Meeting, AppError> {
    load_meeting_by_id(conn, id.as_str())?
        .ok_or_else(|| AppError::internal("The meeting could not be read back."))
}

/// Migration v15 step (contract §14): puts the marker of every hosted meeting
/// at the top of its host note, oldest meeting first, followed by a blank line
/// and the previous content unchanged. Each rewritten note gets
/// `version + 1`; `updated_at` is kept, so the migration does not reorder the
/// recency lists. A meeting whose marker is already among the note's leading
/// lines gets no second one, and a note left unchanged keeps its version. A
/// note whose content would exceed the content limit keeps its content: its
/// meetings stay hosted and listed, without a marker.
pub(crate) fn embed_meeting_blocks(tx: &Transaction<'_>) -> Result<(), AppError> {
    let hosted: Vec<(String, String)> = {
        let mut statement = tx.prepare(
            "SELECT m.note_id, m.id FROM meetings m JOIN notes n ON n.id = m.note_id \
             ORDER BY m.note_id, m.created_at DESC, m.rowid DESC",
        )?;
        statement
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect::<Result<Vec<_>, _>>()?
    };
    let mut index = 0;
    while index < hosted.len() {
        let note_id = hosted[index].0.clone();
        let content: String = tx.query_row(
            "SELECT content FROM notes WHERE id = ?1",
            params![note_id],
            |row| row.get(0),
        )?;
        // Newest first, each prepended: the oldest meeting ends up on top.
        let mut rewritten = content.clone();
        while index < hosted.len() && hosted[index].0 == note_id {
            let meeting_id = hosted[index].1.as_str();
            if !leading_meeting_marker_ids(&rewritten).contains(&meeting_id) {
                rewritten = prepend_meeting_marker(&rewritten, meeting_id);
            }
            index += 1;
        }
        if rewritten == content || rewritten.len() > MAX_NOTE_CONTENT_BYTES {
            continue;
        }
        tx.execute(
            "UPDATE notes SET content = ?2, version = version + 1 WHERE id = ?1",
            params![note_id, rewritten],
        )?;
        write_link_index(tx, &note_id, &rewritten)?;
    }
    Ok(())
}

/// The conditional UPDATE for one event. Each statement only matches the states
/// that allow the event (see `domain::next_status`); `?1` is the meeting id and
/// `?2` the time of the event. `Start` also binds the microphone file (`?3`),
/// the system-audio file (`?4`, NULL when system audio is not recorded) and the
/// meeting kind (`?5`).
fn transition_sql(event: MeetingEvent) -> &'static str {
    match event {
        MeetingEvent::Start => {
            "UPDATE meetings SET status = 'recording', started_at = ?2, ended_at = NULL, \
             recording_file = ?3, system_recording_file = ?4, kind = ?5, \
             is_microphone_muted = 0, is_system_muted = 0, \
             paused_at = NULL, active_ms = 0, running_since = ?2, \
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
        MeetingEvent::ToggleMute(AudioSource::Microphone) => {
            "UPDATE meetings SET is_microphone_muted = 1 - is_microphone_muted, \
             version = version + 1, updated_at = ?2 WHERE id = ?1 AND status = 'recording'"
        }
        MeetingEvent::ToggleMute(AudioSource::System) => {
            "UPDATE meetings SET is_system_muted = 1 - is_system_muted, \
             version = version + 1, updated_at = ?2 WHERE id = ?1 AND status = 'recording'"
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
            let Some(meeting) = load_meeting_by_id(conn, id.as_str())? else {
                return Ok(None);
            };
            let segments = load_segments(conn, meeting.id.as_str())?;
            Ok(Some(MeetingDetail { meeting, segments }))
        })
    }

    fn list_for_note(&self, note_id: &NoteId) -> Result<Option<Vec<Meeting>>, AppError> {
        self.database.with_connection(|conn| {
            if !note_exists(conn, note_id.as_str())? {
                return Ok(None);
            }
            load_meetings_by_note(conn, note_id.as_str()).map(Some)
        })
    }

    fn create(&self, meeting: NewMeeting) -> Result<CreateMeetingOutcome, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            if !note_exists(&tx, meeting.note_id.as_str())? {
                return Ok(CreateMeetingOutcome::NoteNotFound);
            }
            insert_meeting(&tx, &meeting)?;
            let created = read_back(&tx, &meeting.id)?;
            tx.commit()?;
            Ok(CreateMeetingOutcome::Created(created))
        })
    }

    fn create_with_host_note(&self, meeting: NewMeeting) -> Result<Meeting, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let (icon, icon_color) = random_note_icon();
            insert_note(
                &tx,
                &NoteInsert {
                    id: &meeting.note_id,
                    title: &meeting.title,
                    content: &MarkdownContent::parse(meeting_marker(meeting.id.as_str()))?,
                    group_id: None,
                    parent_id: None,
                    icon: Some(&icon),
                    icon_color: Some(icon_color),
                    now: meeting.now,
                },
            )?;
            insert_meeting(&tx, &meeting)?;
            let created = read_back(&tx, &meeting.id)?;
            tx.commit()?;
            Ok(created)
        })
    }

    fn rename(
        &self,
        id: &MeetingId,
        title: &NoteTitle,
        now: i64,
    ) -> Result<Option<Meeting>, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let changed = tx.execute(
                "UPDATE meetings SET title = ?2, version = version + 1, updated_at = ?3 \
                 WHERE id = ?1 AND note_id IS NOT NULL",
                params![id.as_str(), title.as_str(), now],
            )?;
            if changed == 0 {
                return Ok(None);
            }
            let renamed = read_back(&tx, id)?;
            tx.commit()?;
            Ok(Some(renamed))
        })
    }

    fn update_notes(
        &self,
        id: &MeetingId,
        notes: &MeetingNotes,
        expected_notes_version: i64,
        now: i64,
    ) -> Result<UpdateMeetingNotesOutcome, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let changed = tx.execute(
                "UPDATE meetings SET notes = ?2, notes_version = notes_version + 1, \
                 updated_at = ?4 WHERE id = ?1 AND note_id IS NOT NULL AND notes_version = ?3",
                params![id.as_str(), notes.as_str(), expected_notes_version, now],
            )?;
            if changed == 0 {
                let exists = load_meeting_by_id(&tx, id.as_str())?.is_some();
                return Ok(if exists {
                    UpdateMeetingNotesOutcome::Conflict
                } else {
                    UpdateMeetingNotesOutcome::NotFound
                });
            }
            let updated = read_back(&tx, id)?;
            tx.commit()?;
            Ok(UpdateMeetingNotesOutcome::Updated(updated))
        })
    }

    fn delete(&self, id: &MeetingId) -> Result<DeleteMeetingOutcome, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let Some(current) = load_meeting_by_id(&tx, id.as_str())? else {
                return Ok(DeleteMeetingOutcome::NotFound);
            };
            if matches!(
                current.status,
                MeetingStatus::Recording | MeetingStatus::Paused
            ) {
                return Ok(DeleteMeetingOutcome::Live);
            }
            // Segments and the transcription job go through their cascades.
            tx.execute(
                "DELETE FROM meetings WHERE id = ?1 AND status <> 'recording'",
                params![id.as_str()],
            )?;
            tx.commit()?;
            let recording_files = current
                .recording_file
                .into_iter()
                .chain(current.system_recording_file)
                .collect();
            Ok(DeleteMeetingOutcome::Deleted { recording_files })
        })
    }

    fn existing_ids(&self, ids: &[MeetingId]) -> Result<Vec<MeetingId>, AppError> {
        self.database.with_connection(|conn| {
            let mut statement =
                conn.prepare_cached("SELECT EXISTS (SELECT 1 FROM meetings WHERE id = ?1)")?;
            let mut existing = Vec::new();
            for id in ids {
                let exists: bool = statement.query_row(params![id.as_str()], |row| row.get(0))?;
                if exists {
                    existing.push(id.clone());
                }
            }
            Ok(existing)
        })
    }

    fn ids_in_note_tree(&self, note_id: &NoteId) -> Result<Vec<MeetingId>, AppError> {
        self.database.with_connection(|conn| {
            let mut statement = conn.prepare(&format!(
                "{NOTE_TREE} SELECT m.id FROM meetings m JOIN tree t ON m.note_id = t.id"
            ))?;
            let ids = statement
                .query_map(params![note_id.as_str()], |row| row.get::<_, String>(0))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(ids.into_iter().map(MeetingId::from_stored).collect())
        })
    }

    fn transition(
        &self,
        id: &MeetingId,
        event: MeetingEvent,
        now: i64,
        files: Option<&RecordingFiles>,
    ) -> Result<StatusChange, AppError> {
        if event == MeetingEvent::Start && files.is_none() {
            return Err(AppError::internal("A recording needs a file name."));
        }
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let changed = match (event, files) {
                (MeetingEvent::Start, Some(files)) => tx.execute(
                    transition_sql(event),
                    params![
                        id.as_str(),
                        now,
                        files.microphone,
                        files.system,
                        files.kind.as_str()
                    ],
                )?,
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
