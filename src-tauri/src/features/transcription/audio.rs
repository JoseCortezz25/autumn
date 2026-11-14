//! Turns a recording (16-bit PCM WAV, any rate and channel count) into the
//! 16 kHz mono float samples whisper expects.

/// Whisper's input rate.
pub const WHISPER_SAMPLE_RATE: u32 = 16_000;
const I16_SCALE: f32 = 32_768.0;

/// Loudest sample (0..=1) a track may have and still count as silence: about
/// -80 dBFS, below any microphone noise floor. A muted track, or a system tap
/// while nothing played, is written as exact zeros.
pub const SILENCE_PEAK: f32 = 1.0e-4;

/// `true` when no sample rises above `SILENCE_PEAK` (empty audio is silent too).
/// Such a track has nothing to transcribe.
pub fn is_silent(samples: &[f32]) -> bool {
    samples.iter().all(|sample| sample.abs() <= SILENCE_PEAK)
}

/// Scales the signal so its loudest sample reaches `target` (0..=1). Quiet
/// recordings (distant or low-gain microphones) otherwise look like silence to
/// the model. Silence and already-loud signals are left as they are.
pub fn normalize_peak(samples: &mut [f32], target: f32) {
    let peak = samples.iter().fold(0.0_f32, |max, s| max.max(s.abs()));
    if peak <= f32::EPSILON || peak >= target {
        return;
    }
    let gain = target / peak;
    for sample in samples.iter_mut() {
        *sample *= gain;
    }
}

/// Averages interleaved channels into one mono signal, scaled to -1..=1.
pub fn downmix_to_mono(interleaved: &[i16], channels: u16) -> Vec<f32> {
    let channels = usize::from(channels.max(1));
    interleaved
        .chunks(channels)
        .map(|frame| {
            let sum: f32 = frame.iter().map(|s| f32::from(*s) / I16_SCALE).sum();
            sum / frame.len() as f32
        })
        .collect()
}

/// Resamples to 16 kHz. An integer ratio (48 kHz, 32 kHz) averages each block,
/// which also low-passes the signal; other rates use linear interpolation.
pub fn resample_to_whisper(samples: &[f32], source_rate: u32) -> Vec<f32> {
    if source_rate == 0 {
        return Vec::new();
    }
    if source_rate == WHISPER_SAMPLE_RATE {
        return samples.to_vec();
    }
    if source_rate.is_multiple_of(WHISPER_SAMPLE_RATE) {
        let ratio = (source_rate / WHISPER_SAMPLE_RATE) as usize;
        return samples
            .chunks(ratio)
            .map(|block| block.iter().sum::<f32>() / block.len() as f32)
            .collect();
    }
    let ratio = f64::from(source_rate) / f64::from(WHISPER_SAMPLE_RATE);
    let target_len = (samples.len() as f64 / ratio).floor() as usize;
    (0..target_len)
        .map(|index| {
            let position = index as f64 * ratio;
            let left = position.floor() as usize;
            let right = (left + 1).min(samples.len().saturating_sub(1));
            let fraction = (position - left as f64) as f32;
            samples[left] * (1.0 - fraction) + samples[right] * fraction
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stereo_frames_are_averaged_to_mono() {
        let mono = downmix_to_mono(&[16_384, 0, -16_384, -16_384], 2);
        assert_eq!(mono.len(), 2);
        assert!((mono[0] - 0.25).abs() < 1e-4);
        assert!((mono[1] + 0.5).abs() < 1e-4);
    }

    #[test]
    fn a_three_to_one_ratio_averages_blocks() {
        let input = [0.0, 0.3, 0.6, 1.0, 1.0, 1.0];
        let output = resample_to_whisper(&input, 48_000);
        assert_eq!(output.len(), 2);
        assert!((output[0] - 0.3).abs() < 1e-6);
        assert!((output[1] - 1.0).abs() < 1e-6);
    }

    #[test]
    fn sixteen_kilohertz_input_is_unchanged_and_zero_rate_is_empty() {
        let input = [0.1, -0.2];
        assert_eq!(resample_to_whisper(&input, 16_000), input.to_vec());
        assert!(resample_to_whisper(&input, 0).is_empty());
    }

    #[test]
    fn other_rates_produce_the_proportional_length() {
        let input = vec![0.5_f32; 44_100];
        let output = resample_to_whisper(&input, 44_100);
        assert_eq!(output.len(), 16_000);
        assert!(output.iter().all(|s| (s - 0.5).abs() < 1e-6));
    }
}

#[cfg(test)]
mod normalize_tests {
    use super::{is_silent, normalize_peak};

    #[test]
    fn exact_zeros_and_empty_audio_are_silent_but_quiet_speech_is_not() {
        assert!(is_silent(&[]));
        assert!(is_silent(&[0.0; 32]));
        assert!(is_silent(&[0.00005, -0.00005]));
        assert!(!is_silent(&[0.0, 0.0, 0.01]));
        assert!(!is_silent(&[-0.3]));
    }

    #[test]
    fn a_quiet_signal_is_raised_to_the_target_peak() {
        let mut samples = vec![0.05_f32, -0.1, 0.02];
        normalize_peak(&mut samples, 0.9);
        let peak = samples.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
        assert!((peak - 0.9).abs() < 1e-5);
    }

    #[test]
    fn silence_and_loud_signals_are_untouched() {
        let mut silent = vec![0.0_f32; 4];
        normalize_peak(&mut silent, 0.9);
        assert!(silent.iter().all(|s| *s == 0.0));

        let mut loud = vec![0.95_f32, -0.5];
        normalize_peak(&mut loud, 0.9);
        assert!((loud[0] - 0.95).abs() < 1e-6);
    }
}
