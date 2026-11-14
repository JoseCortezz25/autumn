//! macOS system-audio source for call recordings: a global Core Audio process
//! tap (every process except notacion) inside a private aggregate device.
//!
//! The tap is not tied to an output device or stream, unlike a loopback of the
//! default output device. It keeps hearing the call when the output changes
//! (another device becomes the default) or a Bluetooth headset switches profile
//! (A2DP to hands-free when the call app opens its microphone), which rebuilds
//! the output device. The aggregate device exposes the tap as an input, so cpal
//! opens it by UID like any microphone. Dropping the `SystemAudioTap` destroys
//! the aggregate device and then the tap; drop the input stream first.
//!
//! Without the "System Audio Recording" permission (attributed to the app, or
//! to the terminal that launched it in development) the tap is still created
//! and delivers exact digital silence: `signal_watch` detects that.

use objc2::AnyThread;
use objc2::rc::Retained;
use objc2_core_audio::{
    AudioHardwareCreateAggregateDevice, AudioHardwareCreateProcessTap,
    AudioHardwareDestroyAggregateDevice, AudioHardwareDestroyProcessTap,
    AudioObjectGetPropertyData, AudioObjectID, AudioObjectPropertyAddress, CATapDescription,
    CATapMuteBehavior, kAudioAggregateDeviceIsPrivateKey, kAudioAggregateDeviceNameKey,
    kAudioAggregateDeviceTapAutoStartKey, kAudioAggregateDeviceTapListKey,
    kAudioAggregateDeviceUIDKey, kAudioHardwarePropertyTranslatePIDToProcessObject,
    kAudioObjectPropertyElementMain, kAudioObjectPropertyScopeGlobal, kAudioObjectSystemObject,
    kAudioSubTapDriftCompensationKey, kAudioSubTapUIDKey,
};
use objc2_core_foundation::{
    CFArray, CFDictionary, CFMutableDictionary, CFRetained, CFString, kCFAllocatorDefault,
    kCFTypeArrayCallBacks, kCFTypeDictionaryKeyCallBacks, kCFTypeDictionaryValueCallBacks,
};
use objc2_foundation::{NSArray, NSNumber, NSString};
use std::ffi::{CStr, c_void};
use std::ptr::NonNull;
use std::sync::atomic::{AtomicU32, Ordering};

/// Makes the UID of each aggregate device unique within the process.
static TAP_INSTANCE: AtomicU32 = AtomicU32::new(0);

/// A Core Audio call that failed, with its `OSStatus` (for the log only).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TapError {
    pub step: &'static str,
    pub status: i32,
}

/// A running global tap and the private aggregate device that exposes it.
#[derive(Debug)]
pub struct SystemAudioTap {
    tap_id: AudioObjectID,
    aggregate_id: AudioObjectID,
    aggregate_uid: String,
}

impl SystemAudioTap {
    /// Creates a stereo tap of every process except this one and a private
    /// aggregate device that starts the tap when its input is opened.
    pub fn create() -> Result<Self, TapError> {
        let pid = std::process::id();
        let instance = TAP_INSTANCE.fetch_add(1, Ordering::Relaxed);
        let excluded = own_process_objects();

        // SAFETY: plain Objective-C object construction and setters on an owned description.
        let description = unsafe {
            let description = CATapDescription::initStereoGlobalTapButExcludeProcesses(
                CATapDescription::alloc(),
                &excluded,
            );
            // The call keeps playing through the speakers while it is recorded.
            description.setMuteBehavior(CATapMuteBehavior::Unmuted);
            description.setPrivate(true);
            description.setName(&NSString::from_str(&format!(
                "notacion call audio {pid}.{instance}"
            )));
            description
        };

        // SAFETY: reads the UUID the description was created with; the tap takes it.
        let tap_uid = unsafe { description.UUID().UUIDString() };
        let aggregate_uid = format!("app.notacion.call-audio.{pid}.{instance}");
        let properties = aggregate_properties(
            &tap_uid,
            &aggregate_uid,
            &format!("notacion call audio {pid}.{instance}"),
        )
        .ok_or(TapError {
            step: "describe aggregate device",
            status: 0,
        })?;

        let mut tap_id: AudioObjectID = 0;
        // SAFETY: `description` is a valid tap description and `tap_id` a valid out pointer.
        let status = unsafe { AudioHardwareCreateProcessTap(Some(&description), &mut tap_id) };
        check(status, "create process tap")?;

        let mut aggregate_id: AudioObjectID = 0;
        // SAFETY: `properties` is a valid CFDictionary and the out pointer is valid.
        let status = unsafe {
            AudioHardwareCreateAggregateDevice(&properties, NonNull::from(&mut aggregate_id))
        };
        if let Err(error) = check(status, "create aggregate device") {
            // SAFETY: the tap was created above and nothing else uses it yet.
            unsafe { AudioHardwareDestroyProcessTap(tap_id) };
            return Err(error);
        }

        Ok(Self {
            tap_id,
            aggregate_id,
            aggregate_uid,
        })
    }

    /// UID of the aggregate device, as cpal's device id reports it.
    pub fn aggregate_uid(&self) -> &str {
        &self.aggregate_uid
    }
}

impl Drop for SystemAudioTap {
    fn drop(&mut self) {
        // SAFETY: both objects were created by `create` and are destroyed once.
        // Failures are ignored: nothing can be done about them while dropping.
        unsafe {
            let _ = AudioHardwareDestroyAggregateDevice(self.aggregate_id);
            let _ = AudioHardwareDestroyProcessTap(self.tap_id);
        }
    }
}

fn check(status: i32, step: &'static str) -> Result<(), TapError> {
    if status == 0 {
        Ok(())
    } else {
        Err(TapError { step, status })
    }
}

/// This process's Core Audio process object, so the tap never records notacion
/// itself. Empty when the process has no audio object yet (nothing to exclude).
fn own_process_objects() -> Retained<NSArray<NSNumber>> {
    let address = AudioObjectPropertyAddress {
        mSelector: kAudioHardwarePropertyTranslatePIDToProcessObject,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain,
    };
    // Core Audio pids are `pid_t` (i32); a pid never exceeds that range.
    let pid = i32::try_from(std::process::id()).unwrap_or_default();
    let mut object: AudioObjectID = 0;
    let mut size = std::mem::size_of::<AudioObjectID>() as u32;
    // SAFETY: the qualifier is a pid_t and the output an AudioObjectID, as the
    // property documents; the sizes match those types.
    let status = unsafe {
        AudioObjectGetPropertyData(
            kAudioObjectSystemObject as AudioObjectID,
            NonNull::from(&address),
            std::mem::size_of::<i32>() as u32,
            (&raw const pid).cast::<c_void>(),
            NonNull::from(&mut size),
            NonNull::from(&mut object).cast(),
        )
    };
    if status == 0 && object != 0 {
        NSArray::from_retained_slice(&[NSNumber::new_u32(object)])
    } else {
        NSArray::new()
    }
}

/// The aggregate device description: one private device whose only input is
/// the tap (started automatically, drift compensated). `None` when Core
/// Foundation cannot allocate it.
fn aggregate_properties(
    tap_uid: &NSString,
    aggregate_uid: &str,
    name: &str,
) -> Option<CFRetained<CFDictionary>> {
    let yes = NSNumber::new_bool(true);
    let sub_tap = new_dictionary()?;
    set_value(&sub_tap, kAudioSubTapUIDKey, object_ptr(tap_uid));
    set_value(
        &sub_tap,
        kAudioSubTapDriftCompensationKey,
        object_ptr(&*yes),
    );
    let sub_taps = [object_ptr(&*sub_tap)];
    // SAFETY: the array retains the one valid CF object it is given.
    let tap_list = unsafe {
        CFArray::new(
            kCFAllocatorDefault,
            sub_taps.as_ptr().cast_mut(),
            1,
            &kCFTypeArrayCallBacks,
        )
    }?;

    let properties = new_dictionary()?;
    let name = CFString::from_str(name);
    let uid = CFString::from_str(aggregate_uid);
    set_value(
        &properties,
        kAudioAggregateDeviceNameKey,
        object_ptr(&*name),
    );
    set_value(&properties, kAudioAggregateDeviceUIDKey, object_ptr(&*uid));
    set_value(
        &properties,
        kAudioAggregateDeviceTapListKey,
        object_ptr(&*tap_list),
    );
    set_value(
        &properties,
        kAudioAggregateDeviceTapAutoStartKey,
        object_ptr(&*yes),
    );
    set_value(
        &properties,
        kAudioAggregateDeviceIsPrivateKey,
        object_ptr(&*yes),
    );
    // SAFETY: a mutable dictionary is a dictionary.
    Some(unsafe { CFRetained::cast_unchecked::<CFDictionary>(properties) })
}

fn new_dictionary() -> Option<CFRetained<CFMutableDictionary>> {
    // SAFETY: the standard CF type callbacks retain keys and values.
    unsafe {
        CFMutableDictionary::new(
            kCFAllocatorDefault,
            0,
            &kCFTypeDictionaryKeyCallBacks,
            &kCFTypeDictionaryValueCallBacks,
        )
    }
}

/// Sets `key` (a Core Audio C-string key) to a CF or toll-free bridged NS object.
fn set_value(dictionary: &CFMutableDictionary, key: &CStr, value: *const c_void) {
    let key = CFString::from_str(&key.to_string_lossy());
    // SAFETY: key and value are valid CF objects; the dictionary retains both.
    unsafe {
        CFMutableDictionary::set_value(Some(dictionary), object_ptr(&*key), value);
    }
}

/// A CF or toll-free bridged NS object as the untyped pointer CF collections take.
fn object_ptr<T: ?Sized>(object: &T) -> *const c_void {
    (object as *const T).cast::<c_void>()
}
