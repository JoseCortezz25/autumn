//! Microphone capture: cpal input stream -> bounded channel -> writer thread ->
//! 16-bit PCM WAV file (hound). The audio callback never blocks: when the writer
//! falls behind, chunks are dropped instead of stalling the device.
//!
//! Pause and mute are atomic flags read by the callback (no locks). Pause stops
//! samples from being sent, so the WAV simply stops growing and resume appends
//! to the same file. Mute sends silence of the same length, so the timeline holds.
//! Written buffers go back to the callback through a recycle channel; the callback
//! only allocates when no recycled buffer is available.

use crate::ipc::error::AppError;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{
    Device, ErrorKind, FromSample, Sample, SampleFormat, SizedSample, Stream, StreamConfig,
};
use hound::{WavSpec, WavWriter};
use std::fs::File;
use std::io::BufWriter;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{Receiver, SyncSender, TrySendError, sync_channel};
use std::thread::JoinHandle;

/// Chunks of samples buffered between the audio callback and the file writer.
const CHANNEL_CAPACITY_CHUNKS: usize = 256;
const BITS_PER_SAMPLE: u16 = 16;
/// Full scale of a 16-bit sample. Louder values clamp to 1.0.
const FULL_SCALE: f32 = i16::MAX as f32;

const NO_MICROPHONE_MESSAGE: &str = "No microphone is available for recording.";
const UNSUPPORTED_MICROPHONE_MESSAGE: &str = "The microphone format is not supported.";
const RECORDING_FAILED_MESSAGE: &str = "The recording could not be written.";

pub type SampleChunk = Vec<i16>;

/// Flags shared between the use cases and the audio callback, plus the peak
/// level the callback reports for the voice meter.
#[derive(Debug, Default)]
pub struct CaptureControl {
    paused: AtomicBool,
    muted: AtomicBool,
    /// Bit pattern of the highest chunk peak (0..=1) since the last read. Non-negative
    /// floats order like their bits, so `fetch_max` keeps the loudest chunk.
    peak_bits: AtomicU32,
}

impl CaptureControl {
    pub fn set_paused(&self, paused: bool) {
        self.paused.store(paused, Ordering::Release);
    }

    pub fn set_muted(&self, muted: bool) {
        self.muted.store(muted, Ordering::Release);
    }

    pub fn is_paused(&self) -> bool {
        self.paused.load(Ordering::Acquire)
    }

    pub fn is_muted(&self) -> bool {
        self.muted.load(Ordering::Acquire)
    }

    /// Called from the audio callback: lock-free, keeps the loudest peak seen.
    pub fn record_level(&self, peak: f32) {
        self.peak_bits.fetch_max(peak.to_bits(), Ordering::Relaxed);
    }

    /// Returns the loudest peak since the previous call and starts the next window.
    pub fn take_level(&self) -> f32 {
        f32::from_bits(self.peak_bits.swap(0, Ordering::Relaxed))
    }
}

/// Peak of one chunk on a 0..=1 scale. Silence is 0; full scale (and anything
/// louder, which 16-bit input cannot produce but the clamp covers) is 1.
pub fn peak_level(samples: &[i16]) -> f32 {
    let peak = samples
        .iter()
        .map(|sample| u32::from(sample.unsigned_abs()))
        .max()
        .unwrap_or(0);
    (peak as f32 / FULL_SCALE).min(1.0)
}

/// Fills `out` with one device buffer: the converted samples, or silence of the
/// same length when muted. Reuses the buffer's capacity. Pure, so the callback's
/// shaping is testable without a device.
pub fn fill_chunk<T: Copy>(
    muted: bool,
    data: &[T],
    convert: impl Fn(T) -> i16,
    out: &mut SampleChunk,
) {
    out.clear();
    if muted {
        out.resize(data.len(), 0);
    } else {
        out.extend(data.iter().map(|sample| convert(*sample)));
    }
}

/// A running capture: the input stream plus the thread that writes its samples.
pub struct ActiveCapture {
    stream: Option<Stream>,
    writer: Option<JoinHandle<Result<(), AppError>>>,
    control: Arc<CaptureControl>,
    /// Test-only: set when `finish` runs, so a test can see the device was released.
    #[cfg(test)]
    finish_probe: Option<Arc<AtomicBool>>,
}

impl ActiveCapture {
    /// Flags the audio callback reads. The use cases set pause and mute through it.
    pub fn control(&self) -> Arc<CaptureControl> {
        self.control.clone()
    }

    /// Stops the microphone, drains the buffered samples and finalizes the WAV header.
    pub fn finish(mut self) -> Result<(), AppError> {
        #[cfg(test)]
        self.mark_finished();
        // Dropping the stream stops the callback and releases its sender, which
        // lets the writer thread drain the channel and finalize the file.
        drop(self.stream.take());
        match self.writer.take() {
            Some(writer) => writer
                .join()
                .map_err(|_| AppError::storage(RECORDING_FAILED_MESSAGE))?,
            None => Ok(()),
        }
    }

    #[cfg(test)]
    fn mark_finished(&self) {
        if let Some(probe) = &self.finish_probe {
            probe.store(true, Ordering::SeqCst);
        }
    }

    #[cfg(test)]
    pub fn detached() -> Self {
        Self {
            stream: None,
            writer: None,
            control: Arc::new(CaptureControl::default()),
            finish_probe: None,
        }
    }

    /// A capture with no device that sets `probe` when it is finished.
    #[cfg(test)]
    pub fn detached_observed(probe: Arc<AtomicBool>) -> Self {
        Self {
            stream: None,
            writer: None,
            control: Arc::new(CaptureControl::default()),
            finish_probe: Some(probe),
        }
    }
}

/// Opens the default input device and starts writing to `path`.
pub fn open_default_input(path: &Path) -> Result<ActiveCapture, AppError> {
    let host = cpal::default_host();
    let device = host
        .default_input_device()
        .ok_or_else(|| AppError::validation(NO_MICROPHONE_MESSAGE))?;
    let supported = device.default_input_config().map_err(map_device_error)?;
    let sample_format = supported.sample_format();
    let config = supported.config();

    let spec = WavSpec {
        channels: config.channels,
        sample_rate: config.sample_rate,
        bits_per_sample: BITS_PER_SAMPLE,
        sample_format: hound::SampleFormat::Int,
    };
    let writer = WavWriter::create(path, spec).map_err(map_wav_error)?;
    let (sender, receiver) = sync_channel::<SampleChunk>(CHANNEL_CAPACITY_CHUNKS);
    let (recycle_sender, recycle_receiver) = sync_channel::<SampleChunk>(CHANNEL_CAPACITY_CHUNKS);
    let control = Arc::new(CaptureControl::default());
    let callback = CallbackParts {
        sender,
        recycled: recycle_receiver,
        control: control.clone(),
    };

    let stream = match sample_format {
        SampleFormat::F32 => build_stream::<f32>(&device, &config, callback)?,
        SampleFormat::I16 => build_stream::<i16>(&device, &config, callback)?,
        SampleFormat::U16 => build_stream::<u16>(&device, &config, callback)?,
        SampleFormat::I32 => build_stream::<i32>(&device, &config, callback)?,
        _ => return Err(AppError::validation(UNSUPPORTED_MICROPHONE_MESSAGE)),
    };
    let writer_thread = std::thread::Builder::new()
        .name("meeting-recorder".to_owned())
        .spawn(move || write_samples(writer, receiver, recycle_sender))
        .map_err(|_| AppError::storage(RECORDING_FAILED_MESSAGE))?;
    stream.play().map_err(map_device_error)?;

    Ok(ActiveCapture {
        stream: Some(stream),
        writer: Some(writer_thread),
        control,
        #[cfg(test)]
        finish_probe: None,
    })
}

/// Everything the audio callback owns.
struct CallbackParts {
    sender: SyncSender<SampleChunk>,
    recycled: Receiver<SampleChunk>,
    control: Arc<CaptureControl>,
}

fn build_stream<T>(
    device: &Device,
    config: &StreamConfig,
    parts: CallbackParts,
) -> Result<Stream, AppError>
where
    T: SizedSample,
    i16: FromSample<T>,
{
    let CallbackParts {
        sender,
        recycled,
        control,
    } = parts;
    device
        .build_input_stream::<T, _, _>(
            *config,
            move |data: &[T], _info: &cpal::InputCallbackInfo| {
                // Paused: nothing is sent, so the file stops growing and no buffer is taken.
                if control.is_paused() {
                    return;
                }
                // Allocates only while the writer has not returned a buffer yet.
                let mut chunk = recycled
                    .try_recv()
                    .unwrap_or_else(|_| Vec::with_capacity(data.len()));
                fill_chunk(
                    control.is_muted(),
                    data,
                    |sample| i16::from_sample(sample),
                    &mut chunk,
                );
                control.record_level(peak_level(&chunk));
                match sender.try_send(chunk) {
                    Ok(()) | Err(TrySendError::Full(_) | TrySendError::Disconnected(_)) => {}
                }
            },
            |error| eprintln!("[notacion] recording stream error: {:?}", error.kind()),
            None,
        )
        .map_err(map_device_error)
}

/// Runs on the writer thread until every sender is gone, then finalizes the file.
/// Each written buffer goes back to the callback for reuse.
fn write_samples(
    mut writer: WavWriter<BufWriter<File>>,
    receiver: Receiver<SampleChunk>,
    recycle: SyncSender<SampleChunk>,
) -> Result<(), AppError> {
    for mut chunk in receiver {
        for sample in &chunk {
            writer.write_sample(*sample).map_err(map_wav_error)?;
        }
        chunk.clear();
        // A full pool just drops the buffer; the callback allocates when it needs one.
        let _ = recycle.try_send(chunk);
    }
    writer.finalize().map_err(map_wav_error)
}

fn map_device_error(error: cpal::Error) -> AppError {
    match error.kind() {
        ErrorKind::PermissionDenied => AppError::permission_denied(
            "Microphone access is denied. Allow notacion to use the microphone in System Settings.",
        ),
        ErrorKind::DeviceNotAvailable
        | ErrorKind::HostUnavailable
        | ErrorKind::InvalidInput
        | ErrorKind::UnsupportedConfig
        | ErrorKind::UnsupportedOperation => AppError::validation(NO_MICROPHONE_MESSAGE),
        _ => AppError::storage(RECORDING_FAILED_MESSAGE),
    }
}

fn map_wav_error(error: hound::Error) -> AppError {
    match error {
        hound::Error::IoError(io) if io.kind() == std::io::ErrorKind::PermissionDenied => {
            AppError::permission_denied("The recordings folder is not writable.")
        }
        _ => AppError::storage(RECORDING_FAILED_MESSAGE),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_spec() -> WavSpec {
        WavSpec {
            channels: 2,
            sample_rate: 16_000,
            bits_per_sample: BITS_PER_SAMPLE,
            sample_format: hound::SampleFormat::Int,
        }
    }

    fn temp_wav_path() -> std::path::PathBuf {
        std::env::temp_dir().join(format!(
            "notacion-capture-test-{}.wav",
            uuid::Uuid::new_v4()
        ))
    }

    #[test]
    fn writer_pipeline_produces_a_readable_wav_with_all_samples() {
        let path = temp_wav_path();
        let writer = WavWriter::create(&path, test_spec()).expect("create wav");
        let (sender, receiver) = sync_channel::<SampleChunk>(CHANNEL_CAPACITY_CHUNKS);
        let (recycle_sender, _recycle_receiver) =
            sync_channel::<SampleChunk>(CHANNEL_CAPACITY_CHUNKS);
        let handle = std::thread::spawn(move || write_samples(writer, receiver, recycle_sender));
        sender.send(vec![1, -2, 3, -4]).expect("send");
        sender.send(vec![5, 6]).expect("send");
        drop(sender);
        handle.join().expect("join").expect("write");

        let reader = hound::WavReader::open(&path).expect("open wav");
        let read_spec = reader.spec();
        assert_eq!(read_spec.channels, 2);
        assert_eq!(read_spec.sample_rate, 16_000);
        assert_eq!(read_spec.bits_per_sample, BITS_PER_SAMPLE);
        let samples: Vec<i16> = reader
            .into_samples::<i16>()
            .collect::<Result<_, _>>()
            .expect("samples");
        assert_eq!(samples, vec![1, -2, 3, -4, 5, 6]);
        std::fs::remove_file(&path).expect("cleanup");
    }

    /// Pause sends nothing; resume appends to the same writer. The finalized file
    /// keeps every written sample and its header matches the data.
    #[test]
    fn pause_and_resume_append_to_one_valid_wav() {
        let path = temp_wav_path();
        let writer = WavWriter::create(&path, test_spec()).expect("create wav");
        let (sender, receiver) = sync_channel::<SampleChunk>(CHANNEL_CAPACITY_CHUNKS);
        let (recycle_sender, recycle_receiver) =
            sync_channel::<SampleChunk>(CHANNEL_CAPACITY_CHUNKS);
        let handle = std::thread::spawn(move || write_samples(writer, receiver, recycle_sender));

        sender.send(vec![10, 11]).expect("first segment");
        // Paused: the callback sends nothing, so the writer sees no chunks here.
        sender.send(vec![20, 21]).expect("resumed segment");
        drop(sender);
        handle.join().expect("join").expect("write");

        // Written buffers come back for reuse (cleared).
        let recycled = recycle_receiver.try_recv().expect("recycled buffer");
        assert!(recycled.is_empty());

        let reader = hound::WavReader::open(&path).expect("open wav");
        assert_eq!(reader.duration(), 2);
        let samples: Vec<i16> = reader
            .into_samples::<i16>()
            .collect::<Result<_, _>>()
            .expect("samples");
        assert_eq!(samples, vec![10, 11, 20, 21]);
        std::fs::remove_file(&path).expect("cleanup");
    }

    #[test]
    fn muted_buffers_become_silence_of_the_same_length() {
        let mut out = SampleChunk::new();
        fill_chunk(true, &[7_i16, -9, 3], |sample| sample, &mut out);
        assert_eq!(out, vec![0, 0, 0]);
        fill_chunk(false, &[7_i16, -9, 3], |sample| sample, &mut out);
        assert_eq!(out, vec![7, -9, 3]);
    }

    #[test]
    fn capture_control_flags_are_independent_and_readable() {
        let control = CaptureControl::default();
        assert!(!control.is_paused() && !control.is_muted());
        control.set_paused(true);
        assert!(control.is_paused() && !control.is_muted());
        control.set_muted(true);
        control.set_paused(false);
        assert!(!control.is_paused() && control.is_muted());
    }

    #[test]
    fn peak_level_maps_silence_to_zero_and_full_scale_to_one() {
        assert_eq!(peak_level(&[]), 0.0);
        assert_eq!(peak_level(&[0, 0, 0]), 0.0);
        assert_eq!(peak_level(&[i16::MAX]), 1.0);
        assert_eq!(peak_level(&[0, -i16::MAX, 100]), 1.0);
    }

    #[test]
    fn peak_level_is_proportional_and_clamped_to_the_unit_range() {
        let half = peak_level(&[i16::MAX / 2]);
        assert!((half - 0.5).abs() < 0.001, "half scale was {half}");
        // -32768 has no positive counterpart; its magnitude must clamp, not overflow.
        assert_eq!(peak_level(&[i16::MIN]), 1.0);
        assert!((0.0..=1.0).contains(&peak_level(&[i16::MIN, 7])));
    }

    #[test]
    fn take_level_returns_the_loudest_peak_once_then_resets() {
        let control = CaptureControl::default();
        assert_eq!(control.take_level(), 0.0);
        control.record_level(0.25);
        control.record_level(0.6);
        control.record_level(0.1);
        assert_eq!(control.take_level(), 0.6);
        assert_eq!(control.take_level(), 0.0);
    }

    #[test]
    fn detached_capture_finishes_without_a_device() {
        let capture = ActiveCapture::detached();
        capture.control().set_paused(true);
        capture.finish().expect("finish");
    }
}
