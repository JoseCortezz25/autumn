//! Keeps the two tracks of a recording (microphone and system audio) on one
//! timeline. Pure logic: no device, no file, no clock read.
//!
//! Both tracks share one active clock that excludes paused time. A track's WAV
//! must hold as many frames as the clock has run: a system-audio tap delivers
//! nothing while nothing plays, and a busy writer may drop chunks, so each track
//! pads silence for missing time and drops audio that runs ahead. A small
//! tolerance absorbs normal callback jitter so live audio is never padded or cut
//! for being a few milliseconds late or early.

use std::time::{Duration, Instant};

/// How far a track may drift from the clock before it is padded or trimmed.
pub const ALIGNMENT_TOLERANCE: Duration = Duration::from_millis(120);

/// Recorded (running) time, excluding paused spans. Starts paused, so both tracks
/// can be opened first and then start together.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ActiveClock {
    accumulated: Duration,
    running_since: Option<Instant>,
}

impl ActiveClock {
    pub const fn paused() -> Self {
        Self {
            accumulated: Duration::ZERO,
            running_since: None,
        }
    }

    /// Starts counting at `now`. No-op while already running.
    pub fn resume(&mut self, now: Instant) {
        if self.running_since.is_none() {
            self.running_since = Some(now);
        }
    }

    /// Stops counting at `now`, keeping the time run so far. No-op while paused.
    pub fn pause(&mut self, now: Instant) {
        if let Some(since) = self.running_since.take() {
            self.accumulated += now.saturating_duration_since(since);
        }
    }

    #[cfg(test)]
    pub fn is_running(&self) -> bool {
        self.running_since.is_some()
    }

    pub fn elapsed(&self, now: Instant) -> Duration {
        let running = self
            .running_since
            .map_or(Duration::ZERO, |since| now.saturating_duration_since(since));
        self.accumulated + running
    }
}

/// Whole frames that fit in `elapsed` at `sample_rate`.
pub fn frames_in(elapsed: Duration, sample_rate: u32) -> u64 {
    let frames = elapsed.as_nanos() * u128::from(sample_rate) / 1_000_000_000;
    u64::try_from(frames).unwrap_or(u64::MAX)
}

/// What to write for one incoming chunk: silence first, then the first
/// `keep_frames` frames of the chunk (the rest is dropped).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ChunkPlan {
    pub silence_frames: u64,
    pub keep_frames: u64,
}

/// Tracks how many frames a track has written against what the clock expects.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TrackAligner {
    tolerance_frames: u64,
    written_frames: u64,
}

impl TrackAligner {
    pub fn new(sample_rate: u32) -> Self {
        Self {
            tolerance_frames: frames_in(ALIGNMENT_TOLERANCE, sample_rate),
            written_frames: 0,
        }
    }

    #[cfg(test)]
    pub fn written_frames(&self) -> u64 {
        self.written_frames
    }

    /// A chunk of `incoming` frames arrived when the clock expects `expected`
    /// frames in total. The chunk covers the most recent time, so the track should
    /// reach `expected - incoming` before it; a bigger gap is filled with silence.
    /// Frames beyond `expected + tolerance` would run ahead and are dropped.
    pub fn plan_chunk(&mut self, expected: u64, incoming: u64) -> ChunkPlan {
        let start = expected.saturating_sub(incoming);
        let silence_frames = if self.written_frames + self.tolerance_frames < start {
            start - self.written_frames
        } else {
            0
        };
        self.written_frames += silence_frames;
        let room = (expected + self.tolerance_frames).saturating_sub(self.written_frames);
        let keep_frames = incoming.min(room);
        self.written_frames += keep_frames;
        ChunkPlan {
            silence_frames,
            keep_frames,
        }
    }

    /// No audio arrived for a while (a system tap with nothing playing). Pads up to
    /// the tolerance below `expected`, leaving room for audio that is merely late.
    pub fn plan_idle(&mut self, expected: u64) -> u64 {
        let target = expected.saturating_sub(self.tolerance_frames);
        let silence = target.saturating_sub(self.written_frames);
        self.written_frames += silence;
        silence
    }

    /// The recording stopped: pads the track to exactly `expected` frames, so both
    /// tracks end at the same length.
    pub fn plan_finish(&mut self, expected: u64) -> u64 {
        let silence = expected.saturating_sub(self.written_frames);
        self.written_frames += silence;
        silence
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: u32 = 1_000; // 1 frame per millisecond keeps the numbers readable.
    const TOLERANCE: u64 = 120;

    fn ms(value: u64) -> Duration {
        Duration::from_millis(value)
    }

    #[test]
    fn the_clock_starts_paused_and_excludes_paused_time() {
        let origin = Instant::now();
        let mut clock = ActiveClock::paused();
        assert!(!clock.is_running());
        assert_eq!(clock.elapsed(origin + ms(500)), Duration::ZERO);

        clock.resume(origin);
        clock.resume(origin + ms(50)); // already running: ignored
        assert_eq!(clock.elapsed(origin + ms(300)), ms(300));
        clock.pause(origin + ms(400));
        clock.pause(origin + ms(450)); // already paused: ignored
        assert_eq!(clock.elapsed(origin + ms(9_000)), ms(400));
        clock.resume(origin + ms(1_000));
        assert_eq!(clock.elapsed(origin + ms(1_250)), ms(650));
    }

    #[test]
    fn frames_follow_the_sample_rate() {
        assert_eq!(frames_in(Duration::from_secs(2), 48_000), 96_000);
        assert_eq!(frames_in(ms(10), 44_100), 441);
        assert_eq!(frames_in(Duration::ZERO, 48_000), 0);
    }

    #[test]
    fn steady_audio_is_written_untouched() {
        let mut aligner = TrackAligner::new(RATE);
        for step in 1..=100 {
            let plan = aligner.plan_chunk(step * 10, 10);
            assert_eq!(
                plan,
                ChunkPlan {
                    silence_frames: 0,
                    keep_frames: 10
                }
            );
        }
        assert_eq!(aligner.written_frames(), 1_000);
    }

    #[test]
    fn small_jitter_is_neither_padded_nor_trimmed() {
        let mut aligner = TrackAligner::new(RATE);
        // 60 ms late, then two chunks in a burst.
        assert_eq!(aligner.plan_chunk(70, 10).silence_frames, 0);
        let burst = aligner.plan_chunk(80, 10);
        assert_eq!((burst.silence_frames, burst.keep_frames), (0, 10));
        assert_eq!(aligner.written_frames(), 20);
    }

    #[test]
    fn a_silent_system_tap_is_padded_so_later_audio_lands_at_its_real_time() {
        let mut aligner = TrackAligner::new(RATE);
        // Nothing plays for two seconds: idle ticks pad to just below the clock.
        assert_eq!(aligner.plan_idle(1_000), 1_000 - TOLERANCE);
        assert_eq!(aligner.plan_idle(2_000), 1_000);
        assert_eq!(aligner.written_frames(), 2_000 - TOLERANCE);
        // Then a call participant speaks: the chunk ends at the clock.
        let plan = aligner.plan_chunk(2_010, 10);
        assert_eq!(
            plan,
            ChunkPlan {
                silence_frames: 0,
                keep_frames: 10
            }
        );
        // A long gap with no idle tick is filled right before the next chunk.
        let late = aligner.plan_chunk(5_000, 10);
        assert_eq!(aligner.written_frames(), 5_000);
        assert_eq!(late.silence_frames, 4_990 - (2_000 - TOLERANCE + 10));
    }

    #[test]
    fn audio_running_ahead_of_the_clock_is_dropped() {
        let mut aligner = TrackAligner::new(RATE);
        aligner.plan_chunk(100, 100);
        // The clock says 110 frames, but 300 more arrive: only up to the tolerance is kept.
        let plan = aligner.plan_chunk(110, 300);
        assert_eq!(plan.silence_frames, 0);
        assert_eq!(plan.keep_frames, 110 + TOLERANCE - 100);
        // Fully ahead: nothing more is kept until the clock catches up.
        assert_eq!(aligner.plan_chunk(110, 10).keep_frames, 0);
    }

    #[test]
    fn finish_pads_both_tracks_to_the_same_length() {
        let mut microphone = TrackAligner::new(RATE);
        let mut system = TrackAligner::new(RATE);
        microphone.plan_chunk(3_000, 2_990);
        system.plan_idle(1_000);
        let end = 3_000;
        microphone.plan_finish(end);
        system.plan_finish(end);
        assert_eq!(microphone.written_frames(), end);
        assert_eq!(system.written_frames(), end);
        // Finishing again adds nothing.
        assert_eq!(system.plan_finish(end), 0);
    }

    #[test]
    fn a_paused_clock_stops_the_padding() {
        let origin = Instant::now();
        let mut clock = ActiveClock::paused();
        let mut aligner = TrackAligner::new(RATE);
        clock.resume(origin);
        clock.pause(origin + ms(1_000));
        let expected = frames_in(clock.elapsed(origin + ms(60_000)), RATE);
        aligner.plan_finish(expected);
        // A minute of wall time passed, but only the running second is on the track.
        assert_eq!(aligner.written_frames(), 1_000);
    }
}
