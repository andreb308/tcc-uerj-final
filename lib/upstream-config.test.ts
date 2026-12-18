import { describe, expect, it } from 'vitest';
import { appleLyricsBaseUrl, itunesStorefront } from '@/lib/upstream-config';

describe('itunesStorefront', () => {
  it('defaults to the Brazilian storefront', () => {
    expect(itunesStorefront({})).toBe('br');
    expect(itunesStorefront({ ITUNES_STOREFRONT: '  ' })).toBe('br');
  });

  it('uses ITUNES_STOREFRONT when set, lower-cased', () => {
    expect(itunesStorefront({ ITUNES_STOREFRONT: ' US ' })).toBe('us');
  });
});

describe('appleLyricsBaseUrl', () => {
  it('defaults to the Paxsenix lyrics proxy', () => {
    expect(appleLyricsBaseUrl({})).toBe('https://lyrics.paxsenix.org');
    expect(appleLyricsBaseUrl({ APPLE_LYRICS_BASE_URL: '' })).toBe('https://lyrics.paxsenix.org');
  });

  it('uses APPLE_LYRICS_BASE_URL when set, without a trailing slash', () => {
    expect(appleLyricsBaseUrl({ APPLE_LYRICS_BASE_URL: 'https://mirror.example.com/apple/' })).toBe(
      'https://mirror.example.com/apple'
    );
  });
});
