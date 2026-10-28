//! Filesystem adapter for exports. `std::fs` inherits no plugin scope, so the
//! policy is enforced here: only names produced by the export domain are
//! joined onto the folder the user picked, nothing is ever overwritten, and
//! files appear only once fully written (temp file + rename).

use crate::features::export::domain::{CollisionStyle, first_free_name};
use crate::ipc::error::AppError;
use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

fn write_failed(error: &std::io::Error) -> AppError {
    // Never expose paths: log only the error kind.
    eprintln!("[notacion] export write failed: {:?}", error.kind());
    AppError::storage("The export could not be written to the selected folder.")
}

fn no_free_name() -> AppError {
    AppError::storage("No free file name was available in the selected folder.")
}

/// One output folder. Tracks names used in this run case-insensitively, so two
/// notes titled `Plan` and `plan` never collide on case-insensitive disks.
pub struct ExportFolder {
    path: PathBuf,
    used_names: HashSet<String>,
}

impl ExportFolder {
    /// Wraps an existing folder (the one picked by the user).
    pub fn existing(path: &Path) -> Result<Self, AppError> {
        if !path.is_dir() {
            return Err(AppError::validation(
                "The selected export folder is not available.",
            ));
        }
        Ok(Self {
            path: path.to_path_buf(),
            used_names: HashSet::new(),
        })
    }

    fn is_taken(&self, name: &str) -> bool {
        self.used_names.contains(&name.to_lowercase())
            || fs::symlink_metadata(self.path.join(name)).is_ok()
    }

    fn reserve(&mut self, name: &str) {
        self.used_names.insert(name.to_lowercase());
    }

    /// Name of this folder (last path component), for the result summary.
    pub fn display_name(&self) -> String {
        self.path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default()
    }

    /// Creates a new sub-folder named `stem`, or `stem (2)`, … if taken.
    pub fn create_subfolder(&mut self, stem: &str) -> Result<ExportFolder, AppError> {
        loop {
            let name = first_free_name(stem, None, CollisionStyle::Parenthesized, |candidate| {
                self.is_taken(candidate)
            })
            .ok_or_else(no_free_name)?;
            self.reserve(&name);
            let path = self.path.join(&name);
            match fs::create_dir(&path) {
                Ok(()) => {
                    return Ok(ExportFolder {
                        path,
                        used_names: HashSet::new(),
                    });
                }
                // Created concurrently by someone else: try the next suffix.
                Err(error) if error.kind() == ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(write_failed(&error)),
            }
        }
    }

    /// Returns the existing sub-folder `name` created by this run, creating it
    /// on first use (used for `assets/`, which may already exist on disk when
    /// exporting a single note into a folder used before).
    pub fn subfolder_for_assets(&mut self, name: &str) -> Result<ExportFolder, AppError> {
        let path = self.path.join(name);
        match fs::symlink_metadata(&path) {
            Ok(metadata) if metadata.is_dir() => {}
            Ok(_) => return self.create_subfolder(name),
            Err(_) => fs::create_dir(&path).map_err(|error| write_failed(&error))?,
        }
        self.reserve(name);
        Ok(ExportFolder {
            path,
            used_names: HashSet::new(),
        })
    }

    /// Writes `bytes` as a new file `stem.extension` (collision-suffixed per
    /// `style`) via a temporary file and a rename. Returns the final name.
    pub fn write_new_file(
        &mut self,
        stem: &str,
        extension: &str,
        style: CollisionStyle,
        bytes: &[u8],
    ) -> Result<String, AppError> {
        let name = first_free_name(stem, Some(extension), style, |candidate| {
            self.is_taken(candidate)
        })
        .ok_or_else(no_free_name)?;
        self.reserve(&name);
        let target = self.path.join(&name);
        let temp = self
            .path
            .join(format!(".{}.tmp", uuid::Uuid::new_v4().simple()));
        let written = write_temp(&temp, bytes).and_then(|()| {
            if fs::symlink_metadata(&target).is_ok() {
                return Err(std::io::Error::from(ErrorKind::AlreadyExists));
            }
            fs::rename(&temp, &target)
        });
        if let Err(error) = written {
            let _ = fs::remove_file(&temp);
            return Err(write_failed(&error));
        }
        Ok(name)
    }
}

fn write_temp(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut file = OpenOptions::new().write(true).create_new(true).open(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}
