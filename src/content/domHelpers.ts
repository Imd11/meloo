/** Wait for an element matching `selector` to appear, up to `timeoutMs`. */
export const waitForElement = (selector: string, timeoutMs: number): Promise<Element> =>
  new Promise((resolve, reject) => {
    const existing = document.querySelector(selector);
    if (existing) {
      resolve(existing);
      return;
    }

    const observer = new MutationObserver(() => {
      const el = document.querySelector(selector);
      if (el) {
        observer.disconnect();
        clearTimeout(timer);
        resolve(el);
      }
    });

    const timer = setTimeout(() => {
      observer.disconnect();
      reject(new Error(`Timeout waiting for "${selector}" after ${timeoutMs}ms`));
    }, timeoutMs);

    observer.observe(document.body, { childList: true, subtree: true });
  });

/** Set value on an input/textarea and dispatch input events so frameworks pick it up. */
export const setInputValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string): void => {
  const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
    'value'
  )?.set;

  if (nativeInputValueSetter) {
    nativeInputValueSetter.call(el, value);
  } else {
    el.value = value;
  }

  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};

/** Set innerHTML on a contenteditable div and dispatch input events. */
export const setContentEditableValue = (el: HTMLElement, html: string): void => {
  el.focus();
  el.innerHTML = html;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};

/** Click an element, with a small delay for framework state to settle. */
export const clickElement = async (el: HTMLElement, delayMs = 200): Promise<void> => {
  el.click();
  await new Promise((r) => setTimeout(r, delayMs));
};

/** Convert a data URL to a File object for programmatic file input. */
export const dataUrlToFile = (dataUrl: string, filename: string): File => {
  const [header, data] = dataUrl.split(',');
  const mime = header.match(/:(.*?);/)?.[1] ?? 'application/octet-stream';
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], filename, { type: mime });
};
