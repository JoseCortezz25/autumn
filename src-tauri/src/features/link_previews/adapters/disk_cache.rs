//! The on-disk cache of link previews, in the app's cache directory (not
//! SQLite: it is disposable and never part of a note).
//!
//! Path policy (`std::fs` has no Tauri scope, so this module enforces its
//! own): every file name is a `ContentHash` (64 lowercase hex characters),
//! the SHA-256 of the normalized URL for a preview and of the bytes for a
//! favicon, joined to one of two fixed folders. No text from a note, a page
//! or the webview ever becomes a path. Symbolic links and oversized files
//! are never read, and writes go through a temporary file and a rename.

use crate::features::link_previews::domain::{
    CachedPreview, ContentHash, LinkPreview, MAX_FAVICON_BYTES, PreviewOutcome, accept_favicon,
};
use crate::features::link_previews::html_meta::MAX_TITLE_CHARS;
use crate::features::link_previews::ports::PreviewCache;
use crate::features::link_previews::url_policy::MAX_URL_BYTES;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// Folder of the preview entries (`<hash>.json`).
const ENTRIES_DIR: &str = "entries";
/// Folder of the favicon bytes (`<hash>`).
const FAVICONS_DIR: &str = "favicons";
const ENTRY_EXTENSION: &str = "json";
/// Largest entry file read.
const MAX_ENTRY_BYTES: u64 = 16 * 1024;
/// Version of the entry file format.
const ENTRY_VERSION: u32 = 1;

/// One preview entry on disk (private persistence model).
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EntryFile {
    version: u32,
    /// The normalized URL (guards against reading an entry for another URL).
    url: String,
    fetched_at: u64,
    outcome: OutcomeFile,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum OutcomeFile {
    #[serde(rename_all = "camelCase")]
    Fetched {
        title: Option<String>,
        favicon_id: Option<String>,
        final_url: String,
    },
    Failed,
}

pub struct DiskPreviewCache {
    root: PathBuf,
}

impl DiskPreviewCache {
    /// A cache under `root` (created on the first write).
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    fn entry_path(&self, key: &ContentHash) -> PathBuf {
        self.root
            .join(ENTRIES_DIR)
            .join(format!("{}.{ENTRY_EXTENSION}", key.as_str()))
    }

    fn favicon_path(&self, id: &ContentHash) -> PathBuf {
        self.root.join(FAVICONS_DIR).join(id.as_str())
    }

    /// Removes entries older than `max_age` and favicons older than
    /// `max_age` plus a day (a favicon is rewritten with every fetch that
    /// uses it). Best effort: errors are ignored.
    pub fn prune(&self, max_age: Duration) {
        let now = SystemTime::now();
        prune_folder(&self.root.join(ENTRIES_DIR), now, max_age);
        prune_folder(
            &self.root.join(FAVICONS_DIR),
            now,
            max_age + Duration::from_secs(24 * 60 * 60),
        );
    }
}

/// Bytes of a regular file of at most `max_bytes` (never a symbolic link).
fn read_regular_file(path: &Path, max_bytes: u64) -> Option<Vec<u8>> {
    let metadata = fs::symlink_metadata(path).ok()?;
    if !metadata.file_type().is_file() || metadata.len() > max_bytes {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    (u64::try_from(bytes.len()).ok()? <= max_bytes).then_some(bytes)
}

/// Writes `bytes` to `path` through a temporary file in the same folder.
fn write_atomically(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let folder = path
        .parent()
        .ok_or_else(|| std::io::Error::other("cache path has no folder"))?;
    fs::create_dir_all(folder)?;
    let temporary = folder.join(format!(".tmp-{}", uuid::Uuid::new_v4()));
    let result = fs::write(&temporary, bytes).and_then(|()| fs::rename(&temporary, path));
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

/// Deletes the plain files of `folder` (one level, no links followed)
/// last modified more than `max_age` ago.
fn prune_folder(folder: &Path, now: SystemTime, max_age: Duration) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(metadata) = fs::symlink_metadata(entry.path()) else {
            continue;
        };
        let is_stale = metadata
            .modified()
            .ok()
            .and_then(|modified| now.duration_since(modified).ok())
            .is_some_and(|age| age > max_age);
        if metadata.file_type().is_file() && is_stale {
            let _ = fs::remove_file(entry.path());
        }
    }
}

fn is_valid_title(title: &str) -> bool {
    !title.is_empty()
        && title.chars().count() <= MAX_TITLE_CHARS
        && !title.chars().any(char::is_control)
}

/// The domain value of an entry read from disk, when it is well formed.
fn cached_preview_of(file: EntryFile, url: &str) -> Option<CachedPreview> {
    if file.version != ENTRY_VERSION || file.url != url {
        return None;
    }
    let outcome = match file.outcome {
        OutcomeFile::Failed => PreviewOutcome::Failed,
        OutcomeFile::Fetched {
            title,
            favicon_id,
            final_url,
        } => {
            if title.as_deref().is_some_and(|title| !is_valid_title(title))
                || final_url.len() > MAX_URL_BYTES
            {
                return None;
            }
            let favicon = match favicon_id {
                Some(id) => Some(ContentHash::parse(&id)?),
                None => None,
            };
            PreviewOutcome::Fetched(LinkPreview {
                title,
                favicon,
                final_url,
            })
        }
    };
    Some(CachedPreview {
        fetched_at: file.fetched_at,
        outcome,
    })
}

impl PreviewCache for DiskPreviewCache {
    fn load(&self, key: &ContentHash) -> Option<CachedPreview> {
        let bytes = read_regular_file(&self.entry_path(key), MAX_ENTRY_BYTES)?;
        let file: EntryFile = serde_json::from_slice(&bytes).ok()?;
        let url = file.url.clone();
        // The key is the hash of the URL: a mismatching file is ignored.
        if ContentHash::of(url.as_bytes()) != *key {
            return None;
        }
        cached_preview_of(file, &url)
    }

    fn store(&self, key: &ContentHash, url: &str, preview: &CachedPreview) {
        let outcome = match &preview.outcome {
            PreviewOutcome::Failed => OutcomeFile::Failed,
            PreviewOutcome::Fetched(fetched) => OutcomeFile::Fetched {
                title: fetched.title.clone(),
                favicon_id: fetched.favicon.as_ref().map(|id| id.as_str().to_owned()),
                final_url: fetched.final_url.clone(),
            },
        };
        let file = EntryFile {
            version: ENTRY_VERSION,
            url: url.to_owned(),
            fetched_at: preview.fetched_at,
            outcome,
        };
        let Ok(bytes) = serde_json::to_vec(&file) else {
            return;
        };
        if let Err(error) = write_atomically(&self.entry_path(key), &bytes) {
            eprintln!(
                "[notacion] could not cache a link preview: {}",
                error.kind()
            );
        }
    }

    fn store_favicon(&self, bytes: &[u8]) -> Option<ContentHash> {
        accept_favicon(bytes)?;
        let id = ContentHash::of(bytes);
        let path = self.favicon_path(&id);
        // Content-addressed: the same bytes are already there. Rewriting
        // refreshes the modification time used by `prune`.
        if let Err(error) = write_atomically(&path, bytes) {
            eprintln!("[notacion] could not cache a favicon: {}", error.kind());
            return None;
        }
        Some(id)
    }

    fn load_favicon(&self, id: &ContentHash) -> Option<Vec<u8>> {
        let max_bytes = u64::try_from(MAX_FAVICON_BYTES).ok()?;
        let bytes = read_regular_file(&self.favicon_path(id), max_bytes)?;
        // Served only while the bytes still match their name and pass the checks.
        (ContentHash::of(&bytes) == *id && accept_favicon(&bytes).is_some()).then_some(bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            let path =
                std::env::temp_dir().join(format!("notacion-previews-{}", uuid::Uuid::new_v4()));
            Self(path)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn png() -> Vec<u8> {
        let mut bytes = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
        bytes.extend_from_slice(&[7_u8; 24]);
        bytes
    }

    const URL: &str = "https://example.com/page";

    fn fetched(favicon: Option<ContentHash>) -> CachedPreview {
        CachedPreview {
            fetched_at: 42,
            outcome: PreviewOutcome::Fetched(LinkPreview {
                title: Some("Example page".into()),
                favicon,
                final_url: "https://www.example.com/page".into(),
            }),
        }
    }

    #[test]
    fn stores_and_loads_previews_by_url_hash() {
        let dir = TempDir::new();
        let cache = DiskPreviewCache::new(dir.0.clone());
        let key = ContentHash::of(URL.as_bytes());
        assert_eq!(cache.load(&key), None);

        let favicon = cache.store_favicon(&png()).expect("favicon");
        cache.store(&key, URL, &fetched(Some(favicon.clone())));
        assert_eq!(cache.load(&key), Some(fetched(Some(favicon.clone()))));
        assert_eq!(cache.load_favicon(&favicon), Some(png()));

        let failed = CachedPreview {
            fetched_at: 7,
            outcome: PreviewOutcome::Failed,
        };
        cache.store(&key, URL, &failed);
        assert_eq!(cache.load(&key), Some(failed));

        // Every file is named by a hash, inside the two fixed folders.
        let entry_names: Vec<String> = fs::read_dir(dir.0.join(ENTRIES_DIR))
            .expect("entries")
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(entry_names, vec![format!("{}.json", key.as_str())]);
    }

    #[test]
    fn rejects_bad_favicons_and_tampered_files() {
        let dir = TempDir::new();
        let cache = DiskPreviewCache::new(dir.0.clone());
        assert_eq!(
            cache.store_favicon(b"<svg xmlns='http://www.w3.org/2000/svg'/>"),
            None
        );
        assert_eq!(
            cache.store_favicon(&vec![0_u8; MAX_FAVICON_BYTES + 1]),
            None
        );

        let id = cache.store_favicon(&png()).expect("favicon");
        fs::write(cache.favicon_path(&id), b"<html>replaced</html>").expect("tamper");
        assert_eq!(cache.load_favicon(&id), None);

        let key = ContentHash::of(URL.as_bytes());
        cache.store(&key, URL, &fetched(None));
        let other = ContentHash::of(b"https://other.example/");
        fs::copy(cache.entry_path(&key), cache.entry_path(&other)).expect("copy");
        assert_eq!(cache.load(&other), None, "an entry for another URL");

        fs::write(cache.entry_path(&key), b"{ not json").expect("corrupt");
        assert_eq!(cache.load(&key), None);
        let bad_title = format!(
            r#"{{"version":1,"url":"{URL}","fetchedAt":1,"outcome":{{"kind":"fetched","title":"a\nb","faviconId":null,"finalUrl":"{URL}"}}}}"#
        );
        fs::write(cache.entry_path(&key), bad_title).expect("bad title");
        assert_eq!(cache.load(&key), None);
        let bad_favicon = format!(
            r#"{{"version":1,"url":"{URL}","fetchedAt":1,"outcome":{{"kind":"fetched","title":null,"faviconId":"../../etc/passwd","finalUrl":"{URL}"}}}}"#
        );
        fs::write(cache.entry_path(&key), bad_favicon).expect("bad favicon");
        assert_eq!(cache.load(&key), None);
    }

    #[cfg(unix)]
    #[test]
    fn never_follows_symbolic_links() {
        let dir = TempDir::new();
        let cache = DiskPreviewCache::new(dir.0.clone());
        let outside = dir.0.join("outside.png");
        fs::create_dir_all(&dir.0).expect("dir");
        fs::write(&outside, png()).expect("outside");
        let id = ContentHash::of(&png());
        fs::create_dir_all(dir.0.join(FAVICONS_DIR)).expect("favicons");
        std::os::unix::fs::symlink(&outside, cache.favicon_path(&id)).expect("link");
        assert_eq!(cache.load_favicon(&id), None);
    }

    #[test]
    fn prune_removes_only_stale_files() {
        let dir = TempDir::new();
        let cache = DiskPreviewCache::new(dir.0.clone());
        let key = ContentHash::of(URL.as_bytes());
        cache.store(&key, URL, &fetched(None));
        cache.prune(Duration::from_secs(60));
        assert!(cache.load(&key).is_some());
        cache.prune(Duration::ZERO);
        // Modification times have a coarse resolution on some systems.
        std::thread::sleep(Duration::from_millis(20));
        cache.prune(Duration::ZERO);
        assert!(cache.load(&key).is_none());
    }
}
