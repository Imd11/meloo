import { afterEach, expect, it } from 'vitest';
import { getDeepSeekHeaders, requireDeepSeekHeaders, saveDeepSeekKey } from './deepseekAuth';

afterEach(() => saveDeepSeekKey(''));

it('uses the current local key for each request and removes it immediately', () => {
  expect(getDeepSeekHeaders()).toBeNull();
  expect(requireDeepSeekHeaders).toThrow();
  saveDeepSeekKey(' first-test-key ');
  expect(requireDeepSeekHeaders().Authorization).toBe('Bearer first-test-key');
  saveDeepSeekKey('second-test-key');
  expect(requireDeepSeekHeaders().Authorization).toBe('Bearer second-test-key');
  saveDeepSeekKey('');
  expect(getDeepSeekHeaders()).toBeNull();
  expect(requireDeepSeekHeaders).toThrow();
});
