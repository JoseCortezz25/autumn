//! Which URLs a link preview may fetch. Note Markdown is untrusted (AI agents
//! write it through MCP), so rendering a note must never become a way to
//! probe the local network: only `http`/`https` URLs without credentials,
//! within a length limit, whose host is a public name or a public address.
//! Every redirect is checked again, and the HTTP adapter refuses any
//! connection whose resolved addresses are not public (`is_blocked_ip`).
//!
//! Hosts are parsed with the WHATWG URL rules (`tauri::Url`), which already
//! turn decimal, octal and hex IPv4 forms (`2130706433`, `0x7f.1`) into the
//! dotted address, so they are checked like any other literal address.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use tauri::Url;

/// Longest URL accepted, in bytes.
pub const MAX_URL_BYTES: usize = 2048;

/// Redirects followed for one fetch (each one checked again).
pub const MAX_REDIRECTS: u32 = 3;

/// Host names that only ever mean this machine or the local network.
const LOCAL_HOST_NAMES: &[&str] = &["localhost"];

/// Suffixes of names reserved for local or private networks.
const LOCAL_HOST_SUFFIXES: &[&str] = &[
    ".localhost",
    ".local",
    ".internal",
    ".intranet",
    ".lan",
    ".home.arpa",
];

/// Why a URL may not be fetched.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UrlRejection {
    TooLong,
    Unparsable,
    UnsupportedScheme,
    HasCredentials,
    MissingHost,
    LocalHost,
    BlockedAddress,
    TooManyRedirects,
}

impl UrlRejection {
    /// Safe, user-facing summary (never echoes the URL).
    pub fn message(self) -> &'static str {
        match self {
            Self::TooLong => "The link is too long to preview.",
            Self::Unparsable => "The link is not a valid URL.",
            Self::UnsupportedScheme => "Only http and https links can be previewed.",
            Self::HasCredentials => "Links with a user name or password are not previewed.",
            Self::MissingHost => "The link has no host.",
            Self::LocalHost | Self::BlockedAddress => {
                "Links to this computer or the local network are not previewed."
            }
            Self::TooManyRedirects => "The link redirects too many times.",
        }
    }
}

/// Validates a URL written in a note and returns it parsed, without its
/// fragment (never sent to a server).
pub fn validate_preview_url(raw: &str) -> Result<Url, UrlRejection> {
    let trimmed = raw.trim();
    if trimmed.len() > MAX_URL_BYTES {
        return Err(UrlRejection::TooLong);
    }
    let url = Url::parse(trimmed).map_err(|_| UrlRejection::Unparsable)?;
    validate_url(url)
}

/// The policy for an already parsed URL (the first one or a redirect target).
fn validate_url(mut url: Url) -> Result<Url, UrlRejection> {
    if url.as_str().len() > MAX_URL_BYTES {
        return Err(UrlRejection::TooLong);
    }
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err(UrlRejection::UnsupportedScheme);
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(UrlRejection::HasCredentials);
    }
    let host = url.host_str().ok_or(UrlRejection::MissingHost)?;
    match literal_address(host) {
        Some(address) if is_blocked_ip(address) => return Err(UrlRejection::BlockedAddress),
        Some(_) => {}
        None if is_local_name(host) => return Err(UrlRejection::LocalHost),
        None => {}
    }
    url.set_fragment(None);
    Ok(url)
}

/// The address of an IP-literal host (`[::1]` for IPv6). WHATWG parsing has
/// already written every IPv4 form (decimal, octal, hex) as a dotted address.
fn literal_address(host: &str) -> Option<IpAddr> {
    if let Some(inner) = host
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'))
    {
        return inner.parse::<Ipv6Addr>().ok().map(IpAddr::V6);
    }
    host.parse::<Ipv4Addr>().ok().map(IpAddr::V4)
}

/// `localhost`, names under local-only suffixes, and single-label names
/// (resolved through the local search domains, never public sites).
fn is_local_name(name: &str) -> bool {
    let name = name.trim_end_matches('.').to_ascii_lowercase();
    name.is_empty()
        || !name.contains('.')
        || LOCAL_HOST_NAMES.contains(&name.as_str())
        || LOCAL_HOST_SUFFIXES
            .iter()
            .any(|suffix| name.ends_with(suffix))
}

/// The target of a redirect from `current` (its `Location` header), checked
/// like the first URL. `hops` counts the redirects followed so far,
/// including this one.
pub fn next_redirect(current: &Url, location: &str, hops: u32) -> Result<Url, UrlRejection> {
    if hops > MAX_REDIRECTS {
        return Err(UrlRejection::TooManyRedirects);
    }
    if location.len() > MAX_URL_BYTES {
        return Err(UrlRejection::TooLong);
    }
    let target = current
        .join(location.trim())
        .map_err(|_| UrlRejection::Unparsable)?;
    validate_url(target)
}

/// A URL a page links to (an icon), resolved against the page and checked.
pub fn resolve_linked_url(page: &Url, href: &str) -> Result<Url, UrlRejection> {
    if href.len() > MAX_URL_BYTES {
        return Err(UrlRejection::TooLong);
    }
    let target = page
        .join(href.trim())
        .map_err(|_| UrlRejection::Unparsable)?;
    validate_url(target)
}

/// The cache key of a validated URL: its normalized form (lowercase scheme
/// and host, default port dropped, no fragment).
pub fn cache_key(url: &Url) -> String {
    url.as_str().to_owned()
}

/// Whether a connection to `address` is refused: anything that is not a
/// public unicast address (loopback, private, link-local, CGNAT, multicast,
/// unspecified, documentation, benchmarking, reserved, IPv6 ULA...).
/// IPv6 forms that embed an IPv4 address are judged by that address.
pub fn is_blocked_ip(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(v4) => is_blocked_ipv4(v4),
        IpAddr::V6(v6) => is_blocked_ipv6(v6),
    }
}

fn is_blocked_ipv4(address: Ipv4Addr) -> bool {
    let [a, b, c, _] = address.octets();
    a == 0 // "this network", unspecified
        || a == 10 // private
        || (a == 100 && (64..=127).contains(&b)) // CGNAT (100.64.0.0/10)
        || a == 127 // loopback
        || (a == 169 && b == 254) // link-local
        || (a == 172 && (16..=31).contains(&b)) // private
        || (a == 192 && b == 0 && c == 0) // IETF protocol assignments
        || (a == 192 && b == 0 && c == 2) // documentation
        || (a == 192 && b == 88 && c == 99) // 6to4 relay anycast
        || (a == 192 && b == 168) // private
        || (a == 198 && (b == 18 || b == 19)) // benchmarking
        || (a == 198 && b == 51 && c == 100) // documentation
        || (a == 203 && b == 0 && c == 113) // documentation
        || a >= 224 // multicast (224/4), reserved (240/4), broadcast
}

fn is_blocked_ipv6(address: Ipv6Addr) -> bool {
    let segments = address.segments();
    // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible (::a.b.c.d).
    if let Some(v4) = address.to_ipv4_mapped() {
        return is_blocked_ipv4(v4);
    }
    if segments[..6] == [0, 0, 0, 0, 0, 0] {
        // `::`, `::1` and the deprecated IPv4-compatible form.
        return true;
    }
    // NAT64 well-known prefix (64:ff9b::/96): the embedded IPv4 address.
    if segments[..6] == [0x64, 0xff9b, 0, 0, 0, 0] {
        return is_blocked_ipv4(embedded_ipv4(segments[6], segments[7]));
    }
    // 6to4 (2002::/16): the IPv4 address in the next 32 bits.
    if segments[0] == 0x2002 {
        return is_blocked_ipv4(embedded_ipv4(segments[1], segments[2]));
    }
    // Only global unicast (2000::/3) is public; ULA (fc00::/7), link-local
    // (fe80::/10), multicast (ff00::/8) and the rest are outside it.
    if segments[0] & 0xe000 != 0x2000 {
        return true;
    }
    // Teredo (2001::/32), ORCHIDv2 and other IETF assignments (2001::/23)
    // and documentation (2001:db8::/32, 3fff::/20).
    segments[0] == 0x2001 && (segments[1] < 0x0200 || segments[1] == 0x0db8)
        || (segments[0] == 0x3fff && segments[1] < 0x1000)
}

fn embedded_ipv4(high: u16, low: u16) -> Ipv4Addr {
    let [a, b] = high.to_be_bytes();
    let [c, d] = low.to_be_bytes();
    Ipv4Addr::new(a, b, c, d)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rejection(raw: &str) -> Option<UrlRejection> {
        validate_preview_url(raw).err()
    }

    #[test]
    fn accepts_public_http_and_https_urls_without_their_fragment() {
        let url = validate_preview_url("  HTTPS://Example.COM:443/a/b?q=1#section ").expect("ok");
        assert_eq!(url.as_str(), "https://example.com/a/b?q=1");
        assert_eq!(cache_key(&url), "https://example.com/a/b?q=1");
        assert!(validate_preview_url("http://93.184.216.34/").is_ok());
        assert!(validate_preview_url("https://[2606:4700:4700::1111]/").is_ok());
    }

    #[test]
    fn rejects_other_schemes_credentials_and_long_urls() {
        assert_eq!(
            rejection("ftp://example.com/"),
            Some(UrlRejection::UnsupportedScheme)
        );
        assert_eq!(
            rejection("file:///etc/passwd"),
            Some(UrlRejection::UnsupportedScheme)
        );
        assert_eq!(
            rejection("javascript:alert(1)"),
            Some(UrlRejection::UnsupportedScheme)
        );
        assert_eq!(
            rejection("mailto:a@b.c"),
            Some(UrlRejection::UnsupportedScheme)
        );
        assert_eq!(
            rejection("https://user:pass@example.com/"),
            Some(UrlRejection::HasCredentials)
        );
        assert_eq!(
            rejection("https://user@example.com/"),
            Some(UrlRejection::HasCredentials)
        );
        assert_eq!(rejection("not a url"), Some(UrlRejection::Unparsable));
        let long = format!("https://example.com/{}", "a".repeat(MAX_URL_BYTES));
        assert_eq!(rejection(&long), Some(UrlRejection::TooLong));
    }

    #[test]
    fn rejects_local_names() {
        for raw in [
            "http://localhost/",
            "http://LOCALHOST:8080/x",
            "http://app.localhost/",
            "http://printer.local/",
            "http://db.internal/",
            "http://router.home.arpa/",
            "http://intranet/",
        ] {
            assert_eq!(rejection(raw), Some(UrlRejection::LocalHost), "{raw}");
        }
    }

    #[test]
    fn rejects_private_and_special_ipv4_literals() {
        for raw in [
            "http://127.0.0.1/",
            "http://127.1/",
            "http://0.0.0.0/",
            "http://10.1.2.3/",
            "http://172.16.0.1/",
            "http://172.31.255.255/",
            "http://192.168.1.1/admin",
            "http://169.254.169.254/latest/meta-data/",
            "http://100.64.0.1/",
            "http://224.0.0.1/",
            "http://255.255.255.255/",
            "http://198.18.0.1/",
        ] {
            assert_eq!(rejection(raw), Some(UrlRejection::BlockedAddress), "{raw}");
        }
        assert!(validate_preview_url("http://172.32.0.1/").is_ok());
        assert!(validate_preview_url("http://100.128.0.1/").is_ok());
    }

    #[test]
    fn decimal_octal_and_hex_ipv4_forms_are_checked_as_addresses() {
        for raw in [
            "http://2130706433/",
            "http://0x7f000001/",
            "http://0x7f.1/",
            "http://017700000001/",
            "http://0177.0.0.1/",
            "http://3232235777/",
            "http://0xa9fea9fe/",
        ] {
            assert_eq!(rejection(raw), Some(UrlRejection::BlockedAddress), "{raw}");
        }
    }

    #[test]
    fn rejects_blocked_ipv6_literals_including_ipv4_mapped_forms() {
        for raw in [
            "http://[::1]/",
            "http://[::]/",
            "http://[::ffff:127.0.0.1]/",
            "http://[::ffff:7f00:1]/",
            "http://[::ffff:192.168.0.1]/",
            "http://[::127.0.0.1]/",
            "http://[fc00::1]/",
            "http://[fd12:3456::1]/",
            "http://[fe80::1]/",
            "http://[ff02::1]/",
            "http://[64:ff9b::7f00:1]/",
            "http://[2002:c0a8:0101::1]/",
            "http://[2001:db8::1]/",
            "http://[2001::1]/",
        ] {
            assert_eq!(rejection(raw), Some(UrlRejection::BlockedAddress), "{raw}");
        }
        assert!(validate_preview_url("http://[::ffff:93.184.216.34]/").is_ok());
        assert!(validate_preview_url("http://[64:ff9b::5db8:d822]/").is_ok());
    }

    #[test]
    fn classifies_resolved_addresses() {
        let blocked = [
            "127.0.0.1",
            "10.0.0.1",
            "192.168.0.10",
            "169.254.1.1",
            "100.100.100.100",
            "::1",
            "fd00::1",
            "fe80::abcd",
            "::ffff:10.0.0.1",
        ];
        for address in blocked {
            let ip: IpAddr = address.parse().expect("ip");
            assert!(is_blocked_ip(ip), "{address}");
        }
        for address in [
            "93.184.216.34",
            "1.1.1.1",
            "2606:4700:4700::1111",
            "::ffff:8.8.8.8",
        ] {
            let ip: IpAddr = address.parse().expect("ip");
            assert!(!is_blocked_ip(ip), "{address}");
        }
    }

    #[test]
    fn every_redirect_is_checked_again() {
        let start = validate_preview_url("https://short.example/abc").expect("start");
        let next = next_redirect(&start, "/landing?x=1", 1).expect("relative");
        assert_eq!(next.as_str(), "https://short.example/landing?x=1");
        let next = next_redirect(&next, "https://Other.example/page#top", 2).expect("absolute");
        assert_eq!(next.as_str(), "https://other.example/page");

        assert_eq!(
            next_redirect(&start, "http://127.0.0.1/admin", 1).err(),
            Some(UrlRejection::BlockedAddress)
        );
        assert_eq!(
            next_redirect(&start, "http://2130706433/", 1).err(),
            Some(UrlRejection::BlockedAddress)
        );
        assert_eq!(
            next_redirect(&start, "http://localhost:3000/", 1).err(),
            Some(UrlRejection::LocalHost)
        );
        assert_eq!(
            next_redirect(&start, "file:///etc/passwd", 1).err(),
            Some(UrlRejection::UnsupportedScheme)
        );
        assert_eq!(
            next_redirect(&start, "https://user:pw@example.com/", 1).err(),
            Some(UrlRejection::HasCredentials)
        );
        assert!(next_redirect(&start, "/again", MAX_REDIRECTS).is_ok());
        assert_eq!(
            next_redirect(&start, "/again", MAX_REDIRECTS + 1).err(),
            Some(UrlRejection::TooManyRedirects)
        );
    }

    #[test]
    fn linked_urls_follow_the_same_policy() {
        let page = validate_preview_url("https://example.com/docs/page").expect("page");
        assert_eq!(
            resolve_linked_url(&page, "../favicon.png")
                .expect("icon")
                .as_str(),
            "https://example.com/favicon.png"
        );
        assert_eq!(
            resolve_linked_url(&page, "//cdn.example.net/i.ico")
                .expect("cdn")
                .as_str(),
            "https://cdn.example.net/i.ico"
        );
        assert_eq!(
            resolve_linked_url(&page, "http://10.0.0.1/i.ico").err(),
            Some(UrlRejection::BlockedAddress)
        );
        assert_eq!(
            resolve_linked_url(&page, "data:image/png;base64,AAAA").err(),
            Some(UrlRejection::UnsupportedScheme)
        );
    }
}
