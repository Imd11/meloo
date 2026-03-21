# Chrome Web Store Submission Pack

This document prepares the core materials needed for a Chrome Web Store submission for Meloo.

## 1. Product Summary

### Product name

Meloo

### Recommended category

Productivity

### Recommended primary language

Simplified Chinese

Reason:

- the current extension UI is primarily Chinese
- the current target users are more likely to be Chinese-speaking creators and operators

## 2. Short Description

Use this for the Chrome Web Store short description field:

```text
一个面向创作者与运营团队的多平台内容分发工作台，支持统一编辑、目标选择、同步填充与自动发布。
```

## 3. Detailed Description

Use this as the primary store description:

```text
Meloo 是一个面向内容创作者、编辑与运营团队的多平台内容分发工作台。

你可以在一个统一界面中准备内容、选择目标平台，再由扩展自动打开各平台发布后台，完成标题填充、正文填充、图片上传，以及按需自动发布。

Meloo 适合这些场景：

1. 一篇内容需要同步到多个平台
2. 同时运营动态平台与文章平台
3. 不想重复进行登录、复制、粘贴、传图、点击发布

核心能力包括：

- 统一编辑内容
- 从链接导入文章正文
- 区分动态与文章两种内容模式
- 多平台勾选分发
- 对部分平台支持目标选择
- 支持只填充内容或自动发布
- 展示逐平台同步状态
- 本地草稿与工作流保存

Meloo 不是平台官方 API 聚合器，也不是承诺全平台 100% 稳定自动发布的 SaaS 服务。

它更准确的定位是：
一个以浏览器扩展为运行载体、以页面自动化为核心能力的内容分发工作台。

如果你经常需要把同一份内容分发到多个平台，Meloo 可以显著减少重复操作，提高分发效率。
```

## 4. Permission Justification

Chrome Web Store reviewers will likely focus on the current permissions set.

Current manifest permissions:

- `storage`
- `tabs`
- `scripting`
- `cookies`
- host permission: `<all_urls>`

Recommended reviewer explanation:

### `storage`

Used to save local drafts, sync history, selected platforms, and extension state on the user's device.

### `tabs`

Used to open publishing pages, reuse existing platform tabs, switch focus to the correct tab, and manage publishing flows initiated by the user.

### `scripting`

Used to inject and run platform-specific automation logic inside supported publishing pages so the extension can fill forms, upload content, and complete user-requested actions.

### `cookies`

Used to determine whether the user is logged in to supported platforms and, for some platforms, to fetch the user's own profile metadata or available publishing targets.

### `<all_urls>`

Used for two closely related user-facing features:

1. importing article content from arbitrary URLs explicitly provided by the user
2. supporting a large set of publishing backends across multiple domains

Because Meloo is a cross-platform distribution tool rather than a single-site extension, broad host access is currently required to deliver the main product workflow.

## 5. Privacy Answers

Suggested answers for the Chrome Web Store privacy section:

### Does the extension collect or process user data?

Yes.

### What data is processed?

- Website content the user explicitly imports
- Draft content entered by the user
- Selected target platforms and destinations
- Limited platform profile metadata such as username and avatar
- Authentication-related cookie presence for supported platforms
- Page URLs and tab state needed for importing and publishing

### Is data sold to third parties?

No.

### Is data used for advertising or profiling?

No.

### Is data transferred to a backend controlled by the developer?

No Meloo-operated backend is used for core extension workflows.

### Is data shared with third parties?

Only when necessary for the user-facing functionality of the extension, such as requests to supported publishing platforms and certain remote image handling flows.

### Privacy policy URL

Publish and use a public URL for:

- `PRIVACY_POLICY.md`

If the repository is public, you can use the GitHub file URL after pushing:

```text
https://github.com/Imd11/meloo/blob/main/PRIVACY_POLICY.md
```

If you want a cleaner policy URL, publish it through GitHub Pages or your own site.

## 6. Listing Risks To Fix Or Explain

### High review risk

- `<all_urls>` will likely trigger deeper review because it grants broad site access
- the extension reads cookies from supported platform domains
- the extension can interact with authenticated publishing pages and automate publishing actions

### What has already been improved

- the unused `debugger` permission has been removed
- the permission set is now narrower than before

### Recommended reviewer note

Use a support note or review response like this if needed:

```text
Meloo is a cross-platform content distribution extension. It requires broad host access because users can import content from arbitrary URLs and publish to many different platform backends. The extension does not run a Meloo-operated backend for collecting user content. It stores drafts locally and only interacts with user-selected sites to provide the requested import and publishing workflow.
```

## 7. Screenshot Checklist

You still need to prepare the actual Chrome Web Store screenshots manually, but this is the recommended shot list.

Use real product UI, real workflows, and avoid empty states.

### Screenshot 1

Title:

`统一内容工作台`

Show:

- main editor
- content mode switcher
- selected platforms area

### Screenshot 2

Title:

`一份内容，分发到多个平台`

Show:

- multiple platforms selected
- clear platform cards
- sync CTA visible

### Screenshot 3

Title:

`支持目标选择的平台分发`

Show:

- Reddit or 知识星球 target selection visible
- default target already shown

### Screenshot 4

Title:

`文章导入与二次编辑`

Show:

- URL import module
- imported content in editor

### Screenshot 5

Title:

`逐平台同步状态追踪`

Show:

- sync status panel
- success / pending / failed examples if possible

### Screenshot guidance

- keep screenshots consistent in theme and language
- use Chinese UI if the store listing is Chinese-first
- do not use screenshots that promise unsupported functionality
- do not include misleading platform claims
- keep sensitive account information blurred if needed

Chrome's developer policies require screenshots and listing metadata to be accurate and non-misleading.

## 8. Submission Checklist

Before submitting:

- [ ] Confirm manifest version is `0.1.0`
- [ ] Upload the packaged zip built from `dist/`
- [ ] Add a privacy policy URL
- [ ] Use the short description above
- [ ] Use the detailed description above
- [ ] Upload real screenshots
- [ ] Double-check that the store listing language matches the in-product UI
- [ ] Make sure support contact information is filled in
- [ ] Be ready to explain why `<all_urls>` is required
