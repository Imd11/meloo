import type { PlatformAdapterOverrides } from '../types';
import type { PlatformConfig } from '@/shared/types';
import { waitForElement, setInputValue } from '@/content/domHelpers';

/**
 * WeChat Official Account article editor uses a rich text editor.
 * This adapter handles the special interaction required.
 */
export const wechatOverrides: PlatformAdapterOverrides = {
  async fillContent(config: PlatformConfig, content: string, title?: string) {
    if (title && config.selectors.titleInput) {
      const titleEl = await waitForElement(config.selectors.titleInput, 5000);
      if (titleEl instanceof HTMLInputElement) {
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
