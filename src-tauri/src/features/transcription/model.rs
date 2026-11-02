//! Whisper model catalog and the automatic choice of model for this machine.
//! Models are the official whisper.cpp GGML files; each is pinned by SHA-256.

/// One downloadable model. Only GGML data is ever loaded from these files.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ModelSpec {
    pub id: &'static str,
    pub file_name: &'static str,
    pub url: &'static str,
    /// Lowercase hex SHA-256 of the file, as published by the GGML repository.
    pub sha256: &'static str,
    pub size_bytes: u64,
}

const GIB: u64 = 1024 * 1024 * 1024;

/// Memory and cores needed for `large-v3-turbo`.
pub const LARGE_MIN_MEMORY_BYTES: u64 = 16 * GIB;
pub const LARGE_MIN_CORES: usize = 8;
/// Memory needed for `small`.
pub const SMALL_MIN_MEMORY_BYTES: u64 = 8 * GIB;

pub const BASE: ModelSpec = ModelSpec {
    id: "base",
    file_name: "ggml-base.bin",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin",
    sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
    size_bytes: 147_951_465,
};

pub const SMALL: ModelSpec = ModelSpec {
    id: "small",
    file_name: "ggml-small.bin",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
    sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
    size_bytes: 487_601_967,
};

pub const LARGE_V3_TURBO: ModelSpec = ModelSpec {
    id: "large-v3-turbo",
    file_name: "ggml-large-v3-turbo.bin",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin",
    sha256: "1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69",
    size_bytes: 1_624_555_275,
};

/// What the model choice depends on, as detected on this machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Hardware {
    pub total_memory_bytes: u64,
    pub physical_cores: usize,
}

/// Quality first: the largest model the machine can run at a usable speed.
/// `large-v3-turbo` needs 16 GB and 8 cores, `small` needs 8 GB, otherwise `base`.
pub fn select_model(hardware: Hardware) -> ModelSpec {
    if hardware.total_memory_bytes >= LARGE_MIN_MEMORY_BYTES
        && hardware.physical_cores >= LARGE_MIN_CORES
    {
        LARGE_V3_TURBO
    } else if hardware.total_memory_bytes >= SMALL_MIN_MEMORY_BYTES {
        SMALL
    } else {
        BASE
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn model_selection_follows_the_memory_and_core_table() {
        let cases = [
            (32 * GIB, 16, LARGE_V3_TURBO.id),
            (16 * GIB, 8, LARGE_V3_TURBO.id),
            (16 * GIB, 7, SMALL.id),
            (15 * GIB, 16, SMALL.id),
            (8 * GIB, 4, SMALL.id),
            (8 * GIB - 1, 16, BASE.id),
            (4 * GIB, 8, BASE.id),
            (0, 0, BASE.id),
        ];
        for (memory, cores, expected) in cases {
            let hardware = Hardware {
                total_memory_bytes: memory,
                physical_cores: cores,
            };
            assert_eq!(
                select_model(hardware).id,
                expected,
                "{memory} B, {cores} cores"
            );
        }
    }

    #[test]
    fn every_catalog_entry_is_pinned_and_addressable() {
        for model in [BASE, SMALL, LARGE_V3_TURBO] {
            assert_eq!(model.sha256.len(), 64, "{}", model.id);
            assert!(
                model
                    .sha256
                    .bytes()
                    .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
            );
            assert!(
                model
                    .url
                    .starts_with("https://huggingface.co/ggerganov/whisper.cpp/")
            );
            assert!(model.file_name.starts_with("ggml-") && model.file_name.ends_with(".bin"));
        }
    }
}
