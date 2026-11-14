//! Audio capture for meetings: two cpal input streams (the microphone, and the
//! system output through a loopback tap) -> bounded channels -> one writer thread
//! per track -> 16-bit PCM WAV files (hound). The audio callbacks never block:
//! when a writer falls behind, chunks are dropped instead of stalling the device.
//!
//! Both tracks share one `RecordingClock`. Pause stops the clock and the callbacks
//! stop sending, so the files stop growing and resume appends to them. Mute (per
//! track) sends silence of the same length. Each writer keeps its file in step
//! with the clock (`timeline::TrackAligner`): a loopback tap delivers nothing while
//! nothing plays, so the gap is padded with silence and both files stay aligned.
//! Written buffers go back to the callback through a recycle channel; the callback
//! only allocates when no recycled buffer is available.
//!
//! System audio: on macOS (14.2+) a global process tap of every process except
//! notacion, exposed by a private aggregate device that cpal opens as an input
//! (`system_audio_tap`). It is not tied to the output device, so it survives a
//! default-output change or a Bluetooth headset switching to its hands-free
//! profile mid-call. On Windows cpal opens a WASAPI loopback client on the
//! default output. Elsewhere, or when that fails, the meeting records the
//! microphone only. A refused permission does not fail: the tap delivers exact
//! zeros, which `signal_watch` reports so the UI can warn.

#[cfg(target_os = "macos")]
use super::system_audio_tap::SystemAudioTap;
use crate::features::meetings::signal_watch::{DIGITAL_SILENCE_THRESHOLD, DigitalSilenceWatch};
use crate::features::meetings::timeline::{ActiveClock, TrackAligner, frames_in};
use crate::ipc::error::AppError;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{
    Device, ErrorKind, FromSample, Sample, SampleFormat, SizedSample, Stream, StreamConfig,
    SupportedStreamConfig,
};
use hound::{WavSpec, WavWriter};
use std::fs::File;
use std::io::BufWriter;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, SyncSender, TrySendError, sync_channel};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

/// Chunks of samples buffered between the audio callback and the file writer.
const CHANNEL_CAPACITY_CHUNKS: usize = 256;
const BITS_PER_SAMPLE: u16 = 16;
/// Full scale of a 16-bit sample. Louder values clamp to 1.0.
const FULL_SCALE: f32 = i16::MAX as f32;
/// How often a writer with no incoming audio pads its track up to the clock.
const IDLE_TICK: Duration = Duration::from_millis(250);

const NO_MICROPHONE_MESSAGE: &str = "No microphone is available for recording.";
const UNSUPPORTED_FORMAT_MESSAGE: &str = "The audio device format is not supported.";
const MICROPHONE_DENIED_MESSAGE: &str =
    "Microphone access is denied. Allow notacion to use the microphone in System Settings.";
const NO_SYSTEM_AUDIO_MESSAGE: &str = "System audio cannot be recorded on this computer.";
const SYSTEM_AUDIO_DENIED_MESSAGE: &str =
    "System audio recording is denied. Allow notacion to record system audio in System Settings.";
const RECORDING_FAILED_MESSAGE: &str = "The recording could not be written.";

pub type SampleChunk = Vec<i16>;

/// The active-time clock shared by both tracks of a recording. It starts paused:
/// the tracks are opened first and then started together with `resume`. The
/// callbacks read only the lock-free `paused` flag; the writers and the use cases
/// take the short clock lock.
#[derive(Debug)]
pub struct RecordingClock {
    paused: AtomicBool,
    clock: Mutex<ActiveClock>,
}

impl Default for RecordingClock {
    fn default() -> Self {
        Self {
            paused: AtomicBool::new(true),
            clock: Mutex::new(ActiveClock::paused()),
        }
    }
}

impl RecordingClock {
    pub fn resume(&self) {
        self.lock().resume(Instant::now());
        self.paused.store(false, Ordering::Release);
    }

    pub fn pause(&self) {
        self.paused.store(true, Ordering::Release);
        self.lock().pause(Instant::now());
    }

    pub fn is_paused(&self) -> bool {
        self.paused.load(Ordering::Acquire)
    }

    /// Recorded time so far, paused spans excluded.
    pub fn elapsed(&self) -> Duration {
        self.lock().elapsed(Instant::now())
    }

    /// A paused clock that has already run for `elapsed` (tests).
    #[cfg(test)]
    pub fn paused_after(elapsed: Duration) -> Self {
        let mut clock = ActiveClock::paused();
        let origin = Instant::now();
        clock.resume(origin);
        clock.pause(origin + elapsed);
        Self {
            paused: AtomicBool::new(true),
            clock: Mutex::new(clock),
        }
    }

    /// The clock holds plain data, so a panicked holder cannot leave it inconsistent.
    fn lock(&self) -> MutexGuard<'_, ActiveClock> {
        self.clock.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Flags of one track, shared between the use cases and its audio callback, plus
/// the peak level the callback reports for the voice meter.
#[derive(Debug)]
pub struct CaptureControl {
    clock: Arc<RecordingClock>,
    muted: AtomicBool,
    /// Bit pattern of the highest chunk peak (0..=1) since the last read. Non-negative
    /// floats order like their bits, so `fetch_max` keeps the loudest chunk.
    peak_bits: AtomicU32,
    /// Set while the track has delivered only exact zeros for too long (see
    /// `signal_watch`). Only the system track is watched.
    is_digitally_silent: AtomicBool,
}

impl CaptureControl {
    pub fn new(clock: Arc<RecordingClock>) -> Self {
        Self {
            clock,
            muted: AtomicBool::new(false),
            peak_bits: AtomicU32::new(0),
            is_digitally_silent: AtomicBool::new(false),
        }
    }

    pub fn set_muted(&self, muted: bool) {
        self.muted.store(muted, Ordering::Release);
    }

    /// The recording's pause, shared by every track.
    pub fn is_paused(&self) -> bool {
        self.clock.is_paused()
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

    /// Called from the audio callback with the silence watch's verdict.
    pub fn set_digitally_silent(&self, is_silent: bool) {
        self.is_digitally_silent.store(is_silent, Ordering::Relaxed);
    }

    /// Whether the track has delivered only exact digital zeros for longer than
    /// `DIGITAL_SILENCE_THRESHOLD` of unmuted recording, and never any signal.
    pub fn is_digitally_silent(&self) -> bool {
        self.is_digitally_silent.load(Ordering::Relaxed)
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

/// A running capture of one track: the input stream plus the thread that writes its samples.
pub struct ActiveCapture {
    stream: Option<Stream>,
    writer: Option<JoinHandle<Result<(), AppError>>>,
    control: Arc<CaptureControl>,
    /// The tap the system track reads. Declared after `stream`, so it is
    /// destroyed after the stream that uses it (on `finish` and on drop).
    #[cfg(target_os = "macos")]
    system_tap: Option<SystemAudioTap>,
    /// Test-only: set when `finish` runs, so a test can see the device was released.
    #[cfg(test)]
    finish_probe: Option<Arc<AtomicBool>>,
}

impl ActiveCapture {
    /// Flags the audio callback reads. The use cases set mute through it.
    pub fn control(&self) -> Arc<CaptureControl> {
        self.control.clone()
    }

    /// Stops the device, drains the buffered samples, pads the track to the clock
    /// and finalizes the WAV header. Pause the clock first so every track ends at
    /// the same length.
    pub fn finish(mut self) -> Result<(), AppError> {
        #[cfg(test)]
        self.mark_finished();
        // Dropping the stream stops the callback and releases its sender, which
        // lets the writer thread drain the channel and finalize the file.
        drop(self.stream.take());
        // The stream is gone, so its tap and aggregate device can go too.
        #[cfg(target_os = "macos")]
        drop(self.system_tap.take());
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
    pub fn detached(clock: Arc<RecordingClock>) -> Self {
        Self {
            stream: None,
            writer: None,
            control: Arc::new(CaptureControl::new(clock)),
            #[cfg(target_os = "macos")]
            system_tap: None,
            finish_probe: None,
        }
    }

    /// A capture with no device that sets `probe` when it is finished.
    #[cfg(test)]
    pub fn detached_observed(clock: Arc<RecordingClock>, probe: Arc<AtomicBool>) -> Self {
        Self {
            stream: None,
            writer: None,
            control: Arc::new(CaptureControl::new(clock)),
            #[cfg(target_os = "macos")]
            system_tap: None,
            finish_probe: Some(probe),
        }
    }
}

/// Where the tracks of a recording are written.
pub struct CapturePaths<'a> {
    pub microphone: &'a Path,
    /// `None` when the meeting does not record system audio (in person): the
    /// system capture is then never opened.
    pub system: Option<&'a Path>,
}

/// The opened tracks. `system` is `None` when system audio was not requested
/// or could not be opened.
pub struct OpenedCaptures {
    pub microphone: ActiveCapture,
    pub system: Option<ActiveCapture>,
}

/// Opens the microphone (required) and, when requested, the system output
/// (best effort). Both wait for `clock` to be resumed before they write anything.
pub fn open_meeting_captures(
    paths: &CapturePaths<'_>,
    clock: &Arc<RecordingClock>,
) -> Result<OpenedCaptures, AppError> {
    let microphone = open_microphone(paths.microphone, clock)?;
    let system = paths
        .system
        .and_then(|path| match open_system_audio(path, clock) {
            Ok(capture) => Some(capture),
            Err(error) => {
                eprintln!(
                    "[notacion] system audio is not recorded ({}): {}",
                    error.code.as_str(),
                    error.message
                );
                let _ = std::fs::remove_file(path);
                None
            }
        });
    Ok(OpenedCaptures { microphone, system })
}

/// Opens the default input device and starts writing to `path`.
fn open_microphone(path: &Path, clock: &Arc<RecordingClock>) -> Result<ActiveCapture, AppError> {
    let host = cpal::default_host();
    let device = host
        .default_input_device()
        .ok_or_else(|| AppError::validation(NO_MICROPHONE_MESSAGE))?;
    let supported = device
        .default_input_config()
        .map_err(map_microphone_error)?;
    start_capture(
        &device,
        &supported,
        path,
        clock,
        map_microphone_error,
        SilenceWatching::Off,
    )
}

/// How long to wait for a new aggregate device to appear in the device list.
#[cfg(target_os = "macos")]
const AGGREGATE_LOOKUP_ATTEMPTS: u32 = 20;
#[cfg(target_os = "macos")]
const AGGREGATE_LOOKUP_INTERVAL: Duration = Duration::from_millis(25);

/// Opens a global tap of every process except notacion (see the module docs).
#[cfg(target_os = "macos")]
fn open_system_audio(path: &Path, clock: &Arc<RecordingClock>) -> Result<ActiveCapture, AppError> {
    let tap = SystemAudioTap::create().map_err(|error| {
        eprintln!(
            "[notacion] system audio tap failed at {} (status {})",
            error.step, error.status
        );
        AppError::validation(NO_SYSTEM_AUDIO_MESSAGE)
    })?;
    let host = cpal::default_host();
    let id = cpal::DeviceId::new(cpal::platform::HostId::CoreAudio, tap.aggregate_uid());
    let device = (0..AGGREGATE_LOOKUP_ATTEMPTS)
        .find_map(|attempt| {
            if attempt > 0 {
                std::thread::sleep(AGGREGATE_LOOKUP_INTERVAL);
            }
            host.device_by_id(&id)
        })
        .ok_or_else(|| AppError::validation(NO_SYSTEM_AUDIO_MESSAGE))?;
    let supported = device
        .default_input_config()
        .map_err(map_system_audio_error)?;
    let mut capture = start_capture(
        &device,
        &supported,
        path,
        clock,
        map_system_audio_error,
        SilenceWatching::On,
    )?;
    capture.system_tap = Some(tap);
    Ok(capture)
}

/// Opens a loopback capture of the default output device (WASAPI).
#[cfg(target_os = "windows")]
fn open_system_audio(path: &Path, clock: &Arc<RecordingClock>) -> Result<ActiveCapture, AppError> {
    let host = cpal::default_host();
    let device = host
        .default_output_device()
        .ok_or_else(|| AppError::validation(NO_SYSTEM_AUDIO_MESSAGE))?;
    let supported = device
        .default_output_config()
        .map_err(map_system_audio_error)?;
    start_capture(
        &device,
        &supported,
        path,
        clock,
        map_system_audio_error,
        SilenceWatching::On,
    )
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn open_system_audio(
    _path: &Path,
    _clock: &Arc<RecordingClock>,
) -> Result<ActiveCapture, AppError> {
    Err(AppError::validation(NO_SYSTEM_AUDIO_MESSAGE))
}

/// Whether a track reports exact digital silence (see `signal_watch`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SilenceWatching {
    On,
    Off,
}

/// Builds an input stream on `device` and the writer thread of its track.
fn start_capture(
    device: &Device,
    supported: &SupportedStreamConfig,
    path: &Path,
    clock: &Arc<RecordingClock>,
    map_error: fn(cpal::Error) -> AppError,
    watching: SilenceWatching,
) -> Result<ActiveCapture, AppError> {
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
    let control = Arc::new(CaptureControl::new(clock.clone()));
    let callback = CallbackParts {
        sender,
        recycled: recycle_receiver,
        control: control.clone(),
        silence: (watching == SilenceWatching::On).then(|| {
            DigitalSilenceWatch::new(
                config.sample_rate,
                config.channels,
                DIGITAL_SILENCE_THRESHOLD,
            )
        }),
    };

    let stream = match sample_format {
        SampleFormat::F32 => build_stream::<f32>(device, &config, callback, map_error)?,
        SampleFormat::I16 => build_stream::<i16>(device, &config, callback, map_error)?,
        SampleFormat::U16 => build_stream::<u16>(device, &config, callback, map_error)?,
        SampleFormat::I32 => build_stream::<i32>(device, &config, callback, map_error)?,
        _ => return Err(AppError::validation(UNSUPPORTED_FORMAT_MESSAGE)),
    };
    let track = TrackLayout {
        clock: clock.clone(),
        sample_rate: config.sample_rate,
        channels: config.channels,
    };
    let writer_thread = std::thread::Builder::new()
        .name("meeting-recorder".to_owned())
        .spawn(move || write_samples(writer, receiver, recycle_sender, &track))
        .map_err(|_| AppError::storage(RECORDING_FAILED_MESSAGE))?;
    stream.play().map_err(map_error)?;

    Ok(ActiveCapture {
        stream: Some(stream),
        writer: Some(writer_thread),
        control,
        #[cfg(target_os = "macos")]
        system_tap: None,
        #[cfg(test)]
        finish_probe: None,
    })
}

/// Everything the audio callback owns.
struct CallbackParts {
    sender: SyncSender<SampleChunk>,
    recycled: Receiver<SampleChunk>,
    control: Arc<CaptureControl>,
    /// Watches for exact digital silence (system track only).
    silence: Option<DigitalSilenceWatch>,
}

fn build_stream<T>(
    device: &Device,
    config: &StreamConfig,
    parts: CallbackParts,
    map_error: fn(cpal::Error) -> AppError,
) -> Result<Stream, AppError>
where
    T: SizedSample,
    i16: FromSample<T>,
{
    let CallbackParts {
        sender,
        recycled,
        control,
        mut silence,
    } = parts;
    device
        .build_input_stream::<T, _, _>(
            *config,
            move |data: &[T], _info: &cpal::InputCallbackInfo| {
                // Paused (or not started yet): nothing is sent, so the file does not grow.
                if control.is_paused() {
                    return;
                }
                // Allocates only while the writer has not returned a buffer yet.
                let mut chunk = recycled
                    .try_recv()
                    .unwrap_or_else(|_| Vec::with_capacity(data.len()));
                let is_muted = control.is_muted();
                fill_chunk(
                    is_muted,
                    data,
                    |sample| i16::from_sample(sample),
                    &mut chunk,
                );
                control.record_level(peak_level(&chunk));
                // Muted audio is silence we wrote, not silence we heard: not fed.
                if let Some(watch) = silence.as_mut().filter(|_| !is_muted) {
                    control.set_digitally_silent(watch.observe(&chunk));
                }
                match sender.try_send(chunk) {
                    Ok(()) | Err(TrySendError::Full(_) | TrySendError::Disconnected(_)) => {}
                }
            },
            |error| eprintln!("[notacion] recording stream error: {:?}", error.kind()),
            None,
        )
        .map_err(map_error)
}

/// What a writer needs to keep its track on the shared timeline.
struct TrackLayout {
    clock: Arc<RecordingClock>,
    sample_rate: u32,
    channels: u16,
}

impl TrackLayout {
    fn expected_frames(&self) -> u64 {
        frames_in(self.clock.elapsed(), self.sample_rate)
    }

    fn samples(&self, frames: u64) -> u64 {
        frames.saturating_mul(u64::from(self.channels.max(1)))
    }
}

/// Runs on the writer thread until every sender is gone, then pads the track to
/// the clock and finalizes the file. Each written buffer goes back to the callback
/// for reuse. While no audio arrives, the track is padded with silence on a tick.
fn write_samples(
    mut writer: WavWriter<BufWriter<File>>,
    receiver: Receiver<SampleChunk>,
    recycle: SyncSender<SampleChunk>,
    track: &TrackLayout,
) -> Result<(), AppError> {
    let mut aligner = TrackAligner::new(track.sample_rate);
    let channels = usize::from(track.channels.max(1));
    loop {
        match receiver.recv_timeout(IDLE_TICK) {
            Ok(mut chunk) => {
                let incoming = (chunk.len() / channels) as u64;
                let plan = aligner.plan_chunk(track.expected_frames(), incoming);
                write_silence(&mut writer, track.samples(plan.silence_frames))?;
                let keep = usize::try_from(track.samples(plan.keep_frames))
                    .unwrap_or(usize::MAX)
                    .min(chunk.len());
                for sample in &chunk[..keep] {
                    writer.write_sample(*sample).map_err(map_wav_error)?;
                }
                chunk.clear();
                // A full pool just drops the buffer; the callback allocates when it needs one.
                let _ = recycle.try_send(chunk);
            }
            Err(RecvTimeoutError::Timeout) => {
                let silence = aligner.plan_idle(track.expected_frames());
                write_silence(&mut writer, track.samples(silence))?;
            }
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }
    let silence = aligner.plan_finish(track.expected_frames());
    write_silence(&mut writer, track.samples(silence))?;
    writer.finalize().map_err(map_wav_error)
}

fn write_silence(writer: &mut WavWriter<BufWriter<File>>, samples: u64) -> Result<(), AppError> {
    for _ in 0..samples {
        writer.write_sample(0_i16).map_err(map_wav_error)?;
    }
    Ok(())
}

fn map_microphone_error(error: cpal::Error) -> AppError {
    map_device_error(error, MICROPHONE_DENIED_MESSAGE, NO_MICROPHONE_MESSAGE)
}

#[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
fn map_system_audio_error(error: cpal::Error) -> AppError {
    map_device_error(error, SYSTEM_AUDIO_DENIED_MESSAGE, NO_SYSTEM_AUDIO_MESSAGE)
}

fn map_device_error(error: cpal::Error, denied: &str, unavailable: &str) -> AppError {
    match error.kind() {
        ErrorKind::PermissionDenied => AppError::permission_denied(denied),
        ErrorKind::DeviceNotAvailable
        | ErrorKind::HostUnavailable
        | ErrorKind::InvalidInput
        | ErrorKind::UnsupportedConfig
        | ErrorKind::UnsupportedOperation => AppError::validation(unavailable),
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

    /// A track whose clock never ran: alignment neither pads nor trims.
    fn frozen_track(channels: u16) -> TrackLayout {
        TrackLayout {
            clock: Arc::new(RecordingClock::default()),
            sample_rate: 16_000,
            channels,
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
        let handle = std::thread::spawn(move || {
            write_samples(writer, receiver, recycle_sender, &frozen_track(2))
        });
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
        let handle = std::thread::spawn(move || {
            write_samples(writer, receiver, recycle_sender, &frozen_track(2))
        });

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
    fn pause_is_shared_by_every_track_and_mute_is_per_track() {
        let clock = Arc::new(RecordingClock::default());
        let microphone = CaptureControl::new(clock.clone());
        let system = CaptureControl::new(clock.clone());
        // A new clock waits for both tracks to open.
        assert!(microphone.is_paused() && system.is_paused());
        clock.resume();
        assert!(!microphone.is_paused() && !system.is_paused());
        system.set_muted(true);
        assert!(system.is_muted() && !microphone.is_muted());
        clock.pause();
        assert!(microphone.is_paused() && system.is_paused());
        assert!(system.is_muted() && !microphone.is_muted());
    }

    /// A system tap that delivered almost nothing is padded to the clock, with the
    /// late audio at the end, where it really happened.
    #[test]
    fn a_track_that_received_little_audio_is_padded_to_the_clock_length() {
        let path = temp_wav_path();
        let spec = WavSpec {
            channels: 1,
            ..test_spec()
        };
        let writer = WavWriter::create(&path, spec).expect("create wav");
        let (sender, receiver) = sync_channel::<SampleChunk>(CHANNEL_CAPACITY_CHUNKS);
        let (recycle_sender, _recycle_receiver) =
            sync_channel::<SampleChunk>(CHANNEL_CAPACITY_CHUNKS);
        let track = TrackLayout {
            clock: Arc::new(RecordingClock::paused_after(Duration::from_secs(1))),
            sample_rate: 16_000,
            channels: 1,
        };
        let handle =
            std::thread::spawn(move || write_samples(writer, receiver, recycle_sender, &track));
        sender.send(vec![5, 6, 7, 8]).expect("send");
        drop(sender);
        handle.join().expect("join").expect("write");

        let reader = hound::WavReader::open(&path).expect("open wav");
        assert_eq!(reader.duration(), 16_000);
        let samples: Vec<i16> = reader
            .into_samples::<i16>()
            .collect::<Result<_, _>>()
            .expect("samples");
        assert!(samples[..15_996].iter().all(|sample| *sample == 0));
        assert_eq!(&samples[15_996..], &[5, 6, 7, 8]);
        std::fs::remove_file(&path).expect("cleanup");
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
        let control = CaptureControl::new(Arc::new(RecordingClock::default()));
        assert_eq!(control.take_level(), 0.0);
        control.record_level(0.25);
        control.record_level(0.6);
        control.record_level(0.1);
        assert_eq!(control.take_level(), 0.6);
        assert_eq!(control.take_level(), 0.0);
    }

    #[test]
    fn detached_capture_finishes_without_a_device() {
        let capture = ActiveCapture::detached(Arc::new(RecordingClock::default()));
        capture.control().set_muted(true);
        capture.finish().expect("finish");
    }
}
