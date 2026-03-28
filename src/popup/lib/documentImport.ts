import mammoth from 'mammoth';
import TurndownService from 'turndown';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const turndown = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
});

const stripExtension = (value: string): string => value.replace(/\.[^/.]+$/, '');

const normalizeWhitespace = (value: string): string =>
  value
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const extractDocx = async (file: File): Promise<string> => {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.convertToHtml({ arrayBuffer });
  const markdown = turndown.turndown(result.value);
  return normalizeWhitespace(markdown);
};

const extractPdf = async (file: File): Promise<string> => {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const pages: string[] = [];

  for (let pageIndex = 1; pageIndex <= pdf.numPages; pageIndex += 1) {
    const page = await pdf.getPage(pageIndex);
    const textContent = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = '';

    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const chunk = item.str ?? '';
      if (!chunk) {
        if ('hasEOL' in item && item.hasEOL && currentLine.trim()) {
          lines.push(currentLine.trim());
          currentLine = '';
        }
        continue;
      }

      currentLine += chunk;

      if ('hasEOL' in item && item.hasEOL) {
        lines.push(currentLine.trim());
        currentLine = '';
      } else {
        currentLine += ' ';
      }
    }

    if (currentLine.trim()) {
      lines.push(currentLine.trim());
    }

    const pageText = lines
      .map((line) => line.replace(/\s{2,}/g, ' ').trim())
      .filter(Boolean)
      .join('\n');

    if (pageText) {
      pages.push(pageText);
    }
  }

  return normalizeWhitespace(pages.join('\n\n'));
};

export interface ImportedDocument {
  title: string;
  content: string;
}

export const importDocumentFile = async (file: File): Promise<ImportedDocument> => {
  const lowerName = file.name.toLowerCase();
  const title = stripExtension(file.name);

  if (lowerName.endsWith('.docx')) {
    const content = await extractDocx(file);
    if (!content) {
      throw new Error('Word 文档未提取到可用正文。');
    }
    return { title, content };
  }

  if (lowerName.endsWith('.pdf')) {
    const content = await extractPdf(file);
    if (!content) {
      throw new Error('PDF 未提取到可用正文，可能是扫描件或图片型 PDF。');
    }
    return { title, content };
  }

  throw new Error('暂不支持该文件格式，请选择 .docx 或 .pdf 文件。');
};
