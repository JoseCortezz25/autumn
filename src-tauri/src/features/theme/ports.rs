//! Persistence port for the theme preference (backed by the `settings` table).

use crate::ipc::error::AppError;

pub trait ThemePreferenceStore {
    fn load(&self) -> Result<Option<String>, AppError>;
    fn save(&self, value: &str) -> Result<(), AppError>;
}
