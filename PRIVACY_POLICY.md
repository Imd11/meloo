# Meloo Privacy Policy

Last updated: December 2, 2026

## Overview

Meloo is a Chrome extension for multi-platform content distribution.

Its purpose is to help users prepare content once, then open supported publishing pages, fill content, upload assets, and assist with publishing across multiple platforms.

This privacy policy explains what data Meloo processes, why it is processed, where it is stored, and whether it is shared.

## What Meloo Processes

Meloo may process the following categories of data:

- Content entered by the user, including titles, body text, images, and media selected for publishing
- Draft data saved locally by the extension
- User-selected target platforms and target destinations such as subreddit or group selections
- Limited account profile information retrieved from supported platforms, such as username and avatar
- Authentication-related browser cookies only to determine login state or perform user-requested platform actions
- Web page content from URLs the user explicitly asks Meloo to import
- Tab URLs and page state needed to open, reuse, and control publishing tabs

## How Meloo Uses Data

Meloo uses this data only to provide its core user-facing functionality:

- importing content from a URL the user provides
- checking whether the user is logged in to a supported platform
- showing the user's connected account identity inside the extension
- loading platform-specific publishing targets when required
- filling publishing forms on supported sites
- uploading images or media selected by the user
- helping the user publish or auto-publish content when explicitly requested
- saving drafts and sync history locally on the user's device

Meloo does not use data for advertising, profiling, or resale.

## Data Storage

Meloo primarily stores working data locally on the user's device, including:

- `chrome.storage.local`
- local browser storage such as `localStorage`
- extension-local IndexedDB/Dexie data

This local data may include draft content, selected platforms, selected targets, sync history, and cached profile metadata.

## Data Sharing

Meloo does not send user data to a Meloo-operated backend server.

Data is sent only when required to provide the extension's core functionality, including:

- requests to supported platform domains in order to fetch profile information, fetch available publishing targets, import content, or complete user-requested publishing actions
- requests to third-party image proxy services when needed to fetch or normalize remote images for the extension workflow
- optional requests to DeepSeek when you click AI generation or send an AI chat message. Generating a platform version sends the draft title and text, target platform instructions, image count and cover presence. AI chat sends the conversation and the workspace context used to answer it. These requests use your own DeepSeek API key.

At the time of writing, the project includes image proxy behavior through `images.weserv.nl` for certain remote image handling flows.

Meloo does not sell user data to third parties.

## Cookies and Authentication Data

Meloo may read authentication-related cookies from supported platform domains in order to:

- determine whether the user is logged in
- fetch the user's own profile metadata
- load target lists such as subreddit or group options
- complete publishing actions the user has explicitly initiated

Meloo does not expose raw cookies to other users, and does not transmit raw cookies to a Meloo backend.

## Browsing Activity

Meloo may access page content, page URLs, and supported publishing pages only to the extent necessary for features the user explicitly uses, such as:

- importing content from a page
- opening a supported publishing backend
- filling a publishing form
- uploading assets
- confirming a publish result

Meloo is not intended for general-purpose browsing surveillance.

## User Control

Users control when Meloo is used. Users can:

- choose whether to import a page
- choose which platforms to connect and publish to
- choose whether to use fill-only mode or auto-publish mode
- use local platform adaptation while editing, or explicitly generate versions with DeepSeek
- add, replace or remove a DeepSeek API key in the extension. The key is stored locally in your browser profile and is sent to DeepSeek for authentication when you use its features.
- remove the extension at any time
- clear extension-local data by removing the extension or clearing extension storage

## Data Retention

Locally saved drafts, sync history, and cached metadata remain on the user's device until they are overwritten, cleared, or the extension is removed.

Meloo does not operate a central server for retaining this data.

## Security

Meloo uses HTTPS requests where platform workflows require network communication.

Because Meloo interacts with authenticated platform sessions and publishing pages, users should review content carefully before enabling auto-publish.

## Changes

This privacy policy may be updated as the product evolves. The latest version should always be published at the URL used in the Chrome Web Store listing.

## Contact

If you publish Meloo to the Chrome Web Store, add a valid support contact and policy URL in the store listing.
