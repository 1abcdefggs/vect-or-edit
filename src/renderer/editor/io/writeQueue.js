/** The file writes of each tab run one after another; they can be held back while another tab takes its path. */
export const pendingWrites = new Map();

export function queueWrite(tabId, job) {
  const next = (pendingWrites.get(tabId) || Promise.resolve()).then(job);
  pendingWrites.set(tabId, next);
  const forget = () => {
    if (pendingWrites.get(tabId) === next) pendingWrites.delete(tabId);
  };
  next.then(forget, forget);
  return next;
}

/** Resolves, once the writes of these tabs under way have ended, to the function that lets later ones go. */
export async function holdWritesOf(heldTabs) {
  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  const running = heldTabs.map((tab) => pendingWrites.get(tab.id));
  heldTabs.forEach((tab) => queueWrite(tab.id, () => gate).catch(() => {}));
  await Promise.allSettled(running);
  return open;
}
