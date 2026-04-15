import { describe, expect, it } from 'vitest';
import { parseMarkdownToBlocks, serializeBlocksToMarkdown, transformBlockType } from './markdownBlocks';

describe('markdownBlocks', () => {
  it('parses markdown tables into dedicated table blocks', () => {
    const markdown = [
      '| Name | Value |',
      '| --- | ---: |',
      '| Alpha | 1 |',
      '| Beta | 2 |',
    ].join('\n');

    const blocks = parseMarkdownToBlocks(markdown);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      type: 'table',
      raw: markdown,
    });
  });

  it('preserves markdown tables when serializing blocks back to markdown', () => {
    const markdown = [
      '# Metrics',
      '',
      '| Name | Value |',
      '| --- | --- |',
      '| Alpha | 1 |',
    ].join('\n');

    const blocks = parseMarkdownToBlocks(markdown);

    expect(serializeBlocksToMarkdown(blocks)).toBe(markdown);
  });

  it('can turn a text block into a table block', () => {
    const [block] = parseMarkdownToBlocks('Hello table');
    const transformed = transformBlockType(block, 'table');

    expect(transformed).toMatchObject({
      type: 'table',
      raw: [
        '|  |  |  |',
        '| --- | --- | --- |',
        '| Hello table |  |  |',
        '|  |  |  |',
      ].join('\n'),
    });
  });
});
