export type ReviewDecision = 'accepted' | 'rejected';

export interface ReviewUnchangedBlock {
  id: string;
  kind: 'unchanged';
  text: string;
}

export interface ReviewChangeBlock {
  id: string;
  kind: 'change';
  scope: 'title' | 'content';
  oldText: string;
  newText: string;
}

export type ReviewBlock = ReviewUnchangedBlock | ReviewChangeBlock;

export interface StagedReviewDiff {
  titleBlock: ReviewChangeBlock | null;
  contentBlocks: ReviewBlock[];
  changeBlocks: ReviewChangeBlock[];
}

const tokenizeContent = (value: string): string[] => {
  if (!value) return [];

  const parts = value.split(/(\n{2,})/).filter((token) => token.length > 0);
  const tokens: string[] = [];

  for (const part of parts) {
    if (/^\n{2,}$/.test(part)) {
      tokens.push(part);
      continue;
    }

    const matches = part.match(/[^。！？!?；;\n]+[。！？!?；;]?\s*/g);
    if (matches && matches.length > 0) {
      tokens.push(...matches);
    } else {
      tokens.push(part);
    }
  }

  return tokens;
};

interface DiffOp {
  type: 'equal' | 'delete' | 'insert';
  text: string;
}

const buildDiffOps = (source: string[], proposal: string[]): DiffOp[] => {
  const rows = source.length;
  const cols = proposal.length;
  const dp: number[][] = Array.from({ length: rows + 1 }, () => Array(cols + 1).fill(0));

  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      if (source[i] === proposal[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (source[i] === proposal[j]) {
      ops.push({ type: 'equal', text: source[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: 'delete', text: source[i] });
      i += 1;
    } else {
      ops.push({ type: 'insert', text: proposal[j] });
      j += 1;
    }
  }

  while (i < rows) {
    ops.push({ type: 'delete', text: source[i] });
    i += 1;
  }

  while (j < cols) {
    ops.push({ type: 'insert', text: proposal[j] });
    j += 1;
  }

  return ops;
};

export const buildStagedReviewDiff = (
  sourceTitle: string,
  proposalTitle: string,
  sourceContent: string,
  proposalContent: string,
): StagedReviewDiff => {
  const titleBlock =
    sourceTitle.trim() === proposalTitle.trim()
      ? null
      : {
          id: 'title-change',
          kind: 'change' as const,
          scope: 'title' as const,
          oldText: sourceTitle,
          newText: proposalTitle,
        };

  const sourceTokens = tokenizeContent(sourceContent);
  const proposalTokens = tokenizeContent(proposalContent);
  const ops = buildDiffOps(sourceTokens, proposalTokens);

  const contentBlocks: ReviewBlock[] = [];
  const changeBlocks: ReviewChangeBlock[] = [];
  let changeIndex = 0;

  for (let idx = 0; idx < ops.length; idx += 1) {
    const op = ops[idx];
    if (op.type === 'equal') {
      contentBlocks.push({
        id: `content-unchanged-${contentBlocks.length}`,
        kind: 'unchanged',
        text: op.text,
      });
      continue;
    }

    const removed: string[] = [];
    const added: string[] = [];

    while (idx < ops.length && ops[idx].type !== 'equal') {
      if (ops[idx].type === 'delete') removed.push(ops[idx].text);
      if (ops[idx].type === 'insert') added.push(ops[idx].text);
      idx += 1;
    }
    idx -= 1;

    const changeCount = Math.max(removed.length, added.length);
    for (let changeOffset = 0; changeOffset < changeCount; changeOffset += 1) {
      const oldText = removed[changeOffset] ?? '';
      const newText = added[changeOffset] ?? '';

      if (!oldText && !newText) continue;

      const changeBlock: ReviewChangeBlock = {
        id: `content-change-${changeIndex}`,
        kind: 'change',
        scope: 'content',
        oldText,
        newText,
      };
      changeIndex += 1;
      contentBlocks.push(changeBlock);
      changeBlocks.push(changeBlock);
    }
  }

  const allChangeBlocks = titleBlock ? [titleBlock, ...changeBlocks] : changeBlocks;

  return {
    titleBlock,
    contentBlocks,
    changeBlocks: allChangeBlocks,
  };
};

export const applyStagedReviewDecisions = (
  sourceTitle: string,
  sourceContent: string,
  diff: StagedReviewDiff,
  decisions: Record<string, ReviewDecision>,
): { title: string; content: string } => {
  const title =
    diff.titleBlock && decisions[diff.titleBlock.id] === 'accepted'
      ? diff.titleBlock.newText
      : sourceTitle;

  const contentParts = diff.contentBlocks
    .map((block) => {
      if (block.kind === 'unchanged') return block.text;
      return decisions[block.id] === 'accepted' ? block.newText : block.oldText;
    })
    .filter((part) => part.length > 0);

  return {
    title,
    content: contentParts.join(''),
  };
};
