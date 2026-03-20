import type { PlatformTargetOption } from '@/shared/types';

type TargetFetcher = () => Promise<PlatformTargetOption[]>;

const json = async (url: string, init?: RequestInit): Promise<unknown> => {
  try {
    const res = await fetch(url, { credentials: 'include', ...init });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
};

const fetchRedditTargets: TargetFetcher = async () => {
  const data = await json('https://www.reddit.com/subreddits/mine/subscriber.json?limit=100') as {
    data?: {
      children?: Array<{
        data?: {
          display_name?: string;
          display_name_prefixed?: string;
          title?: string;
        };
      }>;
    };
  } | null;

  const items = data?.data?.children ?? [];
  return items
    .map((item) => {
      const raw = item.data;
      const id = raw?.display_name?.trim();
      if (!id) return null;
      return {
        id,
        label: raw?.display_name_prefixed?.trim() || `r/${id}`,
        description: raw?.title?.trim(),
      } satisfies PlatformTargetOption;
    })
    .filter((item): item is PlatformTargetOption => !!item);
};

const fetchZsxqTargets: TargetFetcher = async () => {
  const cookies = await chrome.cookies.getAll({ url: 'https://wx.zsxq.com/' });
  const token = cookies.find((c) => c.name === 'zsxq_access_token')?.value;

  const headers: Record<string, string> = {
    Origin: 'https://wx.zsxq.com',
    Referer: 'https://wx.zsxq.com/',
  };
  if (token) headers.Authorization = token;

  const candidates = [
    await json('https://api.zsxq.com/v2/groups', { headers }),
    await json('https://api.zsxq.com/v3/groups', { headers }),
  ];

  for (const candidate of candidates) {
    const groups =
      (candidate as { data?: { groups?: Array<any> } } | null)?.data?.groups ??
      (candidate as { resp_data?: { groups?: Array<any> } } | null)?.resp_data?.groups ??
      [];

    if (!Array.isArray(groups) || groups.length === 0) continue;

    const items = groups
      .map((group) => {
        const id = String(group?.group_id ?? group?.id ?? '').trim();
        const label = String(group?.name ?? group?.group_name ?? '').trim();
        if (!id || !label) return null;
        return {
          id,
          label,
          description: String(group?.description ?? '').trim() || undefined,
        } satisfies PlatformTargetOption;
      })
      .filter((item): item is PlatformTargetOption => !!item);

    if (items.length > 0) return items;
  }

  return [];
};

export const targetFetchers: Record<'reddit' | 'zsxq', TargetFetcher> = {
  reddit: fetchRedditTargets,
  zsxq: fetchZsxqTargets,
};
