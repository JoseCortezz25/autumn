//! When the floating meeting controls are on screen. Rust is the only
//! authority: the windows report focus, the recorder reports the recording,
//! and `is_popup_visible` turns those signals into show or hide.
//!
//! The rule: the popup shows while a recording is live (recording or paused)
//! and the main window is not the focused window (blurred, minimized, hidden,
//! or on another Space), so it never covers the window the user is working
//! in. Focus moving onto the popup itself keeps it. Two refinements:
//! - Escape (or the hide command) dismisses it until the user comes back to
//!   the main window or the recording ends. Hiding a focused popup makes the
//!   OS hand focus to the main window; that handoff is not the user coming
//!   back (see `PopupState::main_focus_changed`).
//! - It waits until its page has sized the window for the saved layout
//!   (`is_layout_ready`), so the first show never jumps between sizes.
//!
//! `PopupState` holds these inputs plus what was last applied. It is plain
//! data with no window calls, so every transition is unit tested.

use super::placement::Point;
use std::time::{Duration, Instant};

/// A main-window focus gain this soon after a focused popup was hidden is the
/// OS handing focus back, not the user returning. The handoff arrives within
/// milliseconds; a user click back on the main window takes far longer.
pub const FOCUS_HANDOFF_WINDOW: Duration = Duration::from_millis(500);

/// A reported position this close (physical pixels, per axis) to the one the
/// app set is the echo of that programmatic move (scale conversions round).
const MOVE_ECHO_TOLERANCE: i32 = 1;

/// Everything the visibility rule reads. Plain data, so the rule is testable.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct PopupSignals {
    /// A recording is running or paused.
    pub is_recording_live: bool,
    pub is_main_focused: bool,
    pub is_popup_focused: bool,
    /// The user hid the popup (Escape) during this focus-away stretch.
    pub is_dismissed: bool,
    /// The popup page has sized the window for its layout.
    pub is_layout_ready: bool,
}

/// Whether the popup should be on screen for `signals`.
pub fn is_popup_visible(signals: PopupSignals) -> bool {
    signals.is_recording_live
        && signals.is_layout_ready
        && !signals.is_dismissed
        && (!signals.is_main_focused || signals.is_popup_focused)
}

/// What one visibility pass must do.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct VisibilityPlan {
    /// Show (`Some(true)`) or hide (`Some(false)`) the window; `None` keeps it.
    pub change: Option<bool>,
    /// Tell the page whether it is on screen, even when nothing changed.
    pub should_announce: bool,
}

/// Inputs of the visibility rule plus what was last applied to the window.
#[derive(Debug, Default)]
pub struct PopupState {
    is_main_focused: bool,
    is_popup_focused: bool,
    is_dismissed: bool,
    is_layout_ready: bool,
    /// Bumped each time the popup page (re)loads, so a stale fallback timer
    /// cannot mark a newer page ready.
    layout_epoch: u64,
    /// Whether the window was last shown (true) or hidden (false).
    is_shown: bool,
    /// Set when a focused popup is hidden: a main-window focus gain before
    /// this instant is the OS handoff (see `main_focus_changed`).
    handoff_deadline: Option<Instant>,
    /// The position the app last set, until the window reports it back.
    expected_position: Option<Point>,
}

impl PopupState {
    pub fn new(is_main_focused: bool) -> Self {
        Self {
            is_main_focused,
            ..Self::default()
        }
    }

    pub fn is_shown(&self) -> bool {
        self.is_shown
    }

    pub fn signals(&self, is_recording_live: bool) -> PopupSignals {
        PopupSignals {
            is_recording_live,
            is_main_focused: self.is_main_focused,
            is_popup_focused: self.is_popup_focused,
            is_dismissed: self.is_dismissed,
            is_layout_ready: self.is_layout_ready,
        }
    }

    /// The main window gained or lost focus at `now`. A gain ends a dismissal
    /// (the user came back), unless it is the handoff from hiding a focused
    /// popup: that one is consumed and the dismissal stays.
    pub fn main_focus_changed(&mut self, is_focused: bool, now: Instant) {
        self.is_main_focused = is_focused;
        if !is_focused {
            return;
        }
        let is_handoff = self
            .handoff_deadline
            .take()
            .is_some_and(|deadline| now <= deadline);
        if !is_handoff {
            self.is_dismissed = false;
        }
    }

    pub fn popup_focus_changed(&mut self, is_focused: bool) {
        self.is_popup_focused = is_focused;
    }

    /// Escape, the hide command or a close request.
    pub fn dismiss(&mut self) {
        self.is_dismissed = true;
    }

    /// The page sized the window for its layout.
    pub fn mark_layout_ready(&mut self) {
        self.is_layout_ready = true;
    }

    /// A new page is loading: not ready until it sizes the window. Returns the
    /// epoch its fallback timer must match.
    pub fn layout_reloaded(&mut self) -> u64 {
        self.is_layout_ready = false;
        self.layout_epoch = self.layout_epoch.wrapping_add(1);
        self.layout_epoch
    }

    /// The fallback timer of page `epoch` fired: marks it ready unless a newer
    /// page loaded or it is ready already. True when this changed anything.
    pub fn layout_fallback_elapsed(&mut self, epoch: u64) -> bool {
        if self.layout_epoch != epoch || self.is_layout_ready {
            return false;
        }
        self.is_layout_ready = true;
        true
    }

    /// Decides one pass. Without a live recording the dismissal ends, so the
    /// next recording starts with a fresh popup. `force_announce` re-sends the
    /// current visibility: a page that subscribed after the last change (it
    /// loaded late) still learns it.
    pub fn plan(&mut self, is_recording_live: bool, force_announce: bool) -> VisibilityPlan {
        if !is_recording_live {
            self.is_dismissed = false;
            self.handoff_deadline = None;
        }
        let should_show = is_popup_visible(self.signals(is_recording_live));
        let change = (should_show != self.is_shown).then_some(should_show);
        VisibilityPlan {
            change,
            should_announce: force_announce || change.is_some(),
        }
    }

    /// The window was shown or hidden at `now`. Hiding it while it has focus
    /// arms the handoff window.
    pub fn applied(&mut self, is_shown: bool, now: Instant) {
        if self.is_shown && !is_shown && self.is_popup_focused {
            self.handoff_deadline = now.checked_add(FOCUS_HANDOFF_WINDOW);
        }
        self.is_shown = is_shown;
    }

    /// The app is about to move the window to `point` (placement, clamping).
    pub fn expect_move(&mut self, point: Point) {
        self.expected_position = Some(point);
    }

    /// The window reported a move to `point`. True only for a user move of the
    /// visible window: the echo of a programmatic move, and any move while
    /// hidden (creation, placement before the first show), are not saved.
    pub fn should_save_move(&mut self, point: Point) -> bool {
        if let Some(expected) = self.expected_position
            && (expected.x - point.x).abs() <= MOVE_ECHO_TOLERANCE
            && (expected.y - point.y).abs() <= MOVE_ECHO_TOLERANCE
        {
            self.expected_position = None;
            return false;
        }
        self.is_shown
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A live recording whose page is ready, with the main window focused.
    const LIVE_IN_MAIN: PopupSignals = PopupSignals {
        is_recording_live: true,
        is_main_focused: true,
        is_popup_focused: false,
        is_dismissed: false,
        is_layout_ready: true,
    };

    #[test]
    fn hidden_while_the_main_window_is_focused() {
        assert!(!is_popup_visible(LIVE_IN_MAIN));
    }

    #[test]
    fn shown_once_the_main_window_loses_focus_during_a_recording() {
        assert!(is_popup_visible(PopupSignals {
            is_main_focused: false,
            ..LIVE_IN_MAIN
        }));
    }

    #[test]
    fn hidden_without_a_live_recording_whatever_the_focus() {
        for is_main_focused in [true, false] {
            for is_popup_focused in [true, false] {
                assert!(!is_popup_visible(PopupSignals {
                    is_recording_live: false,
                    is_main_focused,
                    is_popup_focused,
                    ..LIVE_IN_MAIN
                }));
            }
        }
    }

    #[test]
    fn focus_moving_onto_the_popup_keeps_it() {
        assert!(is_popup_visible(PopupSignals {
            is_main_focused: false,
            is_popup_focused: true,
            ..LIVE_IN_MAIN
        }));
        // Focus events can arrive in either order: the popup gaining focus
        // before the main window reports its loss must not hide it.
        assert!(is_popup_visible(PopupSignals {
            is_popup_focused: true,
            ..LIVE_IN_MAIN
        }));
    }

    #[test]
    fn a_dismissed_popup_stays_hidden() {
        assert!(!is_popup_visible(PopupSignals {
            is_main_focused: false,
            is_dismissed: true,
            ..LIVE_IN_MAIN
        }));
    }

    #[test]
    fn waits_for_the_page_to_size_the_window() {
        assert!(!is_popup_visible(PopupSignals {
            is_main_focused: false,
            is_layout_ready: false,
            ..LIVE_IN_MAIN
        }));
    }

    /// A live recording, main window blurred, page ready, popup on screen.
    fn shown_away_from_main(now: Instant) -> PopupState {
        let mut state = PopupState::new(false);
        state.mark_layout_ready();
        let plan = state.plan(true, false);
        assert_eq!(plan.change, Some(true));
        state.applied(true, now);
        state
    }

    #[test]
    fn an_unchanged_pass_does_nothing_unless_forced() {
        let now = Instant::now();
        let mut state = shown_away_from_main(now);
        assert_eq!(
            state.plan(true, false),
            VisibilityPlan {
                change: None,
                should_announce: false
            }
        );
        // The page sized the window late (after the fallback showed it): the
        // forced pass re-sends "visible" although nothing changed.
        state.mark_layout_ready();
        assert_eq!(
            state.plan(true, true),
            VisibilityPlan {
                change: None,
                should_announce: true
            }
        );
    }

    #[test]
    fn a_change_is_always_announced() {
        let mut state = PopupState::new(false);
        state.mark_layout_ready();
        assert_eq!(
            state.plan(true, false),
            VisibilityPlan {
                change: Some(true),
                should_announce: true
            }
        );
    }

    #[test]
    fn escape_survives_the_focus_handoff_of_its_own_hide() {
        let start = Instant::now();
        let mut state = shown_away_from_main(start);
        // The user clicks the popup, then presses Escape.
        state.popup_focus_changed(true);
        state.dismiss();
        assert_eq!(state.plan(true, false).change, Some(false));
        state.applied(false, start);
        // The OS hands focus to the main window right away.
        state.popup_focus_changed(false);
        state.main_focus_changed(true, start + Duration::from_millis(20));
        assert!(state.signals(true).is_dismissed);
        // Leaving the main window again does not bring the popup back.
        state.main_focus_changed(false, start + Duration::from_secs(3));
        assert_eq!(state.plan(true, false).change, None);
        assert!(!state.is_shown());
    }

    #[test]
    fn coming_back_to_the_main_window_ends_the_dismissal() {
        let start = Instant::now();
        let mut state = shown_away_from_main(start);
        state.popup_focus_changed(true);
        state.dismiss();
        state.plan(true, false);
        state.applied(false, start);
        state.popup_focus_changed(false);
        state.main_focus_changed(true, start + Duration::from_millis(20));
        state.main_focus_changed(false, start + Duration::from_secs(2));
        // The user really returns to the main window, then leaves it.
        state.main_focus_changed(true, start + Duration::from_secs(5));
        assert!(!state.signals(true).is_dismissed);
        state.main_focus_changed(false, start + Duration::from_secs(8));
        assert_eq!(state.plan(true, false).change, Some(true));
    }

    #[test]
    fn a_late_main_focus_is_the_user_not_the_handoff() {
        let start = Instant::now();
        let mut state = shown_away_from_main(start);
        state.popup_focus_changed(true);
        state.dismiss();
        state.plan(true, false);
        state.applied(false, start);
        // No handoff came (the OS activated another app); the user clicks the
        // main window much later.
        state.popup_focus_changed(false);
        state.main_focus_changed(true, start + FOCUS_HANDOFF_WINDOW + Duration::from_secs(1));
        assert!(!state.signals(true).is_dismissed);
    }

    #[test]
    fn hiding_an_unfocused_popup_arms_no_handoff() {
        let start = Instant::now();
        let mut state = shown_away_from_main(start);
        // Dismissed by a close request while another app had focus.
        state.dismiss();
        state.plan(true, false);
        state.applied(false, start);
        state.main_focus_changed(true, start + Duration::from_millis(20));
        assert!(!state.signals(true).is_dismissed);
    }

    #[test]
    fn the_recording_ending_clears_the_dismissal() {
        let start = Instant::now();
        let mut state = shown_away_from_main(start);
        state.popup_focus_changed(true);
        state.dismiss();
        state.plan(true, false);
        state.applied(false, start);
        assert!(state.signals(false).is_dismissed);
        state.plan(false, false);
        assert!(!state.signals(true).is_dismissed);
    }

    #[test]
    fn a_stale_layout_fallback_is_ignored() {
        let mut state = PopupState::new(false);
        let first = state.layout_reloaded();
        let second = state.layout_reloaded();
        assert!(!state.layout_fallback_elapsed(first));
        assert!(!state.signals(true).is_layout_ready);
        assert!(state.layout_fallback_elapsed(second));
        assert!(state.signals(true).is_layout_ready);
        // Already ready: nothing to do.
        assert!(!state.layout_fallback_elapsed(second));
    }

    #[test]
    fn moves_while_hidden_are_not_saved() {
        let mut state = PopupState::new(false);
        assert!(!state.should_save_move(Point { x: 0, y: 0 }));
    }

    #[test]
    fn the_echo_of_a_programmatic_move_is_not_saved() {
        let now = Instant::now();
        let mut state = PopupState::new(false);
        state.mark_layout_ready();
        // Placement before the first show; its event arrives after the show.
        state.expect_move(Point { x: 100, y: 40 });
        state.plan(true, false);
        state.applied(true, now);
        assert!(!state.should_save_move(Point { x: 101, y: 40 }));
        // The user then drags the visible window.
        assert!(state.should_save_move(Point { x: 300, y: 200 }));
    }

    #[test]
    fn a_user_move_of_the_visible_window_is_saved() {
        let mut state = shown_away_from_main(Instant::now());
        assert!(state.should_save_move(Point { x: 12, y: 34 }));
    }
}
