import { waitForElement, dataUrlToFile } from './domHelpers';

/** Programmatically set files on a file input element. */
export const injectFiles = async (
  uploadSelector: string,
  dataUrls: readonly string[],
  filenamePrefix: string,
  extension: string,
  timeoutMs = 5000
): Promise<void> => {
  if (dataUrls.length === 0) return;

  const input = (await waitForElement(uploadSelector, timeoutMs)) as HTMLInputElement;

  const files = dataUrls.map((url, i) => dataUrlToFile(url, `${filenamePrefix}-${i}.${extension}`));

  const dt = new DataTransfer();
  files.forEach((f) => dt.items.add(f));
  input.files = dt.files;

  input.dispatchEvent(new Event('change', { bubbles: true }));
};
