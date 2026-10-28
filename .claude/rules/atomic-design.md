---
paths: src/**/*.{ts,tsx}
---

# Atomic Design Componentization Rules

All UI components in `notacion` MUST be classified, structured, and decoupled using **Atomic Design**.

---

## 1. Mandatory Hierarchy: Atom → Molecule → Organism

We use a hybrid Feature + Atomic Design layout:

- **Shared across 2+ features**: `src/shared/ui/{atoms,molecules,organisms,layout}/`
- **Scoped to 1 feature**: `src/features/<feature>/ui/{atoms,molecules,organisms}/`

| Level        | Folder       | Definition                                                                                                   | Allowed                                                                                    | Forbidden                                                                                           |
| ------------ | ------------ | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| **Atom**     | `atoms/`     | Indivisible UI primitive (`Button`, `Icon`, `Input`, `Badge`)                                                | Props, visual variants (`size`, `variant`, `disabled`), internal focus/hover state         | Feature hooks, IPC clients, Zustand stores, business types, outer margins (`margin`, `top`, `left`) |
| **Molecule** | `molecules/` | Composition of 2+ atoms doing one UI job (`Dialog`, `Popover`, `NoteListItem`, `GroupHeader`, `ThemeToggle`) | Composing atoms, local UI state (`useState`, `useRef`), callbacks (`onSelect`, `onToggle`) | IPC clients, global/feature stores, business rules, outer layout positioning                        |
| **Organism** | `organisms/` | Self-contained product section (`NoteSidebar`, `NoteView`, `NoteEditor`, `CreateGroupDialog`)                | Feature hooks (`useNotes`, `useNote`, `useGroups`), segmented UI stores, molecules & atoms | Raw `invoke()` or `listen()` calls (must go through feature hooks + typed IPC clients)              |

---

## 2. Strict Import Direction

Components may only import from **equal or lower** Atomic levels:

```text
Organism  → may import Molecule, Atom (from same feature or shared/ui)
Molecule  → may import Atom (never Organism)
Atom      → may import nothing from ui/ (except icon/token primitives)
```

Shared components (`src/shared/ui/**`) MUST NEVER import from `src/features/**`.

---

## 3. Rules for Decoupled Components

1. **Props down, events up**: Atoms and molecules receive data via props and notify parents via `on*` callback props.
2. **No outer margins on Atoms or Molecules**: Never set outer `margin`, `position: absolute`, `top`, or `left` on the root node of an Atom or Molecule. Spacing and placement belong to the parent Organism or layout container.
3. **Reuse one `Popover` and one `Dialog` molecule**: For example, the "move note to group" picker and note context menus share the same `Popover`; create/rename/delete confirmations share the same `Dialog`, with data passed from their feature organisms.
4. **Theme via tokens**: Components read colors from theme tokens (CSS variables), never hardcoded light/dark values, so light and dark mode work everywhere.
5. **Named exports only**: Export components using `export function ComponentName({ ... }: ComponentNameProps)` in `kebab-case.tsx` files.
