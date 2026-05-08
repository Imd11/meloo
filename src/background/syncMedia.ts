interface PostImageSource {
  readonly coverImageDataUrl?: string;
  readonly imageDataUrls: readonly string[];
}

export const getPostImageDataUrls = (
  source: PostImageSource,
  limit?: number,
): string[] => {
  const images = [
    source.coverImageDataUrl,
    ...source.imageDataUrls,
  ].filter((url): url is string => !!url);

  const uniqueImages = Array.from(new Set(images));
  return typeof limit === 'number' ? uniqueImages.slice(0, limit) : uniqueImages;
};
