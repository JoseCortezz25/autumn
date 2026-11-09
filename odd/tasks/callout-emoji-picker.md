# Callout emoji picker

Replace the fixed six-icon callout menu with a Notion-style picker backed by Iconify's Fluent Emoji Flat set.

Branch: `feat/callout-emoji-picker`

## Specs

- **S1** — Emoji artwork comes from Iconify's `fluent-emoji-flat` set: "prefiero "/icon-sets.iconify.design" son mas bonitos, asi que nos vamos con ese".
- **S2** — The callout icon is user-selectable, not a closed list: "ademas la idea es que el usuario pueda cambiarlo".
- **S3** — Clicking the callout icon box opens a popover with search, a listing, and a pre-categorized view: "cuando el usuario le de click a la cajita donde va el icono se habra un tooltip donde con un search y un lsitado determinado ademas de la vista previamente categorizada ... Similar a como pasa con Notion cuando cambio de icono".
- **S4** — Every callout already stored keeps working: the six legacy tokens (`lightbulb`, `warning`, `info`, `check`, `star`, `pin`) stay valid and render the emoji of the same concept, so old notes neither break nor look different from new ones.
- **S5** — Everything stays offline and inside the production CSP: no CDN, no `data:` images, no remote fetch.

## Commits

- `c33516a` — the whole feature in one slice (1103 authored lines). It could not be split into compiling smaller commits: the model, the catalog artifact, the artwork loader, the glyph atom and the picker header are mutually dependent, so any cut leaves the branch failing `tsc`. The high-risk part is the marker contract in `model/callout.ts`; review it first.

## Tasks

- **T1** — Model: open the marker's icon slot while keeping the legacy six valid. `src/features/notes/model/callout.ts` + tests.
- **T2** — Emoji catalog: committed category artifact + generator, art loader, search and recents. `src/features/notes/data/`, `src/features/notes/ui/emoji/`.
- **T3** — `CalloutIconGlyph`: renders legacy line icon, Fluent artwork, or a literal emoji. `src/features/notes/ui/atoms/`.
- **T4** — `EmojiPicker`: search, category tabs, recents, icon tab. `src/features/notes/ui/molecules/`.
- **T5** — Wire the picker into the callout header menu, messages, docs and checks.

## Log

- **L1** — "oye busc auan libreria de emojis apra reemplazar los emojis ue s eusan para alos callouts, comencems con la busqueda"
- **L2** — "Por parte, primero, prefiero "/icon-sets.iconify.design" son mas bonitos, asi que nos vamos con ese, ademas la idea es que el usuario pueda cambiarlo."
- **L3** — "busco que cuando el usuario le de click a la cajita donde va el icono se habra un tooltip donde con un search y un lsitado determinado ademas de la vista previamente categorizada, comos e se suele usar, pueda yo seleccionar, Similar a como pasa con Notion cuando cambio de icono"
- **L4** — "No le demos muchas vueltas, hazllo de un golpe en una rama aparte hasta completarlo y ya."
- **L5** (evidence) — Fluent Emoji Flat names follow Microsoft's wording, not CLDR: `🤗` is `hugging-face`, not `smiling-face-with-open-hands`. Slugging `emojibase` labels matched only 78.8%, so storing a literal emoji and resolving artwork from it is not viable. The marker therefore stores the icon name; a literal emoji token is still accepted and rendered with the system font.
- **L7** (bug, reported by the human) — "cuando tiene un texto y el usuario se lo quita queda grande mas grande de su estado default, y cuando intento volver a añadir texto no se puede sino que al darle varias veces click se muestra el shortcut". Two causes: an emptied body left a callout that was not `solo` (so it kept a body row), and `.cm-lp-callout--solo` restored `font-size: 15.5px` on the marker row, which is the property `--header` relies on to hide the raw marker. The marker is now never revealed: the header always stands in for it, blank quoted rows collapse, and the solo header is one body line tall. The icon also needed `pointer-events: auto`, since the overlay it lives in ignores pointer events and clicks fell through to the marker line underneath.
- **L8** (requirement) — "Nunca debe verse el codigo por debajo que ilustra el callout". The header always stands in for the marker line, so the raw `[!callout …]` never shows in live preview. To keep the caret out of that hidden text, clicking the header background moves it to the first body line and creates a quoted line when the body was deleted; a blank quoted line reopens while it holds the cursor.
- **L6** (decision, S4 revised) — Catalog names collide with two legacy tokens (`warning`, `star`), which would have made those two emoji unreachable while a legacy token always won. The six legacy tokens are therefore treated as aliases of their emoji: no unreachable cell, no broken note, one consistent look. The line icons remain only as the fallback when the artwork chunk cannot load.
