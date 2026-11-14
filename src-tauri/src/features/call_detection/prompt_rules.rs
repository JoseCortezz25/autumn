//! Pure rules deciding when to offer recording a call. Input on every poll: the
//! call apps capturing the microphone, whether we are recording, and a
//! monotonic time. Output: show the prompt for an app, hide it, or nothing.
//!
//! Rules:
//! - An app must keep using the microphone for `DEBOUNCE_MS` before a prompt
//!   (dictation, Siri-like blips and short voice notes never prompt).
//! - Never prompt while a meeting is recording, paused or starting; an open
//!   prompt is hidden then.
//! - After "Not now", after "Record", and for every app that was capturing
//!   while we recorded, that app is not offered again until it stops using the
//!   microphone.
//! - The prompt hides by itself when its app stops using the microphone.
//! - One prompt at a time; when several apps qualify, the one capturing longest wins.

use super::domain::CallApp;
use std::collections::{HashMap, HashSet};

/// How long an app must use the microphone before the prompt shows.
pub const DEBOUNCE_MS: u64 = 3_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PromptAction {
    Show(CallApp),
    Hide,
}

#[derive(Debug, Default)]
pub struct PromptRules {
    /// When each app currently capturing started capturing (continuously).
    capturing_since: HashMap<String, u64>,
    /// Apps that must stop capturing before they may be offered again.
    suppressed: HashSet<String>,
    /// The app the visible prompt is about.
    prompted: Option<CallApp>,
}

impl PromptRules {
    pub fn new() -> Self {
        Self::default()
    }

    /// The app of the visible prompt, if any.
    #[cfg(test)]
    pub fn prompted(&self) -> Option<&CallApp> {
        self.prompted.as_ref()
    }

    /// One poll. `apps` are the call apps capturing now; `now_ms` is monotonic.
    pub fn step(
        &mut self,
        apps: &[CallApp],
        is_recording: bool,
        now_ms: u64,
    ) -> Option<PromptAction> {
        let present: HashSet<&str> = apps.iter().map(|app| app.key.as_str()).collect();
        self.capturing_since
            .retain(|key, _| present.contains(key.as_str()));
        self.suppressed.retain(|key| present.contains(key.as_str()));
        for app in apps {
            self.capturing_since
                .entry(app.key.clone())
                .or_insert(now_ms);
        }

        if is_recording {
            // Whatever is capturing during our recording belongs to that meeting.
            self.suppressed
                .extend(present.iter().map(|key| (*key).to_owned()));
            return self.prompted.take().map(|_| PromptAction::Hide);
        }

        if let Some(prompted) = &self.prompted {
            if present.contains(prompted.key.as_str()) {
                return None;
            }
            self.prompted = None;
            return Some(PromptAction::Hide);
        }

        let candidate = apps
            .iter()
            .filter(|app| !self.suppressed.contains(&app.key))
            .filter_map(|app| {
                let since = *self.capturing_since.get(&app.key)?;
                (now_ms.saturating_sub(since) >= DEBOUNCE_MS).then_some((since, app))
            })
            .min_by(|(a_since, a), (b_since, b)| a_since.cmp(b_since).then(a.key.cmp(&b.key)))
            .map(|(_, app)| app.clone())?;
        self.prompted = Some(candidate.clone());
        Some(PromptAction::Show(candidate))
    }

    /// "Not now": hides the prompt and keeps its app quiet until it stops
    /// using the microphone. Returns the app that was prompted.
    pub fn dismiss(&mut self) -> Option<CallApp> {
        let app = self.prompted.take()?;
        self.suppressed.insert(app.key.clone());
        Some(app)
    }

    /// "Record": same bookkeeping as a dismiss; the caller starts the recording.
    pub fn accept(&mut self) -> Option<CallApp> {
        self.dismiss()
    }

    /// Detection turned off: forget everything. True when a prompt was visible.
    pub fn reset(&mut self) -> bool {
        let had_prompt = self.prompted.is_some();
        *self = Self::default();
        had_prompt
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn app(key: &str) -> CallApp {
        CallApp {
            key: key.to_owned(),
            display_name: Some(key.to_owned()),
        }
    }

    fn zoom() -> CallApp {
        app("us.zoom.xos")
    }

    fn teams() -> CallApp {
        app("com.microsoft.teams2")
    }

    #[test]
    fn prompts_only_after_the_microphone_stays_in_use_for_the_debounce() {
        let mut rules = PromptRules::new();
        assert_eq!(rules.step(&[zoom()], false, 0), None);
        assert_eq!(rules.step(&[zoom()], false, 1_500), None);
        assert_eq!(rules.step(&[zoom()], false, 2_999), None);
        assert_eq!(
            rules.step(&[zoom()], false, 3_000),
            Some(PromptAction::Show(zoom()))
        );
        assert_eq!(rules.prompted(), Some(&zoom()));
        // Showing is not repeated on later polls.
        assert_eq!(rules.step(&[zoom()], false, 4_500), None);
    }

    #[test]
    fn a_short_blip_never_prompts_and_the_debounce_restarts() {
        let mut rules = PromptRules::new();
        rules.step(&[zoom()], false, 0);
        rules.step(&[zoom()], false, 2_000);
        assert_eq!(rules.step(&[], false, 2_500), None);
        assert_eq!(rules.step(&[zoom()], false, 4_000), None);
        assert_eq!(rules.step(&[zoom()], false, 6_000), None);
        assert_eq!(
            rules.step(&[zoom()], false, 7_000),
            Some(PromptAction::Show(zoom()))
        );
    }

    #[test]
    fn the_prompt_hides_when_its_app_stops_using_the_microphone() {
        let mut rules = PromptRules::new();
        rules.step(&[zoom()], false, 0);
        rules.step(&[zoom()], false, 3_000);
        assert_eq!(rules.step(&[], false, 4_500), Some(PromptAction::Hide));
        assert_eq!(rules.prompted(), None);
        assert_eq!(rules.step(&[], false, 6_000), None);
    }

    #[test]
    fn never_prompts_while_recording_and_hides_an_open_prompt() {
        let mut rules = PromptRules::new();
        rules.step(&[zoom()], true, 0);
        assert_eq!(rules.step(&[zoom()], true, 10_000), None);

        let mut rules = PromptRules::new();
        rules.step(&[zoom()], false, 0);
        rules.step(&[zoom()], false, 3_000);
        assert_eq!(rules.step(&[zoom()], true, 4_500), Some(PromptAction::Hide));
    }

    #[test]
    fn after_recording_ends_the_same_app_is_not_offered_until_it_stops() {
        let mut rules = PromptRules::new();
        rules.step(&[zoom()], true, 0);
        rules.step(&[zoom()], true, 60_000);
        // Recording stopped, the call goes on: no prompt for Zoom.
        assert_eq!(rules.step(&[zoom()], false, 61_500), None);
        assert_eq!(rules.step(&[zoom()], false, 90_000), None);
        // Zoom leaves the microphone, then a new call starts: offered again.
        assert_eq!(rules.step(&[], false, 91_500), None);
        rules.step(&[zoom()], false, 93_000);
        assert_eq!(
            rules.step(&[zoom()], false, 96_000),
            Some(PromptAction::Show(zoom()))
        );
    }

    #[test]
    fn not_now_keeps_the_app_quiet_until_it_releases_the_microphone() {
        let mut rules = PromptRules::new();
        rules.step(&[zoom()], false, 0);
        rules.step(&[zoom()], false, 3_000);
        assert_eq!(rules.dismiss(), Some(zoom()));
        assert_eq!(rules.prompted(), None);
        assert_eq!(rules.step(&[zoom()], false, 4_500), None);
        assert_eq!(rules.step(&[zoom()], false, 30_000), None);
        rules.step(&[], false, 31_500);
        rules.step(&[zoom()], false, 33_000);
        assert_eq!(
            rules.step(&[zoom()], false, 36_000),
            Some(PromptAction::Show(zoom()))
        );
    }

    #[test]
    fn not_now_for_one_app_does_not_silence_another() {
        let mut rules = PromptRules::new();
        rules.step(&[zoom()], false, 0);
        rules.step(&[zoom()], false, 3_000);
        rules.dismiss();
        rules.step(&[teams(), zoom()], false, 4_000);
        assert_eq!(
            rules.step(&[teams(), zoom()], false, 7_000),
            Some(PromptAction::Show(teams()))
        );
    }

    #[test]
    fn accept_clears_the_prompt_and_suppresses_its_app() {
        let mut rules = PromptRules::new();
        assert_eq!(rules.accept(), None);
        rules.step(&[zoom()], false, 0);
        rules.step(&[zoom()], false, 3_000);
        assert_eq!(rules.accept(), Some(zoom()));
        assert_eq!(rules.accept(), None);
        // Even if the recording failed to start, Zoom is not offered again yet.
        assert_eq!(rules.step(&[zoom()], false, 10_000), None);
    }

    #[test]
    fn the_app_capturing_longest_wins_when_several_qualify() {
        let mut rules = PromptRules::new();
        rules.step(&[teams()], false, 0);
        rules.step(&[teams(), zoom()], false, 1_000);
        assert_eq!(
            rules.step(&[teams(), zoom()], false, 5_000),
            Some(PromptAction::Show(teams()))
        );
    }

    #[test]
    fn reset_forgets_everything_and_reports_a_visible_prompt() {
        let mut rules = PromptRules::new();
        rules.step(&[zoom()], false, 0);
        rules.step(&[zoom()], false, 3_000);
        assert!(rules.reset());
        assert!(!rules.reset());
        // Debounce starts over after re-enabling.
        assert_eq!(rules.step(&[zoom()], false, 3_500), None);
        assert_eq!(
            rules.step(&[zoom()], false, 6_500),
            Some(PromptAction::Show(zoom()))
        );
    }
}
