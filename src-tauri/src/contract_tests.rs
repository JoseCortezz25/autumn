//! Asserts that the Rust core's limits match `docs/contracts/notes-contract.json`,
//! the machine-readable copy of `notes-contract.md` that the MCP server
//! (`mcp/test/contract.test.ts`) checks against its own constants. Changing a
//! limit on one side without the JSON (and therefore the other side) fails here.
//!
//! Also pins the Linux and Windows contracts: the Linux window override must
//! keep the base window's geometry, and the MCP sidecar must resolve to the
//! file name each OS installs.

use crate::features::databases::domain::{
    COLUMN_TYPE_NAMES, COMPUTED_COLUMN_TYPE_NAMES, ColumnType, MAX_COLUMN_NAME_CHARS, MAX_COLUMNS,
    MAX_DATABASE_NAME_CHARS, MAX_DATABASES_PER_HOST, MAX_SELECT_OPTION_CHARS, MAX_SELECT_OPTIONS,
    MAX_TEXT_PROPERTY_CHARS, SELECT_OPTION_COLOR_NAMES, SORT_DIRECTION_NAMES, SORT_KEY_CREATED_AT,
    SORT_KEY_TITLE,
};
use crate::features::groups::domain::{MAX_GROUP_NAME_CHARS, MAX_GROUPS};
use crate::features::images::domain::{ImageMime, MAX_IMAGE_BYTES};
use crate::features::mcp::service::{Platform, SetupEnvironment, get_mcp_setup};
use crate::features::mcp::sidecar::{BinaryProbe, SIDECAR_NAME, sidecar_candidates};
use crate::features::meetings::domain::{DEFAULT_MEETING_TITLE, MAX_MEETING_NOTES_BYTES};
use crate::features::notes::domain::{
    DEFAULT_NOTE_TITLE, DEFAULT_RANDOM_NOTE_ICONS, MAX_NOTE_CONTENT_BYTES, MAX_NOTE_ICON_CHARS,
    MAX_NOTE_TITLE_CHARS, MAX_SEARCH_QUERY_CHARS, MAX_SEARCH_RESULTS, NOTE_ICON_COLOR_NAMES,
    RANDOM_NOTE_ICON_COLOR_NAMES,
};
use crate::features::notes::links::{
    MAX_LINK_TARGET_CHARS, MAX_LINKS_PER_NOTE, SNIPPET_CHARS_AFTER, SNIPPET_CHARS_BEFORE,
};
use crate::features::theme::domain::EditorMode;
use crate::ipc::error::ErrorCode;
use crate::persistence::migrations::SCHEMA_VERSION;
use crate::persistence::{BUSY_TIMEOUT, DATABASE_FILE_NAME};
use serde_json::Value;
use std::path::{Path, PathBuf};

const CONTRACT_JSON: &str = include_str!("../../docs/contracts/notes-contract.json");
const TAURI_CONFIG_JSON: &str = include_str!("../tauri.conf.json");
const TAURI_LINUX_CONFIG_JSON: &str = include_str!("../tauri.linux.conf.json");

fn contract() -> Value {
    serde_json::from_str(CONTRACT_JSON).expect("notes-contract.json is valid JSON")
}

fn as_u64(value: &Value, pointer: &str) -> u64 {
    value
        .pointer(pointer)
        .and_then(Value::as_u64)
        .unwrap_or_else(|| panic!("missing number at {pointer}"))
}

fn as_str<'a>(value: &'a Value, pointer: &str) -> &'a str {
    value
        .pointer(pointer)
        .and_then(Value::as_str)
        .unwrap_or_else(|| panic!("missing string at {pointer}"))
}

fn string_list(value: &Value, pointer: &str) -> Vec<String> {
    let mut items: Vec<String> = value
        .pointer(pointer)
        .and_then(Value::as_array)
        .unwrap_or_else(|| panic!("missing array at {pointer}"))
        .iter()
        .map(|item| item.as_str().expect("string item").to_owned())
        .collect();
    items.sort();
    items
}

#[test]
fn database_settings_match_contract() {
    let contract = contract();
    let tauri_config: Value = serde_json::from_str(TAURI_CONFIG_JSON).expect("tauri.conf.json");
    assert_eq!(
        as_str(&contract, "/database/appIdentifier"),
        as_str(&tauri_config, "/identifier")
    );
    assert_eq!(as_str(&contract, "/database/fileName"), DATABASE_FILE_NAME);
    assert_eq!(
        as_u64(&contract, "/database/schemaVersion"),
        u64::try_from(SCHEMA_VERSION).expect("non-negative")
    );
    assert_eq!(
        u128::from(as_u64(&contract, "/database/busyTimeoutMs")),
        BUSY_TIMEOUT.as_millis()
    );
}

#[test]
fn meeting_limits_match_contract() {
    let contract = contract();
    assert_eq!(
        as_u64(&contract, "/meeting/maxNotesBytes"),
        u64::try_from(MAX_MEETING_NOTES_BYTES).expect("fits")
    );
    assert_eq!(
        as_u64(&contract, "/meeting/maxTitleChars"),
        u64::try_from(MAX_NOTE_TITLE_CHARS).expect("fits")
    );
    assert_eq!(
        as_str(&contract, "/meeting/defaultTitle"),
        DEFAULT_MEETING_TITLE
    );
    assert_eq!(
        as_str(&contract, "/meeting/markerVectorsFile"),
        "meeting-marker-vectors.json"
    );
}

#[test]
fn note_and_search_limits_match_contract() {
    let contract = contract();
    let limit = |pointer: &str| usize::try_from(as_u64(&contract, pointer)).expect("usize");
    assert_eq!(limit("/note/maxTitleChars"), MAX_NOTE_TITLE_CHARS);
    assert_eq!(limit("/note/maxContentBytes"), MAX_NOTE_CONTENT_BYTES);
    assert_eq!(limit("/note/maxIconChars"), MAX_NOTE_ICON_CHARS);
    assert_eq!(as_str(&contract, "/note/defaultTitle"), DEFAULT_NOTE_TITLE);
    let mut icon_colors: Vec<String> = NOTE_ICON_COLOR_NAMES
        .iter()
        .map(|name| (*name).to_owned())
        .collect();
    icon_colors.sort();
    assert_eq!(string_list(&contract, "/note/iconColors"), icon_colors);
    let mut random_colors: Vec<String> = RANDOM_NOTE_ICON_COLOR_NAMES
        .iter()
        .map(|name| (*name).to_owned())
        .collect();
    random_colors.sort();
    assert_eq!(
        string_list(&contract, "/note/randomIconColors"),
        random_colors
    );
    let mut random_icons: Vec<String> = DEFAULT_RANDOM_NOTE_ICONS
        .iter()
        .map(|name| (*name).to_owned())
        .collect();
    random_icons.sort();
    assert_eq!(
        string_list(&contract, "/note/defaultRandomIcons"),
        random_icons
    );
    assert_eq!(limit("/search/maxQueryChars"), MAX_SEARCH_QUERY_CHARS);
    assert_eq!(limit("/search/maxResults"), MAX_SEARCH_RESULTS);
}

#[test]
fn group_limits_match_contract() {
    let contract = contract();
    let limit = |pointer: &str| usize::try_from(as_u64(&contract, pointer)).expect("usize");
    assert_eq!(limit("/group/maxNameChars"), MAX_GROUP_NAME_CHARS);
    assert_eq!(limit("/group/maxGroups"), MAX_GROUPS);
}

#[test]
fn image_rules_match_contract() {
    let contract = contract();
    assert_eq!(
        usize::try_from(as_u64(&contract, "/image/maxBytes")).expect("usize"),
        MAX_IMAGE_BYTES
    );
    let mut allowed: Vec<String> = [
        ImageMime::Png,
        ImageMime::Jpeg,
        ImageMime::Gif,
        ImageMime::Webp,
    ]
    .iter()
    .map(|mime| mime.as_str().to_owned())
    .collect();
    allowed.sort();
    assert_eq!(string_list(&contract, "/image/allowedMimeTypes"), allowed);
}

#[test]
fn error_codes_match_contract() {
    let mut codes: Vec<String> = [
        ErrorCode::ValidationFailed,
        ErrorCode::NotFound,
        ErrorCode::Conflict,
        ErrorCode::PermissionDenied,
        ErrorCode::StorageError,
        ErrorCode::InternalError,
    ]
    .iter()
    .map(|code| code.as_str().to_owned())
    .collect();
    codes.sort();
    assert_eq!(string_list(&contract(), "/errorCodes"), codes);
}

#[test]
fn editor_mode_values_match_contract() {
    let contract = contract();
    let mut values: Vec<String> = [EditorMode::Toggle, EditorMode::LiveOnly]
        .iter()
        .map(|mode| mode.as_str().to_owned())
        .collect();
    values.sort();
    assert_eq!(string_list(&contract, "/settings/editorModes"), values);
    assert_eq!(
        as_str(&contract, "/settings/defaultEditorMode"),
        EditorMode::default().as_str()
    );
    let aliases = contract
        .pointer("/settings/legacyEditorModeAliases")
        .and_then(Value::as_object)
        .expect("aliases");
    for (legacy, target) in aliases {
        assert_eq!(
            EditorMode::from_stored(legacy).map(EditorMode::as_str),
            target.as_str(),
            "legacy value {legacy:?}"
        );
    }
}

#[test]
fn database_limits_match_contract() {
    let contract = contract();
    let limit = |pointer: &str| usize::try_from(as_u64(&contract, pointer)).expect("usize");
    assert_eq!(limit("/databases/maxNameChars"), MAX_DATABASE_NAME_CHARS);
    assert_eq!(
        limit("/databases/maxColumnNameChars"),
        MAX_COLUMN_NAME_CHARS
    );
    assert_eq!(limit("/databases/maxColumns"), MAX_COLUMNS);
    assert_eq!(limit("/databases/maxSelectOptions"), MAX_SELECT_OPTIONS);
    assert_eq!(
        limit("/databases/maxSelectOptionChars"),
        MAX_SELECT_OPTION_CHARS
    );
    assert_eq!(
        limit("/databases/maxTextPropertyChars"),
        MAX_TEXT_PROPERTY_CHARS
    );
    assert_eq!(limit("/databases/maxPerHost"), MAX_DATABASES_PER_HOST);
    let sorted = |names: &[&str]| {
        let mut names: Vec<String> = names.iter().map(|name| (*name).to_owned()).collect();
        names.sort();
        names
    };
    assert_eq!(
        string_list(&contract, "/databases/columnTypes"),
        sorted(&COLUMN_TYPE_NAMES)
    );
    for name in COLUMN_TYPE_NAMES {
        assert!(ColumnType::parse(name).is_ok(), "{name} parses");
    }
    assert_eq!(
        string_list(&contract, "/databases/computedColumnTypes"),
        sorted(&COMPUTED_COLUMN_TYPE_NAMES)
    );
    for name in COMPUTED_COLUMN_TYPE_NAMES {
        assert!(ColumnType::parse(name).expect("known").is_computed());
    }
    assert_eq!(
        string_list(&contract, "/databases/viewSortKeys"),
        sorted(&[SORT_KEY_TITLE, SORT_KEY_CREATED_AT])
    );
    assert_eq!(
        string_list(&contract, "/databases/viewSortDirections"),
        sorted(&SORT_DIRECTION_NAMES)
    );
    assert_eq!(
        string_list(&contract, "/databases/selectOptionColors"),
        sorted(&SELECT_OPTION_COLOR_NAMES)
    );
}

#[test]
fn link_limits_match_contract() {
    let contract = contract();
    let limit = |pointer: &str| usize::try_from(as_u64(&contract, pointer)).expect("usize");
    assert_eq!(limit("/links/maxLinksPerNote"), MAX_LINKS_PER_NOTE);
    assert_eq!(limit("/links/maxTargetChars"), MAX_LINK_TARGET_CHARS);
    assert_eq!(limit("/links/snippetCharsBefore"), SNIPPET_CHARS_BEFORE);
    assert_eq!(limit("/links/snippetCharsAfter"), SNIPPET_CHARS_AFTER);
}

fn main_window(config: &Value) -> &Value {
    config
        .pointer("/app/windows")
        .and_then(Value::as_array)
        .expect("app.windows is an array")
        .iter()
        .find(|window| window["label"] == "main")
        .expect("a window labelled main")
}

/// Tauri merges `tauri.linux.conf.json` over `tauri.conf.json` as a JSON merge
/// patch, which replaces arrays whole: the Linux file restates every window
/// setting, so nothing but this test keeps the two in step.
#[test]
fn linux_window_keeps_the_base_geometry_without_decorations() {
    let base: Value = serde_json::from_str(TAURI_CONFIG_JSON).expect("tauri.conf.json");
    let linux: Value = serde_json::from_str(TAURI_LINUX_CONFIG_JSON).expect("linux config");
    let base_window = main_window(&base);
    let linux_window = main_window(&linux);
    for key in ["width", "height", "minWidth", "minHeight"] {
        assert!(base_window[key].is_u64(), "base {key} is a number");
        assert_eq!(linux_window[key], base_window[key], "{key}");
    }
    assert!(base_window["transparent"].is_boolean());
    assert_eq!(linux_window["transparent"], base_window["transparent"]);
    // Linux draws its own window controls (`AppTitleBar`); elsewhere the
    // native decorations stay.
    assert_eq!(linux_window["decorations"], Value::Bool(false));
    assert!(base_window.get("decorations").is_none());
}

#[test]
fn mcp_sidecar_candidates_cover_linux_and_windows() {
    let tauri_config: Value = serde_json::from_str(TAURI_CONFIG_JSON).expect("tauri.conf.json");
    assert_eq!(
        string_list(&tauri_config, "/bundle/externalBin"),
        [format!("binaries/{SIDECAR_NAME}")]
    );

    let cases = [
        (
            "linux",
            "x86_64-unknown-linux-gnu",
            "autumn-mcp-x86_64-unknown-linux-gnu",
            "autumn-mcp",
        ),
        (
            "windows",
            "x86_64-pc-windows-msvc",
            "autumn-mcp-x86_64-pc-windows-msvc.exe",
            "autumn-mcp.exe",
        ),
    ];
    let executable_dir = Path::new("app");
    let binaries_dir = Path::new("binaries");
    for (os, target_triple, built_name, installed_name) in cases {
        let platform = Platform::from_os(os);
        assert_eq!(platform.as_str(), os);
        assert_eq!(
            sidecar_candidates(
                Some(executable_dir),
                Some(binaries_dir),
                target_triple,
                platform.is_windows(),
            ),
            [
                binaries_dir.join(built_name),
                executable_dir.join(installed_name)
            ],
            "{os} candidates"
        );

        // An installed app has no `binaries` directory.
        let environment = SetupEnvironment {
            executable_dir: Some(executable_dir.to_path_buf()),
            dev_binaries_dir: None,
            target_triple: target_triple.to_owned(),
            database_path: PathBuf::from(DATABASE_FILE_NAME),
            platform,
        };
        let setup = get_mcp_setup(&environment, |_| BinaryProbe::default()).expect("setup");
        assert_eq!(setup.binary.path, executable_dir.join(installed_name));
    }
}
