//! Detector for platforms without call detection: never sees any activity.

use crate::features::call_detection::ports::{CallDetector, InputActivity};
use crate::ipc::error::AppError;

pub struct NoopCallDetector;

impl CallDetector for NoopCallDetector {
    fn input_activity(&mut self) -> Result<InputActivity, AppError> {
        Ok(InputActivity::DeviceInUse(false))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_no_microphone_activity() {
        assert_eq!(
            NoopCallDetector.input_activity().expect("activity"),
            InputActivity::DeviceInUse(false)
        );
    }
}
