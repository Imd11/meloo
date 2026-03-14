import { describe, it, expect } from 'vitest';
import { dataUrlToFile } from './domHelpers';

describe('domHelpers', () => {
  describe('dataUrlToFile', () => {
    it('converts a data URL to a File with correct mime type', () => {
      const dataUrl = 'data:image/png;base64,iVBORw0KGgo=';
      const file = dataUrlToFile(dataUrl, 'test.png');
      expect(file.name).toBe('test.png');
      expect(file.type).toBe('image/png');
      expect(file.size).toBeGreaterThan(0);
    });
  });
});
