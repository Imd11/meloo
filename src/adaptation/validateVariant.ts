import type { PlatformVariant, PlatformVariantIssue } from '@/shared/adaptationTypes';
import type { PlatformConfig } from '@/shared/types';

export const validateVariant = (
  variant: PlatformVariant,
  platformConfig: PlatformConfig,
): PlatformVariant => {
  const issues: PlatformVariantIssue[] = [...variant.issues];

  // 标题校验
  if (platformConfig.selectors.titleInput && !variant.title) {
    issues.push({
      level: 'blocked',
      code: 'title_missing',
      message: '该平台需要标题',
    });
  }

  // 内容长度校验
  if (variant.body.length > platformConfig.limits.textLength * 2) {
    issues.push({
      level: 'warning',
      code: 'content_too_long',
      message: `内容可能超出平台限制 (${platformConfig.limits.textLength} 字)`,
    });
  }

  // 封面校验
  if (platformConfig.selectors.coverImageUpload && !variant.coverImageDataUrl) {
    issues.push({
      level: 'warning',
      code: 'cover_missing',
      message: '该平台建议上传封面图',
    });
  }

  // 更新状态
  const hasBlocked = issues.some((i) => i.level === 'blocked');
  const hasWarning = issues.some((i) => i.level === 'warning');

  let status = variant.status;
  if (variant.status !== 'edited' && variant.status !== 'locked' && variant.status !== 'skipped') {
    if (hasBlocked) {
      status = 'blocked';
    } else if (hasWarning) {
      status = 'warning';
    } else {
      status = 'ready';
    }
  }

  return {
    ...variant,
    status,
    issues,
  };
};
