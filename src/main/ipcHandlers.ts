import { getEngine } from './engine/rustEngine';

export async function handleValidateDocument(payload: any) {
  try {
    const engine = getEngine();
    if (!engine || typeof engine.validate !== 'function') {
      return { is_valid: true, markers: [] };
    }
    const { text } = payload ?? {};
    if (typeof text !== 'string') {
      throw new TypeError('validateDocument requires text string');
    }

    // The async binding runs off the Node main thread, so a long document does not freeze the app.
    // The engine reports line numbers only; the renderer decides the column range from the model.
    const result = await engine.validate(text);

    return {
      is_valid: result.isValid ?? (result as any).is_valid,
      markers: (result.markers || []).map((m: any) => ({
        line: m.line || 1,
        message: m.message,
        severity: m.severity,
      }))
    };
  } catch (err: any) {
    console.error("[Main] Validation error:", err);
    return { is_valid: true, markers: [] };
  }
}
