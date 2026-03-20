export const openTabAndWait = async (
  url: string,
  active = true,
  reuseUrlPatterns?: readonly string[],
): Promise<number> => {
  return openOrReuseTab(url, active, reuseUrlPatterns);
};

export const pickReusableTab = async (patterns?: readonly string[]): Promise<chrome.tabs.Tab | null> => {
  if (!patterns || patterns.length === 0) return null;

  const tabs = await chrome.tabs.query({ url: [...patterns] });
  if (tabs.length === 0) return null;

  const nonPinnedInactiveTab = tabs.find((tab) => tab.id && !tab.active && !tab.pinned);
  if (nonPinnedInactiveTab) return nonPinnedInactiveTab;

  const inactiveTab = tabs.find((tab) => tab.id && !tab.active);
  if (inactiveTab) return inactiveTab;

  return tabs.find((tab) => tab.id) ?? null;
};

export const openOrReuseTab = async (
  url: string,
  active = true,
  reuseUrlPatterns?: readonly string[],
): Promise<number> => {
  const reusableTab = await pickReusableTab(reuseUrlPatterns);
  if (reusableTab?.id) {
    const updated = await chrome.tabs.update(reusableTab.id, { url, active });
    if (!updated.id) throw new Error('Failed to reuse tab');
    return updated.id;
  }

  const tab = await chrome.tabs.create({ url, active });
  if (!tab.id) throw new Error('Failed to create tab');

  // Do not wait for tab.status === 'complete' here.
  // For SPAs, 'complete' takes too long.
  // The orchestrator has its own wait mechanisms (e.g., waitCondition).
  return tab.id;
};

export const waitForTabLoadComplete = async (tabId: number, timeoutMs = 15_000): Promise<void> => {
  const existingTab = await chrome.tabs.get(tabId);
  if (existingTab.status === 'complete') return;

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error(`Tab ${tabId} load timeout`));
    }, timeoutMs);

    const listener = (updatedTabId: number, changeInfo: chrome.tabs.TabChangeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        clearTimeout(timeout);
        resolve();
      }
    };

    chrome.tabs.onUpdated.addListener(listener);
  });
};

export const closeTab = async (tabId: number): Promise<void> => {
  try {
    await chrome.tabs.remove(tabId);
  } catch {
    // Tab may already be closed
  }
};

export const activateTabAndFocusWindow = async (tabId: number): Promise<void> => {
  const tab = await chrome.tabs.get(tabId);
  if (tab.windowId !== undefined) {
    await chrome.windows.update(tab.windowId, { focused: true });
  }
  await chrome.tabs.update(tabId, { active: true });
  await new Promise((resolve) => setTimeout(resolve, 200));
};
