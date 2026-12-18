// Apple ids picked at Intake narrow the searches that follow (ADR 0008): an iTunes artist
// suggestion narrows the Track search to that artist, and an iTunes Track asks for its lyrics
// by id. Suggestions served by Deezer or MusicBrainz carry no id, and nothing is sent in its
// place: a Deezer Track sends its length instead, so the server can find its Apple id.
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { TrackSearchResult } from '@/lib/track-search';
import { api, pause, renderIntake } from '@/test/intake/render-intake';
import { artistField, pickTrack, trackField } from '@/test/intake/steps';

const ITUNES_ADELE = { id: '262836961', name: 'Adele', appleArtistId: 262836961 };
const MUSICBRAINZ_COLDPLAY = { id: 'cc197bad-dc9c-440d-a5b5-d52ba2e14234', name: 'Coldplay' };

const ITUNES_HELLO: TrackSearchResult = {
  id: 1051394215,
  appleTrackId: 1051394215,
  title: 'Hello',
  artist: 'Adele',
  fullTitle: 'Hello by Adele',
  albumCover: null,
};
const DEEZER_YELLOW: TrackSearchResult = {
  id: 3135556,
  title: 'Yellow',
  artist: 'Coldplay',
  fullTitle: 'Yellow by Coldplay',
  albumCover: null,
};
const DEEZER_ENVOLVER: TrackSearchResult = {
  id: 1586254062,
  title: 'Envolver',
  artist: 'Anitta',
  fullTitle: 'Envolver by Anitta',
  durationSeconds: 193,
  albumCover: null,
};
const ITUNES_FORTNIGHT: TrackSearchResult = {
  id: 1740019340,
  appleTrackId: 1740019340,
  title: 'Fortnight (feat. Post Malone)',
  artist: 'Taylor Swift',
  fullTitle: 'Fortnight (feat. Post Malone) by Taylor Swift',
  durationSeconds: 229,
  albumCover: null,
};

const lastTrackSearch = () => api.requests('tracks').at(-1)?.params;

beforeEach(() => {
  api.respond('artists', [ITUNES_ADELE, MUSICBRAINZ_COLDPLAY]);
  api.respond('tracks', [ITUNES_HELLO, DEEZER_YELLOW, DEEZER_ENVOLVER, ITUNES_FORTNIGHT]);
  api.respond('lyrics', [{ number: '01', text: 'First line' }]);
});

describe('picking an artist', () => {
  it('narrows the Track search to an iTunes artist by its id', async () => {
    const { user } = renderIntake();

    await user.type(artistField(), 'adel');
    await user.click(await screen.findByRole('option', { name: 'Adele' }));
    await user.type(trackField(), 'hello');

    await waitFor(() =>
      expect(lastTrackSearch()).toEqual({ q: 'hello', artist: 'Adele', artistId: '262836961' })
    );
  });

  it('stops narrowing by the id once the user types over the artist', async () => {
    const { user } = renderIntake();
    await user.type(artistField(), 'adel');
    await user.click(await screen.findByRole('option', { name: 'Adele' }));
    await user.type(trackField(), 'hello');
    await waitFor(() => expect(lastTrackSearch()).toHaveProperty('artistId', '262836961'));

    await user.type(artistField(), 's');

    await waitFor(() => expect(lastTrackSearch()).toEqual({ q: 'hello', artist: 'Adeles' }));
  });

  it('sends no id for an artist suggestion from the MusicBrainz fallback', async () => {
    const { user } = renderIntake();

    await user.type(artistField(), 'cold');
    await user.click(await screen.findByRole('option', { name: 'Coldplay' }));
    await user.type(trackField(), 'yellow');

    await waitFor(() => expect(lastTrackSearch()).toEqual({ q: 'yellow', artist: 'Coldplay' }));
    await pause(400);
    expect(api.requests('tracks').every(({ params }) => !('artistId' in params))).toBe(true);
  });
});

describe('picking a Track', () => {
  const fetchLyrics = async (user: ReturnType<typeof renderIntake>['user']) => {
    await user.click(await screen.findByRole('button', { name: '[ FETCH_EVIDENCE ]' }));
    await screen.findByText('First line');
  };

  it('asks for the lyrics of an iTunes Track by its id', async () => {
    const { user } = renderIntake();

    await pickTrack(user, 'hello', /Hello/);
    await fetchLyrics(user);

    expect(api.requests('lyrics').map(({ params }) => params)).toEqual([
      { artist: 'Adele', title: 'Hello', appleTrackId: '1051394215' },
    ]);
  });

  it('asks for the lyrics of a Deezer Track with its length, so the server can find its id', async () => {
    const { user } = renderIntake();

    await pickTrack(user, 'envolver', /Envolver/);
    await fetchLyrics(user);

    expect(api.requests('lyrics').map(({ params }) => params)).toEqual([
      { artist: 'Anitta', title: 'Envolver', duration: '193' },
    ]);
  });

  it('asks for the lyrics of an iTunes Track with a length by its id and its length', async () => {
    const { user } = renderIntake();

    await pickTrack(user, 'fortnight', /Fortnight/);
    await fetchLyrics(user);

    expect(api.requests('lyrics').map(({ params }) => params)).toEqual([
      {
        artist: 'Taylor Swift',
        title: 'Fortnight (feat. Post Malone)',
        appleTrackId: '1740019340',
        duration: '229',
      },
    ]);
  });

  it('asks for the lyrics of a Deezer Track without a length by artist and title only', async () => {
    const { user } = renderIntake();

    await pickTrack(user, 'yellow', /Yellow/);
    await fetchLyrics(user);

    expect(api.requests('lyrics').map(({ params }) => params)).toEqual([
      { artist: 'Coldplay', title: 'Yellow' },
    ]);
  });
});
