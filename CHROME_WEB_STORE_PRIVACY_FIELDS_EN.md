# Chrome Web Store Privacy Fields (English)

Use the following text for the Chrome Web Store privacy and permissions review form.

## Privacy Policy URL

```text
https://meloo-privacy-policy-site-ido2fncem-jinhang-yangs-projects.vercel.app
```

## Single Purpose Description

```text
Meloo is a multi-platform content adaptation and distribution workspace for writers and content creators. It helps users prepare content in one interface, choose target platforms, and automatically open each platform's publishing page to fill in text, upload images, select targets when needed, and assist with publishing. The extension's single purpose is to help users complete cross-platform content distribution workflows.
```

## Why Meloo Requests `storage`

```text
Used to save drafts, selected platforms, target selections, sync state, and workflow history locally on the user's device, so work can continue after the extension is closed or refreshed.
```

## Why Meloo Requests `tabs`

```text
Used to open, switch, reuse, and manage the publishing pages of the platforms selected by the user, so content can be synced to the correct destination and the extension can operate on the right browser tab during distribution.
```

## Why Meloo Requests `scripting`

```text
Used to run page automation on the publishing pages of platforms explicitly selected by the user, including filling titles, body text, uploading images, selecting targets, and triggering user-requested publishing actions.
```

## Why Meloo Requests `cookies`

```text
Used to detect whether the user is signed in to supported platforms and, on some platforms, to read account state, load available publishing targets, or complete publishing flows initiated by the user. Meloo does not send these cookies to its own servers.
```

## Why Meloo Requests Host Permissions

```text
Meloo is a cross-platform content distribution extension. It needs access to the publishing domains of multiple platforms in order to complete user-initiated distribution workflows. It also supports importing content from article links provided by the user, so broad host permissions are required to read those pages and open the corresponding publishing backends. These permissions are used only for content import and distribution workflows, not for general browsing surveillance.
```
