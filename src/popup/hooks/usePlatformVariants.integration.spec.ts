import { createElement, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlatformVariants } from './usePlatformVariants';
import { saveDeepSeekKey } from '@/shared/deepseekAuth';
import { DistributionGallery } from '../components/DistributionGallery';
import type { PlatformPublishPayload } from '@/shared/adaptationTypes';

const defaultOptions: Parameters<typeof usePlatformVariants>[0] = {
  draftId: 'file-A', title: 'title', content: 'First draft body.', contentType: 'article',
  imageDataUrls: [], selectedPlatformIds: ['facebook', 'weibo-article'],
};
let options = defaultOptions;
let api: ReturnType<typeof usePlatformVariants>;
let root: Root;
let view: HTMLDivElement;
let isOpen = false;
const onConfirm = vi.fn<[PlatformPublishPayload[]], void>();
const sendMessage = vi.fn();
const requests: ((body: string) => void)[] = [];

function Harness() {
  api = usePlatformVariants(options);
  return createElement(DistributionGallery, {
    isOpen, onClose: vi.fn(), variants: api.variants, selectedPlatformIds: options.selectedPlatformIds,
    contentType: options.contentType, autoPublish: false, onConfirm, hasDeepSeekKey: true,
    onGenerateWithAI: () => api.triggerRegenerate(), onRegenerateVariant: id => api.triggerRegenerate([id]),
    onSkipVariant: api.skipVariant, onUnskipVariant: api.unskipVariant, onLockVariant: api.lockVariant,
    onUnlockVariant: api.unlockVariant, onUpdateVariant: api.updateVariant,
  });
}

const render = async () => { await act(async () => root.render(createElement(Harness))); };
function button(label: string): HTMLButtonElement {
  return Array.from(view.querySelectorAll('button')).find(item => item.textContent?.trim() === label)!;
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  options = defaultOptions;
  isOpen = false;
  onConfirm.mockClear();
  requests.length = 0;
  sendMessage.mockReset().mockImplementation(() => new Promise(resolve => {
    requests.push(body => resolve({ status: 200, body: JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ body, title: 'Generated' }) } }],
    }) }));
  }));
  const store: Record<string, unknown> = {};
  const { webcrypto } = await vi.importActual<{ webcrypto: Crypto }>('node:crypto');
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('chrome', {
    runtime: { sendMessage, getURL: (path: string) => 'chrome-extension://test/' + path },
    storage: { local: {
      get: vi.fn(async () => ({ ...store })),
      set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(store, values); }),
    } },
  });
  localStorage.clear();
  view = document.createElement('div');
  root = createRoot(view);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe('reviewing and generating variants', () => {
  it('prepares local versions, sends no draft while editing or opening review, and publishes mixed platform types', async () => {
    saveDeepSeekKey('test-key');
    await render();
    options = { ...options, content: 'Current draft body.' };
    await render();
    options = { ...options, selectedPlatformIds: [...options.selectedPlatformIds, 'instagram'] };
    isOpen = true;
    await render();
    saveDeepSeekKey('');
    await act(async () => api.triggerRegenerate());
    expect(sendMessage).not.toHaveBeenCalled();
    expect(api.variants.get('facebook')?.generatedFrom).toBe('rules');
    await act(async () => button('确认分发').click());
    expect(onConfirm.mock.calls[0][0].map(item => [item.platformId, item.contentType])).toEqual([
      ['facebook', 'post'], ['weibo-article', 'article'], ['instagram', 'post'],
    ]);
  });

  it('only sends after an explicit click, settles platforms independently, and ignores obsolete responses across files', async () => {
    saveDeepSeekKey('test-key');
    isOpen = true;
    await render();
    await act(async () => button('用 DeepSeek 生成所选平台版本').click());
    expect(requests).toHaveLength(2);
    expect(button('确认分发').disabled).toBe(true);
    expect(sendMessage.mock.calls[0][0].init.timeoutMs).toBeGreaterThan(0);
    await act(async () => requests[1]('first completed'));
    expect(api.variants.get('weibo-article')?.body).toBe('first completed');
    options = { ...options, content: 'A completely different file.', draftId: 'file-B' };
    await render();
    expect(api.variants.get('facebook')?.generatedFrom).toBe('rules');
    await act(async () => api.triggerRegenerate(['facebook']));
    await act(async () => requests[2]('new file'));
    await act(async () => requests[0]('late old file'));
    expect(api.variants.get('facebook')?.body).toBe('new file');
    expect(button('确认分发').disabled).toBe(false);
  });

  it('keeps active requests for still-selected platforms and discards responses for removed platforms', async () => {
    saveDeepSeekKey('test-key');
    await render();
    await act(async () => api.triggerRegenerate());
    options = { ...options, selectedPlatformIds: ['facebook', 'instagram'] };
    await render();
    expect(api.variants.get('facebook')?.status).toBe('generating');
    expect(api.variants.get('instagram')?.generatedFrom).toBe('rules');
    await act(async () => { requests[0]('still selected'); requests[1]('removed'); });
    expect(api.variants.get('facebook')?.body).toBe('still selected');
    expect(api.isGenerating).toBe(false);
    expect(api.variants.has('weibo-article')).toBe(false);
  });

  it('restores edits only for exactly the same file and source, including after reopening', async () => {
    await render();
    await act(async () => api.updateVariant('facebook', { body: 'Manual edit' }));
    await vi.waitFor(() => expect(chrome.storage.local.set).toHaveBeenCalled());
    await act(async () => root.unmount());
    root = createRoot(view);
    await render();
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(api.variants.get('facebook')?.body).toBe('Manual edit');
    });
    options = { ...options, draftId: 'file-B' };
    await render();
    expect(api.variants.get('facebook')?.body).not.toBe('Manual edit');
    options = { ...defaultOptions, content: 'Changed since the edit' };
    await render();
    expect(api.variants.get('facebook')?.body).not.toBe('Manual edit');
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('preserves skip and lock decisions across edits, rejects stale locked content and falls back after timeout', async () => {
    saveDeepSeekKey('test-key');
    isOpen = true;
    await render();
    await act(async () => { api.lockVariant('facebook'); api.skipVariant('weibo-article'); });
    await act(async () => api.triggerRegenerate());
    expect(sendMessage).not.toHaveBeenCalled();
    options = { ...options, content: 'Revised draft body.' };
    await render();
    expect(api.variants.get('weibo-article')?.status).toBe('skipped');
    expect(api.variants.get('facebook')?.status).toBe('stale');
    expect(button('确认分发').disabled).toBe(true);
    await act(async () => api.unlockVariant('facebook'));
    sendMessage.mockResolvedValueOnce({ status: 0, error: 'timeout' });
    await act(async () => api.triggerRegenerate(['facebook']));
    expect(api.variants.get('facebook')?.body).toBe(options.content);
    expect(api.variants.get('facebook')?.issues.some(issue => issue.code === 'platform_unavailable')).toBe(true);
    await act(async () => button('确认分发').click());
    expect(onConfirm.mock.calls[0][0].map(item => item.platformId)).toEqual(['facebook']);
  });
});
