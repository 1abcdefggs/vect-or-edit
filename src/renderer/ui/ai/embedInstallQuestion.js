// The question asked before the embedding model is installed: what is downloaded, from where, and where it is stored.
import { t } from '../../core/i18n.js';
import { openExternalUrl } from '../../core/externalActions.js';
import { getActiveModelId, getDownloadedModelIds, getEmbeddingModel, modelChoiceSettled } from '../../search/embeddingModels.js';
import { MODEL_WEIGHTS_FILE, REQUIRED_MODEL_FILES, modelFileUrl, modelPageUrl } from '../../../shared/modelFileKey';
import { showChoiceModal } from '../notifications/confirmModal.js';

/**
 * What the question shows about a model.
 * WHY built from modelFileKey: the worker's downloads are read with the same rule, so the shown address is the real one.
 * @param {string} model
 * @param {{ sizeMB?: number | null, isDownloaded: boolean }} known
 */
export function installFacts(model, { sizeMB, isDownloaded }) {
  if (isDownloaded) return { model, download: null };
  return {
    model,
    download: { url: modelFileUrl(model, MODEL_WEIGHTS_FILE), page: modelPageUrl(model), sizeMB: sizeMB ?? null, otherFiles: REQUIRED_MODEL_FILES.length - 1 }
  };
}

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function actionButton(text, onClick) {
  const button = el('button', '', text);
  button.type = 'button';
  button.addEventListener('click', () => onClick(button));
  // WHY: the question takes Enter anywhere as its yes; on this button it must only press the button
  button.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.stopPropagation(); });
  return button;
}

async function copyUrl(url, button) {
  try {
    await navigator.clipboard.writeText(url);
    button.textContent = t('msg_copied');
  } catch (err) {
    // The address can still be selected and copied by hand
    console.warn('Could not copy the address', err);
  }
}

function factList({ model, download }, folder) {
  const list = el('dl', 'install-facts');
  const row = (key, ...content) => list.append(el('dt', '', t(key)), el('dd', '', ...content));
  row('setup_ai_fact_model', el('div', 'install-facts__path', model));
  if (download) {
    const { url, page, sizeMB, otherFiles } = download;
    row('embed_install_from',
      el('div', 'install-facts__path', url),
      el('div', 'install-facts__note', t(sizeMB ? 'embed_install_files' : 'embed_install_files_no_size', { size: sizeMB, count: otherFiles })),
      el('div', 'install-facts__actions',
        actionButton(t('embed_install_copy'), (button) => copyUrl(url, button)),
        actionButton(t('embed_install_page'), () => openExternalUrl(page))));
  }
  row('setup_ai_fact_place', el('div', 'install-facts__path', folder));
  return list;
}

/** Asks whether to install the model that an install would fetch now. @returns {Promise<boolean>} */
export async function askEmbedInstall() {
  // WHY first: which model this install stays on is known only once the downloaded models are listed
  await modelChoiceSettled;
  const model = getActiveModelId();
  const state = await window.engineAPI?.getModelFolder?.().catch(() => null);
  const facts = installFacts(model, { sizeMB: getEmbeddingModel(model)?.sizeMB, isDownloaded: getDownloadedModelIds().has(model) });
  const answer = await showChoiceModal({
    message: t('embed_install_confirm'),
    content: factList(facts, state?.path || t('setup_ai_fact_place_browser')),
    cancelText: t('common_cancel'),
    type: 'info',
    choices: [{ id: 'install', text: t('btn_confirm'), primary: true }]
  });
  return answer === 'install';
}
