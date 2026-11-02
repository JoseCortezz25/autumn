//! whisper.cpp engine through `whisper-rs`. Model load and decoding run on the
//! worker thread; the callbacks only forward to the hooks.

use crate::features::transcription::domain::FailureCode;
use crate::features::transcription::ports::{EngineHooks, RawSegment, SpeechEngine};
use std::ffi::c_void;
use std::os::raw::c_int;
use std::path::Path;
use whisper_rs::{
    FullParams, SamplingStrategy, SegmentCallbackData, WhisperContext, WhisperContextParameters,
    get_lang_str,
};

/// Whisper reports segment times in centiseconds.
const MILLIS_PER_WHISPER_UNIT: i64 = 10;
const MAX_THREADS: usize = 8;

pub struct WhisperEngine;

fn decoder_threads() -> c_int {
    std::thread::available_parallelism()
        .map(|count| count.get().min(MAX_THREADS))
        .ok()
        .and_then(|count| c_int::try_from(count).ok())
        .unwrap_or(4)
}

/// What the abort callback needs: the worker's cancellation check.
struct AbortProbe<'a> {
    is_cancelled: &'a (dyn Fn() -> bool + Send + Sync),
}

/// C-compatible abort callback. It reads the user data as `AbortProbe`, the
/// same type the engine stored, and never unwinds across the C boundary.
unsafe extern "C" fn abort_trampoline(user_data: *mut c_void) -> bool {
    if user_data.is_null() {
        return false;
    }
    // SAFETY: `transcribe` stored a pointer to a live `AbortProbe` for this call.
    let probe = unsafe { &*(user_data as *const AbortProbe<'_>) };
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| (probe.is_cancelled)()))
        .unwrap_or(true)
}

impl SpeechEngine for WhisperEngine {
    fn transcribe(
        &self,
        model_path: &Path,
        audio: &[f32],
        hooks: EngineHooks,
    ) -> Result<Option<String>, FailureCode> {
        let context =
            WhisperContext::new_with_params(model_path, WhisperContextParameters::default())
                .map_err(|_| FailureCode::ModelUnavailable)?;
        let mut state = context
            .create_state()
            .map_err(|_| FailureCode::ModelUnavailable)?;
        (hooks.on_loaded)();

        let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
        // Automatic language detection followed by transcription. Do NOT enable
        // detect_language: whisper.cpp returns right after detecting the language
        // in that mode, producing no segments. The detected code is read below.
        params.set_language(None);
        params.set_detect_language(false);
        params.set_n_threads(decoder_threads());
        params.set_print_special(false);
        params.set_print_progress(false);
        params.set_print_realtime(false);
        params.set_print_timestamps(false);

        let on_progress = hooks.on_progress.clone();
        params.set_progress_callback_safe(move |percent: i32| {
            on_progress(u8::try_from(percent.clamp(0, 100)).unwrap_or(100));
        });
        // Cancellation goes through a plain C callback with a probe we own. The
        // probe lives until `full` returns, and the trampoline reads that same
        // type. whisper-rs 0.16's `set_abort_callback_safe` stores a double-boxed
        // closure but reads it back as the bare closure type: a memory fault.
        let probe = AbortProbe {
            is_cancelled: &*hooks.is_cancelled,
        };
        // SAFETY: the probe is declared before `params` and outlives `state.full`,
        // which is the only place whisper calls the abort callback.
        unsafe {
            params.set_abort_callback(Some(abort_trampoline));
            params.set_abort_callback_user_data(&probe as *const AbortProbe<'_> as *mut c_void);
        }
        let on_segment = hooks.on_segment.clone();
        params.set_segment_callback_safe(move |data: SegmentCallbackData| {
            on_segment(RawSegment {
                start_ms: data.start_timestamp * MILLIS_PER_WHISPER_UNIT,
                end_ms: data.end_timestamp * MILLIS_PER_WHISPER_UNIT,
                text: data.text,
            });
        });

        state
            .full(params, audio)
            .map_err(|_| FailureCode::TranscriptionFailed)?;
        let language = get_lang_str(state.full_lang_id_from_state()).map(str::to_owned);
        Ok(language)
    }
}
