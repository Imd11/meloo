# Facebook / Instagram 排查说明

这个文档只用于定位 `Facebook` 和 `Instagram` 当前失败点。

目标是确认失败到底发生在：

- 没点开发帖入口
- 发帖层打开了，但没命中输入框
- 图片上传按钮没点到
- `input[type="file"]` 没出现

执行时机：

- 在平台页面上触发一次同步失败后
- 不要刷新页面
- 直接打开开发者工具 `Console`

## Facebook

页面要求：

- 停留在 Facebook 首页
- 顶部可见 `What's on your mind, ...`

### 1. 控制台脚本

把下面整段复制到控制台执行，并把输出结果发回来：

```js
(() => {
  const isVisible = (el) => {
    if (!(el instanceof HTMLElement)) return false;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0' && r.width > 0 && r.height > 0;
  };

  const topEntry = [...document.querySelectorAll('div[role="button"][tabindex="0"]')]
    .filter(isVisible)
    .find(el => /what's on your mind|分享你的新鲜事|分享你的新鮮事/i.test(`${el.innerText} ${el.getAttribute('aria-label') || ''}`));

  const dialogs = [...document.querySelectorAll('[role="dialog"]')]
    .filter(isVisible)
    .map((el, i) => ({
      i,
      text: (el.innerText || '').slice(0, 200),
      hasTextbox: !!el.querySelector('div[data-lexical-editor="true"][role="textbox"][contenteditable="true"], div[role="textbox"][contenteditable="true"]'),
      hasPhotoBtn: !!el.querySelector('[aria-label="Photo/video"][role="button"], [aria-label="照片/视频"][role="button"], [aria-label="相片/影片"][role="button"]'),
    }));

  const fileInputs = [...document.querySelectorAll('input[type="file"]')].map((el, i) => ({
    i,
    accept: el.accept,
    multiple: el.multiple,
    disabled: el.disabled,
  }));

  return {
    topEntryFound: !!topEntry,
    topEntryText: topEntry?.innerText || null,
    dialogs,
    fileInputs,
  };
})()
```

### 2. 手动验证

请另外补一句：

- 你手动点顶部 `What's on your mind` 后，是否一定会弹出发帖层？

---

## Instagram

页面要求：

- 停留在 Instagram 首页
- 左侧边栏可见 `创建`

### 1. 控制台脚本

把下面整段复制到控制台执行，并把输出结果发回来：

```js
(() => {
  const isVisible = (el) => {
    if (!(el instanceof HTMLElement)) return false;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0' && r.width > 0 && r.height > 0;
  };

  const createLink = [...document.querySelectorAll('a[role="link"]')]
    .filter(isVisible)
    .find(el => {
      const txt = `${el.innerText} ${el.getAttribute('aria-label') || ''}`.toLowerCase();
      const title = el.querySelector('svg title')?.textContent?.trim().toLowerCase() || '';
      return /创建|create/.test(txt) || title === '新帖子' || title === 'new post';
    });

  const buttons = [...document.querySelectorAll('button')]
    .filter(isVisible)
    .map((el, i) => ({
      i,
      text: (el.innerText || '').trim(),
      aria: el.getAttribute('aria-label'),
    }))
    .filter(item => /select from computer|从电脑中选择/i.test(`${item.text} ${item.aria || ''}`));

  const fileInputs = [...document.querySelectorAll('input[type="file"]')].map((el, i) => ({
    i,
    accept: el.accept,
    multiple: el.multiple,
    disabled: el.disabled,
  }));

  return {
    createLinkFound: !!createLink,
    createLinkText: createLink?.innerText || null,
    selectButtons: buttons,
    fileInputs,
  };
})()
```

### 2. 手动验证

请另外补两句：

- 你手动点左侧 `创建`，会不会稳定出现“从电脑中选择”？
- 手动点“从电脑中选择”后，`input[type="file"]` 会不会出现？

---

## 回传格式

建议你直接按这个格式回：

```text
Facebook
- 脚本输出：...
- 手动点顶部输入区：会 / 不会 弹层

Instagram
- 脚本输出：...
- 手动点创建：会 / 不会 出现“从电脑中选择”
- 手动点“从电脑中选择”后：会 / 不会 出现 input[type="file"]
```
