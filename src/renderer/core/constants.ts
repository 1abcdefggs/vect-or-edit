/**
 * Centralized Application Constants & Configuration Tokens
 * Eliminates magic strings, numbers, and hardcoded values across the renderer process.
 */


export const STORAGE_KEYS = {
  THEME: 'vect_theme',
  LEGACY_THEME: 'themeName',
  COLOR_MODE: 'vect_color_mode',
  KEY_TONE: 'vect_key_tone',
  SINGLE_SETTINGS_BUTTON: 'vect_single_settings_button',
  OVERLAY_COLOR: 'vect_overlay_color',
  TOOLTIP_WIDTH: 'vect_tooltip_width',
  SCROLLBAR_SCALE: 'vect_scrollbar_scale',
  SCROLLBAR_ACTIVE: 'vect_scrollbar_active',
  TOOLTIP_GAP: 'vect_tooltip_gap',
  TOOLTIP_ENABLED: 'vect_tooltip_enabled',
  GOOGLE_SEARCH_ENABLED: 'vect_google_search_enabled',
  // 'above' | 'right': where the right-click menu shows the dictionary candidates (switched in the menu itself)
  CONTEXT_CANDIDATES_LAYOUT: 'vect_context_candidates_layout',
  FONT_FAMILY: 'editor_fontFamily',
  FONT_SIZE: 'editor_fontSize',
  LINE_HEIGHT: 'editor_lineHeight',
  WORD_WRAP: 'editor_wordWrap',
  LINE_NUMBERS: 'editor_lineNumbers',
  LINE_HIGHLIGHT: 'editor_lineHighlight',
  STICKY_SCROLL: 'editor_stickyScroll',
  RENDER_WHITESPACE: 'editor_renderWhitespace',
  // JSON object of Monaco option overrides keyed by option path (editor/options/monacoOptionsModel.js)
  MONACO_OPTIONS: 'editor_monacoOptions',
  SUGGEST_TRIGGER_MODE: 'vect_suggest_trigger_mode',
  AI_PROVIDER: 'ai_provider',
  LLM_PROVIDER: 'llm_provider',
  // Where the AI chat area sits: 'below' the editor or in the right 'sidebar' (ui/ai/chatPlacement.js)
  LLM_CHAT_PLACEMENT: 'llm_chat_placement',
  LLM_CHAT_FONT_FAMILY: 'llm_chat_font_family',
  LLM_CHAT_FONT_SIZE: 'llm_chat_font_size',
  // *_API_KEY: plain-text names from older versions, read only to migrate them (core/apiKeyStore.js)
  CLAUDE_API_KEY: 'claude_api_key',
  CLAUDE_MODEL: 'claude_model',
  GEMINI_API_KEY: 'gemini_api_key',
  GEMINI_MODEL: 'gemini_model',
  GEMINI_FAVORITE_MODELS: 'gemini_favorite_models',
  // JSON array of the model list last fetched from Gemini (written by geminiModelPicker.js)
  CACHED_GEMINI_MODELS: 'cached_gemini_models',
  GEMINI_MODEL_LIST_COLUMNS: 'gemini_model_list_columns',
  OPENAI_API_KEY: 'openai_api_key',
  OPENAI_MODEL: 'openai_model',
  SHOW_FULL_METADATA: 'vect_show_full_metadata',
  META_FIELDS: 'vect_meta_fields',
  // '1' | '2': how many lines of the description a result card shows
  RESULT_DESC_LINES: 'vect_result_desc_lines',
  // '1' | '2' | '3' | 'full': how many lines of the result heading show (2 by default)
  RESULT_TITLE_LINES: 'vect_result_title_lines',
  APP_LANG: 'app_lang',
  EDITOR_BG_TONE: 'editor_bg_tone',
  CUSTOM_EDITOR_BG: 'editor_custom_bg',
  CUSTOM_EDITOR_FG: 'editor_custom_fg',
  AUTO_SAVE: 'editor_auto_save',
  // The two triggers of AutoSave: a pause in typing, and each new line (both on by default)
  AUTO_SAVE_IDLE: 'editor_auto_save_idle',
  AUTO_SAVE_NEWLINE: 'editor_auto_save_newline',
  // Pause before the save, in milliseconds (the user sets it in first-run setup)
  AUTO_SAVE_DELAY: 'editor_auto_save_delay_ms',
  // 'encrypted' | 'memory'; unset follows the install mode (editor/io/draftStore.js)
  DRAFT_MODE: 'vect_draft_mode',
  // 'markdown' | 'text': the format new documents start in (src/shared/documentFormat.ts)
  DOCUMENT_FORMAT: 'vect_document_format',
  // 'doc' | 'untitled' | 'memo': the name new documents start with (the label is in the dictionary, doc_name_<id>)
  DOCUMENT_NAME: 'vect_document_name',
  /** JSON array of the name parts, in order: name, seq, date, time, text (src/shared/documentName.ts) */
  DOCUMENT_NAME_TOKENS: 'vect_document_name_tokens',
  /** Free text added to new document names (when the text part is chosen) */
  DOCUMENT_NAME_TEXT: 'vect_document_name_text',
  /** 'on' | 'off': ask before closing with × (off closes at once; unsaved tabs are always asked about) */
  CONFIRM_BEFORE_CLOSE: 'vect_confirm_before_close',
  /** 'off' once the "Don't show again" checkbox is ticked on a clean tab; the global switch above sets it back to 'on' */
  CONFIRM_TAB_CLOSE: 'vect_confirm_tab_close',
  /** 'off' once "Don't show again" is ticked on the settings close question; the global switch above clears it */
  CONFIRM_SETTINGS_CLOSE: 'vect_confirm_settings_close',
  /** 'off' once "Don't show again" is ticked on the exit question; the global switch above clears it */
  CONFIRM_APP_EXIT: 'vect_confirm_app_exit',
  // 'off' = that close question is not asked (its "Don't show again" checkbox)
  CONFIRM_ABOUT_CLOSE: 'vect_confirm_about_close',
  CONFIRM_TOAST_CLOSE: 'vect_confirm_toast_close',
  CONFIRM_SLOT_CLOSE: 'vect_confirm_slot_close',
  // The notice shown after the interface scale changes: 'on' | 'off', 'top' | 'bottom', seconds as text
  ZOOM_NOTICE: 'vect_zoom_notice',
  ZOOM_NOTICE_POSITION: 'vect_zoom_notice_position',
  ZOOM_NOTICE_SECONDS: 'vect_zoom_notice_seconds',
  AI_SETUP_COMPLETED: 'vect_ai_setup_completed',
  LOCAL_EMBEDDING_MODEL: 'vect_local_embedding_model',
  /** JSON array of downloaded embedding model ids, used only without a model folder (the page in a plain browser); removed after the migration (searchLocalAi.js) */
  EMBEDDING_MODELS_DOWNLOADED: 'vect_embedding_models_downloaded',
  /** 'on' | 'off': real-time validation (engine linter) in the editor */
  LINTER_ENABLED: 'vect_linter_enabled',
  /** Minimum similarity score (percent) and number of results for knowledge suggestions */
  MIN_SCORE_PCT: 'vect_min_score_pct',
  /** Set once the stored old default (70) has been turned into automatic */
  MIN_SCORE_AUTO: 'vect_min_score_auto',
  SEARCH_LIMIT: 'vect_search_limit',
  /** JSON { languages, extra, sort }: the embedding model picker's content languages and sort order */
  EMBEDDING_PICKER_PREFS: 'vect_embedding_picker_prefs',
  EMBEDDING_USER_MODELS: 'vect_embedding_user_models',
  /** Active Vectorizer source: 'local' | 'llm-embed-gemini' | 'llm-embed-claude' | 'llm-embed-openai' */
  EMBEDDING_SOURCE: 'vect_embedding_source',
  /** 'off': never cut dictionary or query vectors to a shorter length (docs 04_10); anything else allows it */
  EMBEDDING_TRUNCATION: 'vect_embedding_truncation',
  /** 'closed': the right panel (suggestion sidebar) starts closed; anything else starts it open */
  SIDEBAR_START_STATE: 'vect_sidebar_start_state',
  /** 'open' | 'closed': the row of the right panel that folds the explanation and the model; nothing stored = first use, open */
  SIDEBAR_ABOUT: 'vect_sidebar_about',
  /** 'on': selecting text in the editor opens a closed right panel; anything else (default) leaves it closed */
  SIDEBAR_OPEN_ON_SELECTION: 'vect_sidebar_open_on_selection'
} as const;

export const TIMINGS = {
  COPIED_TOOLTIP_RESET_MS: 1500,
  AUTO_SAVE_BASE_MS: 1500,
  DRAFT_PAUSE_MS: 500,
  DRAFT_MAX_WAIT_MS: 3000,
  AUTO_SAVE_HIGH_LOAD_MS: 4000
} as const;

export const DEFAULTS = {
  // The same values the score fields and limit menus start with (settingsModal.html, suggestionSidebar.html)
  SEARCH_LIMIT: 5,
  FONT_SIZE: 16,
  LINE_HEIGHT: 1.8, // a multiple of the font size (Monaco reads a value below 8 that way)
  FONT_FAMILY: "'Source Serif 4', 'Noto Serif JP', Georgia, 'Times New Roman', serif",
  // WHY MiniLM: the v4 dictionaries are made with it, and vectors of another model cannot be searched
  LOCAL_EMBEDDING_MODEL: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
  CLAUDE_MODEL: 'claude-opus-5-5',
  OPENAI_MODEL: 'gpt-4o-mini',
  // No automatic pill on selection (owner 2026-11-26); the suggestion is reached from the right-click menu
  SUGGEST_TRIGGER_MODE: 'contextmenu',
  AI_PROVIDER: 'local',
  LLM_PROVIDER: 'none',
  LLM_CHAT_PLACEMENT: 'below',
  DOCUMENT_NAME: 'doc',
  /** Default Vectorizer source */
  EMBEDDING_SOURCE: 'local',
  APP_LANG: 'en',
  AUTO_SAVE: true,
  AUTO_SAVE_IDLE: true,
  AUTO_SAVE_NEWLINE: true,
  CONFIRM_BEFORE_CLOSE: 'on',
  CONFIRM_TAB_CLOSE: 'on',
  // The place and time the notice had before it could be changed
  ZOOM_NOTICE: 'on',
  ZOOM_NOTICE_POSITION: 'top',
  ZOOM_NOTICE_SECONDS: '10',
} as const;
