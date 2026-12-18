/**
 * One artist suggestion from `/api/artists/search`. `appleArtistId` is set only when iTunes
 * served it (ADR 0008): MusicBrainz suggestions have UUID ids and no Apple id.
 */
export interface ArtistResult {
  id: string;
  name: string;
  appleArtistId?: number;
}
