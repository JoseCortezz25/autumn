//! Which apps count as "in a call" and what to call them. Pure functions over
//! what the detector saw; no Core Audio here.

use super::ports::{CapturingProcess, InputActivity};

/// An app that is capturing from a microphone and may be in a call.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct CallApp {
    /// Stable identity used for debounce and "do not ask again" rules: the
    /// normalized bundle id, or `UNKNOWN_APP_KEY` when the app is unknown.
    pub key: String,
    /// Friendly name ("Zoom", "Chrome"). `None` when it cannot be told; the UI
    /// then says "another app".
    pub display_name: Option<String>,
}

/// Key of the app behind an input device that is in use while the process
/// list is unavailable (macOS before 14.4) or a process without a bundle id.
pub const UNKNOWN_APP_KEY: &str = "unknown";

/// Bundle id prefixes of call apps and browsers, matched on the lowercase id
/// (exact or followed by a `.`), with the name shown in the prompt.
const KNOWN_APPS: &[(&str, &str)] = &[
    ("com.microsoft.teams2", "Microsoft Teams"),
    ("com.microsoft.teams", "Microsoft Teams"),
    ("us.zoom", "Zoom"),
    ("com.apple.facetime", "FaceTime"),
    // FaceTime calls capture audio in this daemon, not in the FaceTime app.
    ("com.apple.avconferenced", "FaceTime"),
    ("com.tinyspeck.slackmacgap", "Slack"),
    ("com.hnc.discord", "Discord"),
    ("cisco-systems.spark", "Webex"),
    ("com.cisco.webexmeetingsapp", "Webex"),
    ("com.webex.meetingmanager", "Webex"),
    ("net.whatsapp.whatsapp", "WhatsApp"),
    ("desktop.whatsapp", "WhatsApp"),
    ("ru.keepcoder.telegram", "Telegram"),
    ("com.skype.skype", "Skype"),
    // Browsers: a web call (Google Meet, Teams on the web…) is only known by
    // its browser.
    ("com.google.chrome", "Chrome"),
    ("com.microsoft.edgemac", "Edge"),
    ("org.mozilla.firefox", "Firefox"),
    ("company.thebrowser.browser", "Arc"),
    ("com.brave.browser", "Brave"),
    ("com.operasoftware.opera", "Opera"),
    ("com.vivaldi.vivaldi", "Vivaldi"),
    ("com.apple.safari", "Safari"),
    // Safari (and other WebKit views) capture in WebKit's GPU process.
    ("com.apple.webkit.gpu", "Safari"),
];

/// System agents (Siri, dictation, voice control…) live under this prefix.
/// Everything Apple that is not listed in `KNOWN_APPS` is ignored.
const APPLE_PREFIX: &str = "com.apple.";

/// Strips helper-process suffixes so `com.google.Chrome.helper.Renderer` and
/// `com.tinyspeck.slackmacgap.helper` read as their app. Keeps the original case.
fn app_bundle_id(bundle_id: &str) -> &str {
    let lower = bundle_id.to_ascii_lowercase();
    match lower.find(".helper") {
        Some(index) if index > 0 => &bundle_id[..index],
        _ => bundle_id,
    }
}

fn matches_prefix(bundle_id: &str, prefix: &str) -> bool {
    bundle_id == prefix
        || bundle_id
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.starts_with('.'))
}

fn known_name(normalized: &str) -> Option<&'static str> {
    KNOWN_APPS
        .iter()
        .find(|(prefix, _)| matches_prefix(normalized, prefix))
        .map(|(_, name)| *name)
}

/// Last bundle-id segment when it reads like an app name (`com.hnc.Discord`
/// gives `Discord`); lowercase or odd segments (`xos`, `desktop`) give `None`.
fn name_from_bundle_id(bundle_id: &str) -> Option<String> {
    let segment = bundle_id.rsplit('.').next()?;
    let mut chars = segment.chars();
    let first = chars.next()?;
    let is_name = first.is_ascii_uppercase()
        && segment.chars().count() >= 3
        && segment.chars().all(|c| c.is_ascii_alphanumeric());
    is_name.then(|| segment.to_owned())
}

/// The call app behind one capturing process, or `None` when the process must
/// be ignored (our own app, Apple system agents).
pub fn call_app_for(process: &CapturingProcess, own_bundle_id: &str) -> Option<CallApp> {
    let Some(raw) = process
        .bundle_id
        .as_deref()
        .map(str::trim)
        .filter(|id| !id.is_empty())
    else {
        return Some(unknown_app());
    };
    let app_id = app_bundle_id(raw);
    let normalized = app_id.to_ascii_lowercase();
    if normalized == own_bundle_id.to_ascii_lowercase() {
        return None;
    }
    if let Some(name) = known_name(&normalized) {
        return Some(CallApp {
            key: normalized,
            display_name: Some(name.to_owned()),
        });
    }
    if normalized.starts_with(APPLE_PREFIX) {
        return None;
    }
    Some(CallApp {
        display_name: name_from_bundle_id(app_id),
        key: normalized,
    })
}

fn unknown_app() -> CallApp {
    CallApp {
        key: UNKNOWN_APP_KEY.to_owned(),
        display_name: None,
    }
}

/// The distinct call apps behind what the detector saw, ordered by key.
pub fn call_apps(activity: &InputActivity, own_bundle_id: &str) -> Vec<CallApp> {
    let mut apps: Vec<CallApp> = match activity {
        InputActivity::Processes(processes) => processes
            .iter()
            .filter_map(|process| call_app_for(process, own_bundle_id))
            .collect(),
        InputActivity::DeviceInUse(true) => vec![unknown_app()],
        InputActivity::DeviceInUse(false) => Vec::new(),
    };
    apps.sort_by(|a, b| a.key.cmp(&b.key));
    apps.dedup_by(|a, b| a.key == b.key);
    apps
}

#[cfg(test)]
mod tests {
    use super::*;

    const OWN: &str = "com.alfonsochavarro.notacion";

    fn process(bundle_id: &str) -> CapturingProcess {
        CapturingProcess {
            bundle_id: Some(bundle_id.to_owned()),
        }
    }

    fn name_of(bundle_id: &str) -> Option<Option<String>> {
        call_app_for(&process(bundle_id), OWN).map(|app| app.display_name)
    }

    #[test]
    fn known_call_apps_get_friendly_names() {
        for (bundle_id, name) in [
            ("com.microsoft.teams2", "Microsoft Teams"),
            ("com.microsoft.teams", "Microsoft Teams"),
            ("us.zoom.xos", "Zoom"),
            ("com.apple.FaceTime", "FaceTime"),
            ("com.apple.avconferenced", "FaceTime"),
            ("com.tinyspeck.slackmacgap", "Slack"),
            ("com.hnc.Discord", "Discord"),
            ("Cisco-Systems.Spark", "Webex"),
        ] {
            assert_eq!(
                name_of(bundle_id),
                Some(Some(name.to_owned())),
                "{bundle_id}"
            );
        }
    }

    #[test]
    fn browsers_are_named_by_browser_and_helpers_map_to_their_app() {
        assert_eq!(
            name_of("com.google.Chrome.helper"),
            Some(Some("Chrome".to_owned()))
        );
        assert_eq!(
            name_of("com.google.Chrome.helper.Renderer"),
            Some(Some("Chrome".to_owned()))
        );
        assert_eq!(
            name_of("com.tinyspeck.slackmacgap.helper"),
            Some(Some("Slack".to_owned()))
        );
        assert_eq!(
            name_of("com.microsoft.edgemac"),
            Some(Some("Edge".to_owned()))
        );
        assert_eq!(
            name_of("org.mozilla.firefox"),
            Some(Some("Firefox".to_owned()))
        );
        assert_eq!(
            name_of("com.apple.WebKit.GPU"),
            Some(Some("Safari".to_owned()))
        );
        // A helper of Chrome and Chrome itself are one app.
        let helper = call_app_for(&process("com.google.Chrome.helper"), OWN).expect("app");
        let main = call_app_for(&process("com.google.Chrome"), OWN).expect("app");
        assert_eq!(helper.key, main.key);
    }

    #[test]
    fn prefixes_only_match_whole_segments() {
        // `com.microsoft.teamsxyz` is not Teams.
        assert_eq!(name_of("com.microsoft.teamsxyz"), Some(None));
        assert_eq!(
            name_of("com.google.chrome.canary"),
            Some(Some("Chrome".to_owned()))
        );
    }

    #[test]
    fn apple_system_agents_and_our_own_app_are_ignored() {
        for bundle_id in [
            "com.apple.SiriNCService",
            "com.apple.assistantd",
            "com.apple.corespeechd",
            "com.apple.DictationIM",
            "com.apple.VoiceOver",
            "com.alfonsochavarro.notacion",
            "com.alfonsochavarro.notacion.helper",
        ] {
            assert_eq!(name_of(bundle_id), None, "{bundle_id} must be ignored");
        }
    }

    #[test]
    fn unknown_apps_use_a_readable_bundle_segment_or_no_name() {
        assert_eq!(
            name_of("com.example.CallPro"),
            Some(Some("CallPro".to_owned()))
        );
        assert_eq!(name_of("com.loom.desktop"), Some(None));
        assert_eq!(name_of("io.x.Ab"), Some(None));
    }

    #[test]
    fn processes_without_a_bundle_id_are_one_unknown_app() {
        let activity = InputActivity::Processes(vec![
            CapturingProcess { bundle_id: None },
            CapturingProcess {
                bundle_id: Some("  ".to_owned()),
            },
        ]);
        let apps = call_apps(&activity, OWN);
        assert_eq!(apps.len(), 1);
        assert_eq!(apps[0].key, UNKNOWN_APP_KEY);
        assert_eq!(apps[0].display_name, None);
    }

    #[test]
    fn device_fallback_reports_an_unknown_app_only_while_in_use() {
        assert_eq!(call_apps(&InputActivity::DeviceInUse(false), OWN), vec![]);
        let apps = call_apps(&InputActivity::DeviceInUse(true), OWN);
        assert_eq!(apps.len(), 1);
        assert_eq!(apps[0].key, UNKNOWN_APP_KEY);
    }

    #[test]
    fn duplicate_processes_of_one_app_collapse_and_order_is_stable() {
        let activity = InputActivity::Processes(vec![
            process("us.zoom.xos"),
            process("com.google.Chrome.helper"),
            process("com.google.Chrome"),
            process("com.apple.assistantd"),
        ]);
        let keys: Vec<String> = call_apps(&activity, OWN)
            .into_iter()
            .map(|app| app.key)
            .collect();
        assert_eq!(keys, vec!["com.google.chrome", "us.zoom.xos"]);
    }
}
