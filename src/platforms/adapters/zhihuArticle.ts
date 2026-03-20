import type { PlatformAdapterOverrides } from '../types';
import type { PlatformConfig } from '@/shared/types';
import { waitForElement, setInputValue } from '@/content/domHelpers';

/**
 * Zhihu article editor uses a custom rich text editor.
 */
export const zhihuOverrides: PlatformAdapterOverrides = {
  async fillContent(config: PlatformConfig, content: string, title?: string) {
    if (title && config.selectors.titleInput) {
      const titleEl = await waitForElement(config.selectors.titleInput, 5000);
      if (titleEl instanceof HTMLTextAreaElement) {
        setInputValue(titleEl, title);
      }
    }

    const editor = await waitForElement(config.selectors.contentArea, 5000);
    if (editor instanceof HTMLElement) {
      editor.focus();
      const paragraphs = content.split('\n').filter(Boolean);
      const html = paragraphs.map((p) => `<p>${p}</p>`).join('');
      editor.innerHTML = html;
      editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    }
  },
};
