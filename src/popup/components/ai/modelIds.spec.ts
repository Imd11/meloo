import { describe, expect, it } from 'vitest';
import aiWorkspaceSource from './AIWorkspaceController.ts?raw';
import mascotSource from '../Mascot.tsx?raw';

describe('DeepSeek model ids', () => {
  it('uses v4 model ids for chat and reasoning requests', () => {
    const source = `${aiWorkspaceSource}\n${mascotSource}`;

    expect(source).toContain('deepseek-v4-flash');
    expect(source).toContain('deepseek-v4-pro');
    expect(source).not.toContain('deepseek-chat');
    expect(source).not.toContain('deepseek-reasoner');
  });
});
