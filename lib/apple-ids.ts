/**
 * Parses an Apple id (artist or Track) from a query parameter. Only a positive safe integer
 * written in plain digits is an Apple id; anything else (a MusicBrainz UUID, `0`, `1e3`, a
 * number too large to be exact) gives `undefined`, so callers ignore it.
 */
export function parseAppleId(value: string | null | undefined): number | undefined {
  const text = value?.trim();
  if (!text || !/^\d+$/.test(text)) return undefined;
  const id = Number(text);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}
