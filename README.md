# VectOrEdit (`vect-or-edit`)
**Next-Generation Vector-based Semantic Knowledge Editor & Real-Time Linter**

**Download:** the Windows installer is attached to the [latest release](https://github.com/1abcdefggs/vect-or-edit/releases/latest).

[![Release](https://img.shields.io/github/v/release/1abcdefggs/vect-or-edit?label=Release&color=2563eb&style=flat&logo=github)](https://github.com/1abcdefggs/vect-or-edit/releases/latest)
[![Author](https://img.shields.io/badge/Author-1abcdefggs-1e293b?style=flat&logo=github)](https://github.com/1abcdefggs)
[![License: MIT](https://img.shields.io/badge/License-MIT-334155?style=flat)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows_10%2F11-0284c7?style=flat&logo=windows)](https://github.com/1abcdefggs/vect-or-edit)
[![Local embeddings](https://img.shields.io/badge/Embeddings-Local_CPU-059669?style=flat)](https://github.com/1abcdefggs/vect-or-edit)
[![Electron](https://img.shields.io/badge/Electron-45.x-334155?style=flat&logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Monaco Editor](https://img.shields.io/badge/Monaco_Editor-0.56-334155?style=flat&logo=visualstudiocode&logoColor=white)](https://microsoft.github.io/monaco-editor/)
[![Vite](https://img.shields.io/badge/Vite-6.x-334155?style=flat&logo=vite&logoColor=white)](https://vitejs.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.4-334155?style=flat&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Rust N-API](https://img.shields.io/badge/Rust-N--API_Engine-334155?style=flat&logo=rust&logoColor=white)](https://napi.rs/)
[![ONNX Runtime Web](https://img.shields.io/badge/ONNX-WASM-334155?style=flat&logo=onnx&logoColor=white)](https://onnxruntime.ai/)
[![Transformers.js](https://img.shields.io/badge/Transformers.js-Embeddings-334155?style=flat)](https://huggingface.co/docs/transformers.js)
[![Google GenAI SDK](https://img.shields.io/badge/Google_GenAI_SDK-2.21-334155?style=flat&logo=google&logoColor=white)](https://github.com/googleapis/genai-js)
[![Vitest](https://img.shields.io/badge/Tested_with-Vitest-334155?style=flat&logo=vitest&logoColor=white)](https://vitest.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.12.0-334155?style=flat&logo=node.js&logoColor=white)](https://nodejs.org/)
[![PRs Welcome](https://img.shields.io/badge/PRs-Welcome-1e293b?style=flat)](https://github.com/1abcdefggs/vect-or-edit/pulls)
<p align="center">
  <img src="docs/assets/repository-ui-v0396.gif" alt="VectOrEdit v0.3.96 demo: themes, sidebar, log panel and settings" width="720" />
</p>

<p align="center">
  Past versions: <a href="docs/assets/repository-ui-v0356.gif">v0.3.56</a> · <a href="docs/assets/repository-ui-v0312.gif">v0.3.12</a> · <a href="docs/assets/repository-ui-v031.gif">v0.3.1</a> · <a href="docs/assets/repository-ui-v020.gif">v0.2.0</a>
</p>

**VectOrEdit** is a Windows desktop text editor for Markdown and plain text. It works with no setup: write, save and open files as usual. Optional features add dictionary-based search, meaning-based search with local embeddings, and AI assistance. The editor is built on the Monaco Editor and a native Rust vector engine (HNSW).

> **Note**: Vector search needs a dictionary file (`kb_*.json` or `.venc`) generated beforehand, for example with `vect-or-generate`. The editor does not create dictionaries. Without one loaded, it works as a plain text editor and vector search does not run.

## Install

- **Requirements**: Windows 10 or 11, 64-bit.
- **Installer**: run the installer from the [latest release](https://github.com/1abcdefggs/vect-or-edit/releases/latest). You can choose the install folder. It adds a desktop shortcut and a Start menu entry.
- **Portable**: the portable `.exe` runs without installing. It does not update itself; when a new version is available, the app shows a notice with a link to the release page.
- **First start**: the first-run setup has three steps. Each choice is described in [Quick Start](#quick-start).
- **Windows warning**: the repository has no code-signing configuration, so Windows SmartScreen may show a warning when you run the installer.

---

## Your Data and Privacy

- **Documents and settings**: documents are saved in the workspace folder you choose. The default is `Documentsoe-workspace`. The settings file (`.settings.json`) is kept in the app's config folder unless you choose another place for it.
- **API keys**: encrypted with Electron safeStorage (an operating system feature) and stored in the app data folder, not in your documents or the settings file.
- **Network**: the app connects to the network only when the embedding model is downloaded from Hugging Face (after you answer Yes in setup, or the first time it is needed), when you send a request to the cloud AI provider you chose, and when it checks GitHub Releases for updates. Dictionary search and the local embedding model run on your device.
- **AI is off by default**: no cloud AI is used until you choose a provider.

---

## Quick Start

### First-run setup

The first start shows three steps. Steps 1 and 2 have defaults. Step 3 needs a Yes or No answer before you can finish.

1. **Appearance**: display language (English or Japanese), color mode (System, Light or Dark), and theme. Each theme has a light and a dark face. You can change the mode and theme later.
2. **Saving**: the workspace folder and its folder name (default `Documentsoe-workspace`). Change the place with **Change save location...**. Documents are saved in this folder; the settings file (`.settings.json`) stays in the app's config folder unless you choose another place for it. The file format is Markdown (`.md`) by default, or Text (`.txt`). AutoSave is on by default: it saves after you stop typing for 1.5 seconds and at each new line.
3. **Embedding model**: answer Yes or No. Yes installs the embedding model from Hugging Face, and the install continues in the background after setup. No means no dictionary candidates appear. The writing assist (Gemini, OpenAI or Claude) is optional and separate from the embedding model. It is set to Not used by default.

You can change these choices later in Settings (Ctrl+,).

### First steps

1. Start VectOrEdit. A new document opens.
2. Type your text. Press <kbd>Ctrl</kbd>+<kbd>S</kbd> to save. The format button in the editor status bar sets Markdown (`.md`) or Text (`.txt`).
3. Press <kbd>Ctrl</kbd>+<kbd>O</kbd> to open a file, or click **+** on the tab bar for a new tab.
4. Optional: in the Knowledge section of the sidebar, click **Add files** to load a dictionary (`.json` or `.venc`). Then select a word and press <kbd>Alt</kbd>+<kbd>S</kbd> to search it.

---

## Terms

- **Dictionary**: a `.json` or `.venc` file of terms used for search. Once loaded, it is a *knowledge slot*.
- **Knowledge slot**: one loaded dictionary, listed in the Knowledge section of the sidebar.
- **AI Chat switch**: the switch at the top of the editor. Turning it ON enables the AI features and opens the chat panel.
- **EMBED**: the switch at the top of the sidebar for meaning-based search with local embeddings. It is separate from the AI Chat switch.
- **Threshold**: the minimum match percentage (50–99%) for results in the sidebar.
- **Guideline**: a `.json` or `.venc` file of drafting rules, loaded in the Guidelines card.
- **LED**: a small status light that shows whether one part of the app is ready, such as the AI, the dictionary or the Guidelines.

---

## User Guide & Core Workflows

### 1. Vector Search & Semantic Suggestions

- **Selection Popover**: Select a word or phrase, then right-click and choose **Search Knowledge**, or press <kbd>Alt</kbd>+<kbd>S</kbd>. The popover does not appear on selection by default. It shows cosine-similarity matches from the active knowledge base (`kb_*.json` / `.venc`).
- **Keyboard Trigger**: Press <kbd>Alt</kbd>+<kbd>S</kbd> on the current word or selection to query the vector engine.
- **Insert Candidate**: Click any suggested term in the popover or sidebar to replace the selection with standard canonical terminology.

### 2. Knowledge Slots & Guideline Management (Right Sidebar)

- **Open / Collapse Sidebar**: Press <kbd>Ctrl</kbd>+<kbd>B</kbd> or click the sidebar toggle button on the top-left of the sidebar.
- **Embedding Toggle & Quick Settings**: Turn on **EMBED** in the sidebar to enable dictionary search. EMBED is independent of the LLM button, so either can be on or off on its own. The gear icon in the sidebar opens Settings on the Sidebar tab, which holds the vector and knowledge settings.
- **Add Knowledge Slot**: Click **Add files** in the Knowledge section to dynamically load and merge domain JSON datasets.
- **Load Presets / Guidelines**: Drop `.json` or `.venc` files onto the Guidelines card to load drafting rules and linting schemas.
- **Filter**: The **Threshold** (50–99%) in the sidebar hides matches below that similarity. **Result limit** (5, 10 or 20) sets how many matches show. Each dictionary’s info panel can set its own threshold and limit.

### 3. Settings & UI Customization

- **Open Settings**: Press <kbd>Ctrl</kbd>+<kbd>,</kbd> or click the gear icon in the header or area toolbars.
- **Granular UI Visibility**: In the Settings modal, choose **Shown** or **Hidden** (eye icon) next to any UI item to show or hide that button or menu on the main interface at once.
- **Editor Options**: The **Editor Options** button in the editor toolbar turns the right panel into the full list of Monaco options, applied to the editor at once. In the settings, **Open panel** in the Editor options row goes there directly, and **Restore editor defaults** puts every changed option back.
- **Reset the app**: If essential controls are hidden, open Settings and choose **Reset the app…**. It resets settings (layout included), API keys, knowledge and downloaded models to their initial state, then reloads the editor.

### 4. File Operations & Multi-Tab Drafting

- **New / Open / Save**: Use standard shortcuts (<kbd>Ctrl</kbd>+<kbd>N</kbd>, <kbd>Ctrl</kbd>+<kbd>O</kbd>, <kbd>Ctrl</kbd>+<kbd>S</kbd>) or the top menu bar.
- **AutoSave**: Open the arrow beside **SAVE**, choose **AutoSave**, and the LED on the SAVE button shows whether it is on or off.
- **Duplicate Tab**: Click the duplicate icon on the tab bar to branch your current document into a new tab.
- **Rename Tab**: Double-click any tab title to rename it with an instant high-contrast overlay input.

---

## What's New

### v0.3.117 – v0.3.118 (2026-12-04)

- First-run setup is shorter: the file format choice moved into the welcome guide, and the embedding model is offered the first time you use it.
- The welcome guide is not saved until you save it; close it unsaved to delete it.
- The startup screen shows where the app, its data and your save folder are.
- Light tones: the empty-document placeholder works again; setup surfaces and control borders use a grey scale.

### v0.3.116 (2026-12-01)

- Embedding model list in Settings: the model in use is tinted, not inverted; the model name and the table text are 16px; each model takes one line, with the details toggle at its right end.
- The language-fit badge is removed from the list. The language-fit sort is kept.

### v0.3.112 – v0.3.115 (2026-11-27 – 2026-12-01)

- Knowledge: Guidelines and Knowledge are tabs in the Collection; a dictionary info panel opens after a dictionary is added.
- Knowledge: per-dictionary score threshold and result limit, set in the info panel.
- Knowledge: the sidebar widens when a dictionary is loaded; changing the embedding model asks for confirmation.
- Selection pill: "Add info" stores a user note for the selected term.

See the full release history in [CHANGELOG.md](CHANGELOG.md).

## Core Features & Capabilities

- **Registry-Driven Settings & UI Visibility Binding**: Fully synchronized preferences and layout visibility via `data-ui="{area}:{element}"` architecture, allowing granular element show/hide toggles with instant CSS-level reflection and zero-overhead state persistence (`.settings.json`).

- **Native Rust HNSW Engine**: Blazing-fast vector similarity search and semantic linting powered by native Rust N-API bindings (`@1abcdefggs/vect-or-engine`).
- **Local Embeddings**: Vector embeddings (`multilingual-e5-small`) run on the CPU of this device with WebAssembly SIMD and ONNX Runtime. The model files are downloaded from Hugging Face on first use.
- **Hybrid AI Provider Integration**: Switch between Local Offline Embeddings and cloud LLMs. Google Gemini, OpenAI and Claude can be chosen in first-run setup and in the settings. The default Gemini model is `gemini-3.1-flash-lite`; the OpenAI and Claude connectors are included but not yet verified.
- **Monaco IntelliSense & Semantic Linter**: Multi-dimensional auto-completion matching Kanji, Hiragana, Katakana, and international terminology with instant documentation hover previews.
- **Command-Driven Navigation & Header Extras**: Centralized `CommandManager` architecture with streamlined header controls (color mode, theme selector, zoom, window actions). The language is switched from **View > Toggle Language**.
- **Streamlined Selection Popover & Widget**: Select any text to immediately trigger semantic vector matching or external queries with intelligent context-menu exclusion.
- **Dynamic Multi-Slot Knowledge & Presets**: Load, merge, and inspect multiple domain JSON slots (`kb_*.json`) or drafting templates dynamically.
- **Curated Modern Themes with Light & Dark Modes & Windows TitleBar Overlay**: Bundled with `Cyberpink`, `Dracula`, `GitHub`, `Monochrome`, `Monokai`, `Night Owl`, `Solarized`, `Tomorrow` and `Tukune`, each with a light face, a dark face, or both; the appearance mode (System / Light / Dark) picks the face, syncing with Windows native control buttons. A theme is `Name.json`, or `Name.light.json` + `Name.dark.json`.
- **Dynamic Bilingual UI (i18n)**: Seamless English & Japanese live switching without restart.
- **Real-Time Diagnostic Pipeline**: 7-stage LED status indicators monitoring Rust DLL, Knowledge Base, Config, Theme, Guideline, Monaco, and AI Engine.


---

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v22.12 or higher, the minimum for Electron 45)
- Rust is not needed on Windows x64: the engine ships as a prebuilt `.node` file. Install [Rust](https://www.rust-lang.org/) and `cargo` only to rebuild the engine from source.
- `npm`

### Installation & Run

```bash
# Clone the repository
git clone https://github.com/1abcdefggs/vect-or-edit.git
cd vect-or-edit

# Install dependencies
npm install

# Run in development mode
npm run dev
```

> `npm install` also runs a post-install step that writes a generated secret to `.env` (git-ignored). `npm run dev` first closes any running `electron.exe` and `VectOrEdit.exe` processes.

### Testing & Quality Assurance

```bash
# Run automated test suites (Vitest)
npm run test

# Type checking across main, preload, and renderer
npm run typecheck
```

### Building for Production & Windows `.exe`

> **Warning**: `npm run build` runs `npm run clean` first (its `prebuild` step), which deletes `%APPDATA%\vect-or-edit`, including saved settings and stored API keys. For a compile check without that step, use `npx electron-vite build`.

```bash
# Compile and build standalone bundle
npm run build

# Package Windows Standalone Installer (.exe) & Portable Executable
npm run build:win
```

> **Updates**: The installer build is the primary distribution; it downloads and installs an update only when you choose to. The portable build does **not** update itself. When a new version is available it shows a notice that links to the release page, and you download the new portable build from there.

---

## Architecture

### Security & Dual-Lock Spec

`vect-or-edit` follows the official **Electron Security Guidelines**:
- **Context Isolation & Sandbox**: Renderer runs with complete process isolation.
- **Typed IPC Bridge**: Direct `ipcRenderer.invoke` is strictly prohibited. Only explicit, typed methods (`engineAPI.querySemantics`) are exposed via `contextBridge`.
- **Knowledge Vault & Decryption**: Encrypted `.venc` knowledge slots are decrypted in the main process with a password. The security design is kept in the internal project specification, which is not part of this repository.


---

### UI Architecture & Element Binding Standard

`vect-or-edit` employs a declarative, zero-UI-framework binding architecture to manage top-page controls and settings modal synchronization:

- **Strict Area Scoping (`data-ui`)**: Every customizable UI component is tagged with a standardized 4-quadrant area scope:
  - `hdr:` — **Header & TitleBar Area** (Logo, menus, color mode and theme selectors, zoom, settings button)
  - `edt:` — **Editor & Toolbar Area** (Monaco typography, document format and language, inline AI toggles)
  - `sbr:` — **Knowledge Sidebar Area** (Vector search input, similarity thresholds, metadata views)
  - `sys:` — **System & Bottom Bar Area** (Status metadata, 7-stage LED pipeline, log console)
- **Zero-DOM-Destruction Toggling**: Elements are toggled using native `[hidden]` CSS enforcement (`display: none !important;`), preserving editor focus, undo history, and event listeners without re-rendering.
- **Dual-Sync Persistence**: Fast memory caching (`localStorage`) coupled with asynchronous IPC `.settings.json` disk persistence for seamless VS Code-compatible settings management.
- **Fail-Safe Rescue**: Permanent fallback access via global keybinding (<kbd>Ctrl</kbd>+<kbd>,</kbd>) and the **Restore all settings…** button in Settings.

---

### Project Architecture

```text
vect-or-edit/
├── electron.vite.config.ts      # Electron-Vite bundling configuration
├── vitest.config.ts             # Vitest test runner configuration
├── package.json                 # Project dependencies & scripts
├── scripts/                     # Build & maintenance scripts
├── public/                      # Static assets (icon.png, icon.ico, samples)
├── docs/                        # Architecture & settings specifications
├── tests/                       # Automated test suites
└── src/
    ├── main/                    # Electron Main process (IPC handlers, Window management)
    ├── preload/                 # Secure Context-Isolated IPC bridge
    ├── shared/                  # Code shared by main and renderer (embedding registry)
    └── renderer/                # Front-end UI (TypeScript/CSS, Monaco, Web Workers)
        ├── renderer.ts          # Front-end main entry point
        ├── index.html           # Main HTML shell
        ├── style.css            # Root stylesheet imports
        ├── core/                # State managers (settingsStore, statusManager, i18n, icons)
        ├── components/          # Specialized UI templates & HTML modules
        ├── editor/              # Monaco editor core, tabs, context menus
        ├── search/              # Vector search, local AI worker, dictionary pipeline
        ├── ui/                  # UI components, modals, topbar, settings facade
        ├── css/                 # Stylesheets (header.css, header-extras.css, etc.)
        ├── assets/              # App branding & static assets
        ├── generated/           # Build-generated files (ui_help, jump_targets); do not edit
        ├── locales/             # i18n dictionaries (en.json, ja.json)
        ├── themes/              # Monaco theme JSON definitions
        └── types/               # TypeScript type definitions (settings.ts, global.d.ts)

```

---

## Author & License

### Author & Maintainer

- **Author**: [@1abcdefggs](https://github.com/1abcdefggs)
- **Repository**: [https://github.com/1abcdefggs/vect-or-edit](https://github.com/1abcdefggs/vect-or-edit)
- **Issue Tracker**: [https://github.com/1abcdefggs/vect-or-edit/issues](https://github.com/1abcdefggs/vect-or-edit/issues)

---

### License

This project is licensed under the [MIT License](LICENSE) © 2026 1abcdefggs.
