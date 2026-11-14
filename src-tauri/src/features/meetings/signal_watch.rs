//! Detects a system-audio track that delivers only exact digital silence.
//!
//! A tap that macOS refuses (no "System Audio Recording" permission) still
//! runs, but every sample is exactly zero. Real call audio, even a quiet room,
//! carries noise, so it is never exactly zero for long. The watch counts the
//! unmuted samples delivered while no non-zero sample has ever been heard; once
//! one is heard the source is proven to work and the watch never warns again.
//! Pure: it is fed from the audio callback and testable without a device.

use std::time::Duration;

/// How long a track may deliver only exact zeros before it is reported silent.
pub const DIGITAL_SILENCE_THRESHOLD: Duration = Duration::from_secs(8);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DigitalSilenceWatch {
    threshold_samples: u64,
    zero_samples: u64,
    has_heard_signal: bool,
}

impl DigitalSilenceWatch {
    /// A watch for a track of `sample_rate` frames per second and `channels`
    /// interleaved channels, reporting silence after `threshold` of zeros.
    pub fn new(sample_rate: u32, channels: u16, threshold: Duration) -> Self {
        let samples_per_second =
            u128::from(sample_rate).saturating_mul(u128::from(channels.max(1)));
        let threshold_samples = samples_per_second.saturating_mul(threshold.as_millis()) / 1000;
        Self {
            threshold_samples: u64::try_from(threshold_samples).unwrap_or(u64::MAX),
            zero_samples: 0,
            has_heard_signal: false,
        }
    }

    /// Feeds one unmuted chunk (muted or paused audio must not be fed) and
    /// returns whether the track now counts as digitally silent.
    pub fn observe(&mut self, samples: &[i16]) -> bool {
        if self.has_heard_signal {
            return false;
        }
        if samples.iter().any(|sample| *sample != 0) {
            self.has_heard_signal = true;
            return false;
        }
        self.zero_samples = self.zero_samples.saturating_add(samples.len() as u64);
        self.is_silent()
    }

    pub fn is_silent(&self) -> bool {
        !self.has_heard_signal && self.zero_samples >= self.threshold_samples
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 1 kHz mono: one sample per millisecond keeps the arithmetic readable.
    fn watch(threshold_ms: u64) -> DigitalSilenceWatch {
        DigitalSilenceWatch::new(1_000, 1, Duration::from_millis(threshold_ms))
    }

    #[test]
    fn only_zeros_for_the_threshold_reads_as_silent() {
        let mut watch = watch(100);
        assert!(!watch.observe(&[0; 60]));
        assert!(!watch.is_silent());
        assert!(watch.observe(&[0; 40]));
        assert!(watch.is_silent());
    }

    #[test]
    fn any_non_zero_sample_proves_the_source_and_never_warns_again() {
        let mut watch = watch(100);
        assert!(watch.observe(&[0; 150]));
        // One sample of the quietest possible signal is enough.
        assert!(!watch.observe(&[0, 0, -1, 0]));
        assert!(!watch.observe(&[0; 1_000]));
        assert!(!watch.is_silent());
    }

    #[test]
    fn quiet_audio_before_the_threshold_is_not_silence() {
        let mut watch = watch(100);
        assert!(!watch.observe(&[0; 99]));
        assert!(!watch.observe(&[1; 10]));
        assert!(!watch.observe(&[0; 500]));
    }

    #[test]
    fn threshold_scales_with_rate_and_channels() {
        let mut stereo = DigitalSilenceWatch::new(48_000, 2, Duration::from_secs(8));
        let second = vec![0_i16; 96_000];
        for _ in 0..7 {
            assert!(!stereo.observe(&second));
        }
        assert!(stereo.observe(&second));
    }

    #[test]
    fn an_empty_chunk_changes_nothing() {
        let mut watch = watch(10);
        assert!(!watch.observe(&[]));
        assert!(!watch.is_silent());
    }
}
