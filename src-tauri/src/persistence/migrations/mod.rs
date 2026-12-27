//! Versioned schema migrations tracked with `PRAGMA user_version`.

use crate::features::meetings::adapters::sqlite::embed_meeting_blocks;
use crate::features::notes::adapters::sqlite::backfill_link_index;
use crate::ipc::error::AppError;
use rusqlite::{Connection, Transaction};

/// Rust step run after a migration's SQL, inside its transaction.
type AfterSql = fn(&Transaction<'_>) -> Result<(), AppError>;

/// One schema step: SQL, then optional Rust code in the SAME transaction
/// (for data the SQL cannot compute, e.g. Unicode-aware normalization).
struct Migration {
    sql: &'static str,
    after_sql: Option<AfterSql>,
}

/// Ordered migrations; index `i` upgrades the schema from version `i` to `i + 1`.
const MIGRATIONS: &[Migration] = &[
    Migration {
        sql: include_str!("v001_initial.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v002_note_links.sql"),
        after_sql: Some(backfill_link_index),
    },
    Migration {
        sql: include_str!("v003_databases.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v004_database_schema_version.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v005_meetings.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v006_meeting_recording.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v007_meeting_controls.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v008_transcription.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v009_note_positions.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v010_meeting_audio_sources.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v011_meeting_kind.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v012_note_pins.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v013_database_views.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v014_database_row_positions.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v015_meeting_blocks.sql"),
        after_sql: Some(embed_meeting_blocks),
    },
    Migration {
        sql: include_str!("v016_image_uri_scheme.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v017_database_fence.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v018_note_icons.sql"),
        after_sql: None,
    },
];

/// Schema version this build expects. The MCP process must refuse to run on mismatch.
pub const SCHEMA_VERSION: i64 = MIGRATIONS.len() as i64;

pub fn current_version(conn: &Connection) -> Result<i64, AppError> {
    Ok(conn.query_row("PRAGMA user_version", [], |row| row.get(0))?)
}

/// Applies every pending migration, each inside its own transaction.
pub fn apply_migrations(conn: &mut Connection) -> Result<(), AppError> {
    let current = current_version(conn)?;
    if current > SCHEMA_VERSION {
        return Err(AppError::storage(
            "The database was created by a newer version of autumn.",
        ));
    }
    for (index, migration) in MIGRATIONS.iter().enumerate().skip(current as usize) {
        let target = index as i64 + 1;
        let tx = conn.transaction()?;
        tx.execute_batch(migration.sql)?;
        if let Some(after_sql) = migration.after_sql {
            after_sql(&tx)?;
        }
        tx.pragma_update(None, "user_version", target)?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_bring_fresh_database_to_latest_version() {
        let mut conn = Connection::open_in_memory().expect("open");
        apply_migrations(&mut conn).expect("migrate");
        assert_eq!(current_version(&conn).expect("version"), SCHEMA_VERSION);
        // Idempotent on re-run.
        apply_migrations(&mut conn).expect("migrate again");
        assert_eq!(current_version(&conn).expect("version"), SCHEMA_VERSION);
    }

    fn apply_first(conn: &mut Connection, count: usize) {
        for (index, migration) in MIGRATIONS.iter().take(count).enumerate() {
            conn.execute_batch(migration.sql).expect("sql");
            conn.pragma_update(None, "user_version", index as i64 + 1)
                .expect("version");
        }
    }

    #[test]
    fn v1_database_is_migrated_and_backfilled() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 1);
        let notes = [
            (
                "11111111-1111-4111-8111-111111111111",
                " Alpha ",
                "see [[Beta]] and [[ghost|G]]",
                1,
            ),
            (
                "22222222-2222-4222-8222-222222222222",
                "BETA",
                "`[[Alpha]]` then [[alpha]]",
                2,
            ),
        ];
        for (id, title, content, at) in notes {
            conn.execute(
                "INSERT INTO notes (id, title, content, version, created_at, updated_at) \
                 VALUES (?1, ?2, ?3, 3, ?4, ?4)",
                rusqlite::params![id, title, content, at],
            )
            .expect("insert v1 note");
        }

        apply_migrations(&mut conn).expect("migrate");
        assert_eq!(current_version(&conn).expect("version"), SCHEMA_VERSION);

        let keys: Vec<String> = conn
            .prepare("SELECT title_key FROM notes ORDER BY created_at")
            .expect("prepare")
            .query_map([], |row| row.get(0))
            .expect("query")
            .collect::<Result<_, _>>()
            .expect("rows");
        assert_eq!(keys, vec!["alpha", "beta"]);

        let links: Vec<(String, i64, String, String, Option<String>)> = conn
            .prepare(
                "SELECT source_note_id, position, target_title, target_key, alias \
                 FROM note_links ORDER BY source_note_id, position",
            )
            .expect("prepare")
            .query_map([], |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            })
            .expect("query")
            .collect::<Result<_, _>>()
            .expect("rows");
        assert_eq!(
            links,
            vec![
                (notes[0].0.into(), 0, "Beta".into(), "beta".into(), None),
                (
                    notes[0].0.into(),
                    1,
                    "ghost".into(),
                    "ghost".into(),
                    Some("G".into())
                ),
                (notes[1].0.into(), 0, "alpha".into(), "alpha".into(), None),
            ]
        );
        // Backfill never touches content, version or timestamps.
        let (version, content): (i64, String) = conn
            .query_row(
                "SELECT version, content FROM notes WHERE id = ?1",
                [notes[1].0],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("note");
        assert_eq!((version, content.as_str()), (3, notes[1].2));
    }

    fn notes_columns(conn: &Connection) -> Vec<String> {
        conn.prepare("SELECT name FROM pragma_table_info('notes')")
            .expect("prepare")
            .query_map([], |row| row.get(0))
            .expect("query")
            .collect::<Result<_, _>>()
            .expect("rows")
    }

    #[test]
    fn fresh_database_has_the_databases_schema() {
        let mut conn = Connection::open_in_memory().expect("open");
        apply_migrations(&mut conn).expect("migrate");
        assert_eq!(SCHEMA_VERSION, 18);
        assert_eq!(current_version(&conn).expect("version"), 18);
        let columns = notes_columns(&conn);
        for expected in [
            "parent_id",
            "database_id",
            "properties",
            "position",
            "pinned_at",
            "row_position",
            "icon",
            "icon_color",
        ] {
            assert!(
                columns.iter().any(|column| column == expected),
                "{expected}"
            );
        }
        let tables: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'databases'",
                [],
                |row| row.get(0),
            )
            .expect("count");
        assert_eq!(tables, 1);
    }

    #[test]
    fn fresh_database_has_the_meetings_schema() {
        let mut conn = Connection::open_in_memory().expect("open");
        apply_migrations(&mut conn).expect("migrate");
        assert_eq!(current_version(&conn).expect("version"), SCHEMA_VERSION);
        let meeting_columns: Vec<String> = conn
            .prepare("SELECT name FROM pragma_table_info('meetings')")
            .expect("prepare")
            .query_map([], |row| row.get(0))
            .expect("query")
            .collect::<Result<_, _>>()
            .expect("rows");
        assert!(
            meeting_columns
                .iter()
                .any(|column| column == "recording_file")
        );
        for table in ["meetings", "meeting_segments"] {
            let count: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                    [table],
                    |row| row.get(0),
                )
                .expect("count");
            assert_eq!(count, 1, "{table}");
        }
    }

    #[test]
    fn v2_database_is_migrated_and_existing_notes_get_defaults() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 2);
        conn.execute(
            "INSERT INTO notes (id, title, title_key, content, version, created_at, updated_at) \
             VALUES ('33333333-3333-4333-8333-333333333333', 'Old', 'old', '', 1, 1, 1)",
            [],
        )
        .expect("insert v2 note");

        apply_migrations(&mut conn).expect("migrate");
        assert_eq!(current_version(&conn).expect("version"), SCHEMA_VERSION);

        let (parent, database, properties, version): (Option<String>, Option<String>, String, i64) =
            conn.query_row(
                "SELECT parent_id, database_id, properties, version FROM notes WHERE id = ?1",
                ["33333333-3333-4333-8333-333333333333"],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .expect("note");
        assert_eq!(
            (parent, database, properties.as_str(), version),
            (None, None, "{}", 1)
        );
    }

    #[test]
    fn v3_databases_start_at_schema_version_one() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 3);
        conn.execute(
            "INSERT INTO notes (id, title, title_key, content, version, created_at, updated_at) \
             VALUES ('44444444-4444-4444-8444-444444444444', 'Host', 'host', '', 1, 1, 1)",
            [],
        )
        .expect("host");
        conn.execute(
            "INSERT INTO databases (id, host_note_id, name, schema, created_at, updated_at) \
             VALUES ('55555555-5555-4555-8555-555555555555', '44444444-4444-4444-8444-444444444444', 'Db', '[]', 1, 1)",
            [],
        )
        .expect("database");

        apply_migrations(&mut conn).expect("migrate");
        let version: i64 = conn
            .query_row(
                "SELECT schema_version FROM databases WHERE id = '55555555-5555-4555-8555-555555555555'",
                [],
                |row| row.get(0),
            )
            .expect("schema_version");
        assert_eq!(version, 1);
    }

    #[test]
    fn v6_meeting_gets_kind_and_running_segment_on_upgrade() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 6);
        let note_id = "66666666-6666-4666-8666-666666666666";
        conn.execute(
            "INSERT INTO notes (id, title, title_key, content, version, created_at, updated_at) \
             VALUES (?1, 'Standup', 'standup', '', 1, 10, 10)",
            [note_id],
        )
        .expect("note");
        conn.execute(
            "INSERT INTO meetings (id, title, status, started_at, note_id, created_at, updated_at, version, recording_file) \
             VALUES ('77777777-7777-4777-8777-777777777777', 'Standup', 'recording', 20, ?1, 10, 20, 2, 'x.wav')",
            [note_id],
        )
        .expect("meeting");

        apply_migrations(&mut conn).expect("migrate");

        // v7 made it a meeting note; v15 makes it a plain note holding the block.
        let content: String = conn
            .query_row(
                "SELECT content FROM notes WHERE id = ?1",
                [note_id],
                |row| row.get(0),
            )
            .expect("content");
        assert_eq!(
            content,
            "<!-- meeting: 77777777-7777-4777-8777-777777777777 -->"
        );
        let (running_since, active_ms): (Option<i64>, i64) = conn
            .query_row(
                "SELECT running_since, active_ms FROM meetings WHERE id = '77777777-7777-4777-8777-777777777777'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("meeting row");
        assert_eq!((running_since, active_ms), (Some(20), 0));
    }

    #[test]
    fn v8_notes_get_positions_in_their_recency_order_per_group() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 8);
        conn.execute(
            "INSERT INTO groups (id, name, position, created_at, updated_at) \
             VALUES ('g', 'G', 0, 1, 1)",
            [],
        )
        .expect("group");
        // (id, group, updated_at): ties break by id ascending.
        let notes = [
            ("a", Some("g"), 10),
            ("b", Some("g"), 30),
            ("c", Some("g"), 30),
            ("d", None, 5),
            ("e", None, 50),
        ];
        for (id, group, at) in notes {
            conn.execute(
                "INSERT INTO notes (id, title, title_key, content, group_id, version, created_at, updated_at) \
                 VALUES (?1, ?1, ?1, '', ?2, 1, ?3, ?3)",
                rusqlite::params![id, group, at],
            )
            .expect("note");
        }

        apply_migrations(&mut conn).expect("migrate");

        let order = |sql: &str| -> Vec<(String, i64)> {
            conn.prepare(sql)
                .expect("prepare")
                .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
                .expect("query")
                .collect::<Result<_, _>>()
                .expect("rows")
        };
        assert_eq!(
            order("SELECT id, position FROM notes WHERE group_id = 'g' ORDER BY position"),
            vec![("b".into(), 0), ("c".into(), 1), ("a".into(), 2)]
        );
        assert_eq!(
            order("SELECT id, position FROM notes WHERE group_id IS NULL ORDER BY position"),
            vec![("e".into(), 0), ("d".into(), 1)]
        );
        // Backfill never touches timestamps or versions.
        let updated: i64 = conn
            .query_row("SELECT updated_at FROM notes WHERE id = 'a'", [], |row| {
                row.get(0)
            })
            .expect("updated_at");
        assert_eq!(updated, 10);
    }

    #[test]
    fn v9_meetings_keep_their_mute_and_segments_become_microphone() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 9);
        let meeting_id = "88888888-8888-4888-8888-888888888888";
        conn.execute(
            "INSERT INTO meetings (id, title, status, started_at, ended_at, created_at, updated_at, \
             version, recording_file, is_muted) \
             VALUES (?1, 'Legacy', 'ended', 1, 2, 1, 2, 3, 'legacy.wav', 1)",
            [meeting_id],
        )
        .expect("meeting");
        conn.execute(
            "INSERT INTO meeting_segments (meeting_id, position, start_ms, end_ms, speaker, text) \
             VALUES (?1, 0, 0, 900, NULL, 'hello')",
            [meeting_id],
        )
        .expect("segment");

        apply_migrations(&mut conn).expect("migrate");

        let (file, system_file, mic_muted, system_muted, version): (
            String,
            Option<String>,
            i64,
            i64,
            i64,
        ) = conn
            .query_row(
                "SELECT recording_file, system_recording_file, is_microphone_muted, \
                 is_system_muted, version FROM meetings WHERE id = ?1",
                [meeting_id],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                },
            )
            .expect("meeting row");
        assert_eq!(
            (file.as_str(), system_file, mic_muted, system_muted, version),
            ("legacy.wav", None, 1, 0, 3)
        );
        let source: String = conn
            .query_row(
                "SELECT source FROM meeting_segments WHERE meeting_id = ?1",
                [meeting_id],
                |row| row.get(0),
            )
            .expect("source");
        assert_eq!(source, "microphone");
        // Only the two known sources are accepted, and mute flags stay 0 or 1.
        assert!(
            conn.execute(
                "INSERT INTO meeting_segments (meeting_id, position, start_ms, end_ms, text, source) \
                 VALUES (?1, 1, 0, 1, 'x', 'speaker')",
                [meeting_id],
            )
            .is_err()
        );
        assert!(
            conn.execute(
                "UPDATE meetings SET is_microphone_muted = 2 WHERE id = ?1",
                [meeting_id],
            )
            .is_err()
        );
    }

    #[test]
    fn v10_meetings_become_virtual_and_only_known_kinds_are_accepted() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 10);
        let meeting_id = "99999999-9999-4999-8999-999999999999";
        conn.execute(
            "INSERT INTO meetings (id, title, status, started_at, ended_at, created_at, updated_at, \
             version, recording_file, system_recording_file, is_microphone_muted, is_system_muted) \
             VALUES (?1, 'Call', 'ended', 1, 2, 1, 2, 4, 'call.wav', 'call-system.wav', 0, 1)",
            [meeting_id],
        )
        .expect("meeting");

        apply_migrations(&mut conn).expect("migrate");
        assert_eq!(current_version(&conn).expect("version"), SCHEMA_VERSION);

        let (kind, system_file, system_muted, version): (String, Option<String>, i64, i64) = conn
            .query_row(
                "SELECT kind, system_recording_file, is_system_muted, version \
                 FROM meetings WHERE id = ?1",
                [meeting_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .expect("meeting row");
        assert_eq!(
            (kind.as_str(), system_file.as_deref(), system_muted, version),
            ("virtual", Some("call-system.wav"), 1, 4)
        );
        conn.execute(
            "UPDATE meetings SET kind = 'in_person' WHERE id = ?1",
            [meeting_id],
        )
        .expect("in person is a valid kind");
        assert!(
            conn.execute(
                "UPDATE meetings SET kind = 'hybrid' WHERE id = ?1",
                [meeting_id],
            )
            .is_err()
        );
    }

    #[test]
    fn v11_notes_start_unpinned_and_keep_their_version_and_timestamps() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 11);
        let note_id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
        conn.execute(
            "INSERT INTO notes (id, title, title_key, content, version, created_at, updated_at) \
             VALUES (?1, 'Old', 'old', 'body', 7, 10, 20)",
            [note_id],
        )
        .expect("v11 note");

        apply_migrations(&mut conn).expect("migrate");
        assert_eq!(current_version(&conn).expect("version"), SCHEMA_VERSION);

        let (pinned_at, version, updated_at): (Option<i64>, i64, i64) = conn
            .query_row(
                "SELECT pinned_at, version, updated_at FROM notes WHERE id = ?1",
                [note_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("note");
        assert_eq!((pinned_at, version, updated_at), (None, 7, 20));
        conn.execute("UPDATE notes SET pinned_at = 30 WHERE id = ?1", [note_id])
            .expect("a pin time is accepted");
        assert!(
            conn.execute("UPDATE notes SET pinned_at = -1 WHERE id = ?1", [note_id],)
                .is_err()
        );
    }

    #[test]
    fn v12_databases_get_the_default_view_and_keep_their_schema() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 12);
        conn.execute(
            "INSERT INTO notes (id, title, title_key, content, version, created_at, updated_at) \
             VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Host', 'host', '', 1, 1, 1)",
            [],
        )
        .expect("host");
        let schema = r#"[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","name":"A","type":"text"}]"#;
        conn.execute(
            "INSERT INTO databases (id, host_note_id, name, schema, schema_version, created_at, updated_at) \
             VALUES ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Db', ?1, 4, 1, 9)",
            [schema],
        )
        .expect("database");

        apply_migrations(&mut conn).expect("migrate");
        assert_eq!(current_version(&conn).expect("version"), SCHEMA_VERSION);

        let row: (String, i64, String, i64, i64) = conn
            .query_row(
                "SELECT view, view_version, schema, schema_version, updated_at FROM databases \
                 WHERE id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                },
            )
            .expect("database row");
        assert_eq!(
            row,
            ("{}".to_owned(), 1, schema.to_owned(), 4, 9),
            "only the view columns are added"
        );
    }

    #[test]
    fn v13_database_rows_get_positions_in_their_creation_order() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 13);
        let host = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
        conn.execute(
            "INSERT INTO notes (id, title, title_key, content, version, created_at, updated_at) \
             VALUES (?1, 'Host', 'host', '', 1, 1, 1)",
            [host],
        )
        .expect("host");
        let first_db = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
        let second_db = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
        for database in [first_db, second_db] {
            conn.execute(
                "INSERT INTO databases (id, host_note_id, name, created_at, updated_at) \
                 VALUES (?1, ?2, 'Db', 1, 1)",
                [database, host],
            )
            .expect("database");
        }
        // (id, database, created_at, updated_at, version): ids and edit times
        // are deliberately out of creation order.
        let rows = [
            (
                "33333333-3333-4333-8333-333333333333",
                Some(first_db),
                30,
                31,
                2,
            ),
            (
                "11111111-1111-4111-8111-111111111111",
                Some(first_db),
                10,
                99,
                5,
            ),
            (
                "44444444-4444-4444-8444-444444444444",
                Some(first_db),
                30,
                30,
                1,
            ),
            (
                "22222222-2222-4222-8222-222222222222",
                Some(second_db),
                50,
                50,
                1,
            ),
            ("55555555-5555-4555-8555-555555555555", None, 5, 5, 1),
        ];
        for (id, database, created_at, updated_at, version) in rows {
            conn.execute(
                "INSERT INTO notes (id, title, title_key, content, parent_id, database_id, \
                 version, created_at, updated_at) VALUES (?1, 'Row', 'row', '', ?2, ?3, ?4, ?5, ?6)",
                rusqlite::params![id, host, database, version, created_at, updated_at],
            )
            .expect("row");
        }

        apply_migrations(&mut conn).expect("migrate");
        assert_eq!(current_version(&conn).expect("version"), SCHEMA_VERSION);

        let ordered = |database: &str| -> Vec<(String, i64)> {
            conn.prepare(
                "SELECT id, row_position FROM notes WHERE database_id = ?1 \
                 ORDER BY row_position ASC",
            )
            .expect("prepare")
            .query_map([database], |row| Ok((row.get(0)?, row.get(1)?)))
            .expect("query")
            .collect::<Result<_, _>>()
            .expect("rows")
        };
        assert_eq!(
            ordered(first_db),
            vec![
                ("11111111-1111-4111-8111-111111111111".to_owned(), 0),
                ("33333333-3333-4333-8333-333333333333".to_owned(), 1),
                ("44444444-4444-4444-8444-444444444444".to_owned(), 2),
            ],
            "creation order, ties by id"
        );
        assert_eq!(
            ordered(second_db),
            vec![("22222222-2222-4222-8222-222222222222".to_owned(), 0)]
        );
        let kept: (i64, i64, i64) = conn
            .query_row(
                "SELECT row_position, version, updated_at FROM notes \
                 WHERE id = '11111111-1111-4111-8111-111111111111'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("row");
        assert_eq!(kept, (0, 5, 99), "version and updated_at are kept");
        let page: i64 = conn
            .query_row(
                "SELECT row_position FROM notes \
                 WHERE id = '55555555-5555-4555-8555-555555555555'",
                [],
                |row| row.get(0),
            )
            .expect("page");
        assert_eq!(page, 0);
    }

    fn table_columns(conn: &Connection, table: &str) -> Vec<String> {
        conn.prepare("SELECT name FROM pragma_table_info(?1)")
            .expect("prepare")
            .query_map([table], |row| row.get(0))
            .expect("query")
            .collect::<Result<_, _>>()
            .expect("rows")
    }

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |row| row.get(0)).expect("count")
    }

    #[test]
    fn fresh_database_has_plain_notes_and_hosted_meetings() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_migrations(&mut conn).expect("migrate");
        assert!(!notes_columns(&conn).iter().any(|column| column == "kind"));
        let meeting_columns = table_columns(&conn, "meetings");
        for expected in ["notes", "notes_version", "title", "note_id"] {
            assert!(
                meeting_columns.iter().any(|column| column == expected),
                "{expected}"
            );
        }
        // A meeting without a host note is refused.
        assert!(
            conn.execute(
                "INSERT INTO meetings (id, title, created_at, updated_at) VALUES ('m', 'M', 1, 1)",
                [],
            )
            .is_err()
        );
        conn.execute(
            "INSERT INTO notes (id, title, title_key, content, version, created_at, updated_at) \
             VALUES ('n', 'N', 'n', '', 1, 1, 1)",
            [],
        )
        .expect("note");
        conn.execute(
            "INSERT INTO meetings (id, title, note_id, created_at, updated_at) \
             VALUES ('m', 'M', 'n', 1, 1)",
            [],
        )
        .expect("hosted meeting");
        let (notes, notes_version): (String, i64) = conn
            .query_row(
                "SELECT notes, notes_version FROM meetings WHERE id = 'm'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("defaults");
        assert_eq!((notes.as_str(), notes_version), ("", 1));
        assert!(
            conn.execute("UPDATE meetings SET note_id = NULL WHERE id = 'm'", [])
                .is_err()
        );
        assert!(
            conn.execute(
                "UPDATE meetings SET notes = ?1 WHERE id = 'm'",
                ["a".repeat(262_145)],
            )
            .is_err(),
            "the notes limit is enforced"
        );
        conn.execute("DELETE FROM notes WHERE id = 'n'", [])
            .expect("delete host");
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM meetings"), 0);
    }

    const PAGE: &str = "10000000-0000-4000-8000-000000000001";
    const MEETING_NOTE: &str = "10000000-0000-4000-8000-000000000002";
    const EMPTY_MEETING_NOTE: &str = "10000000-0000-4000-8000-000000000003";
    const LIVE_MEETING_NOTE: &str = "10000000-0000-4000-8000-000000000004";
    const FULL_MEETING_NOTE: &str = "10000000-0000-4000-8000-000000000005";
    const CRLF_MEETING_NOTE: &str = "10000000-0000-4000-8000-000000000006";
    const MEETING: &str = "20000000-0000-4000-8000-000000000002";
    const EMPTY_MEETING: &str = "20000000-0000-4000-8000-000000000003";
    const LIVE_MEETING: &str = "20000000-0000-4000-8000-000000000004";
    const FULL_MEETING: &str = "20000000-0000-4000-8000-000000000005";
    const CRLF_MEETING: &str = "20000000-0000-4000-8000-000000000006";
    const ORPHAN_MEETING: &str = "20000000-0000-4000-8000-000000000007";

    /// A v14 database with a page, meeting notes (with and without content,
    /// CRLF, recording, near the content limit) and a meeting without a note.
    fn v14_database_with_meetings() -> Connection {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 14);
        let near_limit = format!("{}[[Page]]", "x".repeat(1_048_576 - 20));
        let notes: [(&str, &str, &str, &str, i64); 6] = [
            (PAGE, "page", "Page", "see [[Weekly]]", 3),
            (
                MEETING_NOTE,
                "meeting",
                "Weekly",
                "# Agenda\n\n[[Page]] first",
                4,
            ),
            (EMPTY_MEETING_NOTE, "meeting", "Empty", "", 1),
            (LIVE_MEETING_NOTE, "meeting", "Live", "Live notes", 2),
            (FULL_MEETING_NOTE, "meeting", "Full", &near_limit, 5),
            (CRLF_MEETING_NOTE, "meeting", "Crlf", "a\r\nb", 1),
        ];
        for (id, kind, title, content, version) in notes {
            conn.execute(
                "INSERT INTO notes (id, title, title_key, content, kind, version, created_at, updated_at) \
                 VALUES (?1, ?2, lower(?2), ?3, ?4, ?5, 10, 20)",
                rusqlite::params![id, title, content, kind, version],
            )
            .expect("note");
        }
        let tx = conn.transaction().expect("tx");
        backfill_link_index(&tx).expect("links");
        tx.commit().expect("commit");
        let meetings: [(&str, Option<&str>, &str, &str); 6] = [
            (MEETING, Some(MEETING_NOTE), "Old title", "ended"),
            (EMPTY_MEETING, Some(EMPTY_MEETING_NOTE), "Empty", "draft"),
            (LIVE_MEETING, Some(LIVE_MEETING_NOTE), "Live", "recording"),
            (FULL_MEETING, Some(FULL_MEETING_NOTE), "Full", "ended"),
            (CRLF_MEETING, Some(CRLF_MEETING_NOTE), "Crlf", "ended"),
            (ORPHAN_MEETING, None, "Orphan", "ended"),
        ];
        for (id, note_id, title, status) in meetings {
            conn.execute(
                "INSERT INTO meetings (id, title, status, note_id, created_at, updated_at, \
                 version, recording_file, running_since) VALUES (?1, ?2, ?3, ?4, 1, 1, 2, ?5, \
                 CASE WHEN ?3 = 'recording' THEN 1 END)",
                rusqlite::params![id, title, status, note_id, format!("{id}.wav")],
            )
            .expect("meeting");
            conn.execute(
                "INSERT INTO meeting_segments (meeting_id, position, start_ms, end_ms, text) \
                 VALUES (?1, 0, 0, 10, 'hello')",
                [id],
            )
            .expect("segment");
            conn.execute(
                "INSERT INTO transcription_jobs (meeting_id, state, requested_at, updated_at) \
                 VALUES (?1, 'done', 1, 1)",
                [id],
            )
            .expect("job");
        }
        conn
    }

    fn note_state(conn: &Connection, id: &str) -> (String, i64, i64) {
        conn.query_row(
            "SELECT content, version, updated_at FROM notes WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .expect("note")
    }

    #[test]
    fn v14_meeting_notes_become_plain_notes_holding_their_meeting_block() {
        let mut conn = v14_database_with_meetings();
        apply_migrations(&mut conn).expect("migrate");
        assert_eq!(current_version(&conn).expect("version"), SCHEMA_VERSION);
        assert!(!notes_columns(&conn).iter().any(|column| column == "kind"));

        // A page is untouched.
        assert_eq!(
            note_state(&conn, PAGE),
            ("see [[Weekly]]".to_owned(), 3, 20)
        );
        // The marker comes first, then a blank line and the content unchanged;
        // the version moves, `updated_at` does not.
        assert_eq!(
            note_state(&conn, MEETING_NOTE),
            (
                format!("<!-- meeting: {MEETING} -->\n\n# Agenda\n\n[[Page]] first"),
                5,
                20
            )
        );
        assert_eq!(
            note_state(&conn, EMPTY_MEETING_NOTE),
            (format!("<!-- meeting: {EMPTY_MEETING} -->"), 2, 20)
        );
        assert_eq!(
            note_state(&conn, LIVE_MEETING_NOTE),
            (
                format!("<!-- meeting: {LIVE_MEETING} -->\n\nLive notes"),
                3,
                20
            )
        );
        assert_eq!(
            note_state(&conn, CRLF_MEETING_NOTE).0,
            format!("<!-- meeting: {CRLF_MEETING} -->\r\n\r\na\r\nb")
        );
        // The link index still holds the moved link.
        assert_eq!(
            count(
                &conn,
                &format!(
                    "SELECT COUNT(*) FROM note_links WHERE source_note_id = '{MEETING_NOTE}' \
                     AND target_key = 'page'"
                )
            ),
            1
        );

        // The meeting takes its note's title; the recording state is kept (the
        // app ends interrupted recordings at startup).
        let (title, status, notes, notes_version): (String, String, String, i64) = conn
            .query_row(
                "SELECT title, status, notes, notes_version FROM meetings WHERE id = ?1",
                [MEETING],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .expect("meeting");
        assert_eq!(
            (
                title.as_str(),
                status.as_str(),
                notes.as_str(),
                notes_version
            ),
            ("Weekly", "ended", "", 1)
        );
        let live_status: String = conn
            .query_row(
                "SELECT status FROM meetings WHERE id = ?1",
                [LIVE_MEETING],
                |row| row.get(0),
            )
            .expect("live");
        assert_eq!(live_status, "recording");
    }

    #[test]
    fn v14_note_too_full_for_a_marker_keeps_its_content_and_its_meeting() {
        let mut conn = v14_database_with_meetings();
        let before = note_state(&conn, FULL_MEETING_NOTE);
        apply_migrations(&mut conn).expect("migrate");
        assert_eq!(note_state(&conn, FULL_MEETING_NOTE), before);
        let host: String = conn
            .query_row(
                "SELECT note_id FROM meetings WHERE id = ?1",
                [FULL_MEETING],
                |row| row.get(0),
            )
            .expect("still hosted");
        assert_eq!(host, FULL_MEETING_NOTE);
    }

    #[test]
    fn v14_meeting_without_a_note_is_kept_with_its_transcript() {
        let mut conn = v14_database_with_meetings();
        apply_migrations(&mut conn).expect("migrate");
        let (note_id, title): (Option<String>, String) = conn
            .query_row(
                "SELECT note_id, title FROM meetings WHERE id = ?1",
                [ORPHAN_MEETING],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("orphan");
        assert_eq!((note_id, title.as_str()), (None, "Orphan"));
        assert_eq!(
            count(
                &conn,
                &format!(
                    "SELECT COUNT(*) FROM meeting_segments WHERE meeting_id = '{ORPHAN_MEETING}'"
                )
            ),
            1
        );
        // Ending interrupted recordings still works on every row.
        conn.execute(
            "UPDATE meetings SET status = 'ended' WHERE status = 'recording'",
            [],
        )
        .expect("end");
    }

    #[test]
    fn v15_deleting_a_former_meeting_note_deletes_its_meeting_segments_and_job() {
        let mut conn = v14_database_with_meetings();
        apply_migrations(&mut conn).expect("migrate");
        conn.execute("DELETE FROM notes WHERE id = ?1", [MEETING_NOTE])
            .expect("delete");
        for table in ["meetings", "meeting_segments", "transcription_jobs"] {
            let column = if table == "meetings" {
                "id"
            } else {
                "meeting_id"
            };
            assert_eq!(
                count(
                    &conn,
                    &format!("SELECT COUNT(*) FROM {table} WHERE {column} = '{MEETING}'")
                ),
                0,
                "{table}"
            );
        }
        // The other meetings are untouched.
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM meetings"), 5);
        conn.execute("DELETE FROM notes WHERE id = ?1", [PAGE])
            .expect("a page without meetings deletes as before");
    }

    #[test]
    fn v14_note_that_already_starts_with_its_marker_is_not_given_a_second_one() {
        let mut conn = v14_database_with_meetings();
        let own = format!("<!-- meeting: {MEETING} -->\n\n# Agenda");
        let other = format!("<!-- meeting: {CRLF_MEETING} -->");
        for (id, content) in [(MEETING_NOTE, &own), (EMPTY_MEETING_NOTE, &other)] {
            conn.execute(
                "UPDATE notes SET content = ?2 WHERE id = ?1",
                rusqlite::params![id, content],
            )
            .expect("content");
        }
        apply_migrations(&mut conn).expect("migrate");

        // Its own marker on top already: content and version stay as they were.
        assert_eq!(note_state(&conn, MEETING_NOTE), (own, 4, 20));
        // Another meeting's marker is not its own: the marker goes above it.
        assert_eq!(
            note_state(&conn, EMPTY_MEETING_NOTE),
            (
                format!("<!-- meeting: {EMPTY_MEETING} -->\n\n{other}"),
                2,
                20
            )
        );
    }

    #[test]
    fn v15_deleting_a_database_row_deletes_the_meetings_hosted_below_it() {
        let mut conn = v14_database_with_meetings();
        const DATABASE: &str = "30000000-0000-4000-8000-000000000001";
        const ROW: &str = "10000000-0000-4000-8000-000000000008";
        conn.execute(
            "INSERT INTO databases (id, host_note_id, name, created_at, updated_at) \
             VALUES (?1, ?2, 'Tasks', 1, 1)",
            [DATABASE, PAGE],
        )
        .expect("database");
        conn.execute(
            "INSERT INTO notes (id, title, title_key, content, kind, version, created_at, \
             updated_at, parent_id, database_id) VALUES (?1, 'Row', 'row', '', 'page', 1, 1, 1, \
             ?2, ?3)",
            [ROW, PAGE, DATABASE],
        )
        .expect("row");
        // One meeting note is a row of its own, another is a page below the row.
        conn.execute(
            "UPDATE notes SET parent_id = ?2, database_id = ?3 WHERE id = ?1",
            [CRLF_MEETING_NOTE, PAGE, DATABASE],
        )
        .expect("meeting row");
        conn.execute(
            "UPDATE notes SET parent_id = ?2 WHERE id = ?1",
            [MEETING_NOTE, ROW],
        )
        .expect("page below the row");
        apply_migrations(&mut conn).expect("migrate");

        for row in [ROW, CRLF_MEETING_NOTE] {
            conn.execute("DELETE FROM notes WHERE id = ?1", [row])
                .expect("delete row");
        }
        for meeting in [MEETING, CRLF_MEETING] {
            for (table, column) in [
                ("meetings", "id"),
                ("meeting_segments", "meeting_id"),
                ("transcription_jobs", "meeting_id"),
            ] {
                assert_eq!(
                    count(
                        &conn,
                        &format!("SELECT COUNT(*) FROM {table} WHERE {column} = '{meeting}'")
                    ),
                    0,
                    "{table} of {meeting}"
                );
            }
        }
        assert_eq!(
            count(
                &conn,
                &format!("SELECT COUNT(*) FROM notes WHERE id = '{MEETING_NOTE}'")
            ),
            0,
            "the page below the row went with it"
        );
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM meetings"), 4);
    }

    #[test]
    fn old_image_scheme_in_notes_is_rewritten_once() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 15);
        let image = "11111111-2222-4333-8444-555555555555";
        let legacy = format!("# T\n\n![](notacion-image://{image})");
        conn.execute(
            "INSERT INTO notes (id, title, title_key, content, version, created_at, updated_at) \
             VALUES ('old', 'Old', 'old', ?1, 7, 10, 20)",
            [legacy],
        )
        .expect("note with the old scheme");
        conn.execute(
            "INSERT INTO notes (id, title, title_key, content, version, created_at, updated_at) \
             VALUES ('plain', 'Plain', 'plain', 'no images', 3, 10, 20)",
            [],
        )
        .expect("note without images");

        apply_migrations(&mut conn).expect("migrate");

        let rewritten: (String, i64, i64) = conn
            .query_row(
                "SELECT content, version, updated_at FROM notes WHERE id = 'old'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("rewritten note");
        assert_eq!(
            rewritten,
            (format!("# T\n\n![](autumn-image://{image})"), 8, 20),
            "content is rewritten, version is bumped, updated_at is kept"
        );
        let untouched: (String, i64, i64) = conn
            .query_row(
                "SELECT content, version, updated_at FROM notes WHERE id = 'plain'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("plain note");
        assert_eq!(untouched, ("no images".to_owned(), 3, 20));
    }

    #[test]
    fn old_database_fence_in_notes_is_rewritten_once() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 16);
        let database = "11111111-2222-4333-8444-555555555555";
        conn.execute(
            "INSERT INTO notes (id, title, title_key, content, version, created_at, updated_at) \
             VALUES ('old', 'Old', 'old', ?1, 4, 10, 20)",
            [format!("Intro\n\n```notacion-database\n{database}\n```\n")],
        )
        .expect("note with the old fence");
        conn.execute(
            "INSERT INTO notes (id, title, title_key, content, version, created_at, updated_at) \
             VALUES ('plain', 'Plain', 'plain', 'no database', 3, 10, 20)",
            [],
        )
        .expect("note without a database");

        apply_migrations(&mut conn).expect("migrate");

        let rewritten: (String, i64, i64) = conn
            .query_row(
                "SELECT content, version, updated_at FROM notes WHERE id = 'old'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("rewritten note");
        assert_eq!(
            rewritten,
            (
                format!("Intro\n\n```autumn-database\n{database}\n```\n"),
                5,
                20
            ),
            "fence is rewritten, version is bumped, updated_at is kept"
        );
        let untouched: (String, i64) = conn
            .query_row(
                "SELECT content, version FROM notes WHERE id = 'plain'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("plain note");
        assert_eq!(untouched, ("no database".to_owned(), 3));
    }

    #[test]
    fn v17_notes_keep_null_icon_and_enforce_icon_constraints() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 17);
        let note_id = "11111111-1111-4111-8111-111111111111";
        conn.execute(
            "INSERT INTO notes (id, title, title_key, content, version, created_at, updated_at) \
             VALUES (?1, 'Legacy', 'legacy', 'body', 4, 10, 20)",
            [note_id],
        )
        .expect("v17 note");

        apply_migrations(&mut conn).expect("migrate");
        assert_eq!(current_version(&conn).expect("version"), SCHEMA_VERSION);

        let (icon, icon_color, version, updated_at): (Option<String>, Option<String>, i64, i64) =
            conn.query_row(
                "SELECT icon, icon_color, version, updated_at FROM notes WHERE id = ?1",
                [note_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .expect("note");
        assert_eq!((icon, icon_color, version, updated_at), (None, None, 4, 20));
        conn.execute(
            "UPDATE notes SET icon = 'rocket-launch', icon_color = 'purple' WHERE id = ?1",
            [note_id],
        )
        .expect("valid icon accepted");
        assert!(
            conn.execute("UPDATE notes SET icon = '' WHERE id = ?1", [note_id])
                .is_err()
        );
        assert!(
            conn.execute(
                "UPDATE notes SET icon_color = 'neon' WHERE id = ?1",
                [note_id]
            )
            .is_err()
        );
    }

    #[test]
    fn newer_schema_is_rejected() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "user_version", SCHEMA_VERSION + 1)
            .expect("set version");
        assert!(apply_migrations(&mut conn).is_err());
    }
}
