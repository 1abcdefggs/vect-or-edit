/**
 * @api-source electron: BrowserWindow, app, dialog, session, shell
 * @api-table  local: electron_main_modules_map.csv
 * @api-check  2026-11-19 (checked against the breaking-changes page; skill electron-api)
 */
import { mainT } from './i18n';
import { app, BrowserWindow, shell, dialog, session } from 'electron';
import { getStartupStatus } from './startupStatus';
import { apiKeysNeedReentry, dataCopyFailures, MAX_COPY_ATTEMPTS } from './storageRoots';
import { listStoragePlaces, openStoragePlace, chooseSettingsPlace, resetSettingsPlace, chooseDataRootPlace, resetDataRootPlace, applyDataRootPlace, cancelDataRootPlace, dataRootState } from './storagePlaces';
import { handleTrusted, installPermissionPolicy } from './ipcSecurity';

import path from 'node:path';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';

import { applyStorageRoots, finishPendingDataCopy, retakeLockAfterCopy, prepareTempDir, guidelinesDir, knowledgeDir } from './storageRoots';
import { initLogger, exportLogBacklog } from './logger';
import { appendToCurrentSession, saveSnapshot, listSessions, readSession, pruneOldSessions } from './logStore';
import { initRustEngine, getEngine, getVault, isRustBinaryLoaded } from './engine/rustEngine';
import {
  knowledgeSlots,
  slotsForRenderer,
  getActiveProfile,
  isKnowledgeReady,
  isKnowledgeLoadFailed,
  getSlotUseCounts,
  getKnowledgeCount,
  loadProfileFile,
  detectFileKind,
  resolveProfilePathForKb,
  checkPackage,
  dropCheckedPackages,
  applyEmbeddingModel,
  reloadAfterRestart,
  normalizeKbPayload,
  loadKnowledgeJson,
  readSlotInfoHeader,
  getSlotVectorProfileId,
  reloadCombinedKnowledgeIndex,
  setActiveEmbeddingModel,
  setActiveProfile,
  resetActiveProfile,
  clearKnowledgeSlots,
  removeCombinedKbTempFile
} from './engine/knowledgeManager';
import { isPackagePath, packageDirOf, readV4Info, V4PackageError } from './engine/v4Package';
import { askImportMode, checkKnowledgeItems, isImportMode, lockedFields, placeImportedFile, placeImportedFiles, type ImportFile, type ImportMode } from './engine/dictionaryImport';
import { saveUserNote, restoreUserNotesSlot } from './engine/userNotes';
import { handleValidateDocument } from './ipcHandlers';
import { searchHost } from './search/searchHost';
import { checkSearchRequest, guidelineAlerts } from './engine/searchRequest';
import { bundledSlots, resetDictionaryList, restoreDictionaryList, saveDictionaryList } from './engine/dictionaryList';
import { checkUserNote } from '../shared/userNote';
import { addUserFonts, listUserFonts, readUserFont, removeUserFont } from './userFonts';
import { cancelSend } from './ai/sendCancel';
import { fetchClaudeSemanticSuggest, fetchGeminiSemanticSuggest, fetchOpenAISemanticSuggest, fetchLLMEmbedding, listGeminiModels, listOpenAIModels, listClaudeModels, isApiKeyProvider, saveApiKey, hasStoredApiKey, clearApiKey } from './ai/aiServices';
import { backupApiKeys, restoreApiKeysCancel, restoreApiKeysCommit, restoreApiKeysPrepare } from './ai/apiKeyBackup';
import { exportSettings, importSettings } from './settingsTransfer';
import { createWindow, getMainWindow, saveColorMode } from './windowManager';
import { readModelCache, writeModelCache, resetModelCache } from './modelCache';
import { saveFile, exportFile, openFile, openWorkspace, getDefaultWorkspace, chooseDefaultWorkspace, renameDefaultWorkspace, resetDefaultWorkspace, snapshotOpeningWorkspace, restoreDefaultWorkspace, loadSettings, saveSettings, initAppData, getTopFiles, moveTopFilesToFolder, declineTopFilesMove, resolveMovedFiles, isSaveApproved, approveSaveFile, decodeText, keepsPath } from './fileSystem';
import { putDraft, listDrafts, deleteDraft, remapDraftPaths, readDrafts, answerDraft } from './draftStore';
import { rememberVersion, rememberHash, blockDirectWrite } from './fileVersions';
import {
  modelFileSize, readModelFileChunk, beginModelFileWrite, writeModelFileChunk, endModelFileWrite, markModelFetched,
  listModelIds, getModelFolderState, chooseModelFolder, useAppModelFolder, setListUserPlacedModels, resetModelStore,
  removeStaleModelParts
} from './embeddingModelStore';
import { getCursorBaseSize } from './cursorSize';
import { installEgressPolicy } from './net/egressPolicy';

/** Sends engine:status to the main window when it is alive. The only place that builds this payload. */
function sendEngineStatus(fields: { count: number; fileName: string; profileName: string | null; kbReady?: boolean }): void {
  const win = getMainWindow();
  if (!win || win.isDestroyed()) return;
  win.webContents.send('engine:status', {
    binReady: isRustBinaryLoaded(),
    kbReady: fields.kbReady ?? isKnowledgeReady(),
    kbFailed: isKnowledgeLoadFailed(),
    kbSlotsUsed: getSlotUseCounts().used,
    kbSlotsOut: getSlotUseCounts().out,
    count: fields.count,
    fileName: fields.fileName,
    profileName: fields.profileName
  });
}

initLogger();
// Before the lock and app ready: userData cannot move later
applyStorageRoots();
if (app.isPackaged) {
  app.commandLine.appendSwitch('disable-logging');
}
// Dev only: VECT_REMOTE_DEBUG_PORT=<port> opens Chromium remote debugging (not set in normal runs)
const remoteDebugPort = Number(process.env.VECT_REMOTE_DEBUG_PORT);
if (!app.isPackaged && Number.isInteger(remoteDebugPort) && remoteDebugPort > 0) {
  app.commandLine.appendSwitch('remote-debugging-port', String(remoteDebugPort));
}

// 1. Single Instance Lock duplicate startup prevention
let gotTheLock = app.requestSingleInstanceLock({ appVersion: app.getVersion() });
if (gotTheLock) {
  // The lock is held, so no second instance copies the same data; the copy comes before any file under userData is used.
  // After a copy userData is a new folder, so the lock is taken again on it.
  gotTheLock = retakeLockAfterCopy(finishPendingDataCopy());
}
if (!gotTheLock) {
  app.quit();
} else {
  prepareTempDir();
  void initAppData();
  app.on('second-instance', (_event, _commandLine, _workingDirectory, _additionalData) => {
    const mainWindow = getMainWindow();
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    // First, so no window, worker or main-process request can go out before the allowlist is in place
    installEgressPolicy();
    if (app.isPackaged) {
      app.setAppUserModelId('com.vectoredit.app');
    }

    await initRustEngine();
    await removeCombinedKbTempFile();
    await restoreUserNotesSlot();
    await restoreDictionaryList();
    const sendKnowledgeStatus = () => sendEngineStatus({
      count: getKnowledgeCount(),
      fileName: knowledgeSlots.map(s => s.name).join(', ') || 'No Knowledge Base',
      profileName: getActiveProfile()?.domain_name || null
    });
    searchHost.onRestart(() => void reloadAfterRestart().then(sendKnowledgeStatus));
    searchHost.onFailed(sendKnowledgeStatus);
    app.on('will-quit', () => searchHost.stop());
    // WHY not awaited: a large dictionary takes seconds, and the window must not wait for it
    if (knowledgeSlots.length > 0) void reloadCombinedKnowledgeIndex().then(sendKnowledgeStatus);
    installPermissionPolicy();

    handleTrusted('app:getVersion', () => app.getVersion());
    handleTrusted('app:getStartupStatus', () => getStartupStatus());
    handleTrusted('storage:listPlaces', () => listStoragePlaces());
    handleTrusted('storage:openPlace', (_event, key) => openStoragePlace(key));
    handleTrusted('storage:chooseSettingsPlace', () => chooseSettingsPlace(getMainWindow()));
    handleTrusted('storage:resetSettingsPlace', () => resetSettingsPlace());
    handleTrusted('storage:chooseDataRoot', () => chooseDataRootPlace(getMainWindow()));
    handleTrusted('storage:resetDataRoot', () => resetDataRootPlace());
    handleTrusted('storage:applyDataRoot', () => applyDataRootPlace());
    handleTrusted('storage:cancelDataRoot', () => cancelDataRootPlace());
    handleTrusted('storage:dataRootState', () => dataRootState());
    handleTrusted('storage:apiKeysNeedReentry', () => apiKeysNeedReentry());
    handleTrusted('storage:dataCopyFailures', () => ({ ...dataCopyFailures(), limit: MAX_COPY_ATTEMPTS }));
    handleTrusted('app:requestLogBacklog', () => exportLogBacklog());
    handleTrusted('logs:append', (_event, entries) => appendToCurrentSession(entries));
    handleTrusted('logs:saveSnapshot', (_event, entries) => saveSnapshot(entries));
    handleTrusted('logs:list', () => listSessions());
    handleTrusted('logs:read', (_event, id) => readSession(id as string));
    try {
      pruneOldSessions();
    } catch (err) {
      console.warn('[logs] could not remove old saved logs:', err);
    }
    // The app's own license plus the generated third-party notices (scripts/generate-notices.mjs); null when not bundled
    handleTrusted('app:getThirdPartyNotices', () => {
      const dirs = app.isPackaged
        ? [process.resourcesPath]
        : [app.getAppPath(), path.join(app.getAppPath(), 'build-dist')];
      const read = (name: string): string | null => {
        for (const dir of dirs) {
          try { return fs.readFileSync(path.join(dir, name), 'utf8'); } catch { /* try the next folder */ }
        }
        return null;
      };
      const license = read('LICENSE');
      const notices = read('THIRD_PARTY_NOTICES.txt');
      return license === null && notices === null ? null : [license, notices].filter(Boolean).join('\n\n');
    });

    createWindow(
      path.join(__dirname, '../preload/index.cjs'),
      process.env['ELECTRON_RENDERER_URL'] || '',
      path.join(__dirname, '../renderer/index.html')
    );

    const mainWindow = getMainWindow();
    if (mainWindow) {
      import('./autoUpdater').then(({ setupAutoUpdater }) => {
        setupAutoUpdater(mainWindow);
      }).catch(err => console.error("Failed to setup auto updater", err));
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow(
          path.join(__dirname, '../preload/index.cjs'),
          process.env['ELECTRON_RENDERER_URL'] || '',
          path.join(__dirname, '../renderer/index.html')
        );
      }
    });

    // --- File System IPC ---
    handleTrusted('app:saveFile', (_event, content, defaultName, forceDialog, openElsewhere, overwriteHeld) => saveFile(content, defaultName, forceDialog, Array.isArray(openElsewhere) ? openElsewhere.filter((p) => typeof p === 'string') : [], overwriteHeld === true));
    handleTrusted('app:exportFile', (_event, content, defaultName) => exportFile(content, defaultName));
    handleTrusted('app:openFile', () => openFile());
    handleTrusted('app:openWorkspace', () => openWorkspace());
    handleTrusted('app:getDefaultWorkspace', (_event, createIfMissing) => getDefaultWorkspace(createIfMissing));
    handleTrusted('app:chooseDefaultWorkspace', () => chooseDefaultWorkspace());
    handleTrusted('app:renameDefaultWorkspace', (_event, name: unknown) => renameDefaultWorkspace(name));
    handleTrusted('app:resetDefaultWorkspace', () => resetDefaultWorkspace());
    handleTrusted('app:snapshotDefaultWorkspace', () => snapshotOpeningWorkspace());
    handleTrusted('app:restoreDefaultWorkspace', () => restoreDefaultWorkspace());

    handleTrusted('app:getTopFiles', (_event, language: unknown) => getTopFiles(language));
    handleTrusted('app:moveTopFiles', async (_event, names: unknown, language: unknown) => {
      const result = await moveTopFilesToFolder(names, language);
      if (!('moved' in result) || !result.moved) return result;
      return { ...result, drafts: await remapDraftPaths(result.moved) };
    });
    handleTrusted('app:resolveMovedFiles', (_event, paths: unknown) => resolveMovedFiles(paths));
    handleTrusted('app:declineTopFilesMove', () => declineTopFilesMove());

    handleTrusted('draft:put', (_event, draft: unknown) => putDraft(draft, isSaveApproved));
    // A file now in another encoding gets no direct write
    const diskText = (bytes: Buffer | null | undefined) => {
      const disk = bytes ? decodeText(bytes) : null;
      return { diskContent: disk?.text ?? null, diskKeepsPath: !disk || keepsPath(disk) };
    };
    handleTrusted('draft:read', async () => (await readDrafts()).map(({ changedOnDisk, approve, approved: _approved, sourceHash, ...draft }) => {
      if (draft.filePath && draft.state === 'unreadable') blockDirectWrite(draft.filePath);
      if (draft.filePath && approve) {
        approveSaveFile(draft.filePath);
        if (sourceHash) rememberHash(draft.filePath, sourceHash);
      }
      return { ...draft, autoSave: approve, versionUnknown: !sourceHash, ...diskText(changedOnDisk) };
    }));
    handleTrusted('draft:answer', async (_event, id: unknown, choice: unknown) => {
      const next = await answerDraft(id, choice, async (filePath, chosen) => {
        const win = getMainWindow();
        if (!win) return false;
        const { response } = await dialog.showMessageBox(win, {
          type: 'question',
          message: mainT(chosen === 'disk' ? 'main_draft_read_discard' : 'main_draft_read_message'),
          detail: filePath,
          buttons: [mainT('main_draft_read_ok'), mainT('main_draft_read_cancel')],
          defaultId: 1,
          cancelId: 1,
          noLink: true
        });
        return response === 0;
      });
      if (!next?.ok || !next.draft?.filePath) return { ok: false, canceled: next?.canceled };
      // "Open both" without reading the file: only the draft comes back
      if (!next.changedOnDisk) return choice === 'both' ? { ok: true, id: next.id, autoSave: false, diskContent: null } : { ok: false };
      const disk = diskText(next.changedOnDisk);
      const autoSave = next.approve && disk.diskKeepsPath;
      rememberVersion(next.draft.filePath, next.changedOnDisk);
      if (autoSave) approveSaveFile(next.draft.filePath);
      return { ok: true, id: next.id, autoSave, ...disk };
    });
    handleTrusted('draft:list', () => listDrafts());
    handleTrusted('draft:delete', (_event, tabId: unknown, seq: unknown) => deleteDraft(tabId, seq));

    // Embedding model files (embeddingModelStore.ts): the worker names cache keys, never paths; each is checked there
    void removeStaleModelParts().catch((err) => console.warn('[models] Could not remove unfinished downloads:', err));
    handleTrusted('models:fileSize', (_event, key: unknown) => modelFileSize(key));
    handleTrusted('models:readChunk', (_event, key: unknown, offset: unknown, length: unknown) => readModelFileChunk(key, offset, length));
    handleTrusted('models:writeBegin', (_event, key: unknown) => beginModelFileWrite(key));
    handleTrusted('models:writeChunk', (_event, id: unknown, chunk: unknown) => writeModelFileChunk(id, chunk));
    handleTrusted('models:writeEnd', (_event, id: unknown, ok: unknown) => endModelFileWrite(id, ok));
    handleTrusted('models:markFetched', (_event, modelId: unknown) => markModelFetched(modelId));
    handleTrusted('models:list', () => listModelIds());
    handleTrusted('models:getFolder', () => getModelFolderState());
    handleTrusted('models:chooseFolder', () => chooseModelFolder());
    handleTrusted('models:useAppFolder', () => useAppModelFolder());
    handleTrusted('models:setListUserPlaced', (_event, on: unknown) => setListUserPlacedModels(on));
    handleTrusted('models:reset', () => resetModelStore());

    handleTrusted('app:loadSettings', () => loadSettings());
    handleTrusted('app:saveSettings', (_event, settings) => saveSettings(settings));

    // --- AI Suggest IPC ---
    // Keys are never taken from the renderer: every request reads the encrypted key stored in the main process.
    // A send can carry a requestId, so the chat window can stop it with app:cancelAiSend while it waits for its reply
    handleTrusted('app:claudeSemanticSuggest', (_event, payload) => fetchClaudeSemanticSuggest(payload.prompt, undefined, payload.model, payload.requestId));
    handleTrusted('app:geminiSemanticSuggest', (_event, payload) => fetchGeminiSemanticSuggest(payload.prompt, undefined, payload.model, payload.requestId));
    handleTrusted('app:cancelAiSend', (_event, requestId: unknown) => cancelSend(requestId));
    handleTrusted('app:saveApiKey', (_event, provider: unknown, apiKey: string) =>
      isApiKeyProvider(provider) ? saveApiKey(provider, apiKey) : { success: false, error: 'Unknown provider.' });
    handleTrusted('app:hasApiKey', (_event, provider: unknown) => isApiKeyProvider(provider) ? hasStoredApiKey(provider) : false);
    handleTrusted('app:clearApiKey', (_event, provider: unknown) =>
      isApiKeyProvider(provider) ? clearApiKey(provider) : { success: false, error: 'Unknown provider.' });
    handleTrusted('app:backupApiKeys', (_event, passphrase: unknown) => backupApiKeys(passphrase));
    handleTrusted('app:restoreApiKeysPrepare', (_event, passphrase: unknown) => restoreApiKeysPrepare(passphrase));
    handleTrusted('app:restoreApiKeysCommit', () => restoreApiKeysCommit());
    handleTrusted('app:restoreApiKeysCancel', () => restoreApiKeysCancel());
    handleTrusted('app:exportSettings', (_event, settings: unknown) => exportSettings(settings));
    handleTrusted('app:importSettings', () => importSettings());
    handleTrusted('fonts:list', () => listUserFonts());
    handleTrusted('fonts:add', () => addUserFonts());
    handleTrusted('fonts:read', (_event, file: unknown) => readUserFont(file));
    handleTrusted('fonts:remove', (_event, file: unknown) => removeUserFont(file));
    handleTrusted('app:getCursorBaseSize', () => getCursorBaseSize());
    handleTrusted('app:listGeminiModels', (_event, apiKey?: string) => listGeminiModels(apiKey));
    handleTrusted('app:readModelCache', () => readModelCache());
    handleTrusted('app:writeModelCache', (_event, list: unknown) => writeModelCache(list));
    handleTrusted('app:resetModelCache', () => resetModelCache());
    handleTrusted('app:listOpenAIModels', (_event, apiKey?: string) => listOpenAIModels(apiKey));
    handleTrusted('app:listClaudeModels', (_event, apiKey?: string) => listClaudeModels(apiKey));
    handleTrusted('app:openaiSemanticSuggest', (_event, payload) => fetchOpenAISemanticSuggest(payload.prompt, undefined, payload.model, payload.requestId));
    // LLM-as-Embedding: converts text → pseudo-vector via LLM response
    handleTrusted('app:llmEmbedding', (_event, payload) =>
      fetchLLMEmbedding(payload.text, payload.provider, payload.model, undefined, payload.dimensions)
    );

    // --- Engine IPC ---
    handleTrusted('engine:search', async (_event, input: unknown) => {
      try {
        const request = checkSearchRequest(input);
        const answer = await searchHost.request('search', { request });
        return { success: true, ...answer, alerts: guidelineAlerts(getActiveProfile(), request.text) };
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    });

    // The renderer announces the selected embedding model: it is loaded into the search process, and the vectors follow it
    handleTrusted('engine:setEmbeddingModel', async (_event, modelId: string, allowTruncation?: boolean) => {
      if (typeof modelId !== 'string' || !modelId) return { success: false };
      setActiveEmbeddingModel(modelId, allowTruncation !== false);
      const result = await applyEmbeddingModel();
      return { success: true, slots: slotsForRenderer(), ...result };
    });


    // --- Multi-Slot Knowledge & Goal Profile IPC Handlers ---
    // Header only (domain, version, dimension, ...): the entries are never sent to the sidebar.
    // An encrypted (.venc) slot shows its header only while its password is held in memory.
    handleTrusted('engine:getSlotInfo', async (_event, slotId: string) => {
      const slot = knowledgeSlots.find((s) => s.id === slotId);
      if (!slot) return { success: false, error: 'Slot not found' };
      const isVenc = slot.filePath.endsWith('.venc');
      if (isVenc && !slot.vencPassword) {
        return { success: true, encrypted: true, itemCount: slot.itemCount };
      }
      try {
        if (isPackagePath(slot.filePath)) {
          return { success: true, encrypted: false, itemCount: slot.itemCount, ...(await readV4Info(slot.filePath)) };
        }
        const raw = await fsPromises.readFile(slot.filePath);
        const vault = getVault();
        const payload = isVenc && vault
          ? await vault.decryptKnowledgeBase(raw, slot.vencPassword as string)
          : JSON.parse(raw.toString('utf-8'));
        return {
          success: true,
          encrypted: isVenc,
          itemCount: slot.itemCount,
          header: readSlotInfoHeader(payload, getSlotVectorProfileId(slot.id)),
        };
      } catch (err: any) {
        if (err instanceof V4PackageError) return { success: false, errorCode: err.errorCode, errorParams: err.errorParams, error: err.message };
        return { success: false, error: err?.message || 'Could not read the file' };
      }
    });

    handleTrusted('engine:getSemanticState', () => {
      return {
        activeGoal: getActiveProfile(),
        slots: slotsForRenderer(),
        totalItems: getKnowledgeCount()
      };
    });

    handleTrusted('engine:setGoalProfile', async (_event, customPath?: string) => {
      const mainWindow = getMainWindow();
      if (!mainWindow) return { success: false, error: 'No main window' };
      try {
        let targetPath = customPath;
        if (!targetPath) {
          const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
            title: mainT('main_dialog_goal_profile'),
            filters: [{ name: 'Profile JSON Files', extensions: ['json'] }, { name: 'All Files', extensions: ['*'] }],
            properties: ['openFile']
          });
          if (canceled || !filePaths || filePaths.length === 0) return { success: false, canceled: true };
          targetPath = filePaths[0];
        }

        const loaded = await loadProfileFile(targetPath);
        if (!loaded) return { success: false, error: 'Failed to parse profile JSON' };

        setActiveProfile(loaded);

        sendEngineStatus({
          count: getKnowledgeCount(),
          fileName: knowledgeSlots.map(s => s.name).join(', ') || 'No Knowledge Base',
          profileName: getActiveProfile()?.domain_name || getActiveProfile()?.profile_id || null
        });

        return { success: true, goal: getActiveProfile(), filePath: targetPath };
      } catch (err: any) {
        console.error('[App] Failed to set goal profile:', err);
        return { success: false, error: err.message };
      }
    });

    // WHY a switch, not a removal: .venc is out of this release (owner decision), and the password and decryption path stays for later
    const VENC_SUPPORTED: boolean = false;

    handleTrusted('engine:addKnowledgeSlot', async (_event, customPath?: string, vencPassword?: string, requestedMode?: ImportMode) => {
      const mainWindow = getMainWindow();
      if (!mainWindow) return { success: false, error: 'No main window' };
      try {
        let targetPath = customPath;
        const filePathsToProcess: string[] = [];

        if (!targetPath) {
          // Start in the current workspace's knowledge folder; undefined when it does not exist yet
          const ws = await getDefaultWorkspace();
          const kbFolder = ws.success && ws.path ? knowledgeDir(ws.path) : '';
          const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
            title: mainT('main_dialog_add_slot'),
            defaultPath: kbFolder && fs.existsSync(kbFolder) ? kbFolder : undefined,
            filters: [
              { name: 'JSON Knowledge Base', extensions: ['json'] },
              { name: 'All Files', extensions: ['*'] }
            ],
            properties: ['openFile', 'multiSelections']
          });
          if (canceled || !filePaths || filePaths.length === 0) return { success: false, canceled: true };
          filePathsToProcess.push(...filePaths);
        } else {
          // A dropped or passed path is accepted only for knowledge base file types
          // WHY .venc passes: it is refused below with its own message instead of "unsupported file type"
          if (!/\.(json|venc)$/i.test(targetPath)) return { success: false, error: 'Unsupported file type' };
          filePathsToProcess.push(targetPath);
        }

        const _vault = getVault();
        // Asked once, at the first file that can be loaded; the renderer passes it back for a retry or the next dropped file
        let importMode: ImportMode | null = isImportMode(requestedMode) ? requestedMode : null;
        let workspace = '';
        let added = 0;
        let leftOut = 0;
        let copyError = '';
        // The path to load; null leaves the file out (name clash or failed copy), 'cancel' ends the import
        const place = async (source: string, kind: 'profile' | 'knowledge') => {
          importMode ??= await askImportMode(mainWindow);
          if (!importMode) return 'cancel' as const;
          try {
            if (importMode === 'copy' && !workspace) {
              const ws = await getDefaultWorkspace(true);
              if (!ws.success) throw new Error(ws.error);
              workspace = ws.path as string;
            }
            const target = await placeImportedFile(mainWindow, source, kind, importMode, workspace);
            if (target) added++;
            else leftOut++;
            return target;
          } catch (err: any) {
            console.error('[App] Failed to copy an imported file:', err);
            copyError = `${path.basename(source)}: ${err?.message || err}`;
            leftOut++;
            return null;
          }
        };

        // WHY collected, not returned at once: one refused file must not keep the other chosen files out
        const refused: { errorCode: string; errorParams: Record<string, string>; error: string }[] = [];
        // Source folder by the folder a package was copied to: it is not parsed twice
        const copiedFrom = new Map<string, string>();
        // WHY collected too: an encrypted file without a password must not end the walk over the files after it
        const locked: string[] = [];

        for (const chosen of filePathsToProcess) {
          // A package is chosen by its manifest.json; the slot and the copy are the whole folder
          const fp = packageDirOf(chosen);
          if (!getActiveProfile() && (await detectFileKind(fp)) === 'profile') {
            const placed = await place(fp, 'profile');
            if (placed === 'cancel') return { success: false, canceled: true, refused };
            if (!placed) continue;
            const profile = await loadProfileFile(placed);
            setActiveProfile(profile);
            continue;
          }

          const base = path.basename(fp);
          const slotId = `slot_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
          const isVenc = fp.endsWith('.venc');

          if (isVenc && !VENC_SUPPORTED) {
            refused.push({ errorCode: 'error_venc_unsupported', errorParams: {}, error: mainT('error_venc_unsupported') });
            continue;
          }

          let resolvedPassword = vencPassword;
          if (isVenc && !resolvedPassword) {
            locked.push(fp);
            continue;
          }

          let count = 0;
          let textOnly = false;
          if (isPackagePath(fp)) {
            try {
              ({ count } = await checkPackage(fp));
            } catch (e: any) {
              if (e instanceof V4PackageError) {
                refused.push({ errorCode: e.errorCode, errorParams: e.errorParams, error: e.message });
                continue;
              }
              refused.push({ errorCode: 'error_slot_add', errorParams: { message: e?.message || String(e) }, error: e?.message || String(e) });
              continue;
            }
            const problem = count ? null : checkKnowledgeItems(base, [], 0, false);
            if (problem) {
              refused.push(problem);
              continue;
            }
          } else {
            let arr: any[] = [];
            let skippedNoVector = 0;
            try {
              let normalized: { items: any[]; skipped: number; textOnly: boolean } | null = null;
              if (isVenc && _vault && resolvedPassword) {
                // WHY the path only: nothing about a password goes to a log, not even its length
                console.log(`[App] Decrypting ${fp}`);
                const rawBuf = await fsPromises.readFile(fp);
                normalized = normalizeKbPayload(await _vault.decryptKnowledgeBase(rawBuf, resolvedPassword));
              } else if (!isVenc) {
                normalized = (await loadKnowledgeJson(fp)).normalized;
              }
              if (normalized) {
                arr = normalized.items;
                skippedNoVector = normalized.skipped;
                textOnly = normalized.textOnly;
              }
            } catch (e) {
              arr = [];
            }

            const problem = checkKnowledgeItems(base, arr, skippedNoVector, textOnly);
            if (problem) {
              refused.push(problem);
              continue;
            }
            count = arr.length;
          }

          const placed = await place(fp, 'knowledge');
          if (placed === 'cancel') return { success: false, canceled: true, refused };
          if (!placed) continue;
          copiedFrom.set(placed, fp);
          // WHY removed first: a row that could not be read (missing, or waiting for its password) is replaced
          const stale = knowledgeSlots.findIndex((s) => s.filePath === placed && s.compat?.state === 'unreadable');
          if (stale !== -1) knowledgeSlots.splice(stale, 1);

          knowledgeSlots.push({
            id: slotId,
            name: path.basename(placed),
            filePath: placed,
            itemCount: count,
            textOnly,
            ...(isVenc && resolvedPassword ? { vencPassword: resolvedPassword } : {})
          });
        }

        const copyFailure = copyError ? { errorCode: 'error_slot_add', errorParams: { message: copyError }, error: copyError } : null;
        // WHY before the failure replies: the other results travel along, and the passwords are still asked
        if (added === 0 && locked.length > 0) return { success: false, ...lockedFields(locked, importMode), error: 'Password required for encrypted file', copyFailure, refused };
        if (added === 0 && refused.length > 0) return { success: false, ...refused[0], refused: copyFailure ? [...refused, copyFailure] : refused };
        if (added === 0 && leftOut > 0) {
          // WHY importMode here: it tells a canceled file apart from a canceled "copy or link" question, which ends the import
          return copyFailure ? { success: false, ...copyFailure } : { success: false, canceled: true, importMode };
        }

        await saveDictionaryList();
        const totalCount = await reloadCombinedKnowledgeIndex(copiedFrom);

        sendEngineStatus({
          count: totalCount,
          fileName: knowledgeSlots.map(s => s.name).join(', '),
          profileName: getActiveProfile()?.domain_name || null
        });

        return { success: true, slots: slotsForRenderer(), totalCount, activeGoal: getActiveProfile(), importMode, copyFailure, refused, ...lockedFields(locked, importMode) };
      } catch (err: any) {
        console.error('[App] Failed to add knowledge slot:', err);
        return { success: false, error: err.message };
      } finally {
        dropCheckedPackages();
      }
    });

    // One note from a selection in the editor: the search process makes its vector, the main process stores it in the user notes slot
    handleTrusted('engine:addUserNote', async (_event, note: { name: string; definition: string }) => {
      try {
        const checked = checkUserNote({ name: note?.name, definition: note?.definition });
        // WHY this one passes: there is no vector yet
        if (!checked.ok && checked.errorCode !== 'error_user_note_no_vector') return { success: false, errorCode: checked.errorCode };
        const name = note.name.trim();
        const definition = note.definition.trim();
        const embedded = await searchHost.request('embed', { text: `${name}: ${definition}` }).catch(() => null);
        if (!embedded) return { success: false, errorCode: 'error_user_note_embed' };
        const saved = await saveUserNote({ name, definition, vector: embedded.vector, modelId: embedded.modelId });
        if (!saved.ok) return { success: false, errorCode: saved.errorCode };
        const totalCount = await reloadCombinedKnowledgeIndex();
        sendEngineStatus({
          count: totalCount,
          fileName: knowledgeSlots.map(s => s.name).join(', '),
          profileName: getActiveProfile()?.domain_name || null
        });
        return { success: true, slots: slotsForRenderer(), totalCount, noteCount: saved.count };
      } catch (err: any) {
        console.error('[App] Failed to save user note:', err);
        return { success: false, error: err.message };
      }
    });

    handleTrusted('engine:removeKnowledgeSlot', async (_event, slotId: string) => {
      const idx = knowledgeSlots.findIndex(s => s.id === slotId);
      if (idx !== -1) {
        const removed = knowledgeSlots.splice(idx, 1)[0];
        console.log(`[App] Removed knowledge slot: ${removed.name}`);
        await saveDictionaryList();
        const totalCount = await reloadCombinedKnowledgeIndex();
        return { success: true, slots: slotsForRenderer(), totalCount };
      }
      return { success: false, error: 'Slot not found' };
    });

    handleTrusted('engine:clearAllKnowledgeSlots', async (_event, toFirstStart?: boolean) => {
      if (toFirstStart === true) {
        await resetDictionaryList();
      } else {
        clearKnowledgeSlots();
        await saveDictionaryList();
      }
      const totalCount = await reloadCombinedKnowledgeIndex();
      sendEngineStatus({
        count: totalCount,
        fileName: knowledgeSlots.map(s => s.name).join(', ') || 'No Knowledge Base',
        profileName: getActiveProfile()?.domain_name || null
      });
      return { success: true, slots: slotsForRenderer(), totalCount };
    });

    handleTrusted('engine:resetGoalProfile', () => {
      resetActiveProfile();
      sendEngineStatus({
        count: getKnowledgeCount(),
        fileName: knowledgeSlots.map(s => s.name).join(', ') || 'No Knowledge Base',
        profileName: null
      });
      return { success: true, goal: null };
    });

    handleTrusted('engine:getActiveDictName', () => {
      return knowledgeSlots.map(s => s.name).join(', ');
    });

    handleTrusted('engine:getActiveProfile', () => getActiveProfile());

    handleTrusted('engine:importKnowledgeBase', async (_event, customPaths?: string[]) => {
      const mainWindow = getMainWindow();
      if (!mainWindow) return { success: false, error: 'No main window' };
      const engine = getEngine();
      if (!engine) return { success: false, error: 'Engine not loaded' };
      try {
        // Dropped files skip the dialog; only .json files are accepted from a drop
        const dropped = Array.isArray(customPaths) ? customPaths.filter((p) => typeof p === 'string' && p.toLowerCase().endsWith('.json')) : [];
        let filePaths: string[] = dropped;

        if (dropped.length === 0) {
          const ws = await getDefaultWorkspace(true);
          const defaultWorkspace = ws.path;

          const picked = await dialog.showOpenDialog(mainWindow, {
            title: mainT('main_dialog_import_dict'),
            defaultPath: defaultWorkspace,
            filters: [{ name: 'JSON Files', extensions: ['json'] }, { name: 'All Files', extensions: ['*'] }],
            properties: ['openFile', 'multiSelections']
          });

          if (picked.canceled || !picked.filePaths || picked.filePaths.length === 0) return { success: false, canceled: true };
          filePaths = picked.filePaths;
        }

        // Encrypted files are not supported in this release. Refuse before the current slots are cleared.
        if (filePaths.some((p) => p.toLowerCase().endsWith('.venc'))) {
          return { success: false, encrypted: true, error: mainT('error_venc_unsupported') };
        }

        // Every file is checked before anything is asked or copied
        const files: ImportFile[] = [];
        const copiedFrom = new Map<string, string>();
        for (const chosen of filePaths) {
          const source = packageDirOf(chosen);
          const kind = await detectFileKind(source);
          if (kind === 'knowledge') {
            let normalized: { items: any[]; skipped: number; textOnly: boolean } = { items: [], skipped: 0, textOnly: false };
            let problem = null;
            try {
              if (isPackagePath(source)) {
                const { count } = await checkPackage(source);
                if (!count) problem = checkKnowledgeItems(path.basename(source), [], 0, false);
              } else {
                normalized = (await loadKnowledgeJson(source)).normalized;
                problem = checkKnowledgeItems(path.basename(source), normalized.items, normalized.skipped, normalized.textOnly);
              }
            } catch (e: any) {
              if (e instanceof V4PackageError) return { success: false, errorCode: e.errorCode, errorParams: e.errorParams, error: e.message };
              if (isPackagePath(source)) return { success: false, error: e?.message || String(e) };
              problem = checkKnowledgeItems(path.basename(source), [], 0, false);
            }
            if (problem) return { success: false, ...problem };
          }
          files.push({ source, kind });
        }

        const mode = await askImportMode(mainWindow);
        if (!mode) return { success: false, canceled: true };
        // Needed in both modes: the guideline lookup also searches the workspace collection
        const ws = await getDefaultWorkspace(true);
        if (mode === 'copy' && !ws.success) return { success: false, error: ws.error };
        const workspace = ws.path ?? '';
        // Every file is placed before the current slots are cleared, so a cancel or a failed copy keeps them
        const placedFiles = await placeImportedFiles(mainWindow, files, mode, workspace);
        if (!placedFiles) return { success: false, canceled: true };

        const shipped = bundledSlots();
        clearKnowledgeSlots();
        for (const { source, target } of placedFiles) copiedFrom.set(target, source);

        for (const { source, target: fp, kind } of placedFiles) {
          if (kind === 'profile') {
            const profile = await loadProfileFile(fp);
            setActiveProfile(profile);
            continue;
          }
          const base = path.basename(fp);
          const slotId = `slot_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
          let count = 0;
          let textOnly = false;
          try {
            // A package gets its count when it is loaded
            if (!isPackagePath(fp)) {
              const { normalized } = await loadKnowledgeJson(fp);
              count = normalized.items.length;
              textOnly = normalized.textOnly;
            }
          } catch (e) { }

          knowledgeSlots.push({ id: slotId, name: base, filePath: fp, itemCount: count, textOnly });

          // A package folder has no companion guideline by name
          if (!getActiveProfile() && !isPackagePath(fp)) {
            // After a copy the guideline may still lie next to the original only
            const guidelineDirs = workspace ? [guidelinesDir(workspace)] : [];
            const companionProf = resolveProfilePathForKb(fp, guidelineDirs, source) ?? resolveProfilePathForKb(source);
            if (companionProf) {
              const profile = await loadProfileFile(companionProf);
              setActiveProfile(profile);
            }
          }
        }

        // An import of the bundled folder itself has made its slot already
        knowledgeSlots.push(...shipped.filter((s) => !knowledgeSlots.some((k) => k.filePath === s.filePath)));
        await saveDictionaryList();
        const totalCount = await reloadCombinedKnowledgeIndex(copiedFrom);

        sendEngineStatus({
          count: totalCount,
          fileName: knowledgeSlots.map(s => s.name).join(', '),
          profileName: getActiveProfile()?.domain_name || null
        });

        return {
          success: true,
          fileName: knowledgeSlots.map(s => s.name).join(', '),
          profileName: getActiveProfile()?.domain_name || null,
          count: totalCount,
          slots: slotsForRenderer()
        };
      } catch (err: any) {
        console.error('[App] Failed to import knowledge base:', err);
        return { success: false, error: err.message };
      } finally {
        dropCheckedPackages();
      }
    });

    handleTrusted('app:setColorMode', (_event, mode: unknown) => {
      if (mode !== 'system' && mode !== 'light' && mode !== 'dark') return { success: false };
      try {
        saveColorMode(mode);
        return { success: true };
      } catch {
        return { success: false };
      }
    });

    handleTrusted('app:setTitleBarOverlay', async (_event, options: { color: string; symbolColor: string; height?: number }) => {
      try {
        const mainWindow = getMainWindow();
        if (mainWindow && process.platform === 'win32') {
          mainWindow.setTitleBarOverlay({
            color: options.color,
            symbolColor: options.symbolColor,
            height: options.height ?? 38
          });
        }
        return { success: true };
      } catch (err: any) {
        console.warn('[App] Could not update titleBarOverlay:', err);
        return { success: false, error: err.message };
      }
    });

    handleTrusted('app:clearCache', async () => {
      try {
        await session.defaultSession.clearCache();
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    });

    handleTrusted('app:restart', () => {
      app.relaunch();
      app.exit(0);
    });

    handleTrusted('app:validateDocument', async (_event, text: string) => {
      return handleValidateDocument({ text });
    });

    handleTrusted('app:openExternal', async (_event, url) => {
      try {
        const parsed = new URL(url);
        if (!['https:', 'http:'].includes(parsed.protocol)) {
          console.warn('[Security] Rejected non-http(s) scheme in app:openExternal:', url);
          return { success: false, error: 'Only http and https protocols are allowed' };
        }
        await shell.openExternal(url);
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    });

    handleTrusted('engine:getEngineStatus', async () => {
      return {
        binReady: isRustBinaryLoaded(),
        kbReady: isKnowledgeReady(),
        kbFailed: isKnowledgeLoadFailed(),
        kbSlotsUsed: getSlotUseCounts().used,
        kbSlotsOut: getSlotUseCounts().out,
        count: getKnowledgeCount(),
        fileName: knowledgeSlots.map(s => s.name).join(', ') || 'No Knowledge Base',
        profileName: getActiveProfile()?.domain_name || null
      }
    });
  });
}


app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
