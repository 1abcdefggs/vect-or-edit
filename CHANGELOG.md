# Changelog

All notable changes to the **VectOrEdit** (`vect-or-edit`) desktop application will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- The question before the embedding model is installed shows the model, the address it is downloaded from (to copy, with a link to the model page), the size and the folder it is stored in
- Interface scale popup: a close button, a button back to 100%, a "Default" word beside 100, a mark at the value it opened with, and the editor font size with a sample at its real size
- Ctrl with plus, minus or zero changes the interface scale from anywhere in 10% steps; the scale button can be opened from the keyboard, with arrow keys and Home on the thumb
- The interface scale notice has a "Don't show this again" check box, and the settings page sets whether it is shown, where, and for how long
- The questions before closing a notification, the About window or a knowledge slot have a "Don't show this again" check box

### Changed
- Side panel, "How it works": the explanation names the embedding model and the collection with the icons of their headings; the calculation is in its tooltip. A second line says how to search with selected text
- Copying a text no longer takes along the hidden names of the icons in it
- Side panel: both tab rows are drawn as folder tabs, a full-width line with the shown tab framed and open to its content
- Side panel with embedding off: one text at the top says what works, with a button that turns it on; it was said three times in different words
- Side panel: the explanation, the embedding model and the description of the collection fold into one row, "How it works and model"; it is open the first time and then stays as it was left. The Guidelines and Knowledge tabs are always in sight, also with embedding off
- Side panel: the embedding model shows one line about it and tags for language, size, dimensions and license instead of the dimensions alone
- Embedding switch and AI chat switch: OFF, switch and ON as in the settings page, with the word of the state lit; the extra status dot of the embedding switch is gone
- Side panel: the similarity threshold is not available while embedding is off, with the reason, and the threshold and the result limit each have their explanation right below
- Information of a dictionary: the state is a badge beside the name, the version of the package and of the source data have their own names, license, source, citation and model stand there once, the technical fields and the full notice are folded, and the notice is shown without its Markdown marks
- Side panel header: no vertical line before the settings gear; the space marks the boundary
- "Window zoom" is now called "Interface scale" everywhere
- Interface scale popup: the columns and a table of uses sit side by side, the scale numbers are always shown, and the slider thumb has a rounded tip and corners
- The theme and scale buttons in the title bar have the same height and label style
- View menu zoom items use the same limit, storage and display as the popup and show their keys
- Notifications show the colour of their kind on the whole border instead of the left side
- The round check button of a notification is now a "Close" button, and notifications about work still running show a spinning icon

### Fixed
- The popup's invisible margin no longer covers the title bar, so the settings gear can be reached from the scale button
- The scale notice is not shown over the open scale popup
- In a narrow or enlarged window, the close button of a notification without actions stays on the line of its text

### Removed
- Five vertical dividers between the controls of the title bar, editor toolbar and side panel

## [0.3.180] - 2026-12-25

### Added
- Open English WordNet 2026 (107,535 concepts, English) comes with the app and is added at the first start, also after an update. Text search works at once; search by meaning needs the default embedding model. It stays when other files are imported. Once removed from the list it does not come back, except after a reset of the app


## [0.3.179] - 2026-12-24

### Added
- The third-party notices hold the licence texts of the Rust crates linked into the engine; the build stops when the list does not match the installed engine version
- The notices hold the full licence text of every third-party theme family; the build stops when a family has no copyright or licence
- The notices name Open English WordNet (CC BY 4.0) with its licence text for the query matrices
- The embedding registry records the size of the unquantized model file, which Studio downloads

### Changed
- Encrypted dictionaries (`.venc`) are no longer offered in file dialogs and hints; choosing or dropping one says that it is not supported in this release

### Fixed
- The registry names an existing revision of paraphrase-multilingual-MiniLM-L12-v2 (it held the revision of the original model, so Studio could not download it)
- Nothing about a dictionary password is written to the log
- About shows the licence of a model that records it only at the model repository

## [0.3.178] - 2026-12-24

### Added
- The embedding registry records the original model id, revision, prefixes and token limit of multilingual-e5-base and multilingual-e5-large

### Changed
- A dictionary that does not record its embedding model is left out of vector search, also when the vector length matches. Text search still uses it, the file is not changed, and it can be made again in Studio
- If no save folder was chosen, `Documents\VectOrEdit` exists and `Documents\voe-workspace` does not, documents keep going to `Documents\VectOrEdit`
- Repository, release, homepage and issue links point to github.com/1abcdefggs
- The release workflow runs on Node 24, attaches one installer, one portable file and `latest.yml` with fixed names, and creates the release as a draft
- README matches the current first-start screens and states that encrypted dictionaries (`.venc`) are not supported in this release

### Fixed
- Releases include the third-party notices; packaging stops when the notices file is missing
- The folder rows of the first-run setup and the start screen are drawn (the drawing function called itself without end)
- The "Set Default Workspace" dialog names the folder that is really created
- The default folder name in the README is readable again

## [0.3.177] - 2026-12-24

### Added
- Catppuccin theme (MIT): Latte as the light face, Mocha as the dark face
- Gruvbox theme (MIT): Light Medium and Dark Medium faces

## [0.3.176] - 2026-12-24

### Changed
- The dark face of the Cyberpink theme takes its colours from the VS Code theme Cyber Pink Neon: pink cursor, selection, current line, borders and title bar, and the original syntax colours. The inactive line numbers keep their grey, and comments are a lighter grey than in the original so that they can be read
- With the dark Cyberpink theme, headings, the active tab, selected rows and the frames of the side bar and settings cards are pink. Other themes look as before

## [0.3.175] - 2026-12-24

### Changed
- The engine package `@1abcdefggs/vect-or-engine` is 0.4.0 (was 0.3.14). It contains the v4 engine, so vector search of a v4 dictionary package works, also in packaged builds
- Packaging with electron-builder stops when a native module of the engine package is missing

## [0.3.174] - 2026-12-23

### Added
- A heading above the dictionary candidates of the right-click menu names the dictionary they come from
- The dictionary candidates of the right-click menu are read only: each word is shown once, with the part of speech and meaning of each sense in up to two lines
- The dictionary candidates stand in a column beside the right-click menu (right, else left, else above the entries); a button moves them above the entries, and the choice is remembered
- Dictionaries are searched by meaning in context: the text around the selection is used to tell the senses of a word apart
- Results come in two lists: the words found (with how likely each meaning is) and words similar in meaning, each with its synonyms, dictionary and source; the score details are closed until opened
- The layer weights of a dictionary package act on the order of its results
- Dictionaries are loaded again at the next start; their item counts show as loading until then
- A v4 dictionary package (the folder Studio writes) can be added as a dictionary by choosing its `manifest.json`, and serves text and vector search; Copy takes the whole folder. Packages with a missing or unknown format marker are refused with the reason
- The information panel of a package lists its sources with licences, URLs, citations, publishers and creators, and shows the text of its `NOTICE.md`
- A refused package states the reason in the information panel and after a reload
- Adding or importing a package reads it once
- The embedding registry records the original model id and revision, used to match the vectors of a package

### Fixed
- The Embedding switch no longer overlaps its own text and the settings button while the model is being prepared
- The heading at the top of the right sidebar is hidden when it does not fit, instead of showing a piece of its first letter
- Answering yes to the model installation question did nothing on starts after the first-run setup
- Dictionary text and guideline messages no longer go into the menus and the result list as HTML
- A large dictionary no longer freezes the window
- Combining the item lists of dictionaries with more than about 100,000 entries no longer overflows the call stack
- When some of several chosen files are refused, the others are still added, and one message gives the reason for each refused file
- The messages for a package that cannot be copied are translated
- An encrypted dictionary among several chosen files no longer drops the files after it; the others are added, then a password is asked for each encrypted file
- A tooltip no longer stays on the screen after a click that moves or removes its control
- Answering yes to the model installation question installs the chosen embedding model and no longer replaces the choice with the default
- A model chosen while another one was being downloaded is loaded also when that download fails
- Going back to the loaded model after another one failed shows it as ready again

### Changed
- The "Vector" entry of the right-click menu is now "Knowledge": it is active whenever a dictionary is loaded, and opens a closed right panel at its width on the results
- New order of the right-click menu: Select All under Cut, Copy and Paste; Knowledge beside the AI chat; Google beside Add info; one right panel button beside Settings
- Inactive entries of the right-click menu are fainter, and "Set up AI chat" is shown at normal strength
- The default embedding model is now paraphrase-multilingual-MiniLM-L12-v2; installs that already have multilingual-e5-small and never chose a model stay on it
- A search for a selection that starts or ends inside a word now reads the whole word, and an inserted candidate replaces the whole word
- Inserting a candidate keeps the punctuation, symbols and spaces at the edges of the selection, and a single word is put after a selection of several words instead of replacing it
- Only the Insert button of a result card inserts; a click on the card no longer changes the text
- Cut in the right-click menu removes the text only after the clipboard holds it
- Paste in the right-click menus is inactive, with the reason, while the clipboard holds no text
- While the AI chat cannot be used, the right-click menu offers "Set up AI chat", which opens its settings
- Search and embedding run natively, outside the window
- The similarity threshold is automatic when its field is empty, which is the new default; a stored old default of 70 is treated as empty
- A cloud suggestion is added above the dictionary results when it arrives, so the results no longer wait for it
- A downloaded embedding model that cannot be saved to the model folder cannot be used; the message says what to check
- The cards of the right sidebar and the results scroll as one area, and a new search scrolls to the results
- The button that copies the results as JSON moved from the top row of the right sidebar to above the results
- The similarity threshold can be set from 1 to 99 (the lowest was 50)
- The footer lamp 7.HNSW is now 7.INDEX
- Vector search needs an engine package that contains the v4 engine; the pinned `@1abcdefggs/vect-or-engine` 0.3.14 does not, so a build with it matches text only and says that the engine is missing

### Removed
- The list of results grouped by category; the category is now a label on each card

## [0.3.173] - 2026-12-20

### Security
- Raise every semver 7.x copy to 7.8.6 (Dependabot alert #146, ReDoS in range parsing); app-builder-lib and electron-updater are pinned to 7.8.6 through `overrides` because their own range (~7.7.3) would keep 7.7.4

## [0.3.172] - 2026-12-20

### Fixed
- Knowledge slot replies to the renderer no longer include the vencPassword of encrypted dictionaries

## [0.3.171] - 2026-12-20

### Security
- Raise the Vite dev dependency to ^6.4.6 to fix Dependabot alert #147 (Vite below 6.4.6)
## [0.3.170] - 2026-12-20

### Fixed
- The in-editor search widget now goes through the same filter and rank path as the sidebar (`filterAndRank`): per-dictionary threshold and count, the global minimum and limit, and the w_d ordering; text matches in the widget use the same thresholds. Before, it showed raw engine hits

## [0.3.169] - 2026-12-20

### Fixed
- Per-dictionary threshold and result limit are stored under the stable dictionary key (lexicon @id, else file path) instead of the slot id, so they survive removing and re-adding a dictionary and no longer pass to a new slot; old slot-id values are moved once

## [0.3.168] - 2026-12-19

### Fixed
- The startup window and splash use the page ground of the default theme (#1f2428 dark, #ffffff light); the dark start went from #080c16 to the old navy #101a2a and then to the grey editor, three tones in a row
## [0.3.167] - 2026-12-19

### Added
- Per-dictionary weight in the Info panel of each dictionary row (0.1 to 10, empty means 1.0), kept per lexicon id or file path (disabled with a reason while the file cannot be read); it reorders vector results only, with the provisional score raw similarity times the weight normalized over the dictionaries in use
- Score breakdown under each vector result card: raw similarity, weight and share, score, rank before and after the weight, margin to the second on the first card, dictionary and source name
- Result items take their source from the concept or the chosen definition when the preferred label states none

### Fixed
- Per-dictionary threshold and limit now apply to vector results; they read the dictionary id from the engine result metadata
- The result limit now cuts vector results to the chosen count by raw similarity before the weights; up to 8 were shown before
- An open Info panel in the dictionary list is shown whole; the list height cap of 140px hid its lower rows, and it returns when every panel is closed

## [0.3.166] - 2026-12-12

### Added

- The settings Editor tab row "Move settings to another PC" exports the settings to `vect-settings.json` and imports them after a confirmation. API keys, per-PC values, drafts and values that are paths on this PC are left out.
- A one-line description beside each editor toolbar part, shown only when the toolbar is 1300px wide or more.

### Changed

- The settings page lists the File menu items in 5 groups with headings, split at the separators of the real menu; items that start hidden are left out.

## [0.3.165] - 2026-12-12

### Changed

- The generated settings help (Japanese and English) matches the 0.3.164 labels, descriptions and row order.

## [0.3.164] - 2026-12-12

### Changed

- The settings Title Bar tab links to the Map tab instead of listing the storage tree, and the Map tab gets its own help area.
- The model row on the settings page links to the Map tab.
- The Maintenance card is one table of 5 buttons by 8 items.
- The three-places table is transposed: rows are off (default) and on, columns are app, settings and documents.
- Settings page frames wrap description boxes, and the visibility accordion summary is 36px high with a border.
- "Change folder" and "Go to font settings" are links on their rows.
- Map row tooltips carry the removal advice on a third line.
- Card, heading and option wording: "Panel top controls", "Files directly in the save folder", "Remember sidebar width and panel sizes".

### Fixed

- The Appearance tab no longer shows an `undefined` description line, and its options start under the label text.

## [0.3.163] - 2026-12-11

### Changed

- The log panel startup choice lists Open on the left and Closed (default) on the right, and its description names the Closed choice.

## [0.3.162] - 2026-12-11

### Added

- Window zoom popup with a vertical scale: 50-150%, with an optional second column up to 300%.
- Escape in the zoom popup returns to the value it opened with.

### Changed

- The zoom popup opens on hover or click, keeps its place and size while the window is zoomed, and has priority over the title bar buttons beside it.
- Zoom steps are 5% for drag and wheel, and 10% for a click on the scale.
- The zoom popup is inverted like the tooltips, and the zoom button is wider.
- The notification close button is a check mark.

### Fixed

- The settings button in the title bar flickered on hover.
- The window buttons were taller than the collapsed title bar.
- Ctrl + wheel over the zoom control stepped twice.

### Removed

- The up and down arrow buttons of the zoom hint, and the unused `tip_header_zoom` text.

## [0.3.161] - 2026-12-10

### Added

- AI chat: its own font family and size, remembered separately from the editor.
- AI chat: without an API key the chat still opens, with a note, a Settings button and the key row.
- A notice when a model fails to load while the system is low on memory.

### Changed

- The "add knowledge base" dialog opens in the workspace knowledge folder when it exists.
- The title-bar AI chat button opens and closes the chat; the AI is switched off inside the chat.
- The chat opens larger and slides up; text size, control height and spacing are unified.
- Search results below the similarity threshold are hidden.
- The log panel no longer opens by itself on the first start or on an error.
- The selected segment of segmented controls uses a tint and an accent frame.
- Hovering a settings gear tints the whole area it configures.

### Fixed

- Log: the harmless ResizeObserver loop notice is no longer recorded as an error.
- Read renderer console messages without the deprecated Electron arguments.
- Settings: extra room at the bottom so the back-to-top button can be scrolled clear of the last rows.
- Menus open in front of the settings page.
- The chat input no longer shows a scrollbar with larger fonts.
- The chat moved to the sidebar stays visible and wraps in the narrow column.
- Tooltips are no longer hidden under the window buttons; dragging the chat height is smoother.

## [0.3.160] - 2026-12-10

### Added

- Log: one line with the memory the app uses and the free system memory, when the page has loaded and 30 seconds later.

## [0.3.159] - 2026-12-10

### Fixed

- Development: when `node_modules` is a link to another checkout (as in a git worktree), the dev server no longer answers 403 for the onnxruntime wasm, so the embedding model can start.

## [0.3.158] - 2026-12-10

### Added

- Knowledge files: dictionary format v3 is read (schemaVersion 3.x). Names and definitions follow the lexicon language (definitions come from the concept, not the sense), readings come from the forms linked to the concept, and the embedding space and version are taken from the v3 header.
- Knowledge files: the v3 separate-vectors shape is read, with the vectors taken from `kb_<domain>.safetensors` next to the JSON. When that file is missing or does not match the embedding profile, the dictionary loads text-only with a console warning. A separate-vectors dictionary inside an encrypted `.venc` file also loads text-only (its vector file is not read).
- Dictionary import: copying a v3 separate-vectors dictionary into the collection also copies its `kb_<domain>.safetensors`. When a different file of that name is already in the collection, or another dictionary there has the same domain, nothing is copied and a dialog asks whether to reference the original or cancel.
- Dictionary info: for a v3 dictionary, version, dimension and metric are read from the v3 header (the lexicon version, and the embedding header or the embedding profile whose vectors were loaded).

## [0.3.157] - 2026-12-10

### Fixed

- Build tools: minimatch used by the installer builder is updated from 11.0.1 to 11.0.10 (Dependabot alerts 115 and 125, and advisory GHSA-3924-r96c-gp9w).

## [0.3.156] - 2026-12-10

### Fixed

- Jump-target check: multi-line cells in the blueprint CSVs are read correctly, so existing control ids are no longer reported as missing.
- Right-click "open settings": added the targets for the AI chat settings button, the Collection sidebar tab and the embedding model change button.

## [0.3.155] - 2026-12-10

### Fixed

- Settings: the icon in the common settings note uses the type scale token instead of a literal 18px font size, so the type scale check passes.

## [0.3.154] - 2026-12-10

### Added

- Settings: choosing Custom in the theme cards shows background and text colour pickers for the selected theme.
- Settings: the title bar collapse button has an ON or OFF switch that shares its state with the eye button.

### Changed

- Settings: the Custom theme starts from the colours of the selected theme. The background and text pickers change only those two colours, and the theme's syntax colours are kept.
- Settings: the popup colour setting moved from the Theme card to the Display settings card, above the tooltips.
- Settings: each setting row has 24 px above and 48 px below its divider, the common settings card rule.

### Fixed

- Settings: the default custom colours come from the selected theme instead of a fixed dark colour.

## [0.3.153] - 2026-12-10

### Added

- Settings: the Editor toolbar card shows a legend that says what each toolbar item does.
- Settings: the AI chat switch sits in the card heading, with an ON or OFF badge that shows the current state.

### Changed

- Settings: the API key rows say that the key is saved encrypted in the app data folder, one file per provider, and show a "Saved" badge when a key is stored.
- Settings: font size offers candidates drawn at their real size, with one number field (8 to 72 px) and minus and plus buttons.
- Settings: the tooltip options moved from the Theme card to the Display card.
- Settings: the colour mode switch (Light, System, Dark) is in the Appearance card as well as the title bar.
- Settings: the theme row is labelled "Colours".
- Settings: the sidebar description explains where the Guidelines and Knowledge are used and that the embedding model runs on this PC.
- Header: the zoom controls use a hand cursor instead of a magnifier, and the zoom slider is wider.

### Fixed

- Settings: the Editor toolbar copy no longer squeezes its selects, and its AI chat switch shows the live state.
- Settings: the language links, segmented controls and draft options are larger or higher in contrast.
- Settings: the sidebar header has space from the icons, and the pipeline chip labels are readable.
- Settings: bullet points are no longer shown twice in the settings descriptions.
- Header: the zoom hint and slider are no longer hidden from screen readers.

## [0.3.152] - 2026-12-09

### Added

- Zoom hint: a "100" mark beside the slider shows where 100% lies.

### Changed

- Settings: the model folders (`models`, `userModels`) now show under the Model folder row of the Sidebar tab, not in the AI chat card.

### Removed

- Settings: the empty Cloud Vector Embedding card, the empty Local / Cloud sub-tabs, and the placeholder text of the LLM status card (no cloud embedding exists).

### Fixed

- Zoom hint: the label no longer wraps one letter per line (Japanese "ズーム"), and the arrows and the slider share one centre line.
- Zoom badge: the gap between the magnifier and the value is the same at both ends; the badge is 74px wide instead of a fixed 104px.

## [0.3.151] - 2026-12-09

### Added

- Settings: one sentence above the tabs explains that settings are grouped by area, that most items show a hint on hover, and that a right-click opens the setting.

## [0.3.150] - 2026-12-09

### Added

- Settings: a Map tab shows where the program, its data and the workspace are kept, as a tree drawn from the real paths. Each drive's tree starts at its first branch; a place has an underlined link that opens it, a filled icon, a one-line description and, in its tooltip, the full path.
- Settings Map: a place that does not exist says "Folder not created", "File not created" or "Drive not connected".
- Settings Map: a button turns the view decorations (icons, group band, link styling, text weight and dimming) off together and back on.
- Settings Map: the fonts row links to the font family setting, and the folders Electron creates inside the data folder show as one row.

### Changed

- Save menu: hovering the arrow opens the menu; a click on the arrow keeps it open until an item, an outside click or Esc closes it.
- The fetched Gemini model list is kept in config/model-cache.json, not in localStorage or .settings.json. The first run after the update fetches it again if the old copy is missing.
- Save folder: the built-in workspace folder is now `Documents\voe-workspace` (was `Documents\VectOrEdit`).
- Save folder: when the chosen folder is unavailable (for example, an unplugged drive), saving reports a failure instead of silently writing to the built-in Documents folder. The built-in folder is still created on first use.
- Japanese wording: "作業フォルダ" is now "ワークスペース" in the startup tree, the earlier-documents setting, the migration dialog and the storage place list.
- Settings: descriptions and tab summaries match the current controls (settings audit of 2026-12-09).
- Storage place names use the app name from one place, so the program and data folder rows follow it.
- The bundled icon font now includes open_in_new and keeps the FILL axis (22,564 to 28,040 bytes).

### Fixed

- Tooltips inside the save menu sit beside the menu, not over its items.

## [0.3.149] - 2026-12-08

### Fixed

- Tooltips: no tooltip over an open menu bar title, which repeated the menu items; a menu item whose description equals its label shows no tooltip; a menu item with a different description shows its tooltip beside the menu, not over the items.

## [0.3.148] - 2026-12-08

### Changed

- File menu: Open Workspace comes first; New File and Open File sit under it, indented; Save items, Close Tab, Preferences and Exit follow in groups.

## [0.3.147] - 2026-12-08

### Changed

- File menu: Save asks for a location while AutoSave is pending, as the Save button does; Ctrl+S follows the same rule.

## [0.3.146] - 2026-12-08

### Changed

- Editor toolbar: the font names show the full name at window widths of 1440 px and wider, and the short name below that.

### Fixed

- Autosave: only a typed Enter saves at once; pasting several lines no longer saves at once.

## [0.3.145] - 2026-12-08

### Added

- Settings › Workspace: a read-only tree of where the app data and the documents are kept, so the folder layout is visible.
- Settings: "Collapse all" and "Expand all" buttons above the cards of the open tab.
- Settings and exit: a "Don't show again" checkbox on the close questions, saved separately for each.
- Development builds: the environment variable VECT_REMOTE_DEBUG_PORT opens Chromium remote debugging when the app is not packaged.

- File menu: an "AutoSave" check item turns automatic saving on or off; it shows a check mark while on and uses the same setting as the save menu.
- Settings › Autosave: a master switch in the card heading, with an ON or OFF badge beside the title.
- Settings › Autosave: a hint under the description explains Save and where the on/off switch is in the File menu.

### Changed

- Settings › Appearance: the three light and dark options sit side by side; each is a name button with its description below.
- Settings › Workspace: an emptied folder name reverts to the saved name, and Escape also reverts it.
- Editor toolbar: the font names are shown in short form (Serif 4, Sans 3, Code Pro) in the font select.
- Settings: some navigation labels are shorter so that they fit at a 1202 px window.
- Right sidebar: dragging the splitter of a folded sidebar opens it at the chosen width.
- Editor log panel: the shadow is removed, so the panel is flat.
- Settings: the sidebar splitter is coloured only while it is being dragged.

- Settings: the card fold button shows a minus when open and a down arrow when folded; its tooltip reads Collapse or Expand.
- Settings: the bottom padding of a card is twice its top padding.
- Settings › Autosave: "Save when typing pauses" and "Save at each new line" sit side by side with a divider; the pause wait sits under the first; a narrow card stacks the second below.
- Settings › Autosave: the description lists the settings the card holds.
- Settings: the OFF and ON words of a switch appear on hover; the current state uses the active colour.
- Settings: the sidebar shows the Autosave state at the right of its entry.
- Settings: "Editor options" and "Pause before saving" sit on a subtle background band.
- Settings › Title Bar: the cards follow the agreed order: app name, menu bar, workspace and files, light and dark mode, theme, display settings, display zoom, settings button.
- Settings › Title Bar: light and dark mode is its own card, split from Theme.
- Settings › Title Bar: display settings holds scrollbars, confirm before closing, remember layout, the collapse button, and the parts of the window list.
- Settings › Title Bar: the "Other display settings" card is titled "Display settings".
- Settings › Autosave: the master switch works apart from the two triggers; turning it off keeps their settings.
- Settings › Autosave: the two triggers and their heading sit in one two-column band.
- Settings › Autosave: the pause before saving is entered as minutes and seconds, with shortcut chips for common values.
- Settings › Autosave: "Text not yet saved to a file" offers two options as buttons: an encrypted draft or memory only.
- Settings › Autosave: the new-line trigger describes saving at each press of Enter.

### Fixed

- The sidebar splitter no longer paints a green bar over the tab row when hovered.

- A file dropped on an empty, unsaved tab now gets the language of its name (Text for ".txt", Markdown otherwise); before, the tab kept its previous language.
- Settings: the fold button's minus showed as the word "remove" because the bundled icon font lacked it; the icon subset now includes it.

### Removed

- Settings: the unused locale key `setting_autosave_enable` (replaced by the master switch heading).
- Settings › Autosave: the pause select menu and its custom-value parser (presetValueFor, CUSTOM, parseClock) replaced by the chips and fields.

## [0.3.144] - 2026-12-07

### Added

- Settings › AI chat: "Back up keys…" saves the stored API keys to one file encrypted with a passphrase (scrypt and AES-256-GCM), and "Restore keys…" saves them on another PC; the passphrase needs at least 16 characters, has a strength meter and a generator, and a restore asks before it replaces keys already saved.

## [0.3.143] - 2026-12-07

### Changed

- The right-click "open settings" on the View menu's language item opens the Display language row, not only its card.

### Fixed

- A jump to a control that is drawn as a replacement (the hidden language select) scrolls to its row instead of doing nothing.

## [0.3.142] - 2026-12-07

### Added

- The menu bar card of the settings Title Bar tab lists the items of each menu, generated from the menu definitions.

### Changed

- The settings Title Bar tab groups its cards by title bar area: app name, menu bar, workspace, theme, display zoom, settings button, collapse button and other display.
- The Language row is in the menu bar card, and the scrollbar and confirm-before-closing rows are in the other display card.
- The Help pane scrolls the selected part to its top, so the part stays in the same place.
- The Help pane names the title bar area "Title Bar" (it was "Header").
- The settings switches share one style: 18 px height, 4 px corners and the accent colour.
- The tooltip gap sample in the settings follows the selected gap.

### Removed

- The description line that the settings showed under the tabs.

### Fixed

- After a restart the app restores the last copy error from the location marker, so the settings notice about a failed copy shows the error again.
- The Help pane selects the matching part for the settings button and the colour mode, not a row that shares their control.

## [0.3.141] - 2026-12-07

### Added

- The copy to the chosen folder leaves the API keys (`secrets`) behind and lists them in `copy-done.json`; the settings page tells the user to enter the keys again until a key exists in the new place. `Local State` is still copied. The old keys stay in the old place.
- Setup step 2 and the settings page offer "Keep app data and documents in one folder" (off by default). Choosing a folder writes a location marker that applies after a restart. At the next start the installed version copies its app data (without caches, logs and embedding models) into the folder, checks every file by size and SHA-256, and switches over only when the copy is complete; the old data stays in place. The single instance lock is taken again on the new folder after the copy. Links and special entries are left out and listed in `copy-done.json`. After three failed copies the app stops trying and uses the default places until the folder is chosen again.
- The settings page shows a notice under the data folder switch after the copy to the chosen folder failed three times: how often it failed, the last error, that the default places are used, and that choosing the folder again retries.

- The uninstaller shows a page that asks what to delete: settings, API keys and unsaved drafts (cannot be restored), caches and temporary files, downloaded embedding models, and browser internal data. Everything is kept unless ticked, and the workspace folder is never deleted. The page shows the number of unsaved drafts. A silent uninstall or an update does not show the page and deletes nothing.
- The uninstaller stops before deleting anything when a folder it would delete is a junction or symbolic link, and lists the links.
- The app writes its data location to `config/uninstall-location.ini` (UTF-16LE) so the uninstaller can find a moved data folder.

### Changed

- The settings restart button now runs the same before-exit tasks as Exit, so drafts and logs are saved before the app restarts.
- The installer and uninstaller are available in English and Japanese only (`installerLanguages`).

## [0.3.140] - 2026-12-06

### Added

- Settings file: a Back to default place button beside the settings file moves it from the chosen folder back to the app data folder

## [0.3.139] - 2026-12-06

### Added

- Settings file: the settings page can move the settings file into a folder inside the workspace (Change folder beside it); the file then stays when the app is uninstalled. Folders outside the workspace or inside app data are refused, and a folder that already holds a settings file is not overwritten

## [0.3.138] - 2026-12-06

### Fixed

- Settings: the Japanese reason for an inactive key delete button uses the polite form

## [0.3.137] - 2026-12-06

### Changed

- The settings file (.settings.json) is kept in the app data (config folder); an existing one at the top of the save folder is moved there. Settings no longer follow a change of save folder, and deleting the app data deletes them

## [0.3.136] - 2026-12-06

### Changed

- Open: a UTF-8 file keeps its path, so saving and AutoSave write that file

### Fixed

- Open: a file already open is shown in its tab instead of being opened twice
- Open: a file that is not read cleanly as UTF-8 is written only through the save dialog
- Status bar: the encoding follows the tab being shown

## [0.3.135] - 2026-12-06

### Fixed

- Settings: the reason beside an inactive key delete button follows a change of the display language
- Settings: the display language description keeps one item per line
- Settings: deleting the Gemini key also removes the fetched Gemini model list

## [0.3.133] - 2026-12-06

### Changed

- AI switch: turning a switch off from its own control only writes the log; a switch turned off automatically (lost key) shows a warning toast

### Fixed

- AI switch: the Embedding OFF toast no longer appears for a switch the user turned off

## [0.3.132] - 2026-12-06

### Changed

- Settings: buttons use 14px text and a 36px height, and the line above the MODEL section is 2px, so the sections are easier to tell apart
- Settings: the AI chat section has the same label style as the other sections, and the provider choice starts under its label

### Fixed

- Toast: the close button stays inside the toast; the 220px minimum width of the message no longer pushes it out

## [0.3.131] - 2026-12-06

### Changed

- Settings: each API key field has a Save button on its right; a pasted key or Enter no longer saves it, and the eye icon shows or hides the typed key until you press Save

### Fixed

- Setup: the sentence after the Settings shortcut is cleared when the language changes to English, instead of keeping the Japanese text
- Settings: segmented controls share one width, and a control whose labels do not fit side by side stacks its buttons instead of cutting the text

## [0.3.130] - 2026-12-05

### Fixed

- Toast: notifications appear below the editor toolbar and step tabs instead of covering their buttons

## [0.3.129] - 2026-12-05

### Fixed

- "Save and close" writes a document that already has a file without asking for a place again, and waits for a save already under way
- The exit warning no longer lists an empty unnamed copy

## [0.3.128] - 2026-12-05

### Changed

- Dependencies: `tar` is overridden to 8.x (8.1.3) for every package that uses it

## [0.3.127] - 2026-12-05

### Added

- Settings: "Model folder" keeps embedding models in the app data (default) or in a folder you choose outside it; the app never deletes that folder
- Settings: "Use models placed in my folder" lists ONNX models placed in your model folder in the Hugging Face layout (off by default)
- A message says when a downloaded model could not be saved to the model folder (missing folder, full disk)
- Files: saving, renaming, format switching, restoring or loading a bundle keeps one tab per file; taking a file another tab holds asks first
- Questions: a later question waits instead of replacing the one on screen
- Drafts: unsaved text of the last run opens again at start; a file changed outside the app is never overwritten and the user chooses
- Exit: a warning lists the documents whose unsaved text is not kept as a draft

### Changed

- Embedding models are stored as plain files in the Hugging Face layout (`Vector\EmbeddingModels\` in the app data) instead of the browser cache
- The downloaded-model list is read from the model folder, not from browser storage
- Models from the browser cache of earlier versions are copied into the model folder at the first start, without network; the old cache is then deleted
- "Restore all settings" deletes the model files in the app data and goes back to the default model folder; a folder you chose keeps its files
- First-run setup shows the model folder as the install location
- Drafts: one draft per document instead of one per tab; drafts named after tabs are renamed at start
- Drafts: switching to memory only deletes no stored draft

### Fixed

- Closing a duplicated, extracted or bundle copy that was never saved, or loading a bundle over it, asks first

### Removed

- The `app:getUserDataPath` IPC channel (first-run setup now shows the model folder)

## [0.3.126] - 2026-12-05

### Added

- Importing a knowledge or guideline file asks whether to copy it into the workspace collection (default) or to reference the original; a copy never overwrites a file
- Importing from the guideline card or the settings page checks every file first and rejects an empty, unreadable or vectorless one; a cancelled or failed import removes the copies it made

### Changed

- The guideline that goes with an imported knowledge file is also looked up in the workspace `Vector\Collection\Guidelines` folder

## [0.3.125] - 2026-12-05

### Added

- Settings: the System tab lists the storage places as a tree with how each may be removed, and opens each one
- Settings: open buttons for the API key and model folders (Editor tab) and the Guidelines and Knowledge folders (Sidebar tab)
- Drafts: unsaved text is kept as an encrypted file per tab in the app data folder, whether Autosave is on or off
- Settings: "Unsaved text" chooses between an encrypted draft and memory only; a portable copy starts in memory only
- Drafts: a message reports drafts that cannot be opened on this PC or account; the files are kept

### Changed

- Setup: step 2 is now named "Workspace", not "Save location"
- Autosave: writes only documents that already have a file; a new document gets no file until it is saved
- Drafts of earlier versions move from browser storage and `.settings.json` into the draft store

### Removed

- The location question shown at the first auto-save

### Fixed

- Opening or dropping a file, or inserting a template, while the active tab is an emptied document with a file opens a new tab, so autosave no longer writes the opened text into the old file

## [0.3.124] - 2026-12-04

### Changed

- Help: the settings help text includes the "Files outside working folders" setting

## [0.3.123] - 2026-12-04

### Changed

- Save: the save dialog starts in the folder of the document, or in the save folder for a new document; after the default location is declined at the first auto-save, it starts in Documents
- Export: text, Markdown, log, chat and bundle exports remember their own last folder, with their own dialog title and file type

## [0.3.122] - 2026-12-04

### Added

- Storage: offer once to move files at the top of the save folder into a working folder, with a settings button to do it later

## [0.3.121] - 2026-12-04

### Fixed

- Export: the save call for text and Markdown exports passes `forceDialog` as `true` instead of a filter array, so the save dialog always opens; the unused filter list is removed

## [0.3.120] - 2026-12-04

### Changed

- Storage: a portable folder layout now needs `Data/portable.json`
- Storage: the Electron temp path points to the app data `tmp` folder too

### Removed

- Storage: unused folder path re-exports

### Fixed

- Updater: the portable launcher build is recognised as portable again
- Storage: app data folders are created only after the data location is decided
- Storage: an unwritable chosen data folder no longer stops start-up
- Storage: user notes and the combined knowledge file take their folder from the storage module

## [0.3.119] - 2026-12-04

### Added

- Storage: the app reads a data location marker and recognises a portable layout (a `Data` folder beside `App`) before start-up

### Changed

- Storage: one module now decides every app data path
- Storage: temporary files go to the `tmp` folder in the app data folder, which is emptied on start
- Storage: portable mode is detected from the folder layout instead of the portable launcher environment variable

## [0.3.118] - 2026-12-04

Includes the changes of 0.3.117, which had no section of its own.

### Added

- Knowledge: a text-only dictionary (no vectors) is accepted; its entries serve text search and stay out of the vector index
- Startup: the startup screen shows the install type (installed or portable) and the app, app data and save folder paths, each marked when it exists

### Changed

- Light mode: the scrollbar colour setting now also applies in light mode, with the accent colour as the default and grey as the option.
- Knowledge: "Search Knowledge" text search runs whenever a dictionary is loaded, with or without the Embedding switch or model
- Knowledge: vector search keeps the Embedding switch, the model and a loaded dictionary as its conditions, checked in that order
- First-run guide: the welcome document explains file formats, and asks the user to keep it with Save or to delete it by closing the tab
- Embedding model: the setup asks nothing; the first use of the Embedding switch asks for confirmation and then downloads the model
- Setup: the file format choice moved from step 2 to the welcome guide; the step 2 headings use the same layout as step 1; setup text uses 18px
- Setup: the save folder name is changed only when moving forward, and only in the desktop app; the web build hides the name field
- Auto save: the welcome guide is not saved until the user saves it once
- Light mode: setup surfaces and control borders follow a grey scale
- Theme cards: the chosen theme is marked by its edge and ring only, so the sample keeps the theme's own colours
- Japanese text: the auto save label reads "執筆中に自動で保存する"
- README: rewritten for users (install, data and privacy, quick start, first-run setup)

### Fixed

- Editor: the empty-document placeholder no longer throws a ReferenceError in light tones
- Themes: a token colour is taken from the exact token before a scope that only starts with its name, so "string.comment" no longer stands in for "string"

### Removed

- Setup: the File format section and the embedding Yes / No choice, with their unused text

## [0.3.116] - 2026-12-01

### Changed

- Settings: the model in use is tinted with the accent colour instead of inverted, so its name and details stay readable in dark theme
- Settings: the embedding model table text is 16px, and the model name is 16px
- Settings: the language-fit badge is removed from the model list; the language-fit sort stays
- Settings: the details toggle sits at the right end of the model name line, so each model takes one line

### Removed

- Settings: the language-fit badge styles in the embedding picker

## [0.3.115] - 2026-12-01

### Fixed

- Build tooling: cross-spawn updated to 7.1.2 to fix command injection when spawning batch files on Windows (Dependabot alert 114; development dependency only)

## [0.3.114] - 2026-12-01

### Added

- Selection pill: "Add info" opens a small form (term and information); the text is embedded as a passage and stored in the user notes slot (`user-notes.json` in the user data folder), which is restored at startup

## [0.3.113] - 2026-12-01

### Added

- Knowledge: Guidelines and Knowledge are tabs in the Collection, with icons; the card title is hidden under the tab
- Knowledge: a dictionary info panel opens after a dictionary is added; it has a Close button and shows every header field from the file
- Knowledge: per-dictionary score threshold and result limit, set in the info panel; the global value is the default
- Knowledge: the sidebar widens to twice its width when a dictionary is loaded; a restore button closes the widened view and stores the next-time choice (always, never, ask)
- Knowledge: changing the embedding model asks for confirmation and shows the number of usable dictionaries

### Changed

- Knowledge: after a dictionary is added, the How section and the model section fold, and the collection description hides
- Sidebar: body text in the right sidebar is 16px, with smaller hints and larger headings
- Knowledge: empty Guidelines and Knowledge cards hide their collapse button

### Fixed

- Knowledge: the restore button no longer shows raw icon text or wraps its label

## [0.3.112] - 2026-11-27

### Changed

- README: What's New covers v0.3.97 to v0.3.111; the past-versions link label for `repository-ui-v0312.gif` reads v0.3.12 (was v0.3.14)

## [0.3.111] - 2026-11-27

### Fixed

- Right-click menu: Select All now runs the Monaco action `editor.action.selectAll` (the command `selectAll` does not exist and raised "command 'selectAll' not found")
- Markdown preview: bulleted and numbered lists get a left padding, so the markers no longer sit outside the preview's left edge

## [0.3.110] - 2026-11-27

### Fixed

- Editor toolbar: the font size select no longer spills over the Editor Options button (3px at a toolbar width of 648px)
- Editor toolbar: the editor keeps at least 416px (was 400px, `EDITOR_MIN_WIDTH`), so Editor Options and the AI chat switch no longer overlap in the icons-only state (measured need: 412px)

## [0.3.109] - 2026-11-27

### Fixed

- The right-click menu test no longer strips tags with a regular expression (CodeQL "incomplete multi-character sanitization"; test code only, no effect on the app)

## [0.3.108] - 2026-11-27

### Changed

- Editor right-click: with no selection, the word under the pointer is selected first, so Copy, Cut and Google act on it and Cut deletes it (`contextMenuText.js`)
- Right panel: "How it works" (the embedding description), Embedding model and Collection each have a minus at the right of their heading to fold them; the three headings share the same side padding
- Bottom bar: the log gear is the last item and sits under the right panel gear
- Editor toolbar: the tone, font and size selects below 570px are hidden even though their wrappers carry an inline display
- `docs/pointer_rules.csv`: rows for a word (monaco, word, left and right)

### Added

- Tests for the right-click menu structure, the Google search setting and the word right-click

### Fixed

- Windows caption buttons are given the start colours again before the window is shown (attempt to stop a white flash in dark mode; not verified in the app)

## [0.3.107] - 2026-11-26

### Added

- A left press on blank space clears the keyboard focus (`blankPressFocus.js`); controls, text fields and the editor keep their own focus
- Right-click on the editor toolbar background opens the jump menu to the Editor toolbar settings card

### Changed

- Editor right-click menu is rebuilt in one component with a provisional order: Copy | Cut | Paste on one line with a selection (Copy All | Paste | Select All without one), then the search entries, Undo | Redo, Show right panel | Hide right panel on one line, and Settings
- Undo and Redo (right-click menu and tab bar) are inactive while there is nothing to undo or redo, with the reason in the tooltip
- "Search with Google" in the editor right-click menu shows an external link icon on its right; a new Editor toolbar setting "Google search" (default On) hides the entry and turns Alt+G off
- Right-click menu: icons share one size, inactive entries are easier to see, AI Chat | Vector share one line, the right panel is one Show/Hide toggle, Settings is a gear at the bottom right, and dictionary candidates come first for a selected word
- Right panel: the Vector features and Embedding model headings lose their chip icon and divider, the embedding description moves under Vector features with thin rules between the blocks, and the Model label is capitalised and larger
- Editor toolbar: below 620px the Save word goes, and below 570px the tone, font and size values go so that only their icons remain (stops the overlap; the full shrink order is still open)
- `docs/pointer_rules.csv`: the editor blank right-click menu is the accepted standard; the setup screen and the settings page stay out of scope for the jump menu, with notes

## [0.3.106] - 2026-11-26

### Added

- Undo and Redo buttons in the editor tab bar (`edt:undo`, `edt:redo`)
- Undo and Redo at the top of the editor right-click menu, with or without a selection
- Right-click menu in text fields (Cut, Copy, Paste, Select All) and on read-only text (Copy, Select All) in the AI chat history, the log and any selected text
- Select All in the editor right-click menu
- `docs/pointer_rules.csv`: table of left and right click behaviour (standard vs current) with a Vitest check for omissions and contradictions

### Changed

- Editor right-click menu: Undo and Redo share the first row; Paste is inactive while the clipboard holds no text; the Settings entry opens the Editor tab; the menu opens below the clicked line, at the lower right of a selected word
- Editor right-click menu: "Reset Layout" is replaced by "Maximize editor width" (the right panel folds to its compact rail) and "Default editor width" (the panel opens at the default width)
- "AI Chat & Rewrite" is inactive, with the reason in text, while the AI chat switch is OFF or no provider key is set (editor right-click menu and the suggestion pill)
- "AI Suggest" is now "Search Knowledge" (ja: "ナレッジを検索") in the editor right-click menu, the pill label, the model-unset tip and the welcome document: it searches your own dictionary and does not use an LLM
- The suggestion pill no longer appears when a selection is released: the trigger mode default is now Right-click (`contextmenu`); a mode the user chose before is kept
- The other places of the word at the caret get an underline (`--same-word-underline-color`) instead of a background tint; only when the word appears more than once and nothing is selected

### Removed

- The `app:resetUIVisibility` event and its listener, and the `ctx_reset_layout` text: nothing else sent the event

### Fixed

- The editor right-click menu closes on Esc
- A text field no longer gets the settings jump menu in place of its edit menu
- Toast close button: solid fill with a contrasting mark, so the × stays visible on the toast

## [0.3.105] - 2026-11-26

### Added
- Document list button at the right end of the tab row; it lists every open document and switches to the one chosen
- Settings: "Open on selection" in the Sidebar tab; when the panel is closed, selecting text in the editor opens it (default off)

### Changed
- Other matches of the selected text no longer get a background fill; the selection and its outline are kept
- Word occurrence highlight (occurrencesHighlight) is off by default

## [0.3.104] - 2026-11-26

### Changed
- Renamed the settings card "Text tools" to "Editor toolbar" (ja: エディタツールバー) in the settings page and the help text.

## [0.3.103] - 2026-11-26

### Changed

- Settings gear hover tints the whole area it controls (background tint from `--settings-key-fg`), in addition to the outline
- Zoom hint popover uses a new `--bg-popover` token instead of the card surface, so it stands apart from the page
- BG/FG custom colour pickers sit inside the BG/FG control, next to its select, instead of beside the toolbar
- Settings: the HELP label uses the same bold weight as BACK
- Settings: the active top tab shows the active colour on its left edge; the label colour is unchanged
- Settings: the contents list uses the size, weight and capitals of the main card headings
- Settings: the card fold button uses the active colour
- Settings: the Tooltips on/off switch comes before the tooltip width in the theme card
- Settings: the text tools card links to Editor view (Monaco)
- Settings: the sidebar tab lists the embedding model before the collection
- Settings: the system log startup choice lists Closed before Open (Open stays the default)
- Settings: the log time format is a segmented control like the time zone
- Settings: the area sentence is its own description box at the card description size
- Settings: the heading icon uses the active colour; the heading text keeps the text colour
- Settings: the "Save logs" heading is renamed "Log file" (ja: ログファイル)
- Settings: the File, View and Help menu descriptions list the items the menus contain
- Settings: the Menu bar rows show the menu descriptions (tip_menu_*), and the App name row has its own description (new key tip_menu_app_name)
- Settings: the menu descriptions keep the menu name on its own line (pre-line, Menu bar rows only)
- Editor: the first document tab's left edge lines up with the editor body's left edge (tab bar left padding removed)
- Settings: every segmented control is pushed to the row's right side, so its last button ends at the same x on each row (shared rule in settings-ui.css)
- Editor: the active document tab opens into the writing area: no bottom border, the sides use the shared border token, and the writing area has left, right and bottom borders
- Editor: the status row uses the editor background and the editor text colour, so it reads as part of the writing area

## [0.3.102] - 2026-11-26

### Changed

- Editor minimum width raised from 320px to 400px (`paneLimits.ts` and `editor.css`), so the icon-only toolbar fits without overlap (measured natural width 394px)
- Toolbar AI chat toggle icon changed from cloud to smart_toy

### Fixed

- Sidebar width is clamped when the window is resized, so the editor keeps its minimum (the cap now also reserves the splitter and the row padding)

## [0.3.101] - 2026-11-26

### Changed

- Startup loader: the version now sits to the right of the app name on the same line, larger (24px), in the shared brand font
- Startup loader: version uses the accent text colour (`--accent-text`)
- Neural glow line colours moved to tokens in `variables.css` (`--glow-*`); values unchanged

## [0.3.100] - 2026-11-26

### Removed

- The hidden 'Managed by the app' group from Editor Options; its 13 locked options stay marked `managed` in the review sheet

## [0.3.99] - 2026-11-26

### Removed

- Locale keys left from the removed update dialog: update_available_title, tip_update_close, tip_update_later, tip_update_open_release

## [0.3.98] - 2026-11-26

### Changed
- Japanese UI text: labels, tooltips and descriptions end as noun phrases (14 entries)

## [0.3.97] - 2026-11-26

### Fixed
- Locale files: add the 34 keys used by the scrollbar settings, slot compatibility, dictionary version and sidebar texts, which v0.3.96 shipped without

### Changed
- Locale files: update the current wording of 4 English and 51 Japanese values, including the welcome document text

### Removed
- Locale files: remove 119 locale keys that no source file references

## [0.3.96] - 2026-11-25

### Added
- Scrollbars: two settings on the Appearance tab of the settings page, size (3x default, 2x, 1x, 0.5x of 6px) and active colour (accent colour by default, neutral when off); the bar is 18px by default so hidden content is easy to see (`src/renderer/ui/appearance/scrollbarStyle.js`)
- Knowledge slots: each row shows the `knowledgeVersion` its file header states (or "version not stated"); two loaded versions of the same dictionary name are flagged in the row (`versionConflicts` in `src/shared/slotCompat.ts`, labels in `en.json` and `ja.json`)
- Knowledge slots: the compatibility state of every file is decided in one function (`src/shared/slotCompat.ts`, with a table test and a check that the files in use share one length); a file with no vectors now says so (`no-vectors`) instead of giving a length reason
- Knowledge slots: the info view of a file shows the model it names, the selected model and its state; a file left out at the moment it is added raises a warning toast with the reason; the HNSW lamp shows how many files are in use and how many are left out; the search error names the file's model and the selected model
- Embedding registry: every model has an explicit `spaceId` (the model id when it had none), so "same space" no longer depends on a default

### Removed
- The sidebar sentence "A dictionary can be searched only when it was built in the same embedding space as this model" and its key `sidebar_model_dict_desc`
- 117 unused keys from `en.json` and `ja.json` (no reference in the source, tests, docs, blueprint or tools; the `settings.*` keys, which the settings and Monaco option pages build from names, and keys named in docs or tests were kept)

### Changed
- Welcome document: replaced with the new how-to text in English and Japanese; when the language changes, an untouched welcome tab now also changes its file name (it kept the old language before)
- Active editor tab: it takes the editor background and text colour, with a frame of the opposite tone (light on dark, dark on light) on the top and both sides
- Right sidebar: the "Vector features" heading sits between the collapse button and the EMBED switch; the embedding model is chosen from a dropdown of downloaded models; the pane sweeps open at startup; the dimensions show the number only
- Toast close button is 28px with a clearer border
- Guideline naming: the screen text now says Guideline where it said Goal or Profile for the same file (the toast after loading, the lamp text, the file dialog title, the unload tooltip in Japanese); the unused key `btn_change_profile` is removed. Internal names (`activeGoal`, `profile_id`) stay
- Vault: new .venc files start with `VEN2` and give the password to Argon2id as it is, with the app secret as Argon2id's secret input, instead of hashing the password with HMAC-SHA256 first (the code scanning alert `js/insufficient-password-hash`). Files that start with `VENC` still open; an older app cannot open a `VEN2` file

### Added
- Knowledge slots: a file that cannot be read (missing, encrypted without a password, damaged) now shows its own "not in use" note on the slot row instead of nothing
- Engine status: when the engine refuses to build the index, the HNSW lamp says so ("Index failed") instead of "Unloaded"

### Fixed
- Knowledge index: one knowledge file whose own entries differ in vector length no longer stops vector search for all files; only that file is left out, with its reason. Without an announced model, a file of another vector length than the first one is left out the same way
- Knowledge import and Add: a lint profile is now recognised by its content (an object with a rules list, and no entries with vectors), not by the word "profile" in the path; a knowledge file kept in a folder named like that is no longer taken for a profile, and `guideline_*.json` files are recognised; an explicit top-level `kind` ("guideline" or "knowledge") decides first; without it a Guideline is recognised by a top-level `rules` array, so a file with nested rules and no `kind` is still taken for a knowledge file
- Knowledge import: encrypted (.venc) files chosen in the import dialog are refused with a message to use Add; the current slots are no longer cleared first
- Knowledge index: when the engine fails to load the combined index, the status now says not ready instead of leaving the previous index answering searches
- Knowledge import: the status after importing knowledge files follows the engine, so it no longer says ready when every file was left out of the index
- Knowledge slots: a file that cannot be read on a reload no longer keeps the compatibility note or the text-search items of an earlier load

## [0.3.95] - 2026-11-24

### Added
- Sidebar: a Change button on the row of the embedding model in use; it opens the model list of the settings page

### Changed
- Settings page: BACK and the guide button take the accent colour for text and frame; a pressed guide button also gets a tinted background; a gap and a thin rule separate BACK from the title
- AI chat card: the API key setup now follows "Use AI chat", and "Chat position" comes after the model rows
- "Confirm before closing" moved from the System tab (Closing card, removed) to the Theme card of the Title Bar tab, below the tooltip rows

## [0.3.94] - 2026-11-23

### Changed
- Minimap: on by default, as in Monaco, so the "Default: true" shown in Editor Options and the value a reset returns to agree; saved values are kept
- Editor colour list in the toolbar: each entry reads in English in every language and shows the text-on-background contrast ratio ("Dark  BG soft  FG soft  8.9:1")

### Fixed
- Editor colour pairs now apply: the Monaco theme name no longer contains underscores, which Monaco rejects ("Illegal theme name")
- A failed colour pair is logged to the console instead of being swallowed

## [0.3.93] - 2026-11-23

### Changed
- Editor Options: only the top count line names its numbers ("Options 293  Changed 7"); each heading shows the bare numbers, right aligned in the same two columns

## [0.3.92] - 2026-11-23

### Added
- Editor Options: a "Show changed only" toggle with a filter icon beside the search, which lists only the options that were changed
- Editor Options: semanticHighlighting.enabled is editable again as a three-way choice (a flat dotted option name is no longer split into a nested path)

### Changed
- Editor Options: the header is its own area (left aligned, tinted, framed down both sides and along the bottom), and the intro text is shorter
- Editor Options: names, descriptions, the search box, the count line and the controls use 16px text; the search box takes the settings page style
- Editor Options: each row shows what the option does first, then its name, with the default under the value column; values sit in one fixed-width column
- Editor Options: counts read name first ("Options 80", "Changed 5"); "shown / all" appears only while a filter hides options
- Editor Options: rows are indented under the heading text, and a value equal to its default is no longer stored as a change

### Removed
- Editor Options: the options the app fixes and the ones one input cannot express (14 entries, the "Managed by the app" group) are no longer listed

## [0.3.91] - 2026-11-23

### Added
- Select menu: a select can ask for a larger list through data-menu-class (ui-select-menu--lg, 16px text)

### Fixed
- Select menu: the selected item keeps its own surface when it is also the active item, so its light text is no longer shown on a pale background

## [0.3.90] - 2026-11-23

### Changed
- Source comments and test names no longer point to documents that are not in the repository; the reasons stay in the comments

## [0.3.89] - 2026-11-23

### Added
- npm script `jump:build` regenerates the settings jump table (generated/jump_targets.json) from the ui_blueprint CSV

## [0.3.88] - 2026-11-23

### Added
- About dialog: rebuilt on a language change and kept open, so the new language shows at once

### Changed
- Tooltip text: each sentence after the first starts a new bulleted line (split at the Japanese full stop); commas stay inside their sentence
- Close guard: the chat is no longer a close target
- Styling: sidebar, popups, modals, buttons, selection and layout rules adjusted (see the commit diff)

### Removed
- The update dialog markup and script (updateModal.html, updateModal.js)

## [0.3.87] - 2026-11-23

### Added
- Log language setting (Logs card): English (default) or follow the app language; the system log is written in English unless set
- Log panel: a Models tab lists the models and chooses the model, the same choice as the settings page

### Changed
- Pipeline lamp texts are dictionary keys: the tooltip is redrawn in the UI language when the language changes and the log line stays in English

## [0.3.86] - 2026-11-23

### Fixed
- Settings page layout tokens (nav width, page padding, card gap, label and icon size) are defined in the shared token file, so the settings CSS no longer uses undefined variables

## [0.3.85] - 2026-11-23

### Added
- Settings: a search box at the top of the page; the text is left-aligned, the hint right-aligned
- Right-click on a window part offers "Open settings for this item", which opens the settings card that controls it (jump table: ui_blueprint jump_targets)

### Changed
- The choice controls of the settings page (switch, segmented buttons) follow the disabled state of their select, so a disabled one cannot be clicked or reached by keyboard

## [0.3.84] - 2026-11-23

### Added
- Editor options: each option has a weight and a generated panel layout (monacoOptions.layout.json)
- Document language: the language of the open document is detected on open, paste and tab switch; the language-dependent options follow it
- Status bar: the document language control shows the language and whether it is automatic (for example JA, auto)

### Changed
- Editor options panel: the sub-headings and the weight-0 options are folded at the end of each group

## [0.3.83] - 2026-11-23

### Added
- Chat: the model button opens a quick menu of the model in use (OpenAI and Claude: their fixed lists; Gemini: the fetched list)
- Chat placement: below the editor (default) or as a sidebar tab, set in Settings, by the chat header move button, or from the AI button menu
- Chat: the Send button becomes Stop while a reply is awaited; a line under the input names the service and model
- Chat: a save button writes the conversation to a Markdown file
- Chat: the fixed model lists show the date they were last checked, as an English date

### Changed
- The AI chat switch in Settings is locked while no provider or key is set, with the missing step named in the text

## [0.3.82] - 2026-11-23

### Added
- Instant tooltip: an on/off switch, the gap to the pointer (near, standard, far) and the line length (short, long)
- The zoom hint has 10% step buttons for zooming in and out

### Changed
- The zoom popup stays in place while the page zooms: it is anchored where the gesture starts
- The header collapse button uses the chevrons icon and the title "Collapse title bar"

## [0.3.81] - 2026-11-23

### Changed
- Success colour (log OK, status) follows the theme through `terminal.ansiGreen`; it is used only when its contrast on the editor background is at least 4.5:1, otherwise the default stays

### Fixed
- Markdown headings in the Solarized light, Monokai dark, GitHub dark and Tukune light themes reach 4.5:1 on the editor background (keyword.md rules added)
- Tukune light accent colour is #255393, 3.24:1 against the title bar, up from a lower contrast

## [0.3.80] - 2026-11-23

### Added
- Icon definitions for the editor options, the chat and the panel toggles (eye, chevrons, stop, panel layouts, arrow up) in the icon set

### Changed
- Module card icons share one size token (`--icon-size-ui`, 18px) instead of three separate font sizes

## [0.3.79] - 2026-11-23

### Added
- A cloud chat send can be stopped: each send carries a request id, and the main process aborts it on `app:cancelAiSend`; Gemini uses the SDK abort signal, OpenAI and Claude abort their request
- Model lists for OpenAI and Claude can be fetched with the saved key (`app:listOpenAIModels`, `app:listClaudeModels`); only the list parsing is covered by tests, the live APIs are not

### Changed
- API keys are read and written with the asynchronous safeStorage methods; a key stored in the old synchronous format is read once and stored again in the new format
- The settings file is written to a temporary file and renamed over the old one, and saves run one after another

### Fixed
- On Windows a relative import whose drive letter differed in case could load the main-process IPC module twice, so the app could hang on the splash screen; relative imports now resolve to one id

## [0.3.78] - 2026-11-23

### Changed
- UI text in the English and Japanese locale files: new strings for the settings page, the AI chat and the logs, and reworded strings; keys still used by the current code are kept

## [0.3.77] - 2026-11-19

### Added
- Every source file that imports from `electron` starts with an `@api-source` tag (the Electron APIs it uses, the check date); `npm run check:api-source` fails when a tag and the imports disagree, so future work (people, agents, the `electron-api` skill) sees which Electron APIs a file touches
- The right panel's open/close button has its own part key (`sbr:panel-toggle`), so it can be shown or hidden like the other parts
- A setting chooses whether the right panel is open or closed when the app starts (Sidebar tab, "Panel top" card)
- The embedding row in the settings has a link to the "LLM assistant" card of the Editor tab
- A "Collection" card in the Sidebar tab of the settings names what the right panel loads (Guidelines and Knowledge), above the Local / Cloud tabs

### Changed
- When no LLM is set up, pressing the editor's LLM switch and choosing to open the settings now starts the Editor tab at the "LLM assistant" card instead of the top of the page
- In the left nav of the settings (Sidebar tab), "Guidelines" and "Knowledge" are shown indented under "Collection" instead of repeating as two rows of the Collection card next to their own entries; `settings-layout.json` has an optional `nested` entry for this
- The Sidebar tab of the settings follows the right panel from top to bottom: "Panel top" (open/close button, embedding switch, gear), "Collection", the embedding model catalog, "Guidelines" (real-time validation), "Knowledge" (dictionary import and suggestion results), and "Advanced"
- The embedding card's heading and its first row no longer share one name: the heading belongs to the "Panel top" card and the row is called "Embedding model"; the catalog heading is "Embedding model catalog"
- The right panel's embedding switch hides its name when the panel is narrower than 360 px, so that the top row (open/close button, switch, JSON copy button, gear) keeps fitting with the longer Japanese name
- The title bar's collapse button is now described as "Collapse Title Bar" (it was "Minimize or expand the header"), so that it is not mixed up with the window's own minimize button
- The Japanese text writes the verb as "切替え" and "切替わ" (it was "切り替え" and "切り替わ") in the UI strings; the welcome document is left as it is
- The Japanese text now says "エンベディング" for the embedding everywhere (it was a mix of "埋め込み", "埋め込みモデル", "エンベディング" and "埋め込みMODEL")
- "Shorten vectors to fit" moved to the "Advanced" card at the bottom of the Sidebar tab, because it matters only for a dictionary whose vectors differ in length from the model's
- The AI control center and the "What can each model do?" table moved from the Sidebar tab to the top of the System tab, because they cover the LLM and the embedding together

## [0.3.76] - 2026-11-19

### Changed
- The custom colours card in the settings shows its WCAG level (AA, AAA or below the standard) next to the contrast ratio, like the eight pair cards
- The rows of colour cards in the settings are at most 44rem wide, so each card is about 169px instead of 348px in a 1920px window

## [0.3.75] - 2026-11-19

### Added
- The line height in the settings is a row of four cards, each showing a few lines of sample text at its own ratio, so the spacing can be judged before choosing
- The "Editor view (Monaco)" card in the settings has a description: it holds the basic display settings of Monaco, and the finer ones are in Editor Options in the right panel
- A "Using the tabs" row in the settings' New documents card: how to close, rename, duplicate and create tabs, with a still picture of the tab row drawn from its own classes
- The Gemini model table shows the output token limit next to the input limit ("1M / 64K") in a column named "IN / OUT" (its tooltip says IN is the input and OUT the output)
- The Gemini model table has a Video purpose and a Gemini Omni series: the gemini-omni models were listed as text models under Other
- The Gemini model table has a Music purpose for the Lyria models, which were listed as text models
- The headings of the Gemini Omni, Lyria, Nano Banana and Deep Research series say what the models make, in one line under the name
- Each column header of the Gemini model table has a tooltip that says what the column means (for example, that input / output are token limits)
- A Latest mark in the notes column of the Gemini model table for the -latest aliases, and a filter on the notes column (NEW, Thinking, Latest)
- The Deep Research models form a Deep Research series in the Gemini model table, instead of a series named after the first word "Deep"; its heading and the Gemini Omni heading do not say "(other)"

### Fixed
- The current line highlight "Underline only" no longer fills the line with the theme's line background; "Full line" keeps it
- Three literal font sizes (the icon font, the settings tab icon and the settings nav icon) use the type-scale tokens, so the type-scale guard passes
- A test of the Markdown preview line break and of the editor defaults no longer holds Japanese literals (written as escapes), so the English-invariants guard passes
- Nano Banana models whose id has no "image" word are listed as image models, not text models, and their heading does not say "(other)"
- Gemini models without a generation number (gemini-omni-1.1-flash, gemini-pro-latest) show their cost guide from the tier word in their id

### Changed
- The settings card "Writing view" (ja: 執筆画面) is named "Editor view (Monaco)" (ja: エディタ表示 (Monaco)) in the card, the Editor tab description and the tab tooltip, because its options are Monaco's
- The settings' format of new documents says that a Markdown document can be previewed with the eye button in the tab row
- The settings' new document name has one row of parts instead of a chip row and an order row: the row is the file name itself (each part shows its value, joined by - and followed by the extension) and replaces the example box; parts have a remove button and are moved by dragging (or Left/Right on a focused part), and the other parts have + buttons
- The new-tab button in the editor tab row is labelled "New" (ja: 新規作成), and its tooltip says it creates a new document in a new tab
- The settings' new document name explains that the name is used for the tab and the file name of documents made with + New
- The Markdown preview button in the editor tab row shows only its icon and has no frame at rest, like + New in the same row; the label stays for screen readers
- The Gemini model table's search field sits in the Model name column header, and the Model name column is about twice as wide
- The Gemini model table's Tier column is renamed Cost and shows only High, Standard or Low (the tier name is already in the model name)
- The model in use shows one In use button (使用中) in the place of Use; pressing it takes the choice back, so the action column keeps the width of one button
- The model in use shows a check left of its name, where the eye reads first; the Use and In use button is narrower
- The row of the model in use is tinted with the accent color and has an accent bar at the left, instead of the inverted (dark) surface that read as a group heading
- GitHub light theme: the accent and button color is the darker green #1a7f37 (was #2ea44f), so a selected button shows white text at a contrast of 5.08 instead of black text on a bright green
- Favorites only in the model table is a star button with the count in the header of the action column, above the stars of the rows, instead of a chip above the table
- A model's own description from the Gemini API (English, as given) is the tooltip of its name in the model table
- The cost column of the model table moves to the right end, next to the star and Use, so the cost is in sight when a model is chosen; the notes column comes before it
- The expand button of the model table shows a diagonal double arrow (to the top right and the bottom left) instead of four corner brackets; the collapse mark points the arrows in
- The Show model ID button moves from above the model table to the right of the search field in the name header, labelled "ID" (its tooltip gives the full name); the search placeholder reads "モデル名検索" / "Search model name"
- The model ID is a smaller second line under the model name instead of a column of its own, so showing it adds no column; the list can no longer be sorted by ID (the name order is nearly the same)
- The expand button fills the top right corner of the model table (the full height of the header row, flush with its right edge) instead of a small chip inside the cell padding
- Group headings of the model table stick right under the header row at its measured height; the fixed 38px let a heading slide a few pixels under the taller header with the search field
- The sort chip and the count line of the model table share one line above the table; the Use button reads "使う" in Japanese
- Group headings in the model table start closer to the left edge (10px instead of 18px); the title and the note line up with the model names
- The family headings of the model table use a light tint instead of a dark grey, so they are not mistaken for the inverted row in use
- The model table text is larger in the same 46px rows: cells 16px, model ids and column labels 15px, buttons and the header search 14px, marks 13px, family titles 16px
- The Purpose, limits and Cost columns of the model table are exactly as wide as their longest text, so their words do not wrap and the spare room goes to the name and notes
- A model name in the model table breaks between words with even lines, and a bracketed part such as "(Apr-21-2026)" or "[Rerouted]" is never broken inside
- The column header of the model table has bold labels in the text color and a 2px dark rule under it, so it reads apart from the family headings

### Removed
- The Remove button beside the In use mark in the model table (pressing In use does the same)
- The Preview mark in the notes column of the Gemini model table ("preview" is already in the model id and name)

## [0.3.74] - 2026-11-18

### Added
- Choose the name of a new document in Settings: date, time, sequence number, fixed text, or a mix, with the order of the parts and an example
- A labelled New Tab button in the tab bar opens a new tab and creates a new file

### Changed
- The eye switch in Settings shows an eye icon and the state in words (shown or hidden)
- The settings gear icons use the inverse of the accent colour by default; Settings > Theme > Settings icon colour switches them back to the accent colour
- The tab bar buttons (close, duplicate, new tab) share one style with a border and a transparent background
- The first document of a new install is titled "How to use"
- The editor status bar shows the line count before the character count
- Each settings gear's tooltip names the settings it opens: Header, Editor, Right panel or System
- Hovering a settings gear outlines the part whose settings it opens, in the gear colour
- The right panel sections (Guidelines, Knowledge, Editor Options) open and close from a minus icon at the right end of their header; the chevron on the left is removed
- The header minimize button, the editor chat dock collapse button and the section toggles use a minus icon while open and an unfold icon while closed
- The Editor Options section header is no longer a button containing another button; its toggle is the only button and reports its open state
- The minus and unfold icons are drawn as inline SVG, so they do not depend on the icon font subset
- The system log panel fades out for a moment before it closes automatically, 5 seconds after start (not for a close by the user; reduced motion skips the fade)
- The System log section in Settings explains that it is the same log as the log panel at the bottom of the window, and that its lines are real recorded events
- The Settings left nav lights the setting row at the top of the page as well as its card, and an entry with its settings listed below has square bottom corners
- The entries under a Settings left nav card line up with the card's right edge (no inset on the right)
- The Settings left nav is one step darker than the page body, so the index and the content read as separate areas
- The card headings of the Settings page use the same tone as the left nav, as a band across the top of each card
- The logo, app name and version block at the top of the Settings page is removed, since the window already shows them
- The Menu bar card lists the logo and version first, then the menus
- The Settings icon colour setting has a gear icon before its title, and its description says why each area has a gear (it opens that area's settings)
- The Settings icon colour choice shows a gear in each option's colour, and the gears of the header, editor, sidebar and log panel as they are applied now
- The Appearance settings follow the header order: Appearance, Theme, zoom, then the settings icon colour
- The Popup colour setting says when its popups appear: text selection, the right-click menu and button tooltips
- The Settings guide button moves from the bottom of the left list to the top tab row, and a back-to-top button stays at the bottom right of the page
- The current line is marked in the line-number gutter by default, not by a background band
- The edges between the Settings tab bar, its list and its body use the selected-state colour
- The header zoom can be set by pressing and dragging left or right on it; a click still resets it to 100%
- The zoom popup stays open while the pointer moves down to its slider, and a drag keeps going when the pointer leaves the badge
- The Preview button uses the shared toolbar button look and active state, like the other editor toolbar buttons
- The Preview icon uses the shared icon size, and its icon and label are centred on one line

### Fixed
- The menu bar rows in Settings no longer show "undefined" as their description

## [0.3.73] - 2026-11-18

### Added
- Add an embedding model by its ID (owner/model-name) in the embedding model list; the model's facts come from Hugging Face. An added model is listed for comparison and cannot be used until its query and passage prefixes are verified
- Remove a model added by ID from the list

### Changed
- The zoom control in Settings is a slider from 50% to 300%, the same control as in the header
- The Parts of the window list is a closed section; each row's eye switch sits in a fixed-width column
- The developer reset is a closed section inside a red Danger Zone frame
- The embedding model catalogue is a table with five columns (model, dimensions, size, license, status); each model's languages, downloads, use and description open in a row below it

### Fixed
- The log panel closes 5 seconds after the window is first shown, instead of staying open; the start is counted when the first-run setup is done and the editor is on screen
- The tab bar close and duplicate buttons have a visible border and background at rest

### Removed
- The unused zoom option labels (100%, 110%, 125%, 140%, 150%) in the dictionaries


## [0.3.72] - 2026-11-17

### Changed
- The Open panel button on the settings page goes to the Editor Options panel without the close confirmation; the confirmation stays on × and Back

## [0.3.71] - 2026-11-17

### Changed
- The right panel calls its guideline section "Guidelines" everywhere: the heading in English, the section tooltip, the Editor Options button tooltip and the part name in the settings

## [0.3.70] - 2026-11-17

### Changed
- Claude and OpenAI can be chosen in first-run setup; every place lists the cloud providers as Google Gemini, OpenAI and Claude
- The LLM card of the AI Control Center shows the chosen cloud LLM provider by name, or "Not configured", instead of an upper-case value from the search generator setting
- Texts that named only Gemini (setup prompt, Sidebar tab description, LLM switch, embedding assistant, restart) name the three providers or "API keys"

### Removed
- Seven dictionary entries for provider options that are no longer shown

## [0.3.69] - 2026-11-17

### Changed
- An embedding model download is written to the system log as normal lines with a time stamp (start, then one line per file), so Copy and Save include it; the percentage stays on the status lamp and the settings bar
- The Japanese dictionary shows the download progress label in Japanese

### Removed
- The separate download progress row in the log panel, which had no time stamp, always named the same model and was left out of Copy and Save

## [0.3.68] - 2026-11-17

### Added
- The Editor options row on the settings page has an Open panel button: it closes the settings and shows the Editor Options panel on the right, and the row's description says where those options are

## [0.3.67] - 2026-11-17

### Changed
- The AI Control Center replaces its "Local-first" badge with a sentence below the heading: search with a local embedding model runs on this device, and text goes to the cloud when the LLM or a cloud embedding is used

## [0.3.66] - 2026-11-17

### Changed
- Settings help text is regenerated from the current settings page (labels, descriptions and order)

### Removed
- The "AI role / inference scope" select on the settings page, its stored key and its dictionary entries: the value was saved but never read, so every choice behaved the same

## [0.3.65] - 2026-11-13

### Added
- The settings page header shows the app version
- LLM chat panel with provider unification and shared API key input component
- Outbound requests are checked against one allowlist in the main process and blocked by default
- Cloud AI hosts are reachable only from the main process, and only while an AI request is being sent

### Changed
- User data is organized into config/, secrets/ and data/ subfolders under userData
- First-run setup STEP 3 asks the embedding model question as a Y/N choice
- Back to editor moved to the right end of the settings title row, where the other windows keep their close control
- Colour mode is named Appearance, and its system option reads Match system (Japanese: 外観, システムに合わせる)
- Gemini requests go through Electron's network stack, so the allowlist also applies to them
- The ONNX runtime loads the WebAssembly file bundled with the app instead of fetching it from a CDN
- All LLM chat UI labels and messages now support both Japanese and English

### Fixed
- Embedding model Y/N buttons in first-run setup are bound to their radio inputs
- Embedding model Y/N buttons are wide enough that their text does not wrap
- Workspace setup Cancel button now reads Open a file in open mode and Cancel in save mode, matching its actual action
- First-run setup Cancel button renamed to Quit because it exits the app
- Cloud AI requests stop after 10 minutes without a reply, so a stalled request no longer keeps its host open

### Removed
- api.github.com from the renderer content security policy (nothing calls it any more)
- Hide notice key of the menu bar setting in the settings registry (the menu bar row has no control to hide)

## [0.3.61] - 2026-11-09

### Added
- Menu bar card in the Header tab with a visibility switch for each menu
- Popup colour setting shown as sample cards in the real popup colours
- Current section highlight in the settings navigation

### Changed
- Display language and Display are one card in the Header tab
- Editor text card named Text; font size row explained in pixels
- Visibility switch shows Shown and Hidden states and names its part
- Back to editor is the only close control and asks before discarding changes


## [0.3.60] - 2026-11-09

### Added
- Shared model list arrangement used by the main process and the renderer

### Changed
- Gemini model list is fetched and shown through one picker


## [0.3.59] - 2026-11-09

### Changed
- Cyberpink and Monochrome themes, each with a light and a dark face
- Theme colour files generated from one skeleton, with derived editor colours


## [0.3.58] - 2026-11-08

### Added

- Session logs can be saved, with a three-mode setting.
- The trimmed Material Symbols icon font is bundled, so the icons work offline.
- The Markdown preview uses the editor's font and line height, and shows a single line break as a line break.
- The editor options have a restore-defaults row, and Monaco's first-run defaults are set (tab size 2, no quick suggestions, no format on paste or type).

### Changed

- The log list shows a capped number of rows and renders them in batches. The log panel shrinks, so long logs scroll inside it.
- Monaco option descriptions are read from the dictionary.
- Duplicate labels are merged and unused label fields are removed.
- The dictionary step of the first-run setup is renamed.

### Fixed

- Saving overwrites a file without asking only when the user chose that path in a dialog during this run. Any other path goes through the save dialog.
- The model name in an AI response is escaped before it is shown.
- The first-run setup restores the save folder and the choices when Cancel is pressed.

### Removed

- The unused `_archive/rust-napi` copy.
- The empty completion provider stub in the editor extensions.

## [0.3.57] - 2026-11-07

### Added

- The first-run setup has a Cancel button. It quits the app without storing the setup choices, so the setup opens again on the next start. Language and theme, which are stored when chosen, stay.

### Changed

- Selected items (first-run choices, theme and provider cards, settings areas, the embedding model card, dropdown items, settings and editor tabs) share one selected style from `css/selection.css`, the same in every theme and mode.
- First-run steps 1 and 2 keep a 12px minimum gap between their groups.

### Removed

- The unused `.ai-setup-card` rules.

## [0.3.56] - 2026-11-02

### Changed

- Tooltip bullet separators are written as Unicode escapes, so no Japanese literal stays in the source; the tests use English fixtures.
- The AI switch "OFF" label and the first-run disclosure icons take their sizes from the type scale (`--fs-9`, `--fs-18`, `--fs-20`) instead of literal pixel values.


## [0.3.55] - 2026-10-27

### Added

- Each knowledge slot has an Info button. It shows the dictionary header (domain, version, dimension, metric, items, fidelity, sanitized). An encrypted slot shows its header only while its password is loaded.
- A loaded dictionary shows its domain as the slot title.

### Changed

- With EMBED off, the results say they are text matches only.
- The guideline card's empty-state text is inside the card body, so it collapses with the card.

## [0.3.54] - 2026-10-27

### Added

- Closing the window with the × button asks first, the same confirmation as File > Exit.
- Empty search results say why: the dictionary-search model is off or not ready (with an Open Settings button), or nothing matched.
- The guideline and knowledge cards explain what they are for, as a short list, while nothing is loaded.

### Changed

- The toolbar font name fills the free width (70 to 115 px) instead of a fixed number.
- Icon-only buttons share one box (28 px) and one icon size (24 px). Icons beside text share one size (18 px).
- The "Save As" button label is in English (SAVE AS). The "pending save" text beside it is removed; the LED and the tooltip show the state.
- The search wait shows a spinner instead of the word "Computing".
- The welcome text of a new document is revised.

### Removed

- Outlines around the sidebar collapse button and the duplicate and new tab buttons.

## [0.3.53] - 2026-10-26

### Added

- The minimum score and the auto-save delay fields have − and + buttons, in Settings and in the first-run setup. The field keeps its value and its limits; the buttons stop at the limits.
- Fifteen tooltips that list several items are shown one item per line. The wording is unchanged.

### Changed

- Reloading the editor, restarting the app, clearing the cache, installing an update and the auto-save location question all use the same confirmation dialog as the other actions.
- The cache-clear confirmation uses the locale files; before, its text was in English in the code.

## [0.3.52] - 2026-10-26

### Added

- The Save dialog opens in the folder of the last save; before the first save it opens in the save folder from Settings. The last folder is kept in userData (last-save-dir.json) and survives a restart.
- While no save location is set, the Save button shows a short word beside the LED, not only the LED colour (autosave_pending_label).

### Changed

- 17 English tooltips are reworded: three or more parallel items are split into lines, the rest stay on one line. The Japanese tooltips follow, mostly as noun phrases (operation sentences keep the dictionary form).
- The Japanese labels of the two add buttons in the sidebar (Guidelines and Knowledge) are "追加" instead of the English "Add files". The unload confirmation text refers to the same label.

## [0.3.51] - 2026-10-26

### Added

- The tab close question has a "Don't show this again" checkbox. Ticking it and confirming skips the question for clean tabs only; unsaved tabs are still asked. Turning the global "Confirm before closing" switch back on brings the question back.
- The save menu has a Save item, which does what the Save button does.
- The Knowledge section shows a second line under each slot: the file name and the item count. When no slot is loaded, it shows a short hint on what Knowledge is for.

### Changed

- The LLM and Embedding switches show the state on the knob (OFF or ON), with the other word beside the track. The knob is a square with rounded corners.
- The header appearance control is a three-position switch: Light, Auto (the middle, with the auto icon), and Dark. The settings page and the first-run setup keep their three-option selects.
- The save menu is moved to the document body when the app starts, so the toolbar cannot clip or offset it.

### Removed

- The mouse icon in the header zoom display. The mouse wheel still zooms.

## [0.3.50] - 2026-10-26

### Changed

- The LLM and Embedding header switches are role="switch" buttons: aria-checked sits on the whole button, not on the inner track, and the redundant state on the track is removed. The look is unchanged.
- The header button (.editor-header-btn) is defined once in editor.css. The duplicate rule in buttons.css is removed, and the one hover rule is merged; the rendered values do not change.

## [0.3.49] - 2026-10-26

### Removed

- Unused .tab-btn and .setting-tab-btn selectors from the cursor rule in utilities.css. The rule itself stays for the other selectors.

## [0.3.48] - 2026-10-26

### Changed

- The settings row rule is defined once. The two definitions of .setting-item in modals.css are merged; the rendered values do not change.

## [0.3.47] - 2026-10-26

### Changed

- Menu item hover and focus styles are defined once in dropdown-menu.css, shared by the menus and the save menu.
- Search results, the menu renderer and the about dialog were tidied in the same pass.

## [0.3.46] - 2026-10-26

### Fixed

- The header minimize button is registered as a window part, so the settings coverage check passes.
- The toolbar keeps the font size readable (16px) before the labels give way. The editor options name shortens earlier.

### Removed

- Unused AI label strings (LLM and EMBED ON/OFF) from the locale files.

## [0.3.45] - 2026-10-26

### Changed

- LLM and Embedding header buttons show an ON/OFF switch with the state in words. The button stays an active control in both states.

## [0.3.44] - 2026-10-25

### Changed
- Sidebar module cards: the title size rules live in the card stylesheet; the Editor Options header uses the shared classes
- Bottom bar close controls and LOGS action buttons: the resting tint comes from the shared log tokens
- LOGS chip labels use the title colour in the closed and open states (contrast 4.5:1 or more on each face)

### Fixed
- A downloaded embedding model loads at startup, so the Embedding shows as configured after a restart

## [0.3.43] - 2026-10-25

### Changed
- Pipeline status LEDs have one base and one rule per state; the error LED is lit and static (no blinking)

## [0.3.42] - 2026-10-25

### Changed
- Toggle switches in the first-run setup are built from one shared markup function

## [0.3.41] - 2026-10-25

### Added
- The guide beside the settings is also shown in English (it follows the UI language)
- Log clear asks for confirmation when the log has entries; the log action buttons and close controls show a tint at rest
- The LOGS panel opens with a short slide and fade (off for reduced motion)
- Renaming a tab with an extension that changes the format asks first and then switches the format
- Zoom slider in the zoom hint
- Downloaded embedding model: EMBED turns on by itself after the first-run download; the settings page no longer offers to download it again

### Changed
- Header: colour mode, theme and zoom form one frame; the settings button sits at the right end; the language switch is in the settings page only
- Sidebar module cards share one definition; Knowledge opens after files are added; card padding is 4px
- Toolbar selects use the free space before they shorten the text; the sidebar header top padding aligns with the editor toolbar
- The menu bar and Save menu items come from one definition; the settings card headings and row text come from shared markup
- A new tab is empty; only the first document of a session shows the welcome text

### Fixed
- Toolbar overflow at narrow widths (the right group no longer pushes past the edge)
- Header and log controls no longer carry outlines

## [0.3.40] - 2026-10-25

### Changed
- Button padding uses the exact golden-ratio values (sqrt 5 forms); the unused --phi token is removed
- The toolbar shrinks by width: selects cut their text, the LLM label and the BG/FG word hide at narrow widths

## [0.3.39] - 2026-10-25

### Changed
- Help for the log time and Editor Options settings is regenerated

## [0.3.38] - 2026-10-25

### Changed
- Editor Options opens from the toolbar, stays open in that mode, and its label shrinks with the toolbar width

## [0.3.37] - 2026-10-25

### Changed
- Bottom bar LOGS and PIPELINE are tinted buttons without an outline; the log actions are tinted too

## [0.3.36] - 2026-10-25

### Added
- Log time format (24 hours, 12 hours, follow OS, ISO 8601) and time zone (local, UTC) settings; stored times are ISO 8601 (UTC)
- Column header in the log panel (Time, Level, Source, Message), with the log actions at its right end

### Changed
- Log buttons are ghost buttons with accent icons; labels hide when the header is narrow
- Log badges have no border and do not set the row height; the row gap is 2px
- Bottom bar LOGS and PIPELINE are tinted buttons without an outline; the closed LOGS state is a tint too
- Editor Options opens the right panel's card; the card is hidden by default and stays open while the mode is on
- The toolbar button shows a pressed state (accent frame, accent icon)
- The Editor Options label shrinks in steps with the toolbar width: full name, short name, last word, icon only
- The right panel's inner inset is one token (--sidebar-inset); the options card lines up with the other cards
- Corner radius and spacing steps are defined once in design-tokens.css

## [0.3.35] - 2026-10-24

### Changed
- Button size follows the font size: height and padding from one rule, compact buttons for the menu bar, log panel and sidebar card
- Buttons under 24px get a transparent hit area

### Added
- Editor Options button sits in the editor style group, with its label

### Fixed
- Long titles in the confirm dialog wrap instead of overflowing

## [0.3.34] - 2026-10-24

### Changed
- Editor bars, lamps and borders follow the style rules: one font for labels, no forced uppercase, the lamp color and border rules
- The editor status bar and the style group keep the agreed order and widths
- Editor Options card styles follow the same rules
- Japanese and English text for the window and settings changes

## [0.3.33] - 2026-10-24

### Changed
- Save is a split button: the left part saves at once, and the arrow opens AutoSave, Save As and Save All
- Save As and Save All run the same commands as the File menu
- The workspace root is read in one place, so Save, Open, AutoSave and the settings page agree
- Closing the settings, the tabs and the app asks first; Exit and Close Window ask the same way
- The window RAM figure sits on the left of the bottom bar, next to LOGS

## [0.3.32] - 2026-10-24

### Changed
- The settings page is grouped by window area (Header, Editor, Sidebar, System), with a map of the window at the top
- The guide beside the settings lists the parts of the window and their settings in the order they sit in the window
- Choice buttons mark the default option with (Default)
- Panel sizes and the Editor Options mode are remembered between starts

## [0.3.31] - 2026-10-24

### Changed
- The LLM and Embedding switches are independent: turning one on does not turn the other on
- Status lamps: an off switch shows a grey lamp while its label and button stay usable
- Dictionary search keeps working with both switches off; the LLM and Gemini help only when they are on
- The cloud LLM provider is stored apart from the search generator, and Gemini is no longer shown when it is not selected

## [0.3.30] - 2026-10-22

### Added
- Editor Options card in the right sidebar: every Monaco editor option (306 values; object options such as the minimap are expanded into their members) as a switch, choice list, number or text field. A change shows in the main editor at once and is kept for the next start. The card has a search box, groups, a reset button per option and one for all of them
- Options the settings page already owns (font, size, line height, word wrap, line numbers, line highlight, whitespace, sticky scroll), and options the app depends on, are shown read-only. Six scrollbar options that Monaco reads only when the editor is created are stored and apply at the next start
- Japanese and English texts for every option, a generated option catalog (`scripts/extract-monaco-options.mjs`, from the installed Monaco typings) and a test that fails when the catalog is older than the installed Monaco
- The card can be shown or hidden like every other part of the window (Settings > System)

## [0.3.29] - 2026-10-22

### Added
- The settings page is split in two: the settings on the left, and a guide for the open tab on the right (1000 px and wider, Japanese UI). The guide follows the setting that has focus, and a click on a guide row brings that setting into view
- Every part of the window can be shown or hidden from Settings > System: the editor toolbar parts, the chat dock and its buttons, the document tabs, the status bars, the sidebar cards and rail, the log buttons and more. Hiding a part other features lean on says what stops being available and how to get it back
- Settings that choose between a few options show the current choice as segmented buttons, and on/off settings as switches
- The header zoom badge shows a mouse-wheel icon

### Changed
- The settings tabs follow the four areas of the window: Header, Editor, Sidebar, System. The LLM provider and keys moved to the Editor tab; the embedding settings stay in the Sidebar tab
- Settings rows show the eye button and the heading on one line, with the description below as bullets
- Tooltips show the opposite of the mode: dark in light mode, light in dark mode
- The header zoom badge has a fixed width, and when the window narrows the menu bar gives way instead of the controls on the right
- Several settings labels and tooltips that were still English in the Japanese UI are translated

### Fixed
- Text on selected buttons and accent-coloured text on the settings page now reach a 4.5:1 contrast in light and dark modes
- Hiding the sidebar also hides its resize handle
- The tooltip of the editor AI button described the embedding model; it now describes the LLM button

### Removed
- Styles of the old master-AI pill and six unused strings

## [0.3.28] - 2026-10-22

### Added
- The SAVE button opens a menu when pressed, with AutoSave, Overwrite (Save), Save As and Save All
- AutoSave in the menu shows its state as an ON / OFF switch and stays open when pressed, so it can be switched in one go
- Save All is disabled with fewer than two tabs open, and its hover text says that two or more tabs are needed

### Changed
- The SAVE button no longer saves by itself and no longer has a split arrow; Ctrl+S and File > Save save the document, and the SAVE button opens the menu
- Save All and Save As keep their behaviour and move into the menu

## [0.3.27] - 2026-10-22

### Added
- The PIPELINE button carries a lamp for the worst subsystem state (error, warning, loading, standby, ready), so a problem is visible while the strip is closed
- A right-click menu on editor tabs with "Duplicate tab"
- The About dialog names the parts in use: the app, engine, Monaco and Electron versions, the chosen theme with its license and source, and every downloaded embedding model with a link to its Hugging Face page. Project links live in one file (`src/shared/projectLinks.ts`)
- Themes Solarized and Tomorrow, each with a light and a dark face. Theme credits (origin, license, source) are kept in one list (`src/shared/themeAttribution.json`) that About and the third-party notices both read
- First-run AI step shows how the editor, the dictionary and the embedding model work together, and says when the model is already installed

### Changed
- Header: About is a plain button beside Help (it was inside the Help menu), and the appearance-mode toggle sits before the theme selector
- First-run AI step is redesigned around the purpose of the embedding model; the cloud AI heading is gone
- One UI font stack (`--font-ui`) is set once on `body` and everything inherits it; form controls follow it, section headings no longer use Inter, and the status bar and welcome text use the same face as the rest
- Warning and error text colors are darker on light backgrounds
- The tab duplicate button uses the shared icon set
- Ctrl+S in the editor runs File > Save, the same command as the menu, instead of clicking the SAVE button (which follows the AutoSave split); the stray Ctrl+S binding on the Save as Text action is gone
- Internal cleanup: removed the duplicate `sidebarResizer.js` and functions with no callers, and stopped loading the unused Inter web font

### Fixed
- Ctrl+S in the editor runs the same command as File > Save, instead of clicking the SAVE button (which follows the AutoSave split); the duplicate Ctrl+S binding on "Save as Text File" is removed

## [0.3.26] - 2026-10-22

### Added
- Appearance modes System, Light and Dark in the header, in Settings and in first-run setup; every theme has a light and a dark face; the Tukune theme
- Confirmation before closing tabs, toasts, modals and slots (a setting); a tab with unsaved changes always offers a choice dialog
- Log panel: the backlog and live lines merge by id, a Save Logs button, and a mirrored log view in Settings > System
- About shows the bundled license and third-party notices; embedding model licenses are verified before a download
- A version badge on the startup loader and a Windows app icon
- Settings for window features, including collapsing the logs

### Changed
- The Settings modal is restructured; tooltips across the UI are translatable
- The Windows package is smaller: other-OS onnxruntime binaries and superseded engine builds are left out, and the packaging guard checks a built `app.asar` for them
- 32 strings that were still English in the Japanese dictionary are translated

## [0.3.25] - 2026-10-21

### Added
- First-run setup in three steps (language and theme, save location, AI), with the tool name and version in the window's top-left corner, one typeface (Source Serif 4) throughout, and an (i) tip beside each heading that explains it on hover or focus
- Shared parts: step tabs with an arrow connector and a progress line (`stepTabs.js`), a toggle switch with OFF on the left and ON on the right (`toggleSwitch.js`), and an info tip (`infoTip.js`)
- Language switch (English left, Japanese right) and theme cards that draw a small editor sample from each theme file
- File format choice, Markdown (.md) or Text (.txt), in first-run setup and in Settings. The Markdown card shows its title as "## heading" and a Preview button shows the rendered view (the same renderer as the editor preview). The status bar shows the format of the current document and a click switches it; the Preview button is hidden for Text documents
- Save folder can be changed, renamed in place or reset; settings follow the folder. A folder name with a problem is explained beside the field and blocks "Next"
- First-run AI step names the vector inference model, its purpose, source and install location, and warns that search cannot run without it
- Gemini, OpenAI and Claude API keys are encrypted with the OS key store in the main process
- AutoSave has two triggers, a pause in typing (0.5 to 10 seconds, 1.5 by default) and each new line, with one master switch; the two triggers are folded under "Adjust each" and set in first-run setup
- A "Custom" theme card in first-run setup: it overrides the editor background and text color, and choosing a theme returns them to the theme's own
- Embedding model picker in Settings: 50 models with language fit, license, dimension, language-count and task filters, five sort orders and search. The model data lives in one registry (`src/shared/embeddingRegistry.json`) and the rules in `src/shared/embeddingCatalog.ts`. Only models with verified query/passage prefixes can be downloaded or used; the others are listed for comparison. A chosen model whose files are not on the device is shown as "Selected, not installed" with a Download button

### Changed
- The default Gemini model is `gemini-3.1-flash-lite`, the chat model badge follows the chosen model, and the retired Claude models are replaced; only text blocks of a Claude reply are read
- The header app title uses a serif face
- The built-in save folder is now `Documents/VectOrEdit` (was `VectOrFoldEr`); the old folder is not looked at or moved
- "Change location" now picks the place for the save folder and keeps its name; the name is changed in its own field
- The embedding model starts switched on in first-run setup and is installed in the background after the last button is pressed. The setup installs the default model only (e5-small); Settings still lists the others. With the model off the last button reads "Start without the model"
- New documents, their file names, the save dialog and AutoSave file names follow the chosen format
- The step bar's Back and Next buttons name the step they lead to (a small caption over the step name)
- The setup dialog keeps one height on every step and in every language and sits clear of the title bar
- The Markdown format sample shows a heading 1 and a heading 2 above the list, so the preview shows what headings look like
- The welcome text now explains how to try the editor, what the first-run setup set, what the areas of the window do, the difference between the LLM and the embedding model, and what to do when something fails
- Renderer runs sandboxed; IPC accepts calls only from the app's own page; permissions other than clipboard are denied
- CSP no longer allows `unsafe-eval` or inline scripts
- Renderer console output appears in the log panel with its own source and level
- The "setup completed" flag is kept per installation and is no longer restored from `.settings.json`

### Fixed
- The AUTO button works again; AutoSave is switched from the save menu
- Plain-text API keys from older versions are moved into the encrypted store and removed from `.settings.json`
- Swapping the welcome text for another language no longer marks the tab dirty
- The worker build resolves `.js` imports of `.ts` files, so `worker.js` can import `embeddingModels.js` and the app builds again
- A language change swaps the welcome text only while it is an unedited copy, so text the user typed (or saved and reopened) is never replaced
- The welcome text describes the save button, the AutoSave menu, the menu bar and the pipeline lights as they work
- The page background and the log panel follow the light theme
- Settings, AI MODEL: the Embedding, LLM and Capability scope tabs are back, so the LLM keys and the capability table can be reached and left again
- Settings: the Claude model choice, the real-time validation switch, the minimum score and the result limit are saved and applied
- Model size is no longer written into labels (it said 45 MB; the file is about 118 MB)

### Removed
- The AI Direct command bar of the log panel
- The "Skip setup" button of first-run setup (every step already has defaults, so Next all the way is a valid setup)
- Gemini-specific key IPC channels (replaced by the provider-generic `saveApiKey`, `hasApiKey` and `clearApiKey`)

## [0.3.24] - 2026-10-19

### Added
- Rendered Markdown preview with a toggle in the status bar (`marked` + `DOMPurify`)
- Type scale tokens `--fs-9` to `--fs-28`; control height tokens; cursor roles; themed drop-down for native selects
- Save button split into a save part and a menu toggle; autosave indicator with reserved width
- Startup loader with a light-band animation and a hard timeout

### Changed
- Literal font sizes in CSS, HTML and renderer code now come from the type scale
- Guidelines and Knowledge sections each have one "Add files" button instead of two paired buttons
- Tabs are written through `tabCommit` and marked clean only after the write is confirmed

### Removed
- Diff view (`editorDiffMode.js`)
- Markdown copy and paste buttons, the LLM on/off button in the dock, and the embedder path input

### Fixed
- Main-process logger no longer keeps retrying sends after the renderer is gone
- The context menu opened by the first right click no longer disappears after about 350 ms
- Monaco text inherits the selected font family

## [0.3.23] - 2026-10-01

### Fixed
- KB slots accepted only a top-level JSON array; Generate's compiled payload (`{domain, entities}`, also inside `.venc`) and schema v2 (`{concepts}`) loaded as 0 items without error → `normalizeKbPayload()`
- Profile files were never passed to the Rust linter (`engine.loadProfile` unused) → `pushProfileToEngine()`
- Vector search with a mismatched embedder (LLM / cloud vs e5-small KB) returned meaningless scores → engine `DimensionMismatch` mapped to `{ code: DIMENSION_MISMATCH, fallback: 'P.scan' }`; renderer falls back to dictionary results

### Removed
- `resolveReferencePathForKb()` (contradicted ADR-0005: Reference = `labels[].provenance`, not a separate file)

## [0.3.22] - 2026-09-20

### Added
- Placeholder for new features.

## [0.3.21] - 2026-09-14

### Added
- **Deep Module About Modal (boutModalController.ts & ppHeader.html)**:
  - Implemented AboutModalController with a minimal public API (showAboutModal, hideAboutModal) and deep internal implementation (DOM caching, responsive layout, safe external link opening).
  - Made application logo and version pill in the top header clickable to display the About modal.
- **Multilingual Initial Document Setup (n.json, ja.json, 	abState.js)**:
  - Added localized initial document guidance text dynamically populated into new tabs on launch and responsive to language toggle.

### Changed
- **Branding & Packaging Alignment**:
  - Updated package.json build ppId to com.vectoredit.app and author to ect-organization.
  - Updated application user model ID in src/main/index.ts to com.vectoredit.app.
  - Updated documentation repository links in menuBarController.ts to https://github.com/vect-organization/vect-or-edit.
- **AutoSave & Save UX (Plan A - utoSaveManager.js)**:
  - Differentiated unsaved new files (Doc-1.md) with amber LED indicator and SAVE prompt guiding users to Ctrl+S / Save As.
  - Retained emerald LED and AUTO background saving for existing files with valid filesystem paths.
- **UI & Settings Feedback (header-extras.css)**:
  - Harmonized settings gear icons with muted slate appearance and interactive amber hover with smooth rotation.

## [0.3.20] - 2026-09-12

### Added

- **Dual-Model AI Setup Modal Architecture (`aiSetupModal.html` / `aiSetupController.js`)**:
  - Re-architected startup AI configuration dialog into two independent, unbundled sections:
    1. **Embedding Model Setup**: Local HNSW vector models (`multilingual-e5-small`, `bge-small-en`, `nomic-embed-text`), Cloud API, or exact-match only (no embedding).
    2. **LLM Model Setup**: Cloud LLM provider configuration (Gemini Flash, OpenAI GPT-4o mini, Anthropic Claude v3) with masked API key input and visibility toggle.
  - Scaled up dialog dimensions (`860px` width, `90vh` max-height, `42px` input heights) and enhanced typography/layout to adapt cleanly to standard desktop windows.
  - Aligned action buttons with intuitive flow: "Configure Later" (`btn_ai_setup_later`) and "Download" / "Save & Start" (`btn_download_start` / `btn_save_start`).

### Changed

- **Monaco Placeholder Guide Card (`editorPlaceholder.js`)**:
  - Transformed the plain inline placeholder text into a distinct, elevated floating guide card with subtle backdrop styling and left margin offset (`left: 62px`), eliminating confusion with line 1 editor text.
  - Pre-bound initial locale dictionary to `i18n` on module evaluation to eliminate unlocalized raw translation key flashes (`placeholder_hint`).
- **Tooltip Positioning Ergonomics (`header.css`)**:
  - Increased `[data-instant-tooltip]` hover offset to `calc(100% + 14px)` to avoid cursor pointer obstruction.

### Fixed

- **Strict English-based Coding & Fallback Invariant**:
  - Replaced all hardcoded Japanese string fallbacks across controller scripts and modal HTML templates with standard English literals, delegating all localization strictly to `ja.json` / `en.json` dictionaries.

## [0.3.19] - 2026-09-11

### Added

- **Portable & NSIS Package Engine Bundling (`5. RUST`)**:
  - Added `extraResources` in `package.json` to bundle `vect-or-engine` native `.node` binaries directly under `resources/vect-or-engine/`.
  - Added prioritized resolution paths (`process.resourcesPath + '/vect-or-engine/...'`) in `rustEngine.ts`, ensuring 100% reliable Rust N-API binding in both portable (`.exe`) and NSIS installer environments.
- **Deep Status & Diagnostic Architecture (`statusManager.ts`)**:
  - Redesigned subsystem status semantics into 4 strict states: `ready` (Emerald `#1b8`), `loading` (Amber `#fbbf24`), `standby` (Slate `#64748b`), and `error` (Red `#ef4444`).
  - Prevented error masking where failed or unconnected states were ambiguously displayed as pending yellow.
  - Required subsystems (`CONFIG`, `THEME`, `LOCALE`, `EDITOR`, `RUST`) immediately trigger Alert Red on failure or IPC disconnect.
- **Fast-Path Locale Bootstrap (`3. LOCALE`)**:
  - Moved `loadLocales()` to the very beginning of the `DOMContentLoaded` lifecycle, ensuring immediate locale dictionary application (`ja.json`) and instant green Ready status.
  - Added protection guards in `initAllLedTooltips()` to prevent overwriting active Ready states during initialization.

## [0.3.18] - 2026-09-11

### Added

- **Packaged Rust N-API Engine Binding Resolution**:
  - Expanded candidate engine path resolution in `rustEngine.ts` to include `vect-or-engine-v0.3.0.win32-x64-msvc.node` unpacked ASAR resources.
  - Enabled 100% offline Rust HNSW indexing and validation in both portable and NSIS installer packages.
- **Pipeline LED Meter Stability & Color Semantics**:
  - Re-mapped status colors: Amber (`#fbbf24`) for pending/loading standby and Red (`#ef4444`) exclusively for errors.
  - Resolved `3. LOCALE` status persistence during runtime language toggles by retaining exact subsystem states in `statusManager.ts`.
- **Streamlined Monaco Editor Placeholder UI**:
  - Redesigned new document guidance list to align directly with line numbers at the top of the canvas, removing oversized dashed borders.
  - Cleaned up bilingual hint strings in `ja.json` and `en.json` for concise localized guidance.

## [0.3.17] - 2026-09-11

### Added

- **AI Toolbar Toggle Logic & Multi-Provider Settings**:
  - Connected Sidebar Embedding Toggle with central AI Master Switch and ONNX/Transformers.js models.
  - Implemented secure API Key visibility toggles with password masking for Gemini, OpenAI, and Anthropic Claude keys.
  - Added dedicated Clear API Keys action with customizable confirmation modal dialogues.
- **Unified Custom Confirmation Modals**:
  - Added `confirmModal.ts` to replace browser default `confirm()` prompts with theme-integrated, non-blocking modal dialogs.
  - Provided full keyboard navigation (Enter to confirm, Escape to cancel) and focus-trap accessibility.
- **Localization & Style Refinements**:
  - Added complete bilingual (en / ja) i18n keys for confirmation dialogs, modal tooltips, and API key management.
  - Refined modal animation curves, backdrop blur, toast alerts, and ticker styles.

## [0.3.16] - 2026-09-11

### Added

- **Sidebar Embedding Toggle & Settings Gear (Unified UI/UX)**:
  - Aligned the top action group to the right in the Suggestion Sidebar: `[ ● 🧠 EMBED OFF ] | [ ⚙️ ]`.
  - Matched Editor AI button UI/UX with identical `.ai-chip-pill` style, LED state dot (emerald green/red), and auto-master activation logic.
  - Added dedicated Settings Gear icon on sidebar for direct navigation to Knowledge & Vector settings.
  - Added comprehensive hover tooltips to all sidebar modules, slot loaders, preset buttons, and search filters.
- **Improved Knowledge Base Count Display**:
  - Sanitized i18n label fallback for items count in slot display.

## [0.3.15] - 2026-09-11

### Added

- **Streamlined Editor Toolbar & Integrated Typography**:
  - Slimmed save action into `[💾 AUTO ● ▾]` with decoupled instant-save button and LED-dot click toggle for AutoSave.
  - Unified editor styling into `[BG/FG | FONT | SIZE]` grouping, replacing legacy TONE terminology with intuitive Background/Foreground color themes.
  - Added dedicated duplicate document tab button (`+`) and inline new tab action.
- **Enhanced Multi-Document Tab Renaming & Persistence**:
  - Improved tab double-click rename input with high-contrast, glowing overlay ensuring no text truncation.
  - Automatically persists renamed document titles to local autosave cache.

## [0.3.14] - 2026-09-11

### Added

- **Interactive Header Zoom Badge & Wheel Scaling**:
  - Replaced legacy separate zoom buttons with an integrated `🔍 100%` badge in the header toolbar.
  - Added vertical mouse wheel scroll listener for smooth scaling between 50% and 200%.
  - Added single-click trigger to immediately reset UI scale to 100%.
  - Added global <kbd>Ctrl</kbd> + Mouse Wheel scaling support.
- **Header Navigation & Control Hover Tooltips**:
  - Added informative hover tooltips across the App Header (Logo, Menus, Theme Selector, Language Toggle, Settings, and Zoom Badge).

## [0.3.13] - 2026-09-11

### Added

- **Master Settings & UI Visibility Architecture**:
  - Implemented `data-ui="{area}:{element}"` binding schema across all 4 quadrants (`hdr:`, `edt:`, `sbr:`, `sys:`).
  - Added dynamic 👁️ / 🚫 element show/hide toggles with instant CSS-level reflection (`[hidden]`).
  - Added dual-sync persistence with `localStorage` and `.settings.json`.
  - Added dual safety rescue mechanism (<kbd>Ctrl</kbd>+<kbd>,</kbd> and status bar reset layout command).
  - Added quick settings gear buttons across all UI quadrants.

## [0.3.12] - 2026-09-10

feat: Add header extras styles and refactor menu bar controller

- Introduced a new CSS file for header extras, consolidating styles for header toolbar components, action buttons, theme selector, language toggle, and zoom controls.
- Enhanced header.css with additional styles for branding, window controls, and improved version text display.
- Updated style.css to import the new header-extras.css.
- Refactored menuBarController.ts to register application commands with a centralized CommandManager, simplifying the handling of menu actions and improving code maintainability.
- Removed old event listeners and replaced them with command registration for better scalability and organization.
-

---

## [0.3.11] - 2026-09-10

### Added

- (TODO: describe changes for v0.3.11)

---

## [0.3.10] - 2026-09-09

### Added

- (TODO: describe changes for v0.3.10)

---

## [0.3.9] - 2026-09-09

### Added

- (TODO: describe changes for v0.3.9)

---

## [0.3.8] - 2026-09-10

### Security

- Hardened IPC channel validation (placeholder).
- Updated Electron to 28.0.0 with security patches (placeholder).

---

## [0.3.7] - 2026-09-08

### Added

- Added multilingual i18n support for toolbar tooltips (placeholder).
- New shortcut for duplicating tabs (placeholder).

---
## [0.3.6] - 2026-09-08

### Fixed

- Resolved occasional UI flicker on tab duplication (placeholder).
- Patched memory leak in renderer process (placeholder).

### Added

- (TODO: describe changes for v0.3.9)

---

## [0.3.10] - 2026-09-09

### Added

- (TODO: describe changes for v0.3.10)

---

## [0.3.7] - 2026-09-08

### Added

- Added multilingual i18n support for toolbar tooltips (placeholder).
- New shortcut for duplicating tabs (placeholder).

---

## [0.3.6] - 2026-09-08

### Fixed

- Resolved occasional UI flicker on tab duplication (placeholder).
- Patched memory leak in renderer process (placeholder).

---

## [0.3.5] - 2026-09-08

### Changed

- Refactored settings modal interaction flow (placeholder).
- Improved performance of background indexing (placeholder).

---

## [0.3.4] - 2026-09-08

### Added

- Implemented new vector search UI enhancements (placeholder).
- Integrated updated Gemini generation provider (placeholder).

---

## [0.3.3] - 2026-09-07

### Security & Electron Hardening

- **Context Bridge IPC Encapsulation**: Removed raw `ipcRenderer.invoke` exposure (`electronAPI`) in preload script to prevent arbitrary IPC invocation from renderer. Introduced strongly-typed, channel-safe `engineAPI.querySemantics` bridge matching official Electron security guidelines.
- **IPC Handler Validation**: Added input argument type checks (`isRecord`) and structured error boundaries in main process `engine:query-semantics` handler.
- **macOS Window Recreation**: Implemented `app.on('activate')` window lifecycle event handler to restore BrowserWindow when clicking dock icon with zero open windows.

### Architecture & Domain Boundary Separation

- **100% Generic Desktop Editor**: Decoupled domain-specific medical ontologies and psychiatric EHR drafting presets from core editor. Transferred clinical seam adapters (`clinicalDocumentSeam`, `clinicalDocumentAdapter`, test suites) to external domain repository (`sangen/dev/vect-or-edit/`).
- **Generic Icon System**: Reverted hardcoded medical/clinical SVG glyphs in `icons.ts` back to clean, domain-neutral editor iconography.
- **Search Pipeline Neutrality**: Cleaned up hardcoded medical keyword heuristics in `searchUi.js` and `dictionary.js` to support arbitrary multi-domain vector knowledge bases.

### UI & Styling Fixes

- **Modal & Toast Layout Fix**: Removed unconstrained `100%` width/height expansion rules in `buttons.css` and `utilities.css` that caused UI inflation in dynamic modal dialogs and notification toasts.

---

## [0.3.2] - 2026-09-03

### Added & Changed

- **Deep Module Architecture**: Refactored `searchLocalAi.js` with idempotent worker management and `requestId`-based message routing to eliminate request collision, listener accumulation, and infinite event loops.
- **Project Structure Optimization**: Consolidated test suites under `tests/`, removed legacy duplicate `.js` files, and streamlined TypeScript renderer imports.
- **SDK & Dependency Updates**: Upgraded `@google/genai` to `2.21.0` with full type verification.

---

## [0.3.1] - 2026-08-30

### Added & Changed

- **Unified AI Toggles**: Seamless styling and state synchronization for `SUGGEST AI` toggles between the Editor Header and Sidebar.
- **Smart Suggestion Layout**: Auto-collapsing "Guideline" and "Knowledge" modules during Vector Search to maximize suggestion visibility.
- **Refined Settings & UI**: Removed legacy positioning settings, unified English fallbacks (e.g., `OFFLINE`, `CLOUD`), and added missing translation keys.
