# Folder Patterns & Atomic Design in `notacion`

`notacion` combines a **Modular Monolith by Feature** (`src/features/<feature>/`) with **Atomic Design** (`atoms/`, `molecules/`, `organisms/`).

---

## 1. Two-Tier Atomic Placement

```text
src/
├── shared/
│   └── ui/                         # Reused across 2+ features
│       ├── atoms/                  # button.tsx, icon.tsx, input.tsx, badge.tsx
│       ├── molecules/              # popover.tsx, dialog.tsx
│       ├── organisms/
│       └── layout/                 # window-shell.tsx (sidebar + main regions)
└── features/
    ├── notes/
    │   └── ui/
    │       ├── atoms/
    │       ├── molecules/          # note-list-item.tsx
    │       └── organisms/          # note-sidebar.tsx, note-view.tsx, note-editor.tsx
    ├── groups/
    │   └── ui/
    │       ├── molecules/          # group-header.tsx
    │       └── organisms/          # create-group-dialog.tsx
    └── theme/
        └── ui/
            └── molecules/          # theme-toggle.tsx
```

---

## 2. Import Direction Contract

```text
AppShell / View → may import Feature Organisms, Shared Organisms, Molecules, Atoms
Organism        → may import Feature Hooks, Feature/Shared Molecules, Feature/Shared Atoms
Molecule        → may import Feature/Shared Atoms (NEVER Organisms, Hooks, Stores, or IPC)
Atom            → may import only design tokens / icons (NEVER Molecules, Organisms, Hooks, or IPC)
```
