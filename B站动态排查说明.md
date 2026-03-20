# B站动态排查说明

用于定位 `B站动态` 同步时“文字成功、图片失败”的具体失败点。

## 使用时机

在 `B站动态` 同步失败后执行。

## 需要回传的内容

请把下面两部分结果发回：

1. 控制台脚本输出
2. 两个手动验证问题的答案

## 控制台脚本

打开 B 站页面控制台，执行下面这段：

```js
(() => {
  const isVisible = (el) => {
    if (!(el instanceof HTMLElement)) return false;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0' && r.width > 0 && r.height > 0;
  };

  const roots = [...document.querySelectorAll('div.bili-dyn-publishing')];
  const root = roots.find((el) => {
    const editor = el.querySelector('div.bili-rich-textarea__inner[contenteditable="true"]');
    return editor && isVisible(el) && isVisible(editor);
  });

  const picBtn = root?.querySelector('div.bili-dyn-publishing__tools__item.pic');
  const uploader = root?.querySelector('div.bili-dyn-publishing__image-upload');
  const addTile = root?.querySelector('div.bili-pics-uploader__add');
  const uploaderContent = root?.querySelector('div.bili-pics-uploader__content');
  const fileInputs = [...document.querySelectorAll('input[type="file"]')];

  return {
    rootFound: !!root,
    picBtnFound: !!picBtn,
    picBtnClass: picBtn?.className || null,
    uploaderFound: !!uploader,
    uploaderVisible: !!uploader && isVisible(uploader),
    addTileFound: !!addTile,
    addTileVisible: !!addTile && isVisible(addTile),
    uploaderContentFound: !!uploaderContent,
    uploaderContentVisible: !!uploaderContent && isVisible(uploaderContent),
    fileInputCount: fileInputs.length,
    fileInputs: fileInputs.map((el, i) => ({
      i,
      accept: el.accept,
      disabled: el.disabled,
      multiple: el.multiple,
      className: el.className,
      files: el.files?.length ?? 0,
    })),
  };
})()
```

## 手动验证问题

请一并回答这两个问题：

1. 你手动点一次顶部“图片”图标后，页面会不会立刻出现图片上传区域？
2. 你再手动点 `.bili-pics-uploader__add` 时，系统文件选择框会不会弹出？

## 最终回传格式

建议直接按这个格式发回：

```md
控制台输出：
```json
在这里粘贴脚本返回结果
```

手动验证：
1. 会 / 不会
2. 会 / 不会
```

