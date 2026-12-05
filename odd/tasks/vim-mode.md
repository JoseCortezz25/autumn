# Vim mode

Optional Neovim-style navigation and editing; preserve existing behavior when disabled.
Runner: pnpm test and pnpm typecheck. Route: parallel delegated units; no commits without preserving existing uncommitted changes.

## Specs

- S1: "un sistema o un mode tipo nvim, que pueda manejar las ventans con el teclado + poderse mover por las notas, tipo nvim. Esto es un modo adicional para los usuarios."
- S2: "lo mismo atajos y demás pero en esta aplicación"

## Tasks

- [ ] T1 S1: Persist optional preference and expose settings (delegated).
- [ ] T2 S1-S2: Implement Vim navigation for panes and notes (delegated).
- [ ] T3 S1-S2: Integrate modal editing with available editors (inline).
- [ ] T4 S1-S2: Integrate and verify end-to-end (inline).

## Log

- L1: "no termines hasta que, dentro de la app tengamos un sistema o un mode tipo nvim, que pueda manejar las ventans con el teclado + poderse mover por las notas, tipo nvim. Esto es un modo adicional para los usuarios."

- L2: Implemented preference, CodeMirror Vim fallback, sidebar/pane navigation and mode status. Focused tests and typecheck passed; independent review found Ctrl+W capture and asynchronous focus issues, corrected; full runtime verification and review assessment remain pending. Assessment could not complete without untracked inventory declaration. Existing unrelated uncommitted changes must be preserved.
