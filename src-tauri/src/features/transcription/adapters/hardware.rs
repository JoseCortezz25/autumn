//! Detects the machine's memory and physical cores for the model choice.

use crate::features::transcription::model::Hardware;
use sysinfo::System;

/// Unknown memory reads as zero, which selects the smallest model.
pub fn detect_hardware() -> Hardware {
    let total_memory_bytes = System::new()
        .map(|mut system| {
            system.refresh_memory();
            system.total_memory()
        })
        .unwrap_or(0);
    let physical_cores = System::physical_core_count()
        .ok()
        .or_else(|| std::thread::available_parallelism().ok().map(|n| n.get()))
        .unwrap_or(1);
    Hardware {
        total_memory_bytes,
        physical_cores,
    }
}
