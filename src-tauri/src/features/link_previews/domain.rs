//! Link previews: the title and favicon shown on a link chip, how long they
//! are kept, which favicon bytes are accepted, and when a page is a sign-in
//! wall rather than the page the link names.

use tauri::Url;

/// Most HTML read from a page, in bytes.
pub const MAX_HTML_BYTES: usize = 256 * 1024;

/// Largest favicon accepted, in bytes.
pub const MAX_FAVICON_BYTES: usize = 64 * 1024;

/// How long a fetched preview is kept (seconds): 7 days.
pub const SUCCESS_TTL_SECS: u64 = 7 * 24 * 60 * 60;

/// How long a failed fetch is remembered before trying again (seconds): 1 hour.
pub const FAILURE_TTL_SECS: u64 = 60 * 60;

/// Length of a favicon id: the lowercase hex SHA-256 of its bytes.
pub const FAVICON_ID_LEN: usize = 64;

/// A content id: lowercase hex SHA-256. Only such ids ever name a cache file,
/// so no text from a note or a page reaches the filesystem.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct ContentHash(String);

impl ContentHash {
    /// Accepts exactly 64 lowercase hex characters.
    pub fn parse(raw: &str) -> Option<Self> {
        let is_valid = raw.len() == FAVICON_ID_LEN
            && raw
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte));
        is_valid.then(|| Self(raw.to_owned()))
    }

    /// The SHA-256 of `bytes`.
    pub fn of(bytes: &[u8]) -> Self {
        use sha2::{Digest, Sha256};
        let digest = Sha256::digest(bytes);
        Self(digest.iter().map(|byte| format!("{byte:02x}")).collect())
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// The image formats a favicon may have. SVG is never accepted (it is a
/// document that can carry script), whatever the server says.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FaviconFormat {
    Png,
    Ico,
    Jpeg,
    Gif,
    Webp,
}

impl FaviconFormat {
    /// The format whose file signature `bytes` start with, if allowed.
    pub fn sniff(bytes: &[u8]) -> Option<Self> {
        if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
            Some(Self::Png)
        } else if bytes.len() >= 6 && bytes[..4] == [0, 0, 1, 0] && (bytes[4] | bytes[5]) != 0 {
            // ICONDIR: reserved 0, type 1 (icon), at least one image.
            Some(Self::Ico)
        } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
            Some(Self::Jpeg)
        } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
            Some(Self::Gif)
        } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
            Some(Self::Webp)
        } else {
            None
        }
    }

    pub fn mime(self) -> &'static str {
        match self {
            Self::Png => "image/png",
            Self::Ico => "image/x-icon",
            Self::Jpeg => "image/jpeg",
            Self::Gif => "image/gif",
            Self::Webp => "image/webp",
        }
    }
}

/// Favicon bytes that passed the size and signature checks.
pub fn accept_favicon(bytes: &[u8]) -> Option<FaviconFormat> {
    if bytes.is_empty() || bytes.len() > MAX_FAVICON_BYTES {
        return None;
    }
    FaviconFormat::sniff(bytes)
}

/// A page's preview. `title: None` means "use a name derived from the URL".
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinkPreview {
    pub title: Option<String>,
    pub favicon: Option<ContentHash>,
    /// The URL after redirects.
    pub final_url: String,
}

impl LinkPreview {
    /// The preview of a page that could not be fetched.
    pub fn empty(url: &Url) -> Self {
        Self {
            title: None,
            favicon: None,
            final_url: url.as_str().to_owned(),
        }
    }
}

/// What one fetch gave.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PreviewOutcome {
    Fetched(LinkPreview),
    /// Offline, timed out, refused, not a page...: retried after `FAILURE_TTL_SECS`.
    Failed,
}

/// A fetch outcome and when it happened (Unix seconds).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CachedPreview {
    pub fetched_at: u64,
    pub outcome: PreviewOutcome,
}

impl CachedPreview {
    pub fn is_fresh(&self, now: u64) -> bool {
        let ttl = match self.outcome {
            PreviewOutcome::Fetched(_) => SUCCESS_TTL_SECS,
            PreviewOutcome::Failed => FAILURE_TTL_SECS,
        };
        // A clock that went backwards keeps nothing stale forever.
        now >= self.fetched_at && now - self.fetched_at < ttl
    }

    /// The preview shown for `url`.
    pub fn preview_for(&self, url: &Url) -> LinkPreview {
        match &self.outcome {
            PreviewOutcome::Fetched(preview) => preview.clone(),
            PreviewOutcome::Failed => LinkPreview::empty(url),
        }
    }
}

/// Hosts that only serve sign-in pages.
const SIGN_IN_HOSTS: &[&str] = &[
    "login.microsoftonline.com",
    "login.microsoft.com",
    "login.live.com",
    "login.windows.net",
    "accounts.google.com",
    "id.atlassian.com",
    "auth.atlassian.com",
    "signin.aws.amazon.com",
    "login.salesforce.com",
    "appleid.apple.com",
    "idmsa.apple.com",
];

/// Identity providers hosted per tenant.
const SIGN_IN_HOST_SUFFIXES: &[&str] = &[".okta.com", ".auth0.com", ".onelogin.com"];

/// First host labels that name a sign-in service (`login.example.com`).
const SIGN_IN_HOST_LABELS: &[&str] = &[
    "login", "signin", "sign-in", "auth", "sso", "accounts", "account", "id", "idp", "adfs",
];

/// Path segments of sign-in pages.
const SIGN_IN_PATH_SEGMENTS: &[&str] = &[
    "login", "signin", "sign-in", "sso", "saml", "saml2", "oauth", "oauth2", "adfs", "_forms",
];

/// Phrases of sign-in page titles (matched as whole words, any case).
const SIGN_IN_TITLE_PHRASES: &[&str] = &[
    "sign in",
    "sign-in",
    "signin",
    "sign on",
    "sign-on",
    "log in",
    "log-in",
    "login",
    "authentication required",
    "authenticate",
    "iniciar sesión",
    "inicio de sesión",
];

fn without_www(host: &str) -> &str {
    host.strip_prefix("www.").unwrap_or(host)
}

fn is_sign_in_host(host: &str) -> bool {
    let host = host.to_ascii_lowercase();
    let first_label = host.split('.').next().unwrap_or("");
    SIGN_IN_HOSTS.contains(&host.as_str())
        || SIGN_IN_HOST_SUFFIXES
            .iter()
            .any(|suffix| host.ends_with(suffix))
        || SIGN_IN_HOST_LABELS.contains(&first_label)
}

fn is_sign_in_path(path: &str) -> bool {
    path.split('/').any(|segment| {
        let segment = segment.to_ascii_lowercase();
        SIGN_IN_PATH_SEGMENTS.contains(&segment.as_str())
    })
}

/// Whether `phrase` appears in `text` (lowercase) as whole words.
fn contains_words(text: &str, phrase: &str) -> bool {
    text.match_indices(phrase).any(|(start, matched)| {
        let before = text[..start].chars().next_back();
        let after = text[start + matched.len()..].chars().next();
        !before.is_some_and(char::is_alphanumeric) && !after.is_some_and(char::is_alphanumeric)
    })
}

fn is_sign_in_title(title: &str) -> bool {
    let title = title.to_lowercase();
    SIGN_IN_TITLE_PHRASES
        .iter()
        .any(|phrase| contains_words(&title, phrase))
}

/// Whether the fetch ended on a sign-in page instead of the linked page:
/// the final host differs from the original one (ignoring `www.`) and the
/// final page looks like a sign-in page (known identity host, sign-in path
/// or a "Sign in"-like title). Its title is then never shown.
pub fn is_sign_in_redirect(original: &Url, final_url: &Url, title: Option<&str>) -> bool {
    let (Some(original_host), Some(final_host)) = (original.host_str(), final_url.host_str())
    else {
        return false;
    };
    if without_www(original_host) == without_www(final_host) {
        return false;
    }
    is_sign_in_host(final_host)
        || is_sign_in_path(final_url.path())
        || title.is_some_and(is_sign_in_title)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(raw: &str) -> Url {
        Url::parse(raw).expect("url")
    }

    #[test]
    fn content_hash_ids_are_lowercase_hex_only() {
        let hash = ContentHash::of(b"abc");
        assert_eq!(
            hash.as_str(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(ContentHash::parse(hash.as_str()), Some(hash.clone()));
        for bad in [
            "",
            "../../etc/passwd",
            &hash.as_str().to_uppercase(),
            &format!("{}0", hash.as_str()),
            &hash.as_str()[1..],
            &format!("{}/", &hash.as_str()[1..]),
            &format!("{}g", &hash.as_str()[1..]),
        ] {
            assert_eq!(ContentHash::parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn sniffs_allowed_favicon_formats_only() {
        let png = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0];
        assert_eq!(FaviconFormat::sniff(&png), Some(FaviconFormat::Png));
        assert_eq!(
            FaviconFormat::sniff(&[0, 0, 1, 0, 1, 0, 16, 16]),
            Some(FaviconFormat::Ico)
        );
        assert_eq!(FaviconFormat::sniff(&[0, 0, 1, 0, 0, 0]), None);
        assert_eq!(FaviconFormat::sniff(&[0, 0, 2, 0, 1, 0]), None);
        assert_eq!(
            FaviconFormat::sniff(&[0xFF, 0xD8, 0xFF, 0xE0]),
            Some(FaviconFormat::Jpeg)
        );
        assert_eq!(FaviconFormat::sniff(b"GIF89a.."), Some(FaviconFormat::Gif));
        assert_eq!(
            FaviconFormat::sniff(b"RIFF\0\0\0\0WEBPVP8 "),
            Some(FaviconFormat::Webp)
        );
        assert_eq!(
            FaviconFormat::sniff(b"<svg xmlns=\"http://www.w3.org/2000/svg\"/>"),
            None
        );
        assert_eq!(FaviconFormat::sniff(b"<?xml version=\"1.0\"?><svg/>"), None);
        assert_eq!(
            FaviconFormat::sniff(b"<!doctype html><title>Sign in</title>"),
            None
        );
        assert_eq!(FaviconFormat::sniff(&[]), None);
        assert_eq!(FaviconFormat::Ico.mime(), "image/x-icon");
    }

    #[test]
    fn accepts_favicons_within_the_size_limit() {
        let mut png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
        assert_eq!(accept_favicon(&png), Some(FaviconFormat::Png));
        png.resize(MAX_FAVICON_BYTES + 1, 0);
        assert_eq!(accept_favicon(&png), None);
        assert_eq!(accept_favicon(&[]), None);
    }

    #[test]
    fn freshness_depends_on_the_outcome() {
        let fetched = CachedPreview {
            fetched_at: 1_000,
            outcome: PreviewOutcome::Fetched(LinkPreview::empty(&url("https://a.example/"))),
        };
        assert!(fetched.is_fresh(1_000 + SUCCESS_TTL_SECS - 1));
        assert!(!fetched.is_fresh(1_000 + SUCCESS_TTL_SECS));
        assert!(!fetched.is_fresh(999));
        let failed = CachedPreview {
            fetched_at: 1_000,
            outcome: PreviewOutcome::Failed,
        };
        assert!(failed.is_fresh(1_000 + FAILURE_TTL_SECS - 1));
        assert!(!failed.is_fresh(1_000 + FAILURE_TTL_SECS));
        assert_eq!(
            failed.preview_for(&url("https://a.example/x")).final_url,
            "https://a.example/x"
        );
    }

    #[test]
    fn detects_sign_in_walls_on_another_host() {
        let sharepoint = url("https://contoso.sharepoint.com/sites/team/Shared%20Documents");
        assert!(is_sign_in_redirect(
            &sharepoint,
            &url("https://login.microsoftonline.com/common/oauth2/authorize?client_id=x"),
            Some("Sign in to your account")
        ));
        assert!(is_sign_in_redirect(
            &url("https://docs.google.com/document/d/abc/edit"),
            &url("https://accounts.google.com/v3/signin/identifier"),
            Some("Google Docs")
        ));
        assert!(is_sign_in_redirect(
            &url("https://wiki.example.com/page"),
            &url("https://example.okta.com/app/x"),
            None
        ));
        assert!(is_sign_in_redirect(
            &url("https://tool.example.com/board"),
            &url("https://identity.example.net/portal/login?next=/board"),
            None
        ));
        assert!(is_sign_in_redirect(
            &url("https://tool.example.com/board"),
            &url("https://portal.example.net/start"),
            Some("Log in · Portal")
        ));
        assert!(is_sign_in_redirect(
            &url("https://tool.example.com/board"),
            &url("https://portal.example.net/start"),
            Some("Iniciar sesión")
        ));
    }

    #[test]
    fn keeps_titles_of_ordinary_redirects() {
        // Same host (ignoring www.): never a sign-in wall, whatever the title.
        assert!(!is_sign_in_redirect(
            &url("https://example.com/a"),
            &url("https://www.example.com/login"),
            Some("Sign in")
        ));
        // A shortener to an article.
        assert!(!is_sign_in_redirect(
            &url("https://bit.ly/abc"),
            &url("https://news.example.org/authors/jane"),
            Some("Blogging tips from Jane")
        ));
        assert!(!is_sign_in_redirect(
            &url("https://youtu.be/xyz"),
            &url("https://www.youtube.com/watch?v=xyz"),
            Some("A video about logins and loggers")
        ));
    }
}
