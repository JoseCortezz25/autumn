//! Theme and editor-mode preference use cases.

use super::domain::{EditorMode, ThemeMode, TransparencyIntensity};
use super::ports::{PreferenceKey, PreferenceStore};
use crate::ipc::error::AppError;

/// Returns the stored mode, falling back to `system` for missing or unknown values.
pub fn get_theme(store: &dyn PreferenceStore) -> Result<ThemeMode, AppError> {
    Ok(store
        .load(PreferenceKey::Theme)?
        .and_then(|value| ThemeMode::parse(&value).ok())
        .unwrap_or_default())
}

pub fn set_theme(store: &dyn PreferenceStore, raw: &str) -> Result<ThemeMode, AppError> {
    let mode = ThemeMode::parse(raw)?;
    store.save(PreferenceKey::Theme, mode.as_str())?;
    Ok(mode)
}

/// Transparency is on by default; intensity falls back to `subtle`.
pub fn get_transparency(
    store: &dyn PreferenceStore,
) -> Result<(bool, TransparencyIntensity), AppError> {
    let enabled = store.load(PreferenceKey::Transparency)?.as_deref() != Some("off");
    let intensity = store
        .load(PreferenceKey::TransparencyIntensity)?
        .and_then(|value| TransparencyIntensity::parse(&value).ok())
        .unwrap_or_default();
    Ok((enabled, intensity))
}

pub fn set_transparency(
    store: &dyn PreferenceStore,
    enabled: bool,
    raw_intensity: &str,
) -> Result<(bool, TransparencyIntensity), AppError> {
    let intensity = TransparencyIntensity::parse(raw_intensity)?;
    store.save_many(&[
        (
            PreferenceKey::Transparency,
            if enabled { "on" } else { "off" },
        ),
        (PreferenceKey::TransparencyIntensity, intensity.as_str()),
    ])?;
    Ok((enabled, intensity))
}

/// Returns the stored editor mode (legacy `view_only` reads as `live_only`),
/// falling back to `toggle` for missing or unknown values.
pub fn get_editor_mode(store: &dyn PreferenceStore) -> Result<EditorMode, AppError> {
    Ok(store
        .load(PreferenceKey::EditorMode)?
        .and_then(|value| EditorMode::from_stored(&value))
        .unwrap_or_default())
}

pub fn set_editor_mode(store: &dyn PreferenceStore, raw: &str) -> Result<EditorMode, AppError> {
    let mode = EditorMode::parse(raw)?;
    store.save(PreferenceKey::EditorMode, mode.as_str())?;
    Ok(mode)
}

pub fn get_vim_mode(store: &dyn PreferenceStore) -> Result<bool, AppError> {
    Ok(store.load(PreferenceKey::VimMode)?.as_deref() == Some("on"))
}

pub fn set_vim_mode(store: &dyn PreferenceStore, enabled: bool) -> Result<bool, AppError> {
    store.save(PreferenceKey::VimMode, if enabled { "on" } else { "off" })?;
    Ok(enabled)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::theme::adapters::sqlite::SqlitePreferenceStore;
    use crate::ipc::error::ErrorCode;
    use crate::persistence::Database;
    use std::sync::Arc;

    fn store() -> SqlitePreferenceStore {
        SqlitePreferenceStore::new(Arc::new(Database::open_in_memory().expect("db")))
    }

    #[test]
    fn vim_mode_defaults_off_and_round_trips() {
        let store = store();
        assert!(!get_vim_mode(&store).expect("default"));
        assert!(set_vim_mode(&store, true).expect("enable"));
        assert!(get_vim_mode(&store).expect("read"));
        assert!(!set_vim_mode(&store, false).expect("disable"));
        assert!(!get_vim_mode(&store).expect("read"));
        store
            .save(PreferenceKey::VimMode, "invalid")
            .expect("write unknown");
        assert!(!get_vim_mode(&store).expect("unknown defaults off"));
    }

    #[test]
    fn theme_defaults_to_system_and_round_trips() {
        let store = store();
        assert_eq!(get_theme(&store).expect("get"), ThemeMode::System);
        set_theme(&store, "dark").expect("set");
        assert_eq!(get_theme(&store).expect("get"), ThemeMode::Dark);
        set_theme(&store, "light").expect("set");
        assert_eq!(get_theme(&store).expect("get"), ThemeMode::Light);
        assert_eq!(
            set_theme(&store, "sepia").expect_err("invalid").code,
            ErrorCode::ValidationFailed
        );
    }

    #[test]
    fn unknown_stored_value_falls_back_to_system() {
        let store = store();
        store.save(PreferenceKey::Theme, "neon").expect("save");
        assert_eq!(get_theme(&store).expect("get"), ThemeMode::System);
    }

    #[test]
    fn editor_mode_defaults_to_toggle_and_round_trips() {
        let store = store();
        assert_eq!(get_editor_mode(&store).expect("get"), EditorMode::Toggle);
        set_editor_mode(&store, "live_only").expect("set");
        assert_eq!(get_editor_mode(&store).expect("get"), EditorMode::LiveOnly);
        set_editor_mode(&store, "toggle").expect("set");
        assert_eq!(get_editor_mode(&store).expect("get"), EditorMode::Toggle);
    }

    #[test]
    fn editor_mode_rejects_values_outside_the_allow_list() {
        let store = store();
        for invalid in ["", "edit", "LIVE_ONLY", "live-only", " toggle", "view_only"] {
            assert_eq!(
                set_editor_mode(&store, invalid).expect_err("invalid").code,
                ErrorCode::ValidationFailed,
                "{invalid:?} must be rejected"
            );
        }
        assert_eq!(get_editor_mode(&store).expect("get"), EditorMode::Toggle);
    }

    #[test]
    fn legacy_view_only_value_reads_as_live_only() {
        let store = store();
        store
            .save(PreferenceKey::EditorMode, "view_only")
            .expect("save legacy");
        assert_eq!(get_editor_mode(&store).expect("get"), EditorMode::LiveOnly);
    }

    #[test]
    fn editor_mode_is_stored_independently_of_theme() {
        let store = store();
        set_theme(&store, "dark").expect("set theme");
        set_editor_mode(&store, "live_only").expect("set mode");
        assert_eq!(get_theme(&store).expect("theme"), ThemeMode::Dark);
        store.save(PreferenceKey::EditorMode, "neon").expect("save");
        assert_eq!(get_editor_mode(&store).expect("mode"), EditorMode::Toggle);
        assert_eq!(get_theme(&store).expect("theme"), ThemeMode::Dark);
    }

    #[test]
    fn transparency_defaults_on_subtle_and_round_trips() {
        let store = store();
        assert_eq!(
            get_transparency(&store).expect("default"),
            (true, TransparencyIntensity::Subtle)
        );
        assert_eq!(
            set_transparency(&store, false, "balanced").expect("disable balanced"),
            (false, TransparencyIntensity::Balanced)
        );
        assert_eq!(
            get_transparency(&store).expect("read disabled"),
            (false, TransparencyIntensity::Balanced)
        );
        assert_eq!(
            set_transparency(&store, true, "strong").expect("enable strong"),
            (true, TransparencyIntensity::Strong)
        );
        assert_eq!(
            get_transparency(&store).expect("read strong"),
            (true, TransparencyIntensity::Strong)
        );
        assert_eq!(
            set_transparency(&store, true, "subtle").expect("enable subtle"),
            (true, TransparencyIntensity::Subtle)
        );
        assert_eq!(
            get_transparency(&store).expect("read subtle"),
            (true, TransparencyIntensity::Subtle)
        );
    }

    #[test]
    fn transparency_rejects_invalid_intensity_without_mutating_store() {
        let store = store();
        set_transparency(&store, true, "balanced").expect("seed");
        for invalid in ["", "SUBTLE", "medium", " subtle", "off"] {
            assert_eq!(
                set_transparency(&store, false, invalid)
                    .expect_err("invalid")
                    .code,
                ErrorCode::ValidationFailed,
                "{invalid:?} must be rejected"
            );
        }
        assert_eq!(
            get_transparency(&store).expect("unchanged"),
            (true, TransparencyIntensity::Balanced)
        );
    }

    #[test]
    fn transparency_unknown_stored_values_fall_back_cleanly() {
        let store = store();
        store
            .save(PreferenceKey::Transparency, "unexpected")
            .expect("save unknown flag");
        store
            .save(PreferenceKey::TransparencyIntensity, "opaque")
            .expect("save unknown intensity");
        assert_eq!(
            get_transparency(&store).expect("fallback"),
            (true, TransparencyIntensity::Subtle)
        );
    }

    #[test]
    fn transparency_writes_both_keys_in_one_atomic_save_many_call() {
        use std::cell::RefCell;

        struct RecordingStore {
            batches: RefCell<Vec<Vec<(PreferenceKey, String)>>>,
        }

        impl PreferenceStore for RecordingStore {
            fn load(&self, _key: PreferenceKey) -> Result<Option<String>, AppError> {
                Ok(None)
            }

            fn save(&self, _key: PreferenceKey, _value: &str) -> Result<(), AppError> {
                panic!("set_transparency must use save_many instead of save");
            }

            fn save_many(&self, entries: &[(PreferenceKey, &str)]) -> Result<(), AppError> {
                self.batches.borrow_mut().push(
                    entries
                        .iter()
                        .map(|(key, value)| (*key, (*value).to_owned()))
                        .collect(),
                );
                Ok(())
            }
        }

        let store = RecordingStore {
            batches: RefCell::new(Vec::new()),
        };
        set_transparency(&store, false, "strong").expect("set transparency");
        let batches = store.batches.borrow();
        assert_eq!(batches.len(), 1);
        assert_eq!(
            batches[0],
            vec![
                (PreferenceKey::Transparency, "off".to_owned()),
                (PreferenceKey::TransparencyIntensity, "strong".to_owned()),
            ]
        );
    }

    #[test]
    fn transparency_is_stored_independently_of_other_preferences() {
        let store = store();
        set_theme(&store, "dark").expect("theme");
        set_editor_mode(&store, "live_only").expect("editor mode");
        set_vim_mode(&store, true).expect("vim mode");
        set_transparency(&store, false, "strong").expect("transparency");

        assert_eq!(get_theme(&store).expect("theme"), ThemeMode::Dark);
        assert_eq!(
            get_editor_mode(&store).expect("editor mode"),
            EditorMode::LiveOnly
        );
        assert!(get_vim_mode(&store).expect("vim mode"));
        assert_eq!(
            get_transparency(&store).expect("transparency"),
            (false, TransparencyIntensity::Strong)
        );
    }
}
