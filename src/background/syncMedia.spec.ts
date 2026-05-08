import { describe, expect, it } from 'vitest';
import { getPostImageDataUrls } from './syncMedia';

describe('getPostImageDataUrls', () => {
  it('uses the cover image when a social post has no inline images', () => {
    expect(getPostImageDataUrls({
      coverImageDataUrl: 'data:image/png;base64,cover',
      imageDataUrls: [],
    })).toEqual(['data:image/png;base64,cover']);
  });

  it('keeps the cover first and removes duplicate inline images', () => {
    expect(getPostImageDataUrls({
      coverImageDataUrl: 'data:image/png;base64,cover',
      imageDataUrls: ['data:image/png;base64,cover', 'data:image/png;base64,inline'],
    })).toEqual(['data:image/png;base64,cover', 'data:image/png;base64,inline']);
  });

  it('respects the platform image limit', () => {
    expect(getPostImageDataUrls({
      coverImageDataUrl: 'data:image/png;base64,cover',
      imageDataUrls: ['data:image/png;base64,one', 'data:image/png;base64,two'],
    }, 2)).toEqual(['data:image/png;base64,cover', 'data:image/png;base64,one']);
  });
});
