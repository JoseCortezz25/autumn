//! The operating system's Trash through the `trash` crate: the Trash on
//! macOS, the Recycle Bin on Windows, the freedesktop.org Trash on Linux.

use crate::features::meetings::ports::{RecordingTrash, TrashError};
use std::path::Path;

pub struct SystemTrash {
    context: trash::TrashContext,
}

impl SystemTrash {
    pub fn new() -> Self {
        #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
        let mut context = trash::TrashContext::default();
        // `NSFileManager` instead of asking Finder: no Automation permission
        // prompt and no sound at startup (the file is still restorable from
        // the Trash, though "Put Back" may not be offered).
        #[cfg(target_os = "macos")]
        {
            use trash::macos::{DeleteMethod, TrashContextExtMacos};
            context.set_delete_method(DeleteMethod::NsFileManager);
        }
        Self { context }
    }
}

impl Default for SystemTrash {
    fn default() -> Self {
        Self::new()
    }
}

impl RecordingTrash for SystemTrash {
    fn move_to_trash(&self, path: &Path) -> Result<(), TrashError> {
        self.context
            .delete(path)
            .map_err(|error| TrashError::new(error_code(&error)))
    }
}

/// A short code for an error of the `trash` crate. Its descriptions can hold
/// paths, so they are never used.
fn error_code(error: &trash::Error) -> String {
    match error {
        trash::Error::Os { code, .. } => format!("os_{code:#010x}"),
        #[cfg(all(
            unix,
            not(target_os = "macos"),
            not(target_os = "ios"),
            not(target_os = "android")
        ))]
        trash::Error::FileSystem { source, .. } => format!("io_{:?}", source.kind()),
        trash::Error::TargetedRoot => "targeted_root".to_owned(),
        trash::Error::CouldNotAccess { .. } => "could_not_access".to_owned(),
        trash::Error::CanonicalizePath { .. } => "canonicalize_path".to_owned(),
        trash::Error::Unknown { .. } => "unknown".to_owned(),
        _ => "other".to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn error_codes_never_carry_a_path_or_a_description() {
        let secret = "/Users/someone/recordings/meeting.wav";
        let errors = [
            (
                trash::Error::Os {
                    code: 0x8007_0005_u32 as i32,
                    description: secret.to_owned(),
                },
                "os_0x80070005",
            ),
            (
                trash::Error::Unknown {
                    description: secret.to_owned(),
                },
                "unknown",
            ),
            (
                trash::Error::CanonicalizePath {
                    original: PathBuf::from(secret),
                },
                "canonicalize_path",
            ),
            (
                trash::Error::CouldNotAccess {
                    target: secret.to_owned(),
                },
                "could_not_access",
            ),
            (trash::Error::TargetedRoot, "targeted_root"),
        ];
        for (error, expected) in errors {
            assert_eq!(error_code(&error), expected);
        }
    }
}
