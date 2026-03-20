/** Wait for an element matching `selector` to appear, up to `timeoutMs`. */
export const waitForElement = (selector: string, timeoutMs: number): Promise<Element> =>
  new Promise((resolve, reject) => {
    const existing = document.querySelector(selector);
    if (existing) {
      resolve(existing);
      return;
    }

    const root = document.body ?? document.documentElement;
    if (!root) {
      reject(new Error(`DOM not ready, cannot wait for "${selector}"`));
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

    observer.observe(root, { childList: true, subtree: true });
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

  // Reset React's _valueTracker so it sees the new value as a change
  const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
  if (tracker) tracker.setValue('');

  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};

/**
 * Set text on a contenteditable element in a way that triggers
 * React / Draft.js / framework state updates.
 *
 * Strategies tried in order:
 *  1. execCommand('insertText') — fires native InputEvent that Draft.js/React handles.
 *  2. Clipboard paste simulation — fires paste event that most editors handle.
 *  3. Direct textContent + InputEvent — last resort fallback.
 */
export const setContentEditableValue = async (el: HTMLElement, text: string): Promise<void> => {
  el.focus();
  // Let the editor fully initialise after receiving focus
  await new Promise((r) => setTimeout(r, 10));

  // Select all existing content so new text replaces it
  const selection = window.getSelection();
  if (selection) {
    const range = document.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  // Strategy 1: execCommand — preferred for Draft.js / ProseMirror editors
  if (document.execCommand('insertText', false, text)) {
    return;
  }

  // Strategy 2: Clipboard paste simulation
  try {
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    const pasteEvent = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: dt,
    });
    el.dispatchEvent(pasteEvent);
    // Check if paste was handled (content changed)
    await new Promise((r) => setTimeout(r, 10));
    if (el.textContent && el.textContent.trim().length > 0) {
      return;
    }
  } catch {
    // ClipboardEvent constructor not supported in some contexts
  }

  // Strategy 3: Direct DOM manipulation + InputEvent
  el.textContent = text;
  el.dispatchEvent(new InputEvent('beforeinput', {
    bubbles: true,
    cancelable: true,
    inputType: 'insertText',
    data: text,
  }));
  el.dispatchEvent(new InputEvent('input', {
    bubbles: true,
    inputType: 'insertText',
    data: text,
  }));
};

/** Click an element, with a small delay for framework state to settle. */
export const clickElement = async (el: HTMLElement, delayMs = 20): Promise<void> => {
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
