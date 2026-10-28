# Atomic Design Classification Catalog for `notacion`

Mapping of `notacion` UI components to Atomic Design levels:

| Component                                 | Atomic Level | Scope                               | Rationale                                                                                 |
| ----------------------------------------- | ------------ | ----------------------------------- | ----------------------------------------------------------------------------------------- |
| `Button`, `Icon`, `Input`, `Badge`, `Kbd` | **Atom**     | `src/shared/ui/atoms/`              | Single primitive with visual states only                                                  |
| `Popover` (list/menu shell)               | **Molecule** | `src/shared/ui/molecules/`          | Shared floating list used by the group picker and note context menu                       |
| `Dialog` (modal shell)                    | **Molecule** | `src/shared/ui/molecules/`          | Title, close button, body slot, footer actions                                            |
| `ThemeToggle`                             | **Molecule** | `src/features/theme/ui/molecules/`  | Icon button + label emitting `onToggle`; persistence handled by the hook                  |
| `NoteListItem`                            | **Molecule** | `src/features/notes/ui/molecules/`  | Title + updated time + selected state, emitting `onSelect(noteId)`                        |
| `GroupHeader`                             | **Molecule** | `src/features/groups/ui/molecules/` | Group name + collapse toggle + actions trigger                                            |
| `NoteSidebar`                             | **Organism** | `src/features/notes/ui/organisms/`  | Connects notes/groups hooks to grouped `NoteListItem` lists                               |
| `NoteView`                                | **Organism** | `src/features/notes/ui/organisms/`  | Edits the selected note with the CodeMirror raw/live editor (GFM live preview) and images |
| `NoteEditor`                              | **Organism** | `src/features/notes/ui/organisms/`  | Edits raw Markdown content and autosaves via the hook                                     |
| `CreateGroupDialog`                       | **Organism** | `src/features/groups/ui/organisms/` | Connects group creation hook to the shared `Dialog` molecule                              |
