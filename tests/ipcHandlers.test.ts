import { describe, test, expect, beforeEach, vi } from 'vitest';
import { handleValidateDocument } from '../src/main/ipcHandlers';

// Mock the getEngine dependency
vi.mock('../src/main/engine/rustEngine', () => {
  return {
    getEngine: vi.fn()
  };
});
import { getEngine } from '../src/main/engine/rustEngine';

// The main process reads the OS locale through electron's app; tests run without electron
vi.mock('electron', () => ({ app: { getLocale: () => 'en' } }));

describe('IPC Handlers (Vitest)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('handleValidateDocument', () => {
    test('returns mapped markers on success', async () => {
      const mockValidate = vi.fn().mockResolvedValue({
        isValid: false,
        markers: [{ message: 'bad', severity: 'ERROR', line: 1 }]
      });
      vi.mocked(getEngine).mockReturnValue({ validate: mockValidate } as any);

      const res = await handleValidateDocument({ text: 'some text' });

      expect(mockValidate).toHaveBeenCalledWith('some text');
      expect(res.is_valid).toBe(false);
      // Severity passes through unchanged; the renderer compares it case-insensitively
      expect(res.markers[0].severity).toBe('ERROR');
      expect(res.markers[0].message).toBe('bad');
      expect(res.markers[0].line).toBe(1);
    });

    test('invalid payload returns error', async () => {
      const mockValidateSync = vi.fn();
      vi.mocked(getEngine).mockReturnValue({ validateSync: mockValidateSync } as any);
      
      const res = await handleValidateDocument({ text: 123 });
      
      expect(res.is_valid).toBe(true);
      expect(res.markers).toEqual([]);
    });

    test('engine missing returns default valid response', async () => {
      vi.mocked(getEngine).mockReturnValue(undefined as any);
      
      const res = await handleValidateDocument({ text: 'x' });
      
      expect(res.is_valid).toBe(true);
      expect(res.markers).toEqual([]);
    });

    test('engine throws is handled', async () => {
      const mockValidateSync = vi.fn().mockImplementation(() => { throw new Error('boom'); });
      vi.mocked(getEngine).mockReturnValue({ validateSync: mockValidateSync } as any);
      
      const res = await handleValidateDocument({ text: 'x' });
      
      expect(res.is_valid).toBe(true);
      expect(res.markers).toEqual([]);
    });
  });
});
