//! Reads a meeting's WAV recording into whisper input. Only 16-bit PCM is
//! accepted (the format the recorder writes); anything else is unreadable.
//!
//! A recording stopped by a crash or a forced quit never gets its final size
//! fields, so its header says zero bytes of audio while the samples are on disk.
//! Such files are read up to the end of the file instead of being rejected.

use crate::features::transcription::audio::{
    downmix_to_mono, is_silent, normalize_peak, resample_to_whisper,
};
use crate::features::transcription::domain::FailureCode;
use std::path::Path;

/// Loudest sample after normalization (about -1 dBFS, leaves headroom).
const WHISPER_PEAK_TARGET: f32 = 0.89;
const RIFF_HEADER_BYTES: usize = 12;
const CHUNK_HEADER_BYTES: usize = 8;
const FMT_BYTES: usize = 16;
const WAVE_FORMAT_PCM: u16 = 1;
const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;

/// Interleaved 16-bit samples plus the layout needed to turn them into whisper input.
struct Pcm16 {
    channels: u16,
    sample_rate: u32,
    samples: Vec<i16>,
}

pub fn load_whisper_audio(path: &Path) -> Result<Vec<f32>, FailureCode> {
    let pcm = match read_finished(path) {
        Ok(pcm) if !pcm.samples.is_empty() => pcm,
        // The size fields do not describe the samples: read what is there.
        _ => read_unfinished(path)?,
    };
    if pcm.samples.is_empty() {
        return Err(FailureCode::AudioUnreadable);
    }
    let mono = downmix_to_mono(&pcm.samples, pcm.channels);
    let mut audio = resample_to_whisper(&mono, pcm.sample_rate);
    // A silent track stays silent: raising it would turn noise into "speech".
    if !is_silent(&audio) {
        normalize_peak(&mut audio, WHISPER_PEAK_TARGET);
    }
    Ok(audio)
}

/// Reads a WAV whose header is complete, through the reader that wrote it.
fn read_finished(path: &Path) -> Result<Pcm16, FailureCode> {
    let mut reader = hound::WavReader::open(path).map_err(|_| FailureCode::AudioUnreadable)?;
    let spec = reader.spec();
    if spec.sample_format != hound::SampleFormat::Int || spec.bits_per_sample != 16 {
        return Err(FailureCode::AudioUnreadable);
    }
    let samples = reader
        .samples::<i16>()
        .collect::<Result<Vec<i16>, _>>()
        .map_err(|_| FailureCode::AudioUnreadable)?;
    Ok(Pcm16 {
        channels: spec.channels,
        sample_rate: spec.sample_rate,
        samples,
    })
}

/// Reads a WAV whose size fields are wrong. Only the chunk layout is trusted.
fn read_unfinished(path: &Path) -> Result<Pcm16, FailureCode> {
    let bytes = std::fs::read(path).map_err(|_| FailureCode::AudioUnreadable)?;
    parse_pcm16(&bytes)
}

fn parse_pcm16(bytes: &[u8]) -> Result<Pcm16, FailureCode> {
    if bytes.len() < RIFF_HEADER_BYTES
        || &bytes[0..4] != b"RIFF"
        || &bytes[8..RIFF_HEADER_BYTES] != b"WAVE"
    {
        return Err(FailureCode::AudioUnreadable);
    }
    let mut format: Option<(u16, u32)> = None;
    let mut position = RIFF_HEADER_BYTES;
    while position + CHUNK_HEADER_BYTES <= bytes.len() {
        let id = &bytes[position..position + 4];
        let declared = u32::from_le_bytes([
            bytes[position + 4],
            bytes[position + 5],
            bytes[position + 6],
            bytes[position + 7],
        ]) as usize;
        let body = position + CHUNK_HEADER_BYTES;
        if id == b"fmt " {
            let fmt = bytes
                .get(body..body + FMT_BYTES)
                .ok_or(FailureCode::AudioUnreadable)?;
            format = Some(parse_format(fmt)?);
        } else if id == b"data" {
            let (channels, sample_rate) = format.ok_or(FailureCode::AudioUnreadable)?;
            let available = bytes.len() - body;
            // Zero or larger than the file: the recording never got its final size.
            let length = if declared == 0 || declared > available {
                available
            } else {
                declared
            };
            // A trailing odd byte is not a whole sample and is dropped.
            let samples = bytes[body..body + length]
                .as_chunks::<2>()
                .0
                .iter()
                .map(|pair| i16::from_le_bytes(*pair))
                .collect();
            return Ok(Pcm16 {
                channels,
                sample_rate,
                samples,
            });
        }
        position = body.saturating_add(declared).saturating_add(declared & 1);
    }
    Err(FailureCode::AudioUnreadable)
}

/// Channels and sample rate of a 16-bit PCM `fmt ` chunk body.
fn parse_format(fmt: &[u8]) -> Result<(u16, u32), FailureCode> {
    let tag = u16::from_le_bytes([fmt[0], fmt[1]]);
    let channels = u16::from_le_bytes([fmt[2], fmt[3]]);
    let sample_rate = u32::from_le_bytes([fmt[4], fmt[5], fmt[6], fmt[7]]);
    let bits = u16::from_le_bytes([fmt[14], fmt[15]]);
    let is_pcm = tag == WAVE_FORMAT_PCM || tag == WAVE_FORMAT_EXTENSIBLE;
    if !is_pcm || bits != 16 || channels == 0 || sample_rate == 0 {
        return Err(FailureCode::AudioUnreadable);
    }
    Ok((channels, sample_rate))
}

#[cfg(test)]
mod tests {
    use super::*;
    use hound::{WavSpec, WavWriter};

    fn temp_file(name: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!("notacion-audio-{}-{name}", uuid::Uuid::new_v4()))
    }

    #[test]
    fn a_stereo_48khz_recording_becomes_mono_16khz() {
        let path = temp_file("stereo.wav");
        let spec = WavSpec {
            channels: 2,
            sample_rate: 48_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut writer = WavWriter::create(&path, spec).expect("create");
        for _ in 0..(48_000 * 2) {
            writer.write_sample(8_000_i16).expect("left");
            writer.write_sample(8_000_i16).expect("right");
        }
        writer.finalize().expect("finalize");

        let audio = load_whisper_audio(&path).expect("audio");
        let _ = std::fs::remove_file(&path);
        assert_eq!(audio.len(), 32_000);
        // A constant signal is normalized to the peak target, so every sample
        // is equal and sits at the target level.
        assert!(audio.iter().all(|s| (s - WHISPER_PEAK_TARGET).abs() < 1e-5));
    }

    /// A WAV written by the recorder: one second of mono 16 kHz audio at a steady level.
    fn write_one_second(path: &std::path::Path) {
        let spec = WavSpec {
            channels: 1,
            sample_rate: 16_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut writer = WavWriter::create(path, spec).expect("create");
        for _ in 0..16_000 {
            writer.write_sample(4_000_i16).expect("sample");
        }
        writer.finalize().expect("finalize");
    }

    /// Overwrites the RIFF and `data` size fields of a canonical 44-byte header.
    fn set_header_sizes(path: &std::path::Path, riff_size: u32, data_size: u32) {
        let mut bytes = std::fs::read(path).expect("read");
        bytes[4..8].copy_from_slice(&riff_size.to_le_bytes());
        bytes[40..44].copy_from_slice(&data_size.to_le_bytes());
        std::fs::write(path, bytes).expect("write");
    }

    /// A recording cut short by a crash keeps zero sizes in its header, although
    /// the samples were written. Those samples must still be transcribed.
    #[test]
    fn an_unfinished_recording_is_read_to_its_end() {
        let path = temp_file("unfinished.wav");
        write_one_second(&path);
        set_header_sizes(&path, 0, 0);

        let audio = load_whisper_audio(&path);
        let _ = std::fs::remove_file(&path);
        assert_eq!(audio.expect("audio").len(), 16_000);
    }

    #[test]
    fn a_data_size_larger_than_the_file_is_clamped_to_the_bytes_present() {
        let path = temp_file("oversized.wav");
        write_one_second(&path);
        set_header_sizes(&path, u32::MAX, u32::MAX);

        let audio = load_whisper_audio(&path);
        let _ = std::fs::remove_file(&path);
        assert_eq!(audio.expect("audio").len(), 16_000);
    }

    #[test]
    fn missing_or_empty_files_are_unreadable() {
        assert_eq!(
            load_whisper_audio(&temp_file("missing.wav")),
            Err(FailureCode::AudioUnreadable)
        );
        let path = temp_file("empty.wav");
        let spec = WavSpec {
            channels: 1,
            sample_rate: 16_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        WavWriter::create(&path, spec)
            .expect("create")
            .finalize()
            .expect("finalize");
        let result = load_whisper_audio(&path);
        let _ = std::fs::remove_file(&path);
        assert_eq!(result, Err(FailureCode::AudioUnreadable));
    }
}
