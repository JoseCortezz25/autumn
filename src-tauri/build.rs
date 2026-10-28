const COMMANDS: &[&str] = &[
    "list_notes",
    "search_notes",
    "get_note",
    "create_note",
    "update_note",
    "delete_note",
    "move_note_to_group",
    "list_note_titles",
    "resolve_note_link",
    "get_backlinks",
    "get_note_graph",
    "get_note_stats",
    "list_groups",
    "create_group",
    "rename_group",
    "delete_group",
    "reorder_groups",
    "add_image",
    "get_theme",
    "set_theme",
    "get_editor_mode",
    "set_editor_mode",
    "export_note",
    "export_group",
    "export_all_notes",
    "get_mcp_setup",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to run tauri build script");
}
