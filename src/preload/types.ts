import type { SearchRequest, SearchResponse } from '../shared/search';
export interface ValidationMarker {
  line: number;
  message: string;
  severity?: 'Error' | 'Warning' | string;
}

export interface ValidationResponse {
  is_valid: boolean;
  markers: ValidationMarker[];
}

export interface SaveFileResponse {
  success: boolean;
  filePath?: string;
  canceled?: boolean;
  error?: string;
}

export interface OpenFileResponse {
  success: boolean;
  filePath?: string;
  fileName?: string;
  content?: string;
  canceled?: boolean;
  error?: string;
}

export interface OpenWorkspaceResponse {
  success: boolean;
  folderPath?: string;
  files?: string[];
  canceled?: boolean;
  error?: string;
}

export interface ImportKnowledgeBaseResponse {
  success: boolean;
  fileName?: string;
  profileName?: string;
  count?: number;
  canceled?: boolean;
  slots?: KnowledgeSlot[];
  error?: string;
}

export interface TitleBarOverlayOptions {
  color: string;
  symbolColor: string;
  height?: number;
}

export interface EngineStatus {
  binReady: boolean;
  kbReady: boolean;
  /** The files were read but the engine refused to build the index: vector search is off */
  kbFailed?: boolean;
  /** Knowledge files whose vectors are in the index, and those left out or unreadable */
  kbSlotsUsed?: number;
  kbSlotsOut?: number;
  count: number;
  fileName?: string;
  profileName?: string;
}

export interface SystemLogEntry {
  /** Assigned by the main process; absent on entries created in the renderer */
  id?: number;
  time: string;
  source: string;
  level: 'INFO' | 'WARN' | 'ERROR' | string;
  message: string;
}

/** How the slot's vectors relate to the selected embedding model (see shared/embeddingSpace.ts) */
export interface KnowledgeSlotCompat {
  /** The details shown on click: the model the file names, its length, and the selected model */
  kbModel?: string;
  kbDimension?: number;
  modelId?: string;
  modelDimension?: number;
  /** ok: same space; approximate: cut to a shorter length; unchecked: model not announced yet; excluded: not in the vector index; unreadable: the file could not be read at all */
  state: 'ok' | 'approximate' | 'unchecked' | 'excluded' | 'unreadable';
  reason?: 'space-mismatch' | 'no-model' | 'dim-not-truncatable' | 'dim-mismatch-mixed' | 'dim-inconsistent' | 'no-vectors' | 'truncation-off' | 'missing' | 'locked' | 'format';
  /** Set when a v4 package is refused: the locale key of the reason and its values */
  errorCode?: string;
  errorParams?: Record<string, string>;
}

export interface KnowledgeSlot {
  id: string;
  name: string;
  filePath: string;
  itemCount: number;
  /** True when the file has text only (no vectors): it serves text search and stays out of the vector index */
  textOnly?: boolean;
  compat?: KnowledgeSlotCompat;
  /** The version the file's header states; absent when the file has none (old dictionaries) */
  version?: { knowledgeVersion?: string; generatorVersion?: string };
  /** The lexicon @id the file states (v3 `lexicon["@id"]`); the stable key of per-dictionary weights. Absent in older files */
  lexiconId?: string;
  /** Names of the file's sources by id (v3 `sources[]`), so a result's provenance.sourceId can be shown as a name */
  sourceNames?: Record<string, string>;
}

export interface SemanticState {
  activeGoal: any | null;
  slots: KnowledgeSlot[];
  totalItems: number;
}

export type ApiKeyProvider = 'gemini' | 'openai' | 'claude';

export interface DefaultWorkspaceResponse {
  success: boolean;
  path?: string;
  exists?: boolean;
  /** true when the save folder is the built-in folder */
  isBuiltIn?: boolean;
  canceled?: boolean;
  /** Why a folder name was refused (see src/shared/folderName.ts) */
  problem?: 'empty' | 'chars' | 'dots' | 'reserved' | 'long';
  error?: string;
}

export type ModelFolderProblem = 'not-absolute' | 'missing' | 'inside-app-data' | 'inside-app';

/** Where embedding model files are kept: the default folder in app data, or a folder the user chose (layer 3) */
export interface ModelFolderState {
  mode: 'app' | 'custom';
  path: string;
  appPath: string;
  exists: boolean;
  listUserPlaced: boolean;
  problem?: ModelFolderProblem;
}

export interface EngineAPI {
  /** One selection in, what it means and what is close to it out */
  search: (request: SearchRequest) => Promise<SearchResponse>;
  setEmbeddingModel?: (modelId: string, allowTruncation?: boolean) => Promise<{ success: boolean; slots?: KnowledgeSlot[]; model?: 'ready' | 'not-downloaded' | 'failed'; error?: string }>;
  saveFile: (content: string, defaultName?: string, forceDialog?: boolean, openElsewhere?: string[], overwriteHeld?: boolean) => Promise<{ success: boolean, heldPath?: string, path?: string, filePath?: string, error?: string }>;
  exportFile: (content: string, defaultName?: string) => Promise<{ success: boolean, filePath?: string, canceled?: boolean, error?: string }>;
  openFile: () => Promise<{ success: boolean, path?: string, filePath?: string, fileName?: string, content?: string, encoding?: string, keepsPath?: boolean, error?: string }>;
  openWorkspace: () => Promise<{ success: boolean, path?: string, error?: string }>;
  getDefaultWorkspace: (createIfMissing?: boolean) => Promise<DefaultWorkspaceResponse>;
  /** Opens a folder picker for the location of the save folder; the folder keeps its name. */
  chooseDefaultWorkspace: () => Promise<DefaultWorkspaceResponse>;
  /** Renames the save folder in place: same location, new name. Files are not moved. */
  renameDefaultWorkspace: (name: string) => Promise<DefaultWorkspaceResponse>;
  /** Returns the save folder to the built-in folder. */
  resetDefaultWorkspace: () => Promise<DefaultWorkspaceResponse>;
  /** Keeps the save folder choice held when the first-run setup opened. The renderer passes no path. */
  snapshotDefaultWorkspace: () => Promise<void>;
  /** Puts the save folder back to the choice kept by snapshotDefaultWorkspace (first-run setup cancel). Only the pointer is written. */
  restoreDefaultWorkspace: () => Promise<DefaultWorkspaceResponse>;
  /** Files at the top of the save folder; offer is true when the start-up question is still unanswered. */
  getTopFiles: (language: string) => Promise<{ success: boolean; documents?: string[]; others?: string[]; offer?: boolean; folderName?: string; error?: string }>;
  /** Moves the named top files into the working folder. Nothing is overwritten. */
  moveTopFiles: (names: string[], language: string) => Promise<{ success: boolean; folder?: string; moved?: Array<{ from: string; to: string }>; failed?: string[]; error?: string }>;
  /** The moved copy of each given path that no longer exists. */
  resolveMovedFiles: (paths: string[]) => Promise<Array<{ from: string; to: string }>>;
  declineTopFilesMove: () => Promise<{ success: boolean; error?: string }>;
  /** Unsaved text of a tab, kept encrypted in app data (main/draftStore.ts) */
  putDraft: (draft: { tabId: string; title: string; content: string; filePath: string | null; seq: number }) => Promise<{ ok: boolean; id?: string; stale?: boolean; error?: string }>;
  /** The drafts to restore. diskContent is set when the file differs from the one the draft started from */
  readDrafts: () => Promise<Array<{ tabId: string; filePath: string | null; title: string; content: string; seq: number; updatedAt: number; id: string; state: 'editing' | 'held' | 'missing' | 'unreadable'; autoSave: boolean; diskKeepsPath: boolean; diskContent: string | null }>>;
  answerDraft: (id: string, choice: 'both' | 'disk') => Promise<{ ok: boolean; id?: string; autoSave?: boolean; diskContent?: string | null; diskKeepsPath?: boolean }>;
  listDrafts: () => Promise<{ drafts: Array<{ tabId: string; filePath: string | null; title: string; seq: number; sourceHash: string | null; updatedAt: number }>; unreadable: number }>;
  deleteDraft: (tabId: string, seq: number) => Promise<{ ok: boolean }>;
  /** Embedding model files (main/embeddingModelStore.ts). Keys are Transformers.js cache keys; the main process maps them to paths */
  modelFileSize: (key: string) => Promise<number | null>;
  readModelFileChunk: (key: string, offset: number, length: number) => Promise<Uint8Array | null>;
  beginModelFileWrite: (key: string) => Promise<string | null>;
  writeModelFileChunk: (id: string, chunk: Uint8Array) => Promise<boolean>;
  endModelFileWrite: (id: string, ok: boolean) => Promise<boolean>;
  markModelFetched: (modelId: string) => Promise<boolean>;
  listEmbeddingModelFiles: () => Promise<string[]>;
  getModelFolder: () => Promise<ModelFolderState>;
  chooseModelFolder: () => Promise<ModelFolderState & { canceled?: boolean; refused?: ModelFolderProblem }>;
  useAppModelFolder: () => Promise<ModelFolderState>;
  setListUserPlacedModels: (on: boolean) => Promise<ModelFolderState>;
  resetModelStore: () => Promise<void>;
  loadSettings: () => Promise<{ success: boolean, settings?: any, error?: string }>;
  saveSettings: (settings: any) => Promise<{ success: boolean, error?: string }>;
  validateDocument: (text: string) => Promise<ValidationResponse>;
  getActiveDictName: () => Promise<string>;
  getActiveProfile: () => Promise<any>;
  getEngineStatus: () => Promise<EngineStatus>;
  onEngineStatus: (callback: (status: EngineStatus) => void) => () => void;
  onSystemLog: (callback: (log: SystemLogEntry) => void) => () => void;
  onCloseRequested: (callback: () => void) => () => void;
  /** Everything the main process has logged so far; call after onSystemLog is registered. */
  requestLogBacklog: () => Promise<SystemLogEntry[]>;
  /** Appends log entries to this start's saved session (main validates and redacts them). */
  appendLogSession: (entries: SystemLogEntry[]) => Promise<{ written: number }>;
  /** Saves the given entries as a new session file (used by the exit question). */
  saveLogSnapshot: (entries: SystemLogEntry[]) => Promise<{ id: string; written: number }>;
  listLogSessions: () => Promise<Array<{ id: string; modified: string; bytes: number }>>;
  readLogSession: (id: string) => Promise<SystemLogEntry[]>;
  claudeSemanticSuggest: (payload: { prompt: string; apiKey?: string; model?: string; requestId?: string }) => Promise<{ success: boolean; text?: string; error?: string; cancelled?: boolean }>;
  geminiSemanticSuggest: (payload: { prompt: string; apiKey?: string; model?: string; requestId?: string }) => Promise<{ success: boolean; text?: string; error?: string; cancelled?: boolean }>;
  /** Encrypted API key store (OS key store) for every cloud LLM provider. */
  saveApiKey: (provider: ApiKeyProvider, apiKey: string) => Promise<{ success: boolean; error?: string }>;
  hasApiKey: (provider: ApiKeyProvider) => Promise<boolean>;
  clearApiKey: (provider: ApiKeyProvider) => Promise<{ success: boolean; error?: string }>;
  /** Passphrase-encrypted key backup (main: ai/apiKeyBackup.ts). Errors are codes; keys never come back to the renderer. */
  backupApiKeys: (passphrase: string) => Promise<{ success: boolean; canceled?: boolean; error?: string; filePath?: string; providers?: ApiKeyProvider[] }>;
  restoreApiKeysPrepare: (passphrase: string) => Promise<{ success: boolean; canceled?: boolean; error?: string; providers?: ApiKeyProvider[]; existing?: ApiKeyProvider[] }>;
  restoreApiKeysCommit: () => Promise<{ success: boolean; error?: string; restored?: ApiKeyProvider[]; failed?: ApiKeyProvider[] }>;
  restoreApiKeysCancel: () => Promise<void>;
  /** Settings file the user picks (main: settingsTransfer.ts). The snapshot holds no API keys. */
  exportSettings: (settings: Record<string, string>) => Promise<{ success: boolean; canceled?: boolean; error?: string; filePath?: string }>;
  importSettings: () => Promise<{ success: boolean; canceled?: boolean; error?: string; settings?: Record<string, string> }>;
  /** Fonts the user added from the PC (stored in userData/fonts; loaded in the page with the FontFace API). */
  listUserFonts: () => Promise<Array<{ file: string; name: string; alias: string }>>;
  addUserFonts: () => Promise<{ success: boolean; canceled?: boolean; added: Array<{ file: string; name: string; alias: string }>; rejected: Array<{ name: string; problem: 'type' | 'empty' | 'size' | 'limit' | 'error' }> }>;
  readUserFont: (file: string) => Promise<Uint8Array | null>;
  removeUserFont: (file: string) => Promise<{ success: boolean }>;
  getCursorBaseSize: () => Promise<number>;
  readModelCache: () => Promise<unknown[] | null>;
  writeModelCache: (list: unknown[]) => Promise<{ success: boolean; error?: string }>;
  resetModelCache: () => Promise<void>;
  listOpenAIModels: (apiKey?: string) => Promise<string[]>;
  listClaudeModels: (apiKey?: string) => Promise<string[]>;
  listGeminiModels: (apiKey?: string) => Promise<Array<{ name: string; displayName?: string; description?: string; inputTokenLimit?: number; outputTokenLimit?: number; version?: string; thinking?: boolean; canGenerate: boolean }>>;
  openaiSemanticSuggest: (payload: { prompt: string; apiKey?: string; model?: string; requestId?: string }) => Promise<{ success: boolean; text?: string; error?: string; cancelled?: boolean }>;
  /** Stops a send that was started with the same requestId; false when none is waiting. */
  cancelAiSend: (requestId: string) => Promise<boolean>;
  /** LLM-as-Embedding: converts text to a pseudo-vector using an LLM provider. */
  llmEmbedding: (payload: { text: string; provider: 'gemini' | 'claude' | 'openai'; model?: string; apiKey?: string; dimensions?: number }) => Promise<{ success: boolean; vector?: number[]; error?: string }>;
  importKnowledgeBase: (customPaths?: string[]) => Promise<ImportKnowledgeBaseResponse>;
  getPathForFile: (file: File) => string;
  setTitleBarOverlay: (options: TitleBarOverlayOptions) => Promise<{ success: boolean; error?: string }>;
  setColorMode: (mode: 'system' | 'light' | 'dark') => Promise<{ success: boolean }>;
  clearCache: () => Promise<{ success: boolean; error?: string }>;
  restartApp: () => Promise<void>;
  getSemanticState: () => Promise<SemanticState>;
  openExternal: (url: string) => Promise<{ success: boolean; error?: string }>;
  setGoalProfile: (customPath?: string) => Promise<{ success: boolean; goal?: any; filePath?: string; error?: string }>;
  resetGoalProfile: () => Promise<{ success: boolean; goal?: null; error?: string }>;
  addUserNote: (note: { name: string; definition: string }) => Promise<{ success: boolean; slots?: KnowledgeSlot[]; totalCount?: number; noteCount?: number; error?: string; errorCode?: string }>;
  addKnowledgeSlot: (customPath?: string, vencPassword?: string, importMode?: 'copy' | 'reference') => Promise<{ success: boolean; canceled?: boolean; importMode?: 'copy' | 'reference' | null; slots?: KnowledgeSlot[]; totalCount?: number; activeGoal?: any; error?: string; requiresPassword?: boolean; filePath?: string; locked?: { filePath: string; importMode: 'copy' | 'reference' | null }[]; copyFailure?: { errorCode: string; errorParams: Record<string, string>; error: string } | null; errorCode?: string; errorParams?: Record<string, string>; refused?: { errorCode: string; errorParams: Record<string, string>; error: string }[] }>;
  removeKnowledgeSlot: (slotId: string) => Promise<{ success: boolean; slots?: KnowledgeSlot[]; totalCount?: number; error?: string }>;
  /** Empties the list; toFirstStart: the dictionaries shipped with the app come back, as at the first start */
  clearAllKnowledgeSlots: (toFirstStart?: boolean) => Promise<{ success: boolean; slots?: KnowledgeSlot[]; totalCount?: number; error?: string }>;
  minimizeWindow: () => Promise<boolean>;
  maximizeWindow: () => Promise<boolean>;
  isLowMemory: () => Promise<boolean>;
  closeWindow: () => Promise<boolean>;
  getSlotInfo: (slotId: string) => Promise<{
    /** Sources of a v4 package (manifest.sources) */
    sources?: { id: string; label?: string; license?: string; url?: string; citation?: string; publisher?: string; creator?: string; version?: string }[];
    /** NOTICE.md of a v4 package, plain text */
    notice?: string;
    errorCode?: string;
    errorParams?: Record<string, string>;
    success: boolean;
    encrypted?: boolean;
    itemCount?: number;
    header?: Record<string, unknown>;
    error?: string;
  }>;
  isWindowMaximized: () => Promise<boolean>;
  setZoomFactor: (factor: number) => void;
  getZoomFactor: () => number;
  checkUpdate: () => Promise<{ hasUpdate: boolean; version?: string; releaseDate?: string }>;
  installUpdate: () => Promise<void>;
  getAppVersion: () => Promise<string>;
  getStartupStatus: () => Promise<{ installMode: 'installed' | 'portable'; items: Array<{ key: string; path: string; exists: boolean }> }>;
  /** The places the app uses; opening takes the item key only */
  listStoragePlaces: () => Promise<Array<{ key: string; path: string; exists: boolean; driveMissing: boolean; removal: 'free' | 'closed' | 'inApp' | 'key' | null; isFile: boolean; chosenByUser?: boolean }>>;
  openStoragePlace: (key: string) => Promise<{ success: boolean; error?: string }>;
  /** Opens the folder picker for the settings file; the main process moves the file there when the folder is allowed */
  chooseSettingsPlace: () => Promise<{ success: boolean; canceled?: boolean; error?: string; path?: string }>;
  /** Brings the settings file back to the app data folder */
  resetSettingsPlace: () => Promise<{ success: boolean; error?: string; path?: string }>;
  chooseDataRoot: () => Promise<{ ok: boolean; canceled?: boolean; path?: string; problem?: string }>;
  resetDataRoot: () => Promise<{ ok: boolean; problem?: string }>;
  applyDataRoot: () => Promise<{ ok: boolean; changed?: boolean; problem?: string }>;
  cancelDataRoot: () => Promise<void>;
  dataRootState: () => Promise<{ active: string | null; pending: string | null | undefined }>;
  apiKeysNeedReentry: () => Promise<boolean>;
  dataCopyFailures: () => Promise<{ attempts: number; lastError: string | null; limit: number }>;
  /** The app's LICENSE and the third-party notices as one text; null when they are not bundled */
  getThirdPartyNotices: () => Promise<string | null>;
}
