import { i18n } from '../../core/i18n.js';

export async function saveTextToFile(text, defaultFileName = 'document.txt', defaultExtension = 'txt') {
  const isTxt = defaultExtension === 'txt';
  if (window.engineAPI && window.engineAPI.exportFile) {
    try {
      // exportFile always shows the save dialog, so an export always asks the user for the place
      const result = await window.engineAPI.exportFile(text, defaultFileName);
      return result;
    } catch (err) {
      console.error(i18n.save_failed || "Save failed:", err);
      return { success: false, error: err.message };
    }
  } else {
    // Browser fallback
    const mimeType = isTxt ? 'text/plain;charset=utf-8' : 'text/markdown;charset=utf-8';
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultFileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
    return { success: true };
  }
}
