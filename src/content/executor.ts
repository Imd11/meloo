import type { PlatformConfig } from '@/shared/types';
import type { BackgroundToContentMessage, ContentToBackgroundMessage } from '@/shared/messages';
import { waitForElement, setInputValue, setContentEditableValue, clickElement } from './domHelpers';
import { injectFiles } from './mediaInjector';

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
          await injectFiles(uploadSelector, images, 'image', 'png');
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
