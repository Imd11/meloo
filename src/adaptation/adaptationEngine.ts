import type { CanonicalDraft, PlatformVariant } from '@/shared/adaptationTypes';
import { normalizeDraft } from './normalize';
import { generateVariant } from './generateVariant';
import { validateVariant } from './validateVariant';
import { getPlatformProfile } from '@/platforms/adaptation/profiles';
import { allPlatformConfigs } from '@/platforms/configs';

export interface AdaptationEngineOptions {
  draft: CanonicalDraft;
  targetPlatformIds: readonly string[];
}

export const generateAllVariants = (
  options: AdaptationEngineOptions,
): Map<string, PlatformVariant> => {
  const { draft, targetPlatformIds } = options;
  const results = new Map<string, PlatformVariant>();

  // Step 1: Normalize 母稿（只做一次）
  const normalized = normalizeDraft(draft.title, draft.content);

  for (const platformId of targetPlatformIds) {
    const profile = getPlatformProfile(platformId);
    if (!profile) {
      continue;
    }

    const platformConfig = allPlatformConfigs.find((c) => c.id === platformId);
    if (!platformConfig) continue;

    // Step 2-3: 生成
    let variant = generateVariant({
      draft: normalized,
      profile,
      platformId,
      sourceVersion: draft.sourceVersion,
    });

    // Step 4: 校验
    variant = validateVariant(variant, platformConfig);

    // 如果有封面/图片，从 draft 中继承
    if (draft.coverImageDataUrl || draft.imageDataUrls.length > 0) {
      variant = {
        ...variant,
        coverImageDataUrl: draft.coverImageDataUrl ?? variant.coverImageDataUrl,
        imageDataUrls: draft.imageDataUrls.length > 0 ? draft.imageDataUrls : variant.imageDataUrls,
      };
    }

    if (draft.selectedTargets?.[platformId]) {
      variant = {
        ...variant,
        target: draft.selectedTargets[platformId],
      };
    }

    results.set(platformId, variant);
  }

  return results;
};
