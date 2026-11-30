//! Use case: the preview (title, favicon) of a link written in a note.
//!
//! Order of lookups: the in-memory cache, a fetch already in flight for the
//! same URL (joined, never repeated), the on-disk cache, then the network.
//! Successful previews are kept 7 days and failures 1 hour (`domain.rs`).
//! Everything here is blocking: the command runs it on the blocking pool.

use super::domain::{
    CachedPreview, ContentHash, LinkPreview, MAX_FAVICON_BYTES, MAX_HTML_BYTES, PreviewOutcome,
    accept_favicon, is_sign_in_redirect,
};
use super::html_meta::{PageMeta, extract_page_meta};
use super::ports::{BodyKind, FetchedResponse, PageFetcher, PreviewCache};
use super::url_policy::{cache_key, next_redirect, resolve_linked_url, validate_preview_url};
use crate::ipc::error::AppError;
use std::collections::HashMap;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::Url;

/// Previews kept in memory before stale ones are dropped.
const MAX_MEMORY_ENTRIES: usize = 512;

/// How long a caller waits for a fetch another caller started.
const IN_FLIGHT_WAIT: Duration = Duration::from_secs(60);

/// Favicon URLs tried for one page (its declared icon, then `/favicon.ico`).
const MAX_FAVICON_CANDIDATES: usize = 2;

const FAVICON_PATH: &str = "/favicon.ico";

/// Seconds since the Unix epoch (0 when the clock is before it).
pub fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs())
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

enum FlightState {
    Pending,
    Done(Option<LinkPreview>),
}

/// A fetch in progress that other callers for the same URL wait for.
struct InFlight {
    state: Mutex<FlightState>,
    ready: Condvar,
}

impl InFlight {
    fn new() -> Self {
        Self {
            state: Mutex::new(FlightState::Pending),
            ready: Condvar::new(),
        }
    }

    fn finish(&self, preview: Option<LinkPreview>) {
        let mut state = lock(&self.state);
        if matches!(*state, FlightState::Pending) {
            *state = FlightState::Done(preview);
        }
        self.ready.notify_all();
    }

    /// The leader's result (`None` when it gave none in time).
    fn wait(&self) -> Option<LinkPreview> {
        let state = lock(&self.state);
        let (state, _) = self
            .ready
            .wait_timeout_while(state, IN_FLIGHT_WAIT, |state| {
                matches!(state, FlightState::Pending)
            })
            .unwrap_or_else(PoisonError::into_inner);
        match &*state {
            FlightState::Done(preview) => preview.clone(),
            FlightState::Pending => None,
        }
    }
}

pub struct LinkPreviewService {
    fetcher: Arc<dyn PageFetcher>,
    cache: Arc<dyn PreviewCache>,
    memory: Mutex<HashMap<String, CachedPreview>>,
    in_flight: Mutex<HashMap<String, Arc<InFlight>>>,
}

/// Ends a flight however the leader leaves (also on a panic): waiters wake
/// and the URL can be fetched again.
struct FlightGuard<'a> {
    service: &'a LinkPreviewService,
    key: &'a str,
    flight: Arc<InFlight>,
}

impl Drop for FlightGuard<'_> {
    fn drop(&mut self) {
        lock(&self.service.in_flight).remove(self.key);
        self.flight.finish(None);
    }
}

impl LinkPreviewService {
    pub fn new(fetcher: Arc<dyn PageFetcher>, cache: Arc<dyn PreviewCache>) -> Self {
        Self {
            fetcher,
            cache,
            memory: Mutex::new(HashMap::new()),
            in_flight: Mutex::new(HashMap::new()),
        }
    }

    /// The preview of `raw_url` now.
    pub fn get_preview(&self, raw_url: &str) -> Result<LinkPreview, AppError> {
        self.get_preview_at(raw_url, unix_now())
    }

    /// The preview of `raw_url` at time `now` (Unix seconds). Invalid or
    /// local URLs fail with `validation_failed` before any network access;
    /// a page that cannot be fetched gives an empty preview.
    pub fn get_preview_at(&self, raw_url: &str, now: u64) -> Result<LinkPreview, AppError> {
        let url = validate_preview_url(raw_url)
            .map_err(|reason| AppError::validation(reason.message()))?;
        let key = cache_key(&url);
        if let Some(cached) = self.fresh_in_memory(&key, now) {
            return Ok(cached.preview_for(&url));
        }
        let (flight, is_leader) = self.join_flight(&key);
        if !is_leader {
            return Ok(flight.wait().unwrap_or_else(|| LinkPreview::empty(&url)));
        }
        let guard = FlightGuard {
            service: self,
            key: &key,
            flight,
        };
        let cached = self.load_or_fetch(&url, &key, now);
        self.remember(&key, cached.clone(), now);
        let preview = cached.preview_for(&url);
        guard.flight.finish(Some(preview.clone()));
        drop(guard);
        Ok(preview)
    }

    fn fresh_in_memory(&self, key: &str, now: u64) -> Option<CachedPreview> {
        lock(&self.memory)
            .get(key)
            .filter(|cached| cached.is_fresh(now))
            .cloned()
    }

    /// The flight for `key`, and whether this caller started it.
    fn join_flight(&self, key: &str) -> (Arc<InFlight>, bool) {
        let mut flights = lock(&self.in_flight);
        if let Some(flight) = flights.get(key) {
            return (flight.clone(), false);
        }
        let flight = Arc::new(InFlight::new());
        flights.insert(key.to_owned(), flight.clone());
        (flight, true)
    }

    fn remember(&self, key: &str, cached: CachedPreview, now: u64) {
        let mut memory = lock(&self.memory);
        if memory.len() >= MAX_MEMORY_ENTRIES {
            memory.retain(|_, entry| entry.is_fresh(now));
            if memory.len() >= MAX_MEMORY_ENTRIES {
                memory.clear();
            }
        }
        memory.insert(key.to_owned(), cached);
    }

    fn load_or_fetch(&self, url: &Url, key: &str, now: u64) -> CachedPreview {
        let hash = ContentHash::of(key.as_bytes());
        if let Some(cached) = self.cache.load(&hash).filter(|cached| cached.is_fresh(now)) {
            return cached;
        }
        let cached = CachedPreview {
            fetched_at: now,
            outcome: fetch_preview(self.fetcher.as_ref(), self.cache.as_ref(), url),
        };
        self.cache.store(&hash, key, &cached);
        cached
    }
}

/// GETs `url`, following at most `MAX_REDIRECTS` redirects, each target
/// checked by the URL policy before it is requested. Returns the final URL
/// and its response, or `None` when a step failed or was refused.
fn fetch_following(
    fetcher: &dyn PageFetcher,
    url: &Url,
    kind: BodyKind,
    max_bytes: usize,
) -> Option<(Url, FetchedResponse)> {
    let mut current = url.clone();
    let mut hops = 0;
    loop {
        let response = fetcher.fetch(&current, kind, max_bytes).ok()?;
        if !response.is_redirect() {
            return Some((current, response));
        }
        hops += 1;
        current = next_redirect(&current, response.location.as_deref()?, hops).ok()?;
    }
}

/// The favicon URLs to try: the page's first non-SVG icon, then
/// `/favicon.ico` of the final page. For a sign-in wall, only the original
/// site's `/favicon.ico` (never the identity provider's icon).
fn favicon_candidates(
    original: &Url,
    final_url: &Url,
    meta: &PageMeta,
    is_sign_in: bool,
) -> Vec<Url> {
    let mut candidates: Vec<Url> = Vec::new();
    if is_sign_in {
        candidates.extend(resolve_linked_url(original, FAVICON_PATH).ok());
        return candidates;
    }
    let declared = meta
        .icons
        .iter()
        .filter(|icon| !icon.is_svg())
        .find_map(|icon| resolve_linked_url(final_url, &icon.href).ok());
    candidates.extend(declared);
    if let Ok(fallback) = resolve_linked_url(final_url, FAVICON_PATH)
        && !candidates.contains(&fallback)
    {
        candidates.push(fallback);
    }
    candidates.truncate(MAX_FAVICON_CANDIDATES);
    candidates
}

/// Favicon bytes at `url` when they are a small PNG/ICO/JPEG/GIF/WebP.
fn fetch_favicon(fetcher: &dyn PageFetcher, url: &Url) -> Option<Vec<u8>> {
    let (_, response) = fetch_following(fetcher, url, BodyKind::Image, MAX_FAVICON_BYTES)?;
    if !response.is_success() || response.is_truncated {
        return None;
    }
    accept_favicon(&response.body)?;
    Some(response.body)
}

/// Fetches the page at `url` (and its favicon) and builds its preview.
pub fn fetch_preview(
    fetcher: &dyn PageFetcher,
    cache: &dyn PreviewCache,
    url: &Url,
) -> PreviewOutcome {
    let Some((final_url, page)) = fetch_following(fetcher, url, BodyKind::Html, MAX_HTML_BYTES)
    else {
        return PreviewOutcome::Failed;
    };
    if !page.is_success() {
        return PreviewOutcome::Failed;
    }
    let meta = if page.body.is_empty() {
        PageMeta::default()
    } else {
        extract_page_meta(&String::from_utf8_lossy(&page.body))
    };
    let title = meta.best_title();
    let is_sign_in = is_sign_in_redirect(url, &final_url, title.as_deref());
    let favicon = favicon_candidates(url, &final_url, &meta, is_sign_in)
        .iter()
        .find_map(|candidate| fetch_favicon(fetcher, candidate))
        .and_then(|bytes| cache.store_favicon(&bytes));
    PreviewOutcome::Fetched(LinkPreview {
        title: if is_sign_in { None } else { title },
        favicon,
        final_url: final_url.as_str().to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::link_previews::domain::{FAILURE_TTL_SECS, SUCCESS_TTL_SECS};
    use crate::features::link_previews::ports::FetchError;
    use crate::ipc::error::ErrorCode;
    use std::sync::mpsc;

    fn png(seed: u8) -> Vec<u8> {
        let mut bytes = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
        bytes.extend_from_slice(&[seed; 16]);
        bytes
    }

    fn page(html: &str) -> FetchedResponse {
        FetchedResponse {
            status: 200,
            content_type: Some("text/html; charset=utf-8".into()),
            body: html.as_bytes().to_vec(),
            ..FetchedResponse::default()
        }
    }

    fn image(bytes: Vec<u8>) -> FetchedResponse {
        FetchedResponse {
            status: 200,
            content_type: Some("image/png".into()),
            body: bytes,
            ..FetchedResponse::default()
        }
    }

    fn redirect(location: &str) -> FetchedResponse {
        FetchedResponse {
            status: 302,
            location: Some(location.into()),
            ..FetchedResponse::default()
        }
    }

    fn status(code: u16) -> FetchedResponse {
        FetchedResponse {
            status: code,
            ..FetchedResponse::default()
        }
    }

    /// Holds requests until it opens; reports the first request that enters.
    struct Gate {
        is_open: Mutex<bool>,
        opened: Condvar,
        entered: Mutex<Option<mpsc::Sender<()>>>,
    }

    impl Gate {
        fn open(&self) {
            *lock(&self.is_open) = true;
            self.opened.notify_all();
        }
    }

    /// Answers from a table of URLs; records every request. An optional gate
    /// holds every request until it opens.
    #[derive(Default)]
    struct FakeFetcher {
        responses: HashMap<String, Result<FetchedResponse, FetchError>>,
        requests: Mutex<Vec<String>>,
        gate: Option<Gate>,
    }

    impl FakeFetcher {
        fn with(responses: &[(&str, FetchedResponse)]) -> Self {
            Self {
                responses: responses
                    .iter()
                    .map(|(url, response)| ((*url).to_owned(), Ok(response.clone())))
                    .collect(),
                ..Self::default()
            }
        }

        fn requests(&self) -> Vec<String> {
            lock(&self.requests).clone()
        }
    }

    impl PageFetcher for FakeFetcher {
        fn fetch(
            &self,
            url: &Url,
            kind: BodyKind,
            max_bytes: usize,
        ) -> Result<FetchedResponse, FetchError> {
            lock(&self.requests).push(url.as_str().to_owned());
            if let Some(gate) = &self.gate {
                if let Some(sender) = lock(&gate.entered).take() {
                    let _ = sender.send(());
                }
                let state = lock(&gate.is_open);
                drop(
                    gate.opened
                        .wait_while(state, |is_open| !*is_open)
                        .unwrap_or_else(PoisonError::into_inner),
                );
            }
            let mut response = self
                .responses
                .get(url.as_str())
                .cloned()
                .unwrap_or(Err(FetchError::Network))?;
            if !kind.wants_body(response.content_type.as_deref()) {
                response.body.clear();
            }
            if response.body.len() > max_bytes {
                response.body.truncate(max_bytes);
                response.is_truncated = true;
            }
            Ok(response)
        }
    }

    #[derive(Default)]
    struct MemoryCache {
        entries: Mutex<HashMap<ContentHash, (String, CachedPreview)>>,
        favicons: Mutex<HashMap<ContentHash, Vec<u8>>>,
    }

    impl PreviewCache for MemoryCache {
        fn load(&self, key: &ContentHash) -> Option<CachedPreview> {
            lock(&self.entries)
                .get(key)
                .map(|(_, cached)| cached.clone())
        }

        fn store(&self, key: &ContentHash, url: &str, preview: &CachedPreview) {
            lock(&self.entries).insert(key.clone(), (url.to_owned(), preview.clone()));
        }

        fn store_favicon(&self, bytes: &[u8]) -> Option<ContentHash> {
            accept_favicon(bytes)?;
            let id = ContentHash::of(bytes);
            lock(&self.favicons).insert(id.clone(), bytes.to_vec());
            Some(id)
        }

        fn load_favicon(&self, id: &ContentHash) -> Option<Vec<u8>> {
            lock(&self.favicons).get(id).cloned()
        }
    }

    fn service(fetcher: FakeFetcher) -> (LinkPreviewService, Arc<FakeFetcher>, Arc<MemoryCache>) {
        let fetcher = Arc::new(fetcher);
        let cache = Arc::new(MemoryCache::default());
        (
            LinkPreviewService::new(fetcher.clone(), cache.clone()),
            fetcher,
            cache,
        )
    }

    const NOW: u64 = 1_700_000_000;

    #[test]
    fn previews_a_page_with_its_og_title_and_declared_icon() {
        let (service, fetcher, cache) = service(FakeFetcher::with(&[
            (
                "https://example.com/post",
                page(
                    r#"<head><title>Plain</title><meta property="og:title" content="A &amp; B"><link rel="icon" href="/static/icon.png"></head>"#,
                ),
            ),
            ("https://example.com/static/icon.png", image(png(1))),
        ]));
        let preview = service
            .get_preview_at("https://Example.com/post#intro", NOW)
            .expect("preview");
        assert_eq!(preview.title.as_deref(), Some("A & B"));
        assert_eq!(preview.final_url, "https://example.com/post");
        let favicon = preview.favicon.clone().expect("favicon");
        assert_eq!(cache.load_favicon(&favicon), Some(png(1)));
        assert_eq!(
            fetcher.requests(),
            vec![
                "https://example.com/post",
                "https://example.com/static/icon.png"
            ]
        );

        // Cached: no second request (memory, then disk on a fresh service).
        assert_eq!(
            service
                .get_preview_at("https://example.com/post", NOW + 5)
                .expect("again"),
            preview
        );
        assert_eq!(fetcher.requests().len(), 2);
        let disk_only = LinkPreviewService::new(fetcher.clone(), cache.clone());
        assert_eq!(
            disk_only
                .get_preview_at("https://example.com/post", NOW + 10)
                .expect("disk"),
            preview
        );
        assert_eq!(fetcher.requests().len(), 2);
    }

    #[test]
    fn falls_back_to_favicon_ico_and_never_uses_svg_or_html_icons() {
        let (service, fetcher, _) = service(FakeFetcher::with(&[
            (
                "https://svg.example/",
                page(r#"<link rel="icon" href="/icon.svg"><title>Svg site</title>"#),
            ),
            ("https://svg.example/favicon.ico", image(png(2))),
            (
                "https://login-icon.example/",
                page(r#"<link rel="icon" href="/icon.png"><title>t</title>"#),
            ),
            (
                "https://login-icon.example/icon.png",
                page("<title>Sign in</title>"),
            ),
            ("https://login-icon.example/favicon.ico", status(404)),
        ]));
        let preview = service
            .get_preview_at("https://svg.example/", NOW)
            .expect("svg");
        assert!(preview.favicon.is_some());
        assert!(!fetcher.requests().iter().any(|url| url.ends_with(".svg")));

        let preview = service
            .get_preview_at("https://login-icon.example/", NOW)
            .expect("html icon");
        assert_eq!(preview.title.as_deref(), Some("t"));
        assert_eq!(preview.favicon, None);
    }

    #[test]
    fn follows_at_most_three_checked_redirects() {
        let (service, fetcher, _) = service(FakeFetcher::with(&[
            ("https://short.example/a", redirect("https://hop1.example/")),
            ("https://hop1.example/", redirect("/two")),
            (
                "https://hop1.example/two",
                redirect("https://final.example/page"),
            ),
            ("https://final.example/page", page("<title>Final</title>")),
            ("https://loop.example/0", redirect("/1")),
            ("https://loop.example/1", redirect("/2")),
            ("https://loop.example/2", redirect("/3")),
            ("https://loop.example/3", redirect("/4")),
            ("https://loop.example/4", page("<title>Too far</title>")),
        ]));
        let preview = service
            .get_preview_at("https://short.example/a", NOW)
            .expect("redirects");
        assert_eq!(preview.title.as_deref(), Some("Final"));
        assert_eq!(preview.final_url, "https://final.example/page");

        let preview = service
            .get_preview_at("https://loop.example/0", NOW)
            .expect("loop");
        assert_eq!(preview.title, None);
        assert!(
            !fetcher
                .requests()
                .contains(&"https://loop.example/4".to_owned())
        );
    }

    #[test]
    fn a_redirect_to_the_local_network_is_never_followed() {
        let (service, fetcher, _) = service(FakeFetcher::with(&[
            (
                "https://evil.example/",
                redirect("http://169.254.169.254/latest/meta-data/"),
            ),
            (
                "https://evil2.example/",
                redirect("http://localhost:8080/admin"),
            ),
            ("https://evil3.example/", redirect("http://0x7f.1/")),
        ]));
        for start in [
            "https://evil.example/",
            "https://evil2.example/",
            "https://evil3.example/",
        ] {
            let preview = service.get_preview_at(start, NOW).expect("preview");
            assert_eq!(preview.title, None);
            assert_eq!(preview.favicon, None);
        }
        assert_eq!(
            fetcher.requests(),
            vec![
                "https://evil.example/",
                "https://evil2.example/",
                "https://evil3.example/"
            ]
        );
    }

    #[test]
    fn a_sign_in_wall_gives_no_title_and_the_site_icon() {
        let (service, fetcher, _) = service(FakeFetcher::with(&[
            (
                "https://contoso.sharepoint.com/sites/x",
                redirect("https://login.microsoftonline.com/common/oauth2/authorize?x=1"),
            ),
            (
                "https://login.microsoftonline.com/common/oauth2/authorize?x=1",
                page(
                    r#"<title>Sign in to your account</title><link rel="icon" href="https://login.microsoftonline.com/ms.ico">"#,
                ),
            ),
            ("https://contoso.sharepoint.com/favicon.ico", image(png(3))),
        ]));
        let preview = service
            .get_preview_at("https://contoso.sharepoint.com/sites/x", NOW)
            .expect("preview");
        assert_eq!(preview.title, None);
        assert!(preview.favicon.is_some());
        assert!(!fetcher.requests().iter().any(|url| url.ends_with("ms.ico")));
    }

    #[test]
    fn invalid_urls_fail_before_any_request() {
        let (service, fetcher, _) = service(FakeFetcher::default());
        for raw in [
            "file:///etc/passwd",
            "http://127.0.0.1/",
            "https://u:p@example.com/",
            "nope",
        ] {
            let error = service.get_preview_at(raw, NOW).expect_err(raw);
            assert_eq!(error.code, ErrorCode::ValidationFailed);
            assert!(!error.message.contains(raw));
        }
        assert!(fetcher.requests().is_empty());
    }

    #[test]
    fn failures_are_retried_after_an_hour_and_successes_after_a_week() {
        let (service, fetcher, _) = service(FakeFetcher::with(&[(
            "https://ok.example/",
            page("<title>Ok</title>"),
        )]));
        let failed = service
            .get_preview_at("https://down.example/", NOW)
            .expect("failed");
        assert_eq!(
            failed,
            LinkPreview::empty(&Url::parse("https://down.example/").expect("url"))
        );
        service
            .get_preview_at("https://down.example/", NOW + FAILURE_TTL_SECS - 1)
            .expect("cached");
        let count = |target: &str| {
            fetcher
                .requests()
                .iter()
                .filter(|url| url.as_str() == target)
                .count()
        };
        assert_eq!(count("https://down.example/"), 1);
        service
            .get_preview_at("https://down.example/", NOW + FAILURE_TTL_SECS)
            .expect("retry");
        assert_eq!(count("https://down.example/"), 2);

        service
            .get_preview_at("https://ok.example/", NOW)
            .expect("ok");
        service
            .get_preview_at("https://ok.example/", NOW + SUCCESS_TTL_SECS - 1)
            .expect("cached");
        assert_eq!(count("https://ok.example/"), 1);
        service
            .get_preview_at("https://ok.example/", NOW + SUCCESS_TTL_SECS)
            .expect("refresh");
        assert_eq!(count("https://ok.example/"), 2);
    }

    #[test]
    fn concurrent_requests_for_one_url_share_a_single_fetch() {
        let (entered_sender, entered) = mpsc::channel();
        let mut fetcher =
            FakeFetcher::with(&[("https://slow.example/", page("<title>Slow</title>"))]);
        fetcher.gate = Some(Gate {
            is_open: Mutex::new(false),
            opened: Condvar::new(),
            entered: Mutex::new(Some(entered_sender)),
        });
        let (service, fetcher, _) = service(fetcher);
        let service = Arc::new(service);

        let first = {
            let service = service.clone();
            std::thread::spawn(move || service.get_preview_at("https://slow.example/", NOW))
        };
        entered.recv().expect("the first fetch started");
        let second = {
            let service = service.clone();
            std::thread::spawn(move || service.get_preview_at("https://slow.example/#again", NOW))
        };
        std::thread::sleep(Duration::from_millis(50));
        if let Some(gate) = &fetcher.gate {
            gate.open();
        }
        let first = first.join().expect("first thread").expect("first");
        let second = second.join().expect("second thread").expect("second");
        assert_eq!(first.title.as_deref(), Some("Slow"));
        assert_eq!(second, first);
        let pages = fetcher
            .requests()
            .iter()
            .filter(|url| url.as_str() == "https://slow.example/")
            .count();
        assert_eq!(pages, 1);
    }

    #[test]
    fn non_html_pages_and_errors() {
        let (service, _, _) = service(FakeFetcher::with(&[
            (
                "https://files.example/report.pdf",
                FetchedResponse {
                    status: 200,
                    content_type: Some("application/pdf".into()),
                    body: b"%PDF-1.7".to_vec(),
                    ..FetchedResponse::default()
                },
            ),
            ("https://files.example/favicon.ico", image(png(4))),
            ("https://gone.example/", status(404)),
        ]));
        let pdf = service
            .get_preview_at("https://files.example/report.pdf", NOW)
            .expect("pdf");
        assert_eq!(pdf.title, None);
        assert!(pdf.favicon.is_some());
        let gone = service
            .get_preview_at("https://gone.example/", NOW)
            .expect("gone");
        assert_eq!(gone.title, None);
        assert_eq!(gone.favicon, None);
    }
}
