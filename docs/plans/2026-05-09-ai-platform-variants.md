# AI Platform Variants Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Keep the current distribution UX unchanged while generating platform-specific variants with DeepSeek Flash.

**Architecture:** Add a structured platform AI context layer and an AI variant generator. Keep the existing variant map, review gallery, validation, and sync execution flow. AI failures produce a warning fallback variant using the source draft so the current button flow is not permanently blocked.

**Tech Stack:** React, TypeScript, Vitest, Chrome extension runtime messaging, DeepSeek chat completions with `deepseek-v4-flash`.

---

### Task 1: Platform AI Context Schema

**Files:**
- Create: `src/adaptation/platformAIContext.ts`
- Test: `src/adaptation/platformAIContext.spec.ts`

**Steps:**
1. Write failing tests proving every `allPlatformConfigs` entry has an AI context.
2. Verify the tests fail because the context module does not exist.
3. Add `PlatformAIContext` types and `getPlatformAIContext`.
4. Verify tests pass.

### Task 2: Full Platform Context Mapping

**Files:**
- Modify: `src/adaptation/platformAIContext.ts`
- Test: `src/adaptation/platformAIContext.spec.ts`

**Steps:**
1. Add tests for Facebook, Instagram, title-required platforms, and image limits.
2. Verify the tests fail.
3. Fill contexts for all platforms in `allPlatformConfigs`.
4. Verify tests pass.

### Task 3: AI Prompt Builder

**Files:**
- Create: `src/adaptation/aiVariantPrompt.ts`
- Test: `src/adaptation/aiVariantPrompt.spec.ts`

**Steps:**
1. Add tests that the prompt includes Meloo's three-layer strategy, platform context, draft, avoid rules, and JSON-only output schema.
2. Verify tests fail because the prompt builder does not exist.
3. Implement `buildAIVariantMessages`.
4. Verify tests pass.

### Task 4: DeepSeek Flash Variant Generator

**Files:**
- Create: `src/adaptation/aiVariantGenerator.ts`
- Test: `src/adaptation/aiVariantGenerator.spec.ts`

**Steps:**
1. Add tests for successful AI JSON conversion into `PlatformVariant`.
2. Add tests for failed AI calls producing a warning fallback variant using source draft content.
3. Implement the generator with injectable fetcher and `deepseek-v4-flash`.
4. Validate AI output with `validateVariant`.

### Task 5: Hook Integration

**Files:**
- Modify: `src/popup/hooks/usePlatformVariants.ts`
- Test: `src/popup/hooks/usePlatformVariants.spec.ts`

**Steps:**
1. Add tests that selected platform changes use a stable dependency key.
2. Replace synchronous rules generation with concurrent per-platform AI generation.
3. Ensure one failed platform does not block other variants.
4. Preserve existing UX state: `variants`, `isGenerating`, regenerate, lock, skip, edit.

### Task 6: Verification

**Commands:**
- `npx vitest run src/adaptation/platformAIContext.spec.ts src/adaptation/aiVariantPrompt.spec.ts src/adaptation/aiVariantGenerator.spec.ts src/popup/hooks/usePlatformVariants.spec.ts`
- `npm run build`

Expected: targeted tests pass and production build succeeds.
