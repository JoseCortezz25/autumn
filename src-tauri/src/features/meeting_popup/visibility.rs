//! When the floating meeting controls are on screen. Rust is the only
//! authority: the windows report focus, the recorder reports the recording,
//! and `is_popup_visible` turns those signals into show or hide.
//!
//! The rule: the popup shows while a recording is live (recording or paused)
//! and the main window is not the focused window (blurred, minimized, hidden,
//! or on another Space), so it never covers the window the user is working
//! in. Focus moving onto the popup itself keeps it. Two refinements:
//! - Escape (or the hide command) dismisses it until the main window is
//!   focused again or the recording ends.
//! - It waits until its page has sized the window for the saved layout
//!   (`is_layout_ready`), so the first show never jumps between sizes.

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
}
