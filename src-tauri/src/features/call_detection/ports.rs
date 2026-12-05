//! Port to the operating system's view of who is using a microphone.

use crate::ipc::error::AppError;

/// One other process that is capturing audio input right now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CapturingProcess {
    /// `None` for processes without a bundle (command-line tools).
    pub bundle_id: Option<String>,
}

/// What the detector could see on this system.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum InputActivity {
    /// Per-process view (macOS 14.4+): every other process capturing input.
    /// Our own process is never listed.
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    Processes(Vec<CapturingProcess>),
    /// Fallback view: whether the default input device is in use by anyone.
    /// It cannot tell apps apart, and it includes our own recording.
    DeviceInUse(bool),
}

/// Reads microphone activity. Called from one background thread every couple
/// of seconds, so it must be cheap and never block for long.
pub trait CallDetector: Send {
    fn input_activity(&mut self) -> Result<InputActivity, AppError>;
}
