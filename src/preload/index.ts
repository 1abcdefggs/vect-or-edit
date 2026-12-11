/**
 * @api-source electron: contextBridge, ipcRenderer, webFrame, webUtils
 * @api-table  local: electron_renderer_modules_map.csv
 * @api-check  2026-11-19 (checked against the breaking-changes page; skill electron-api)
 */
import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron';
import type { 
  EngineAPI, 
  EngineStatus, 
  SystemLogEntry, 
  TitleBarOverlayOptions 
} from './types';

const engineAPI: EngineAPI = {
  searchVector: (vector: number[], limit?: number) => ipcRenderer.invoke('engine:searchVector', vector, limit),
  setEmbeddingModel: (modelId: string, allowTruncation?: boolean) => ipcRenderer.invoke('engine:setEmbeddingModel', modelId, allowTruncation),
  saveFile: (content: string, defaultName?: string, forceDialog?: boolean, openElsewhere?: string[], overwriteHeld?: boolean) => ipcRenderer.invoke('app:saveFile', content, defaultName, forceDialog, openElsewhere, overwriteHeld),
  exportFile: (content: string, defaultName?: string) => ipcRenderer.invoke('app:exportFile', content, defaultName),
  openFile: () => ipcRenderer.invoke('app:openFile'),
  openWorkspace: () => ipcRenderer.invoke('app:openWorkspace'),
  getDefaultWorkspace: (createIfMissing?: boolean) => ipcRenderer.invoke('app:getDefaultWorkspace', createIfMissing),
  chooseDefaultWorkspace: () => ipcRenderer.invoke('app:chooseDefaultWorkspace'),
  renameDefaultWorkspace: (name: string) => ipcRenderer.invoke('app:renameDefaultWorkspace', name),
  resetDefaultWorkspace: () => ipcRenderer.invoke('app:resetDefaultWorkspace'),
  snapshotDefaultWorkspace: () => ipcRenderer.invoke('app:snapshotDefaultWorkspace'),
  restoreDefaultWorkspace: () => ipcRenderer.invoke('app:restoreDefaultWorkspace'),
  getTopFiles: (language: string) => ipcRenderer.invoke('app:getTopFiles', language),
  moveTopFiles: (names: string[], language: string) => ipcRenderer.invoke('app:moveTopFiles', names, language),
  resolveMovedFiles: (paths: string[]) => ipcRenderer.invoke('app:resolveMovedFiles', paths),
  declineTopFilesMove: () => ipcRenderer.invoke('app:declineTopFilesMove'),
  putDraft: (draft) => ipcRenderer.invoke('draft:put', draft),
  readDrafts: () => ipcRenderer.invoke('draft:read'),
  answerDraft: (id: string, choice: 'both' | 'disk') => ipcRenderer.invoke('draft:answer', id, choice),
  listDrafts: () => ipcRenderer.invoke('draft:list'),
  deleteDraft: (tabId: string, seq: number) => ipcRenderer.invoke('draft:delete', tabId, seq),
  modelFileSize: (key: string) => ipcRenderer.invoke('models:fileSize', key),
  readModelFileChunk: (key: string, offset: number, length: number) => ipcRenderer.invoke('models:readChunk', key, offset, length),
  beginModelFileWrite: (key: string) => ipcRenderer.invoke('models:writeBegin', key),
  writeModelFileChunk: (id: string, chunk: Uint8Array) => ipcRenderer.invoke('models:writeChunk', id, chunk),
  endModelFileWrite: (id: string, ok: boolean) => ipcRenderer.invoke('models:writeEnd', id, ok),
  markModelFetched: (modelId: string) => ipcRenderer.invoke('models:markFetched', modelId),
  listEmbeddingModelFiles: () => ipcRenderer.invoke('models:list'),
  getModelFolder: () => ipcRenderer.invoke('models:getFolder'),
  chooseModelFolder: () => ipcRenderer.invoke('models:chooseFolder'),
  useAppModelFolder: () => ipcRenderer.invoke('models:useAppFolder'),
  setListUserPlacedModels: (on: boolean) => ipcRenderer.invoke('models:setListUserPlaced', on),
  resetModelStore: () => ipcRenderer.invoke('models:reset'),
  loadSettings: () => ipcRenderer.invoke('app:loadSettings'),
  saveSettings: (settings: any) => ipcRenderer.invoke('app:saveSettings', settings),
  validateDocument: (text: string) => ipcRenderer.invoke('app:validateDocument', text),
  loadImeDict: () => ipcRenderer.invoke('app:loadImeDict'),
  getKnowledgeBase: () => ipcRenderer.invoke('engine:getKnowledgeBase'),
  getActiveDictName: () => ipcRenderer.invoke('engine:getActiveDictName'),
  getActiveProfile: () => ipcRenderer.invoke('engine:getActiveProfile'),
  getEngineStatus: () => ipcRenderer.invoke('engine:getEngineStatus'),
  onEngineStatus: (callback: (status: EngineStatus) => void) => {
    const handler = (_event: any, status: EngineStatus) => callback(status);
    ipcRenderer.on('engine:status', handler);
    return () => {
      ipcRenderer.removeListener('engine:status', handler);
    };
  },
  // The main process asks before the window closes (the × button); the renderer answers with closeWindow
  onCloseRequested: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('app:closeRequested', handler);
    return () => {
      ipcRenderer.removeListener('app:closeRequested', handler);
    };
  },
  onSystemLog: (callback: (log: SystemLogEntry) => void) => {
    const handler = (_event: any, log: SystemLogEntry) => callback(log);
    ipcRenderer.on('app:systemLog', handler);
    return () => {
      ipcRenderer.removeListener('app:systemLog', handler);
    };
  },
  requestLogBacklog: () => ipcRenderer.invoke('app:requestLogBacklog') as Promise<SystemLogEntry[]>,
  appendLogSession: (entries: SystemLogEntry[]) => ipcRenderer.invoke('logs:append', entries) as Promise<{ written: number }>,
  saveLogSnapshot: (entries: SystemLogEntry[]) => ipcRenderer.invoke('logs:saveSnapshot', entries) as Promise<{ id: string; written: number }>,
  listLogSessions: () => ipcRenderer.invoke('logs:list') as Promise<Array<{ id: string; modified: string; bytes: number }>>,
  readLogSession: (id: string) => ipcRenderer.invoke('logs:read', id) as Promise<SystemLogEntry[]>,
  claudeSemanticSuggest: (payload) => ipcRenderer.invoke('app:claudeSemanticSuggest', payload),
  geminiSemanticSuggest: (payload) => ipcRenderer.invoke('app:geminiSemanticSuggest', payload),
  saveApiKey: (provider: string, apiKey: string) => ipcRenderer.invoke('app:saveApiKey', provider, apiKey),
  hasApiKey: (provider: string) => ipcRenderer.invoke('app:hasApiKey', provider),
  clearApiKey: (provider: string) => ipcRenderer.invoke('app:clearApiKey', provider),
  backupApiKeys: (passphrase: string) => ipcRenderer.invoke('app:backupApiKeys', passphrase),
  restoreApiKeysPrepare: (passphrase: string) => ipcRenderer.invoke('app:restoreApiKeysPrepare', passphrase),
  restoreApiKeysCommit: () => ipcRenderer.invoke('app:restoreApiKeysCommit'),
  restoreApiKeysCancel: () => ipcRenderer.invoke('app:restoreApiKeysCancel'),
  exportSettings: (settings: Record<string, string>) => ipcRenderer.invoke('app:exportSettings', settings),
  importSettings: () => ipcRenderer.invoke('app:importSettings'),
  listUserFonts: () => ipcRenderer.invoke('fonts:list'),
  addUserFonts: () => ipcRenderer.invoke('fonts:add'),
  readUserFont: (file: string) => ipcRenderer.invoke('fonts:read', file),
  removeUserFont: (file: string) => ipcRenderer.invoke('fonts:remove', file),
  getCursorBaseSize: () => ipcRenderer.invoke('app:getCursorBaseSize') as Promise<number>,
  listGeminiModels: (apiKey?: string) => ipcRenderer.invoke('app:listGeminiModels', apiKey),
  readModelCache: () => ipcRenderer.invoke('app:readModelCache') as Promise<unknown[] | null>,
  writeModelCache: (list: unknown[]) => ipcRenderer.invoke('app:writeModelCache', list) as Promise<{ success: boolean; error?: string }>,
  resetModelCache: () => ipcRenderer.invoke('app:resetModelCache') as Promise<void>,
  listOpenAIModels: (apiKey?: string) => ipcRenderer.invoke('app:listOpenAIModels', apiKey),
  listClaudeModels: (apiKey?: string) => ipcRenderer.invoke('app:listClaudeModels', apiKey),
  openaiSemanticSuggest: (payload) => ipcRenderer.invoke('app:openaiSemanticSuggest', payload),
  cancelAiSend: (requestId) => ipcRenderer.invoke('app:cancelAiSend', requestId),
  llmEmbedding: (payload) => ipcRenderer.invoke('app:llmEmbedding', payload),
  importKnowledgeBase: (customPaths?: string[]) => ipcRenderer.invoke('engine:importKnowledgeBase', customPaths),
  // Drag and drop: Electron no longer exposes File.path, so the real path comes from webUtils
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  setTitleBarOverlay: (options: TitleBarOverlayOptions) => ipcRenderer.invoke('app:setTitleBarOverlay', options),
  setColorMode: (mode: 'system' | 'light' | 'dark') => ipcRenderer.invoke('app:setColorMode', mode),
  clearCache: () => ipcRenderer.invoke('app:clearCache'),
  restartApp: () => ipcRenderer.invoke('app:restart'),
  getSemanticState: () => ipcRenderer.invoke('engine:getSemanticState'),
  openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url),
  setGoalProfile: (customPath?: string) => ipcRenderer.invoke('engine:setGoalProfile', customPath),
  resetGoalProfile: () => ipcRenderer.invoke('engine:resetGoalProfile'),
  addKnowledgeSlot: (customPath?: string, vencPassword?: string, importMode?: 'copy' | 'reference') => ipcRenderer.invoke('engine:addKnowledgeSlot', customPath, vencPassword, importMode),
  addUserNote: (note: { name: string; definition: string; vector: number[]; modelId?: string }) => ipcRenderer.invoke('engine:addUserNote', note),
  removeKnowledgeSlot: (slotId: string) => ipcRenderer.invoke('engine:removeKnowledgeSlot', slotId),
  clearAllKnowledgeSlots: () => ipcRenderer.invoke('engine:clearAllKnowledgeSlots'),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  maximizeWindow: () => ipcRenderer.invoke('window:toggleMaximize'),
  isLowMemory: () => ipcRenderer.invoke('system:isLowMemory'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  getSlotInfo: (slotId: string) => ipcRenderer.invoke('engine:getSlotInfo', slotId),
  isWindowMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  setZoomFactor: (factor: number) => webFrame.setZoomFactor(factor),
  getZoomFactor: () => webFrame.getZoomFactor(),
  checkUpdate: async () => {
    try {
      const res = await ipcRenderer.invoke('updater:check');
      return res || { hasUpdate: false };
    } catch {
      return { hasUpdate: false };
    }
  },
  installUpdate: async () => {
    try {
      await ipcRenderer.invoke('updater:quitAndInstall');
    } catch (e) {
      console.warn('[Updater] installUpdate error:', e);
    }
  },
  querySemantics: (query: string, context?: string) => ipcRenderer.invoke('semantics:query', query, context),
  getAppVersion: () => ipcRenderer.invoke('app:getVersion'),
  getStartupStatus: () => ipcRenderer.invoke('app:getStartupStatus'),
  listStoragePlaces: () => ipcRenderer.invoke('storage:listPlaces'),
  openStoragePlace: (key: string) => ipcRenderer.invoke('storage:openPlace', key),
  chooseSettingsPlace: () => ipcRenderer.invoke('storage:chooseSettingsPlace'),
  resetSettingsPlace: () => ipcRenderer.invoke('storage:resetSettingsPlace'),
  chooseDataRoot: () => ipcRenderer.invoke('storage:chooseDataRoot'),
  resetDataRoot: () => ipcRenderer.invoke('storage:resetDataRoot'),
  applyDataRoot: () => ipcRenderer.invoke('storage:applyDataRoot'),
  cancelDataRoot: () => ipcRenderer.invoke('storage:cancelDataRoot'),
  dataRootState: () => ipcRenderer.invoke('storage:dataRootState'),
  dataCopyFailures: () => ipcRenderer.invoke('storage:dataCopyFailures'),
  apiKeysNeedReentry: () => ipcRenderer.invoke('storage:apiKeysNeedReentry'),
  getThirdPartyNotices: () => ipcRenderer.invoke('app:getThirdPartyNotices')
};

const updaterAPI = {
  check: () => ipcRenderer.invoke('updater:check'),
  download: () => ipcRenderer.invoke('updater:download'),
  quitAndInstall: () => ipcRenderer.invoke('updater:quitAndInstall'),
  onStatus: (callback: (data: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('updater:status', handler);
    return () => {
      ipcRenderer.removeListener('updater:status', handler);
    };
  }
};

contextBridge.exposeInMainWorld('engineAPI', engineAPI);
contextBridge.exposeInMainWorld('updaterAPI', updaterAPI);


declare global {
  interface Window {
    engineAPI: EngineAPI;
    updaterAPI: typeof updaterAPI;
  }
}
