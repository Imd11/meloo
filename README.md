# Meloo

Meloo is a content distribution workspace for creators and operators.

Write once, choose your channels, and let the extension open each publishing backend, fill the content, upload assets, and help you send faster.

## What Meloo Does

Meloo is built for one very specific workflow:

- you already have content
- you need to distribute it to multiple platforms
- you do not want to repeat the same login, copy, paste, upload, and publish steps over and over

Instead of replacing native platform editors, Meloo sits above them as a unified distribution layer.

You prepare the content once, pick the target platforms, and Meloo orchestrates the publishing flow across different backends.

## Why It Exists

Multi-platform publishing is still fragmented.

- Each platform has its own editor and entry point
- Dynamic posts and long-form articles follow different publishing paths
- Some platforms need images, some need titles, some need target selection
- Teams end up doing repetitive manual work for every distribution cycle

Meloo turns that fragmented process into one workspace.

## Core Experience

Meloo currently combines several workflows into one extension:

- Create or edit content in a unified interface
- Import article content from a link
- Switch between `post` and `article` modes
- Select one or more target platforms
- Choose publishing targets when a platform requires them
- Decide between fill-only mode and auto-publish mode
- Track platform-by-platform sync status
- Reuse drafts and local working files inside the same flow

The product idea is simple:

`one content workspace -> many platform publishing flows`

## Product Positioning

Meloo is not just a social posting tool.

It is closer to a lightweight distribution operating system for content teams.

It is especially useful for:

- solo creators publishing the same idea across multiple channels
- editors managing both short-form and long-form distribution
- growth or brand teams operating many content accounts

## How It Works

The typical workflow looks like this:

1. Draft content inside Meloo, or import it from a URL
2. Choose whether the content is a `post` or an `article`
3. Select your destination platforms
4. Pick a target when the platform requires one
5. Start sync
6. Let Meloo open each publish page and execute the configured steps

Depending on the mode, Meloo can either:

- fill the content and leave the final click to you
- or continue through to auto-publish

## Platform Model

Meloo currently works around two main content models:

- `post`
  Short-form content, dynamic feeds, community posts, image-text flows
- `article`
  Long-form content, columns, blogs, official-account style publishing

The platform list changes frequently as the project evolves, so the README does not keep a hardcoded matrix here.

For current platform verification status, see:

- [PLATFORM_TEST_STATUS.md](./PLATFORM_TEST_STATUS.md)

## What Makes It Different

Most tools stop at scheduling, API management, or platform-specific publishing.

Meloo takes a different route:

- browser-native workflow
- unified operator interface
- extensible platform config layer
- DOM-driven publishing automation

That makes it fast to expand, practical for real-world operator workflows, and flexible across many publishing surfaces.

## Current State

Meloo is already usable as a working distribution system, but it is still evolving.

A few important realities:

- it depends heavily on platform page structures
- some platforms are stable, others are still under verification
- some destinations require explicit target selection
- auto-publish is inherently riskier than fill-only mode

So the right way to understand Meloo today is:

not “one-click guaranteed publishing everywhere”, but

“a unified, extensible content distribution workspace with browser automation at its core.”

## Tech Stack

- Chrome Extension Manifest V3
- React 18
- TypeScript
- Vite
- Vitest
- Dexie

## Local Development

Install dependencies:

```bash
npm install
```

Build the extension:

```bash
npm run build
```

Load it into Chrome:

1. Open `chrome://extensions`
2. Enable Developer Mode
3. Click `Load unpacked`
4. Select the project's `dist/` directory

After each code change:

```bash
npm run build
```

Then refresh the extension from the Chrome extensions page.

## Scripts

```bash
npm run dev
npm run build
npm run typecheck
npm run lint
npm run test
```

## Project Structure

```text
src/popup/         Extension UI and interaction flows
src/background/    Sync orchestration and tab control
src/content/       In-page execution logic
src/platforms/     Platform configs and adapters
src/shared/        Shared types, messages, and storage
src/utils/         Extraction and utility modules
```

## Roadmap Direction

The natural next steps for Meloo include:

- clearer platform categories
- stronger platform capability matrix
- better pre-distribution adaptation
- more stable verification and testing coverage
- better operator ergonomics for complex distribution workflows

## Disclaimer

Meloo automates content publishing through browser extension workflows and page interaction.

Before using it in production, you should verify:

- platform rules and policy compliance
- whether auto-publish is appropriate for your workflow
- whether manual review is still required before sending

This project is not officially affiliated with any target platform.
