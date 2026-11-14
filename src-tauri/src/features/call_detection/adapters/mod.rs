#[cfg(target_os = "macos")]
pub mod core_audio;
#[cfg(any(test, not(target_os = "macos")))]
pub mod noop;

use super::ports::CallDetector;

/// The detector for this platform: Core Audio on macOS, nothing elsewhere.
pub fn platform_detector() -> Box<dyn CallDetector> {
    #[cfg(target_os = "macos")]
    {
        Box::new(core_audio::CoreAudioCallDetector::new())
    }
    #[cfg(not(target_os = "macos"))]
    {
        Box::new(noop::NoopCallDetector)
    }
}
