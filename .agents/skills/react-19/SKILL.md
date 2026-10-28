---
name: react-19
description: 'Trigger: React 19, component, hook, useEffect, unlisten, Zustand store, note selection, theme. Apply React 19 and Tauri frontend state patterns.'
license: Apache-2.0
metadata:
  author: 'JoseCortezz25'
  version: '1.0'
---

## Activation Contract

Load this skill when:

- Writing or refactoring React 19 components, feature hooks (`use-*.ts`), or segmented UI stores (`*.store.ts`) in `src/`.
- Subscribing to Tauri events (`notes-changed`) from React.
- Implementing note selection, sidebar grouping, theme switching, or concurrent async UI flows.

## Hard Rules

- Use named imports (`import { useState, useEffect } from 'react'`) and named component exports (`export function Component()`).
- Pass `ref` directly as a standard prop in React 19; never use `forwardRef`.
- Do not add manual `useMemo` or `useCallback` unless profiling proves a specific referential stability requirement for an external subscription.
- Trigger IPC commands from event handlers (`handle*`), not `useEffect`. Reserve `useEffect` for synchronizing with external systems (Tauri event listeners, DOM observers) and compute derived state during render.
- Every async listener registration inside `useEffect` MUST clean up idempotently on unmount, handling the race where `listen()` resolves after the component has already unmounted.
- Keep only presentation state in React/Zustand (`sidebar.store.ts`, `note-selection.store.ts`). Universal stores (`useAppStore`, `useGlobalStore`) are forbidden.

## Decision Gates

| State Type                                                        | Where It Belongs                                                          |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Notes, groups, images, theme preference                           | Rust local core / SQLite (queried via IPC client + feature hook)          |
| Ephemeral UI state shared across 2+ organisms (selected note)     | Segmented Zustand store (`src/features/<f>/stores/<capability>.store.ts`) |
| Single-component or molecule UI state (popover open, edit buffer) | Local `useState` / `useRef`                                               |
| Value computable from existing props/state                        | Derived inline during render (never `useEffect` + `setState`)             |

## Execution Steps

1. Place IPC orchestration inside a feature hook (`src/features/<feature>/hooks/use-*.ts`).
2. When the selected note changes, ignore late responses for the previous note; when it is deleted, clear the selection.
3. On `notes-changed`, re-query the authoritative snapshot instead of patching local copies.
4. For Tauri event subscriptions, implement an `isCancelled` guard inside `useEffect` so late-resolving `unlisten` functions are invoked immediately if unmounted.
5. Apply light/dark theme through tokens (CSS variables), never per-component hardcoded colors.
6. Keep components presentational per their Atomic Design level (`Atom`, `Molecule`, `Organism`).

## Output Contract

Return:

- Updated/created `.tsx` or `.ts` files with named exports and zero raw `invoke()` calls in components.
- Confirmation of idempotent subscription cleanup and state ownership boundaries.

## References

- `../../../.claude/rules/state-and-concurrency.md` — Frontend concurrency and state rules.
- `../../../.claude/knowledge/architecture-patterns.md` — IPC and notification protocols.
