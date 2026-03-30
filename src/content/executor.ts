import type { PlatformConfig } from '@/shared/types';
import type { BackgroundToContentMessage, ContentToBackgroundMessage } from '@/shared/messages';
import { waitForElement, setInputValue, setContentEditableValue, clickElement, dataUrlToFile } from './domHelpers';
import { injectFiles } from './mediaInjector';

const isVisible = (el: Element): el is HTMLElement => {
  if (!(el instanceof HTMLElement)) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
};

const injectFilesIntoInput = (
  input: HTMLInputElement,
  dataUrls: readonly string[],
  filenamePrefix: string,
  extension: string,
): void => {
  const files = dataUrls.map((url, i) => dataUrlToFile(url, `${filenamePrefix}-${i}.${extension}`));
  const dt = new DataTransfer();
  files.forEach((file) => dt.items.add(file));
  input.files = dt.files;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

const dispatchNativeClick = (target: HTMLElement): void => {
  target.scrollIntoView({ block: 'center', behavior: 'instant' });
  target.focus();
  const rect = target.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
  target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
  target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
  target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
  target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
  target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
  target.click();
};

const uploadWechatPostPrimaryImage = async (
  dataUrl: string,
): Promise<void> => {
  const findCoverContainer = (): HTMLElement | null => {
    const exact = Array.from(document.querySelectorAll('.image-selector__add, div, button, span'))
      .find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        return /选择或拖拽图片\s*到此处/.test((candidate.innerText || candidate.textContent || '').replace(/\s+/g, ''));
      });
    return exact ?? null;
  };

  const resolveContext = (container: HTMLElement | null): {
    container: HTMLElement;
    localUploadButton: HTMLElement | null;
    localUploadInput: HTMLInputElement | null;
  } | null => {
    if (!container) return null;
    const localUploadButton = Array.from(container.querySelectorAll('a, button, span, div, li'))
      .find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        return /本地上传/.test(candidate.innerText || candidate.textContent || '');
      }) ?? null;

    const localUploadInput =
      (container.querySelector('.weui-desktop-upload input[type="file"]') as HTMLInputElement | null)
      ?? (container.querySelector('input[type="file"]') as HTMLInputElement | null);

    return {
      container,
      localUploadButton,
      localUploadInput: localUploadInput && !localUploadInput.disabled ? localUploadInput : null,
    };
  };

  const hasImageInContainer = (container: HTMLElement): boolean => {
    if (container.querySelector('img, canvas, video')) return true;

    const previewLike = container.querySelector(
      '[class*="preview"], [class*="thumb"], [class*="cover"], [class*="image-item"], [class*="upload-img"], [style*="background-image"]',
    );
    if (previewLike instanceof HTMLElement && isVisible(previewLike)) return true;

    const placeholder = Array.from(container.querySelectorAll('span, div'))
      .find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement)) return false;
        const text = (candidate.innerText || candidate.textContent || '').replace(/\s+/g, '');
        return /选择或拖拽图片到此处/.test(text);
      });

    return !placeholder;
  };

  const coverContainer = await new Promise<HTMLElement>((resolve, reject) => {
    const start = Date.now();
    const poll = () => {
      const container = findCoverContainer();
      if (container) {
        resolve(container);
        return;
      }
      if (Date.now() - start > 4000) {
        reject(new Error('Timeout waiting for WeChat post cover container'));
        return;
      }
      setTimeout(poll, 80);
    };
    poll();
  });

  dispatchNativeClick(coverContainer);
  await new Promise((resolve) => setTimeout(resolve, 120));

  const input = await new Promise<HTMLInputElement>((resolve, reject) => {
    const start = Date.now();
    const poll = () => {
      const context = resolveContext(coverContainer);
      if (context?.localUploadButton) {
        dispatchNativeClick(context.localUploadButton);
      }
      if (context?.localUploadInput) {
        resolve(context.localUploadInput);
        return;
      }
      if (Date.now() - start > 4000) {
        reject(new Error('Timeout waiting for WeChat post local upload input'));
        return;
      }
      setTimeout(poll, 80);
    };
    poll();
  });

  injectFilesIntoInput(input, [dataUrl], 'cover', 'png');

  await new Promise<void>((resolve, reject) => {
    const start = Date.now();
    const poll = () => {
      if (hasImageInContainer(coverContainer)) {
        resolve();
        return;
      }
      if (Date.now() - start > 6000) {
        reject(new Error('WeChat post cover upload did not update the cover container'));
        return;
      }
      setTimeout(poll, 100);
    };
    poll();
  });
};

export const executePublish = async (
  config: PlatformConfig,
  job: BackgroundToContentMessage['job']
): Promise<ContentToBackgroundMessage> => {
  console.log(`[Meloo] Starting execution for ${config.id}`);

  // Background has already:
  //  1. Waited for the page to load (openTabAndWait)
  //  2. Confirmed the content area exists (MAIN world fill)
  //  3. Verified login via cookies (popup)
  // So we skip the redundant waitForElement + login indicator checks here
  // and jump straight to executing the remaining steps.

  const resolveGenericImageUploads = (): string[] => {
    const bodyImages = [...job.imageDataUrls];
    if (config.id === 'wechat-post') {
      const primary = job.coverImageDataUrl ?? bodyImages[0];
      return primary ? [primary, ...bodyImages.filter((url) => url !== primary)] : bodyImages;
    }
    if (job.contentType !== 'article') return bodyImages;
    if (!job.coverImageDataUrl) return bodyImages;

    // If a platform has no dedicated cover slot, treat cover as the leading image.
    if (!config.selectors.coverImageUpload) {
      return [job.coverImageDataUrl, ...bodyImages.filter((url) => url !== job.coverImageDataUrl)];
    }

    return bodyImages;
  };

  for (const step of config.steps) {
    console.log(`[Meloo] Executing step: ${step}`);
    switch (step) {
      case 'fillTitle': {
        if (config.selectors.titleInput && job.title) {
          const titleEl = await waitForElement(config.selectors.titleInput, 5000);
          if (titleEl instanceof HTMLInputElement || titleEl instanceof HTMLTextAreaElement) {
            setInputValue(titleEl, job.title);
          } else if (titleEl instanceof HTMLElement) {
            await setContentEditableValue(titleEl, job.title);
          }
        }
        break;
      }
      case 'fillContent': {
        const contentEl = await waitForElement(config.selectors.contentArea, 5000);
        const text = job.content.slice(0, config.limits.textLength);
        if (contentEl instanceof HTMLInputElement || contentEl instanceof HTMLTextAreaElement) {
          setInputValue(contentEl, text);
        } else if (contentEl instanceof HTMLElement) {
          await setContentEditableValue(contentEl, text);
        }
        console.log(`[Meloo] Content filled (${text.length} chars)`);
        break;
      }
      case 'uploadImages': {
        const uploadSelector = config.selectors.imageUpload;
        const imagesToUpload = resolveGenericImageUploads();
        if (uploadSelector && imagesToUpload.length > 0) {
          const maxImages = config.limits.imageCount ?? imagesToUpload.length;
          const images = imagesToUpload.slice(0, maxImages);
          if (config.id === 'wechat-post') {
            await uploadWechatPostPrimaryImage(images[0]);
          } else {
            await injectFiles(uploadSelector, images, 'image', 'png');
          }
          console.log(`[Meloo] Uploaded ${images.length} images`);
        }
        break;
      }
      case 'uploadCoverImage': {
        if (job.contentType !== 'article') break;
        const coverSelector = config.selectors.coverImageUpload;
        if (coverSelector && job.coverImageDataUrl) {
          await injectFiles(coverSelector, [job.coverImageDataUrl], 'cover', 'png');
          console.log('[Meloo] Uploaded cover image');
        }
        break;
      }
      case 'uploadAudio': {
        if (config.selectors.audioUpload && job.audioDataUrl) {
          await injectFiles(config.selectors.audioUpload, [job.audioDataUrl], 'audio', 'mp3');
          console.log(`[Meloo] Uploaded audio`);
        }
        break;
      }
      case 'submit': {
        if (job.autoPublish) {
          const submitBtn = await waitForElement(config.selectors.submitButton, 5000);
          if (submitBtn instanceof HTMLElement) {
            await clickElement(submitBtn);
            console.log(`[Meloo] Auto-submitted`);
          }
        } else {
          const submitBtn = document.querySelector(config.selectors.submitButton);
          if (submitBtn instanceof HTMLElement) {
            submitBtn.style.outline = '3px solid #4f46e5';
            submitBtn.style.outlineOffset = '2px';
            submitBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
            console.log(`[Meloo] Submit button highlighted for manual action`);
          }
        }
        break;
      }
      case 'setTags': {
        break;
      }
    }
  }

  console.log(`[Meloo] Execution complete for ${config.id}`);
  return { type: 'execute:success' };
};
