# Cover Upload Debug Steps

This document captures the exact console steps needed to debug cover-image upload for:

- WeChat Official Account article (`微信公众号`)
- Toutiao article (`头条号`)

## WeChat Official Account

Open the article editor, then click the cover area so the small menu appears.

Expected UI state:
- a small popover with:
  - `从正文选择`
  - `从图片库选择`
  - `微信扫码上传`
  - `AI 配图`

Run these commands in DevTools console while that menu is open:

```js
Array.from(document.querySelectorAll('input[type="file"]')).map((el, i) => ({
  i,
  outerHTML: el.outerHTML,
  display: getComputedStyle(el).display,
  visibility: getComputedStyle(el).visibility
}))
```

```js
Array.from(document.querySelectorAll('button, a, div, span, li, label')).filter(el => /从正文选择|从图片库选择|微信扫码上传|AI 配图/.test(el.innerText || '')).map((el, i) => ({
  i,
  text: el.innerText,
  outerHTML: el.outerHTML.slice(0, 400)
}))
```

Optional but useful:

1. In the Elements panel, select the outermost node of the cover menu.
2. Then run:

```js
$0?.outerHTML
```

## Toutiao Article

Open the article editor, then click the cover upload area so the upload modal appears.

Expected UI state:
- a large modal with:
  - `上传图片`
  - `免费正版图片`
  - `我的素材`
  - `本地上传`
  - `扫码上传`

Run these commands in DevTools console while that modal is open:

```js
Array.from(document.querySelectorAll('input[type="file"]')).map((el, i) => ({
  i,
  outerHTML: el.outerHTML,
  display: getComputedStyle(el).display,
  visibility: getComputedStyle(el).visibility
}))
```

```js
Array.from(document.querySelectorAll('button, a, div, span, li, label')).filter(el => /本地上传|扫码上传|上传图片|我的素材|免费正版图片/.test(el.innerText || '')).map((el, i) => ({
  i,
  text: el.innerText,
  outerHTML: el.outerHTML.slice(0, 400)
}))
```

Optional but useful:

1. In the Elements panel, select the outermost node of the upload modal.
2. Then run:

```js
$0?.outerHTML
```

## What To Send Back

For each platform, send back:

1. The result of the `input[type="file"]` query
2. The result of the visible button/menu query
3. Optional: `$0?.outerHTML`

That is enough to determine:

- which input actually receives files
- which visible button triggers that input
- how to wire `coverImageUpload` correctly for the platform
