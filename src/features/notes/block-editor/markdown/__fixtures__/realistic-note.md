[TOC]

# Weekly sync

> [!callout blue 📌]
> Decisions from **Monday**: ship the ==block editor== behind a flag.

## Agenda

1. Review [[Roadmap]] and [[Roadmap|the plan]]
2. Discuss ++migration risks++
3. Demo

## Action items

- [x] Write the parity checklist
- [ ] Round-trip every note
  - [ ] Check tables with `|` pipes
  - [ ] Check =={green}callouts==
- [ ] Ask about [[Ghost note]]

## Data

| Metric | Before | After |
| :--- | ---: | :---: |
| Notes | 120 | 120 |
| Mismatches | 3 | 0 |

```ts
export function roundTrip(markdown: string): string {
  return serialize(parse(markdown));
}
```

![Screenshot|480](notacion-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f)

---

```notacion-database
7c1d2e3f-4a5b-4c6d-8e7f-90a1b2c3d4e5
```

See https://example.com and *thanks* everyone!
