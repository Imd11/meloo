# Bluesky 图片上传排查说明

## 目标

确认 `Bluesky` 发帖弹窗里的真实图片上传按钮结构，以及页面里是否实际存在可用的 `input[type="file"]`。

## 操作步骤

1. 打开 `Bluesky` 首页。
2. 手动点左侧 `新帖文`，确保发帖弹窗已经打开。
3. 在发帖弹窗打开的状态下，打开浏览器开发者工具的 `Console`。
4. 执行下面这段脚本。
5. 把输出结果完整发回。

## 控制台脚本

```js
(() => {
  const isVisible = (el) => {
    if (!(el instanceof HTMLElement)) return false;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0' && r.width > 0 && r.height > 0;
  };

  const dialog = [...document.querySelectorAll('div[role="dialog"]')].find(isVisible);
  if (!dialog) return { dialogFound: false };

  const buttons = [...dialog.querySelectorAll('button, [role="button"], label')]
    .filter(isVisible)
    .map((el, i) => {
      const r = el.getBoundingClientRect();
      return {
        i,
        tag: el.tagName,
        text: (el.innerText || '').trim(),
        aria: el.getAttribute('aria-label'),
        title: el.getAttribute('title'),
        className: el.className,
        left: Math.round(r.left),
        top: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height),
        hasFileInput: !!el.querySelector('input[type="file"]'),
        html: el.outerHTML.slice(0, 300),
      };
    });

  const fileInputs = [...document.querySelectorAll('input[type="file"]')].map((el, i) => ({
    i,
    accept: el.accept,
    className: el.className,
    disabled: el.disabled,
    files: el.files?.length ?? 0,
    visible: isVisible(el),
  }));

  return {
    dialogFound: true,
    fileInputs,
    buttons,
  };
})()
```

## 额外需要的信息

除了上面的脚本输出，再补这一条：

1. 右键发帖弹窗左下角那个图片图标
2. 选择 `Inspect`
3. 在 `Elements` 面板里，从当前选中的图标节点开始，连续按键盘 `↑`
4. 一层层往父节点移动，直到看到第一个下面这些元素之一：
   - `<button ...>`
   - `<label ...>`
   - `<div role="button" ...>`
5. 停在这个元素上
6. 在控制台执行：

```js
$0.outerHTML
```

注意：
- 不要只发内部的 `<path ...>`
- 要发外层真正可点击元素的 `outerHTML`

## 如果不确定往上找到的是不是对的

可以直接执行下面这段脚本，它会把发帖弹窗里所有可见按钮列出来：

```js
(() => {
  const isVisible = (el) => {
    if (!(el instanceof HTMLElement)) return false;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0' && r.width > 0 && r.height > 0;
  };

  const dialog = [...document.querySelectorAll('div[role="dialog"]')].find(isVisible);
  if (!dialog) return [];

  return [...dialog.querySelectorAll('button, label, [role="button"]')]
    .filter(isVisible)
    .map((el, i) => {
      const r = el.getBoundingClientRect();
      return {
        i,
        tag: el.tagName,
        aria: el.getAttribute('aria-label'),
        title: el.getAttribute('title'),
        text: (el.innerText || '').trim(),
        left: Math.round(r.left),
        top: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height),
        outerHTML: el.outerHTML.slice(0, 500),
      };
    });
})()
```

你只需要把靠左下角那个按钮对象发我就行。

判断方法：
- 它通常是 `top` 比较大
- 同时 `left` 比较小
- 也就是弹窗底部左侧那几个按钮之一

## 建议回传格式

```txt
1. 控制台脚本输出：
<粘贴结果>

2. 图片按钮父元素 outerHTML：
<粘贴结果>
```
