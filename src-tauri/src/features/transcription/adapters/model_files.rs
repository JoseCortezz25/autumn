//! Model files on disk: SHA-256 verification and the one HTTPS download. A file
//! is only installed (renamed into place) after its hash matches; a partial or
//! mismatching download is deleted and never used.

use crate::features::transcription::domain::FailureCode;
use crate::features::transcription::model::ModelSpec;
use crate::features::transcription::ports::ModelSource;
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{BufWriter, Read, Write};
use std::path::{Path, PathBuf};

const CHUNK_BYTES: usize = 256 * 1024;
const PARTIAL_SUFFIX: &str = ".part";

pub struct ModelFiles {
    models_dir: PathBuf,
}

impl ModelFiles {
    pub fn new(models_dir: PathBuf) -> Self {
        Self { models_dir }
    }

    fn path_of(&self, model: &ModelSpec) -> PathBuf {
        self.models_dir.join(model.file_name)
    }
}

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Lowercase hex SHA-256 of a file, streamed in chunks.
pub fn sha256_of_file(path: &Path) -> std::io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0_u8; CHUNK_BYTES];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(to_hex(&hasher.finalize()))
}

impl ModelSource for ModelFiles {
    fn installed(&self, model: &ModelSpec) -> Result<Option<PathBuf>, FailureCode> {
        let path = self.path_of(model);
        if !path.is_file() {
            return Ok(None);
        }
        match sha256_of_file(&path) {
            Ok(hash) if hash == model.sha256 => Ok(Some(path)),
            Ok(_) => {
                // A corrupt file is removed so the next attempt downloads it again.
                let _ = std::fs::remove_file(&path);
                Ok(None)
            }
            Err(_) => Err(FailureCode::ModelUnavailable),
        }
    }

    fn download(
        &self,
        model: &ModelSpec,
        on_progress: &dyn Fn(i64, Option<i64>),
        is_cancelled: &dyn Fn() -> bool,
    ) -> Result<PathBuf, FailureCode> {
        std::fs::create_dir_all(&self.models_dir).map_err(|_| FailureCode::StorageError)?;
        let final_path = self.path_of(model);
        let partial_path = self
            .models_dir
            .join(format!("{}{PARTIAL_SUFFIX}", model.file_name));
        let result = fetch_into(model, &partial_path, on_progress, is_cancelled);
        let hash = match result {
            Ok(hash) => hash,
            Err(code) => {
                let _ = std::fs::remove_file(&partial_path);
                return Err(code);
            }
        };
        if hash != model.sha256 {
            let _ = std::fs::remove_file(&partial_path);
            return Err(FailureCode::DownloadFailed);
        }
        std::fs::rename(&partial_path, &final_path).map_err(|_| FailureCode::StorageError)?;
        Ok(final_path)
    }
}

/// Streams the model to `partial_path` and returns the SHA-256 of what arrived.
fn fetch_into(
    model: &ModelSpec,
    partial_path: &Path,
    on_progress: &dyn Fn(i64, Option<i64>),
    is_cancelled: &dyn Fn() -> bool,
) -> Result<String, FailureCode> {
    let response = ureq::get(model.url)
        .call()
        .map_err(|_| FailureCode::DownloadFailed)?;
    let total = response
        .headers()
        .get("content-length")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<i64>().ok());
    let mut reader = response.into_body().into_reader();
    let file = File::create(partial_path).map_err(|_| FailureCode::StorageError)?;
    let mut writer = BufWriter::new(file);
    let mut hasher = Sha256::new();
    let mut buffer = vec![0_u8; CHUNK_BYTES];
    let mut done: i64 = 0;
    on_progress(0, total);
    loop {
        if is_cancelled() {
            return Err(FailureCode::Cancelled);
        }
        let read = reader
            .read(&mut buffer)
            .map_err(|_| FailureCode::DownloadFailed)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
        writer
            .write_all(&buffer[..read])
            .map_err(|_| FailureCode::StorageError)?;
        done += read as i64;
        on_progress(done, total);
    }
    writer.flush().map_err(|_| FailureCode::StorageError)?;
    if let Some(expected_total) = total
        && expected_total != done
    {
        // A cut connection is a failed download, not a short model.
        return Err(FailureCode::DownloadFailed);
    }
    Ok(to_hex(&hasher.finalize()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_matches_the_known_digest_of_a_file() {
        let dir = std::env::temp_dir().join(format!("notacion-sha-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("dir");
        let path = dir.join("abc.bin");
        std::fs::write(&path, b"abc").expect("write");
        let hash = sha256_of_file(&path).expect("hash");
        assert_eq!(
            hash,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        std::fs::remove_dir_all(&dir).expect("cleanup");
    }

    #[test]
    fn installed_accepts_a_matching_file_and_discards_a_bad_one() {
        let dir = std::env::temp_dir().join(format!("notacion-models-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("dir");
        let files = ModelFiles::new(dir.clone());
        let good_model = ModelSpec {
            id: "test",
            file_name: "good.bin",
            url: "https://example.invalid/good.bin",
            sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            size_bytes: 3,
        };
        std::fs::write(dir.join("good.bin"), b"abc").expect("good");
        assert_eq!(
            files.installed(&good_model).expect("good"),
            Some(dir.join("good.bin"))
        );

        let bad_model = ModelSpec {
            file_name: "bad.bin",
            ..good_model
        };
        std::fs::write(dir.join("bad.bin"), b"tampered").expect("bad");
        assert_eq!(files.installed(&bad_model).expect("bad"), None);
        assert!(!dir.join("bad.bin").exists());
        std::fs::remove_dir_all(&dir).expect("cleanup");
    }
}
