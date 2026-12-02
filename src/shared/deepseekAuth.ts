// Only the extension's own pages read this origin-local setting.
export const DEEPSEEK_KEY_SETTING = 'meloo.deepseek.apiKey';

export function getDeepSeekHeaders(): Record<string, string> | null {
  const key = localStorage.getItem(DEEPSEEK_KEY_SETTING)?.trim();
  return key ? { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` } : null;
}

export function requireDeepSeekHeaders(): Record<string, string> {
  const headers = getDeepSeekHeaders();
  if (!headers) throw new Error('请在 DeepSeek API Key 设置中填写密钥。 / Set your DeepSeek API key first.');
  return headers;
}

export function saveDeepSeekKey(value: string): void {
  const key = value.trim();
  if (key) localStorage.setItem(DEEPSEEK_KEY_SETTING, key);
  else localStorage.removeItem(DEEPSEEK_KEY_SETTING);
}
