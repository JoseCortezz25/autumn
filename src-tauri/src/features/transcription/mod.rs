//! Background transcription of finished meeting recordings with a local Whisper
//! model. A dedicated worker thread runs one job at a time; the UI only polls state.

pub mod adapters;
pub mod audio;
pub mod commands;
pub mod domain;
pub mod dto;
pub mod model;
pub mod ports;
pub mod service;
pub mod worker;
