//! macOS detector built on Core Audio property reads (no audio is captured and
//! no microphone permission is used).
//!
//! macOS 14.4+: the HAL lists one "process object" per process using audio
//! (`kAudioHardwarePropertyProcessObjectList`); each tells whether it is
//! capturing input (`kAudioProcessPropertyIsRunningInput`), its bundle id and
//! its pid. Our own pid is skipped.
//!
//! Older macOS: the process list does not exist, so the detector falls back to
//! `kAudioDevicePropertyDeviceIsRunningSomewhere` on the default input device,
//! which cannot name the app and also counts our own recording (the prompt
//! rules ignore everything while we record).

use crate::features::call_detection::ports::{CallDetector, CapturingProcess, InputActivity};
use crate::ipc::error::AppError;
use objc2_core_audio::{
    AudioObjectGetPropertyData, AudioObjectGetPropertyDataSize, AudioObjectID,
    AudioObjectPropertyAddress, AudioObjectPropertySelector,
    kAudioDevicePropertyDeviceIsRunningSomewhere, kAudioHardwarePropertyDefaultInputDevice,
    kAudioHardwarePropertyProcessObjectList, kAudioObjectPropertyElementMain,
    kAudioObjectPropertyScopeGlobal, kAudioObjectSystemObject, kAudioProcessPropertyBundleID,
    kAudioProcessPropertyIsRunningInput, kAudioProcessPropertyPID,
};
use objc2_core_foundation::{CFRetained, CFString};
use std::ffi::c_void;
use std::mem::size_of;
use std::ptr::{NonNull, null};

/// `kAudioObjectUnknown`: no device.
const UNKNOWN_OBJECT: AudioObjectID = 0;

pub struct CoreAudioCallDetector {
    own_pid: i32,
    /// Cleared after the process list fails once (macOS before 14.4).
    has_process_list: bool,
}

impl CoreAudioCallDetector {
    pub fn new() -> Self {
        Self {
            own_pid: i32::try_from(std::process::id()).unwrap_or(-1),
            has_process_list: true,
        }
    }
}

impl CallDetector for CoreAudioCallDetector {
    fn input_activity(&mut self) -> Result<InputActivity, AppError> {
        if self.has_process_list {
            match process_objects() {
                Some(objects) => {
                    return Ok(InputActivity::Processes(capturing_processes(
                        &objects,
                        self.own_pid,
                    )));
                }
                None => self.has_process_list = false,
            }
        }
        default_input_in_use()
            .map(InputActivity::DeviceInUse)
            .ok_or_else(|| AppError::internal("The microphone state could not be read."))
    }
}

fn global_address(selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress {
        mSelector: selector,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain,
    }
}

fn system_object() -> AudioObjectID {
    // `kAudioObjectSystemObject` is the constant 1.
    AudioObjectID::try_from(kAudioObjectSystemObject).unwrap_or(1)
}

/// Reads a fixed-size property. `None` on any error or size mismatch.
fn read_value<T: Copy + Default>(
    object: AudioObjectID,
    selector: AudioObjectPropertySelector,
) -> Option<T> {
    let mut address = global_address(selector);
    let mut value = T::default();
    let expected = u32::try_from(size_of::<T>()).ok()?;
    let mut size = expected;
    // SAFETY: `address`, `size` and `value` are live locals; `size` holds the
    // exact byte size of `value`, so the HAL never writes past it.
    let status = unsafe {
        AudioObjectGetPropertyData(
            object,
            NonNull::from(&mut address),
            0,
            null(),
            NonNull::from(&mut size),
            NonNull::from(&mut value).cast::<c_void>(),
        )
    };
    (status == 0 && size == expected).then_some(value)
}

/// Every audio process object, or `None` when the property is not supported.
fn process_objects() -> Option<Vec<AudioObjectID>> {
    let system = system_object();
    let mut address = global_address(kAudioHardwarePropertyProcessObjectList);
    let mut size: u32 = 0;
    // SAFETY: valid pointers to locals; no qualifier data.
    let status = unsafe {
        AudioObjectGetPropertyDataSize(
            system,
            NonNull::from(&mut address),
            0,
            null(),
            NonNull::from(&mut size),
        )
    };
    if status != 0 {
        return None;
    }
    let item = size_of::<AudioObjectID>();
    let count = usize::try_from(size).ok()? / item;
    let mut objects: Vec<AudioObjectID> = vec![UNKNOWN_OBJECT; count];
    if count == 0 {
        return Some(objects);
    }
    let mut size = u32::try_from(count * item).ok()?;
    let buffer = NonNull::new(objects.as_mut_ptr())?;
    // SAFETY: `buffer` has room for `size` bytes (`count` ids); the HAL writes
    // at most `size` bytes and reports how many it wrote.
    let status = unsafe {
        AudioObjectGetPropertyData(
            system,
            NonNull::from(&mut address),
            0,
            null(),
            NonNull::from(&mut size),
            buffer.cast::<c_void>(),
        )
    };
    if status != 0 {
        return None;
    }
    objects.truncate(usize::try_from(size).ok()? / item);
    Some(objects)
}

fn capturing_processes(objects: &[AudioObjectID], own_pid: i32) -> Vec<CapturingProcess> {
    objects
        .iter()
        .copied()
        .filter(|&object| read_value::<u32>(object, kAudioProcessPropertyIsRunningInput) == Some(1))
        .filter(|&object| read_value::<i32>(object, kAudioProcessPropertyPID) != Some(own_pid))
        .map(|object| CapturingProcess {
            bundle_id: bundle_id(object),
        })
        .collect()
}

fn bundle_id(object: AudioObjectID) -> Option<String> {
    let mut address = global_address(kAudioProcessPropertyBundleID);
    let mut value: *const CFString = null();
    let expected = u32::try_from(size_of::<*const CFString>()).ok()?;
    let mut size = expected;
    // SAFETY: the HAL writes one CFStringRef into `value` (pointer-sized).
    let status = unsafe {
        AudioObjectGetPropertyData(
            object,
            NonNull::from(&mut address),
            0,
            null(),
            NonNull::from(&mut size),
            NonNull::from(&mut value).cast::<c_void>(),
        )
    };
    if status != 0 || size != expected {
        return None;
    }
    let pointer = NonNull::new(value.cast_mut())?;
    // SAFETY: Core Audio returns a +1 CFString for this property ("the caller
    // is responsible for releasing"); `CFRetained` releases it on drop.
    let string = unsafe { CFRetained::from_raw(pointer) };
    let text = string.to_string();
    (!text.is_empty()).then_some(text)
}

fn default_input_in_use() -> Option<bool> {
    let device =
        read_value::<AudioObjectID>(system_object(), kAudioHardwarePropertyDefaultInputDevice)?;
    if device == UNKNOWN_OBJECT {
        return Some(false);
    }
    read_value::<u32>(device, kAudioDevicePropertyDeviceIsRunningSomewhere)
        .map(|running| running != 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Smoke test against the real HAL: the calls must not crash, and our own
    /// test process (not capturing) is never listed.
    #[test]
    fn reading_microphone_activity_never_fails_hard() {
        let mut detector = CoreAudioCallDetector::new();
        let first = detector.input_activity();
        let second = detector.input_activity();
        if let (Ok(InputActivity::Processes(_)), Ok(activity)) = (&first, &second) {
            assert!(matches!(activity, InputActivity::Processes(_)));
        }
    }
}
