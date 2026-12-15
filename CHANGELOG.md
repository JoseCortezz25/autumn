# Changelog

## v0.4.1

Changes since the repository’s v0.2.0 preparation commit ([1426a14](https://github.com/JoseCortezz25/autumn/commit/1426a14c679efc0736fa0733dd71f0b736612f55)). This is the first GitHub release being prepared; there was no earlier release tag.

- **Autumn:** new app name and icon, optional window transparency, and desktop window and split-pane improvements.
- **Native UI:** extended desktop glass, redesigned sidebar search and nested-page controls, Phosphor icons, and editor polish.
- **Editor and workspace:** per-note full-width layout, a resizable sidebar, text colors, richer block editing, nested pages, and improved keyboard navigation.
- **Databases:** editable row titles, row controls and ordering, colored select options, date picking, and adjustable table layouts.
- **Meetings:** meetings embedded in notes, recording and local transcription improvements, and refreshed floating controls.
- **MCP and platforms:** meeting and nested-page support, Linux packaging workflows, and Windows/Linux automated test coverage. macOS bundles require 14.2 or newer. Platform installers are not part of this draft.

### Breaking changes

- 006210aee9a3 feat!: rename the app to autumn

### Features

- 9903072a1195 feat\(notes\): drop the table of contents card and color underlines with their text
- 25ade4a46d43 feat\(ui\): switch the app icon set to Phosphor Icons
- 2accab3f4e3f feat\(notes\): redesign the sidebar top and note rows
- 23ca5c0f473e feat\(ui\): let the native window glass show through the app chrome
- 8000a7e073a0 feat\(notes\): allow resizing the notes sidebar
- 0a1b47ac3d6f feat\(notes\): add full-width page layout
- 3942192e041d feat\(theme\): add window transparency setting and native window backdrop \(#89\)
- 5da115847ac7 feat\(editor\): allow changing the text color of a selection \(#92\)
- ff64e9ddc05a feat\(databases\): manage select options as a list with per-option colors \(#91\)
- ebf982f4108e feat\(databases\): edit row titles in place and open rows on double click \(#90\)
- 6e1d36f66e91 feat\(icons\): replace the app icon set
- 862ae563776c feat\(app\): add optional Vim mode and tab workflow polish
- 3d0e908b64cd feat\(linux\): add native window chrome and stacked split view
- c0cd8d13314c feat\(ui\): let a disabled menu item say why it is unavailable
- 7a6ce1465818 feat\(meetings\): give the floating pop-up the block's visual language
- fc1f7e2e53c1 feat\(meetings\): redesign the meeting block as one calm row
- 5d3f95385b2d feat\(meetings\): add view-model helpers for the meeting block redesign
- 79c710d69498 feat\(meetings\): move orphan recordings to the trash at startup
- 8b2c17ae306e feat\(export\): print meeting blocks as a placeholder in PDFs
- 8544d7572df5 feat\(meetings\): embed meetings as blocks in the note editors
- 526588362249 feat\(mcp\): read meetings and guard note deletes \(schema v15\)
- 86ce66d25077 feat\(meetings\): host meetings as blocks inside plain notes \(schema v15\)
- 91e11c34c4f9 feat\(app\): add keyboard shortcuts for tabs and split panes
- 561aaa36ae5a feat\(tabs\): add keyboard tab cycling, reopen and split actions
- 2324931faade feat\(databases\): widen database blocks into the free space like tables
- 337e607e3284 feat\(notes\): add /page and page blocks with a delete confirmation
- 61fdc5f9c570 feat\(mcp\): sync page markers when agents change the page tree
- 47d273ba5306 feat\(notes\): keep page markers in sync with the page tree
- 2c2f1a01009f feat\(databases\): select rows and act on them in bulk
- 36c88becc5ec feat\(databases\): add a Notion-like row gutter and menu
- 3cb7b0e65639 feat\(databases\): persist a manual row order
- 7ee908e28bbe feat\(databases\): add a Notion-like select picker
- b56cf75b0780 feat\(databases\): add a Notion-like date picker to date cells
- b9314400069c feat\(databases\): store a color per select option and rename options with their rows
- 233aa9766146 feat\(databases\): resize table columns and persist widths in the view
- ea668090165f feat\(notes\): add Notion-like row and column menus to tables
- 90ef9e38bb07 feat\(databases\): create a database from a table in one transaction
- 1a3a9cbbd708 feat\(databases\): redesign the database table like Notion
- 08dfc2b33b3b feat\(databases\): store view settings and add column types
- 4a72c21c8dd4 feat\(notes\): show bare URLs as link chips
- bfa7c6b4ddf3 feat\(link-previews\): fetch page titles and favicons safely
- 95dcdc07c833 feat\(notes\): add table rows from the keyboard and a hover bar
- 13c27980c401 feat\(notes\): open the image viewer from a hover button
- 4caa4acd691c feat\(notes\): format, resize and widen tables in the block editor
- ac736f0ad0fe feat\(notes\): space blocks by kind in the block editor
- 58180c2d8619 feat\(notes\): add side-by-side columns to the block editor
- 60704bbdc38b feat\(notes\): drag, add and convert blocks from a block handle
- 9d1be48e5960 feat\(notes\): add slash menu, toolbar, links and find to the block editor
- 24a2a7e7d862 feat\(notes\): render links, images, tables and callouts as block nodes
- 916f9cb4a5cf feat\(notes\): open live mode in a tiptap block editor
- 5002c2dee3e3 feat\(notes\): add lossless markdown block layer for the block editor
- f4facc0ade4a feat\(notes\): simplify the sidebar note menu with submenus and icons
- 5052f9bfce6d feat\(notes\): limit long sidebar groups with show more
- 40162b066d41 feat\(notes\): add pinned and recent sidebar sections
- 45842d4dea07 feat\(notes\): find text inside the open note
- 70c7a579086e feat\(notes\): merge note export buttons into one menu
- b3dd0a295aa0 feat\(export\): export notes as pdf
- 326865dedeab feat\(notes\): show a line of images side by side
- 85fc1d808f93 feat\(meetings\): record mic and system audio tracks and detect calls
- c36211d708e6 feat\(notes\): reorder notes, image viewer, underline and live tab titles
- c33516aa1084 feat\(notes\): pick callout icons from a fluent emoji picker
- 00a18950e36f feat\(tabs\): support multiple split pairs and note editing

### Fixes and performance

- ac67d28a4c02 fix\(notes\): harden full-width layout across linux, windows and macos
- 548205fc59fc fix\(linux\): rename the window title and build artifacts to autumn
- fe62f84b17fb fix\(call-detection\): allow the macOS-only variant on Linux
- c5cc5879df35 fix\(meetings\): show the missing row when a renamed meeting is gone
- 19b46071ca3d fix\(meetings\): place the tab underline again when a tab resizes
- a70b9b31e339 fix\(meetings\): fit the expanded pop-up card to its window
- 26ffd49025a1 fix\(meetings\): keep the block's menu visible on touch screens
- 543b1a70a15b fix\(meetings\): show a waiting step as a dotted line under reduced motion
- d57a43545ae1 fix\(meetings\): keep the focus on the row when Start or Stop swaps its controls
- 3a17a8d291bd fix\(meetings\): mark a collapsed block whose notes or transcription need attention
- 19bf1403ac44 fix\(meetings\): size the notes field without collapsing it on each key
- d52ab243196f fix\(meetings\): explain why a live meeting cannot be deleted
- c5101dbc50bb fix\(meetings\): apply the narrow indent inside the block
- 657851857579 fix\(meetings\): keep the notes tab once the user works in the notes
- 146acecc489c fix\(meetings\): drop drafts and failed titles of a deleted meeting
- c39c96099ab1 fix\(meetings\): read a mounting block's meeting after a notes save in flight
- fe07f249586a fix\(notes\): add an empty line before a layout that starts with a block
- 2c38fd7b783b fix\(meetings\): let a newer meeting title win over a failed one
- fab44b4d1bbc fix\(meetings\): list meetings of a note in creation order
- bd0fe99b75cf fix\(meetings\): log failed meeting deletes with the id and code only
- 3feaa81fe3fa fix\(notes\): add the empty line after an inserted block only when needed
- e755291933e5 fix\(meetings\): await meeting renames at window close and keep failed titles
- ce0a6518be6c fix\(meetings\): keep only unsaved drafts and retry them at window close
- 537c9bf47e4e fix\(meetings\): give a note that already starts with its marker no second one
- 25057863c929 fix\(meetings\): cancel transcriptions of deleted meetings and sweep orphan WAVs
- a413638efda5 fix\(notes\): show meeting blocks for top-level marker lines only
- f19a14fc0765 fix\(notes\): keep the caret after inserted blocks and drop orphan meetings
- b9e615ff8784 fix\(meetings\): keep meeting notes and titles until they are saved
- 3a60e8a7b428 fix\(meetings\): announce meeting notes changes
- 3d4a52b5a862 fix\(meeting-popup\): pause the hidden clock and keep focus on the layout toggle
- 5d1d6056930c fix\(meetings\): re-measure the voice meter when the pixel ratio changes
- e0ed4ada41bf fix\(meeting-popup\): keep dismissals, page visibility and position consistent
- 0a8e1146697c fix\(meetings\): hide the pop-up as soon as a stop releases the recording
- 93fcdaaaa9a7 perf\(meeting-popup\): drive the pop-up by events and animate the layout switch
- a8257c481dc3 fix\(meeting-popup\): show the floating controls only while the main window is away
- 1fbec9df504d perf\(meetings\): draw the voice meter on a canvas fed outside React
- 178cf205dcf7 fix\(meetings\): report a perceptual RMS level on a dB scale for the voice meter
- bf5927c6344d fix\(notes\): render mixed task and bullet lists natively
- 6faa276c5ee2 fix\(app\): keep split panes when the sidebar search is cleared
- 33e14c0b452a fix\(notes\): highlight shortcut keeps the chosen color
- e25b5e827fb7 fix\(notes\): copy part of a nested block as its own Markdown
- cef779e1a9db fix\(notes\): list database rows in sidebar search results
- 0a31cd607877 fix\(databases\): resize columns from any point of the column line
- 3123cd46c7de fix\(notes\): give inserted images their own paragraph
- f5b64a1846ec fix\(notes\): leave pinned notes out of recent
- cc591795e14e fix\(notes\): move the caret off the hidden callout marker
- 4f2818759898 fix\(notes\): keep an emptied callout at its default height

### Tests, build and tooling

- e35ad542e2d0 test\(ci\): add linux and windows cross-platform test suite
- 7a13fe0529a0 test\(notes\): raise the column round-trip timeout for the full suite
- b78d49d225a3 ci\(linux\): build bundles on ubuntu fedora and arch
- 97223fa9af80 chore: unblock format and clippy judges
- a4f8dce485f3 test\(meetings\): cover the block's menu by phase and its command failures
- d1c556ff59b0 test\(notes\): name the marker edit type in the shared vector test

### Other changes

- dd8b9bc1c7f1 refactor\(meetings\): drop the unused panel label copy
- 085bf3b4a8bd docs\(contracts\): state when the recordings sweep runs
- b9f0244e4a53 docs\(contracts\): describe where the caret goes after /meeting and orphan cleanup
- 0f3f3f40027e refactor\(notes\): remove leftovers of meeting notes
- 2fdcba3f1c72 refactor\(meetings\): delete through a hook and keep block tabs per meeting
- 2a0eb7781714 refactor\(shared\): move the pending edits registry to shared
- 2cb7cb4929d2 docs\(contracts\): describe meeting markers and schema v15
- e0e1d3a25e74 docs\(notes\): document page markers and nested page blocks
- 931c6f25e489 refactor\(shared\): move the copy button and its feedback hook to shared
- fb8d5a6daedb style\(notes\): center the callout icon and pad the block a bit more
- 6b87df3f2ec9 docs\(notes\): record the callout emoji picker commit slice
