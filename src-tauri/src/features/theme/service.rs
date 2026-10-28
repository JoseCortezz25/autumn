//! Theme preference use cases.

use super::domain::ThemeMode;
use super::ports::ThemePreferenceStore;
use crate::ipc::error::AppError;

/// Returns the stored mode, falling back to `system` for missing or unknown values.
pub fn get_theme(store: &dyn ThemePreferenceStore) -> Result<ThemeMode, AppError> {
    Ok(store
        .load()?
        .and_then(|value| ThemeMode::parse(&value).ok())
        .unwrap_or_default())
}

pub fn set_theme(store: &dyn ThemePreferenceStore, raw: &str) -> Result<ThemeMode, AppError> {
    let mode = ThemeMode::parse(raw)?;
    store.save(mode.as_str())?;
    Ok(mode)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::theme::adapters::sqlite::SqliteThemePreferenceStore;
    use crate::ipc::error::ErrorCode;
    use crate::persistence::Database;
    use std::sync::Arc;

    #[test]
    fn theme_defaults_to_system_and_round_trips() {
        let store =
            SqliteThemePreferenceStore::new(Arc::new(Database::open_in_memory().expect("db")));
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
        let store =
            SqliteThemePreferenceStore::new(Arc::new(Database::open_in_memory().expect("db")));
        store.save("neon").expect("save");
        assert_eq!(get_theme(&store).expect("get"), ThemeMode::System);
    }
}
