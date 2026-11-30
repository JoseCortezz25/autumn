//! The network side of link previews (`ureq`, blocking; called from the
//! blocking pool). One GET per call: redirects are returned to the service,
//! which checks each target (`url_policy::next_redirect`) before following.
//!
//! The resolver refuses any host that resolves to a non-public address, and
//! the connection only ever uses the addresses it returned, so a name that
//! points at the local network (or rebinds to it between two lookups) is
//! never contacted. No proxy (it would resolve names itself), no cookies
//! (the crate's cookie feature is off), no credentials, a generic
//! User-Agent, about 5 s connect and read timeouts.

use crate::features::link_previews::ports::{BodyKind, FetchError, FetchedResponse, PageFetcher};
use crate::features::link_previews::url_policy::is_blocked_ip;
use std::io::{self, Read};
use std::time::Duration;
use tauri::Url;
use ureq::Agent;
use ureq::config::Config;
use ureq::http::Uri;
use ureq::unversioned::resolver::{DefaultResolver, ResolvedSocketAddrs, Resolver};
use ureq::unversioned::transport::{DefaultConnector, NextTimeout};

/// Identifies the app generically; never carries user or machine data.
const USER_AGENT: &str = "Mozilla/5.0 (compatible; NotacionLinkPreview/1.0)";

const HTML_ACCEPT: &str = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1";
const IMAGE_ACCEPT: &str = "image/png,image/x-icon,image/jpeg,image/gif,image/webp;q=0.9";

/// Resolve, connect, response-header and body-read timeouts.
const STEP_TIMEOUT: Duration = Duration::from_secs(5);
/// Upper bound of one whole request.
const CALL_TIMEOUT: Duration = Duration::from_secs(12);

/// Resolves with the system resolver and refuses the host when any of its
/// addresses is not public (checked on every connection, so also after
/// every redirect).
#[derive(Debug, Default)]
struct PublicAddressResolver {
    inner: DefaultResolver,
}

impl Resolver for PublicAddressResolver {
    fn resolve(
        &self,
        uri: &Uri,
        config: &Config,
        timeout: NextTimeout,
    ) -> Result<ResolvedSocketAddrs, ureq::Error> {
        let addresses = self.inner.resolve(uri, config, timeout)?;
        if addresses.iter().any(|address| is_blocked_ip(address.ip())) {
            return Err(ureq::Error::Io(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "the host resolves to a non-public address",
            )));
        }
        Ok(addresses)
    }
}

pub struct HttpPageFetcher {
    agent: Agent,
}

impl HttpPageFetcher {
    pub fn new() -> Self {
        let config = Config::builder()
            .proxy(None)
            .max_redirects(0)
            .http_status_as_error(false)
            .user_agent(USER_AGENT)
            .timeout_resolve(Some(STEP_TIMEOUT))
            .timeout_connect(Some(STEP_TIMEOUT))
            .timeout_recv_response(Some(STEP_TIMEOUT))
            .timeout_recv_body(Some(STEP_TIMEOUT))
            .timeout_global(Some(CALL_TIMEOUT))
            .max_response_header_size(32 * 1024)
            .build();
        let agent = Agent::with_parts(
            config,
            DefaultConnector::default(),
            PublicAddressResolver::default(),
        );
        Self { agent }
    }
}

impl Default for HttpPageFetcher {
    fn default() -> Self {
        Self::new()
    }
}

fn is_blocked(error: &ureq::Error) -> bool {
    matches!(error, ureq::Error::Io(io) if io.kind() == io::ErrorKind::PermissionDenied)
}

impl PageFetcher for HttpPageFetcher {
    fn fetch(
        &self,
        url: &Url,
        kind: BodyKind,
        max_bytes: usize,
    ) -> Result<FetchedResponse, FetchError> {
        let accept = match kind {
            BodyKind::Html => HTML_ACCEPT,
            BodyKind::Image => IMAGE_ACCEPT,
        };
        let response = self
            .agent
            .get(url.as_str())
            .header("Accept", accept)
            .call()
            .map_err(|error| {
                if is_blocked(&error) {
                    FetchError::BlockedAddress
                } else {
                    FetchError::Network
                }
            })?;
        let header = |name: &str| {
            response
                .headers()
                .get(name)
                .and_then(|value| value.to_str().ok())
                .map(str::to_owned)
        };
        let mut fetched = FetchedResponse {
            status: response.status().as_u16(),
            location: header("location"),
            content_type: header("content-type"),
            ..FetchedResponse::default()
        };
        if !fetched.is_success() || !kind.wants_body(fetched.content_type.as_deref()) {
            return Ok(fetched);
        }
        let limit = u64::try_from(max_bytes)
            .unwrap_or(u64::MAX)
            .saturating_add(1);
        let mut body = Vec::new();
        response
            .into_body()
            .into_reader()
            .take(limit)
            .read_to_end(&mut body)
            .map_err(|_| FetchError::Network)?;
        if body.len() > max_bytes {
            body.truncate(max_bytes);
            fetched.is_truncated = true;
        }
        fetched.body = body;
        Ok(fetched)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The resolver refuses non-public addresses before any connection is
    /// made (no network traffic: loopback literals and `/etc/hosts` names).
    #[test]
    fn refuses_hosts_that_resolve_to_non_public_addresses() {
        let fetcher = HttpPageFetcher::new();
        for raw in [
            "http://127.0.0.1:9/",
            "http://[::1]:9/",
            "http://localhost:9/",
        ] {
            let url = Url::parse(raw).expect("url");
            assert_eq!(
                fetcher.fetch(&url, BodyKind::Html, 16),
                Err(FetchError::BlockedAddress),
                "{raw}"
            );
        }
    }
}
