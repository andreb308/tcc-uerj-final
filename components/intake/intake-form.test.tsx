import { screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import type { TrackSearchResult } from '@/lib/track-search';
import {
  api,
  holdNextSubmission,
  openSignIn,
  pause,
  renderIntake,
  setSession,
  submissions,
  visitedPages,
} from '@/test/intake/render-intake';

const HALO: TrackSearchResult = {
  id: 101,
  title: 'Halo',
  artist: 'Beyoncé',
  fullTitle: 'Halo by Beyoncé',
  albumCover: {
    small: 'http://cdn-images.dzcdn.net/images/cover/halo/56x56.jpg',
    medium: 'http://cdn-images.dzcdn.net/images/cover/halo/250x250.jpg',
  },
};

const artistField = () => screen.getByLabelText('Artist_Name');
const trackField = () => screen.getByLabelText('Track_Title');
const executeButton = () => screen.getByRole('button', { name: '[ EXECUTE PROTOCOL ]' });
const signInPanel = () => screen.queryByText('AUTENTICAÇÃO NECESSÁRIA');

type User = ReturnType<typeof renderIntake>['user'];

/** Fills in Intake up to the point where the Protocol can be executed. */
async function completeIntake(user: User) {
  await user.type(artistField(), 'beyon');
  await user.click(await screen.findByRole('option', { name: 'Beyoncé' }));
  await user.type(trackField(), 'halo');
  await user.click(await screen.findByRole('option', { name: /Halo/ }));
  await user.click(await screen.findByRole('button', { name: '[ FETCH_EVIDENCE ]' }));
  await user.click(await screen.findByText('First line'));
  await user.click(screen.getByText('Second line'));
  await user.click(screen.getByRole('button', { name: 'Confirm' }));
}

beforeEach(() => {
  api.respond('artists', [{ id: 'beyonce', name: 'Beyoncé' }]);
  api.respond('tracks', [HALO]);
  api.respond('lyrics', [
    { number: '01', text: '', annotation: '[Verse 1]' },
    { number: '02', text: 'First line' },
    { number: '03', text: 'Second line' },
    { number: '04', text: 'Third line' },
  ]);
});

it('submits the Track, Verse Selection and language the user chose', async () => {
  const { user } = renderIntake();

  await completeIntake(user);
  await user.click(executeButton());

  await waitFor(() => expect(visitedPages()).toEqual(['/report/report-1']));
  expect(submissions()).toEqual([
    {
      artist: 'Beyoncé',
      trackTitle: 'Halo',
      targetLanguage: 'ENGLISH',
      artifactData: '[02] First line\n\n[03] Second line',
      albumCover: HALO.albumCover,
    },
  ]);
  expect(api.requests('lyrics')).toEqual([
    { endpoint: 'lyrics', params: { artist: 'Beyoncé', title: 'Halo' } },
  ]);
});

it('opens the Analysis Report only once it has been created', async () => {
  const { user } = renderIntake();
  await completeIntake(user);
  const submission = holdNextSubmission();

  await user.click(executeButton());
  expect(submissions()).toHaveLength(1);
  expect(visitedPages()).toEqual([]);

  await submission.succeed('report-42');
  expect(visitedPages()).toEqual(['/report/report-42']);
});

it('lets the user submit the same Intake again after creating the report fails', async () => {
  const { user } = renderIntake();
  await completeIntake(user);
  const submission = holdNextSubmission();

  await user.click(executeButton());
  await submission.fail();
  expect(visitedPages()).toEqual([]);

  await user.click(executeButton());
  await waitFor(() => expect(visitedPages()).toEqual(['/report/report-1']));
  const [first, second] = submissions();
  expect(second).toEqual(first);
});

it('offers Tracks when a slow search answers', async () => {
  const search = api.hold('tracks');
  const { user } = renderIntake();

  await user.type(trackField(), 'halo');
  await waitFor(() => expect(api.requests('tracks').at(-1)?.params.q).toBe('halo'));
  expect(screen.queryByRole('option')).not.toBeInTheDocument();

  await search.respond([HALO]);
  expect(await screen.findByRole('option', { name: /Halo/ })).toBeVisible();
});

it('offers Tracks again when a search works after one that failed', async () => {
  api.fail('tracks');
  const { user } = renderIntake();

  await user.type(trackField(), 'hal');
  await waitFor(() => expect(api.requests('tracks').at(-1)?.params.q).toBe('hal'));
  await pause(50);
  expect(screen.queryByRole('option')).not.toBeInTheDocument();

  api.respond('tracks', [HALO]);
  await user.type(trackField(), 'o');
  expect(await screen.findByRole('option', { name: /Halo/ })).toBeVisible();
});

it('unlocks the form when the user signs in, and locks it when they sign out', async () => {
  const { user } = renderIntake({ session: 'signed-out' });

  expect(signInPanel()).toBeVisible();
  await user.type(trackField(), 'halo');
  expect(trackField()).toHaveValue('');
  expect(openSignIn).toHaveBeenCalled();

  setSession('signed-in');
  expect(signInPanel()).not.toBeInTheDocument();
  await user.type(trackField(), 'halo');
  expect(await screen.findByRole('option', { name: /Halo/ })).toBeVisible();

  setSession('signed-out');
  expect(signInPanel()).toBeVisible();
});

it('keeps fields read-only while the session loads', async () => {
  const { user } = renderIntake({ session: 'loading' });

  await user.type(trackField(), 'halo');
  expect(trackField()).toHaveValue('');

  setSession('signed-in');
  await user.type(trackField(), 'halo');
  expect(trackField()).toHaveValue('halo');
});

it('shows the preset Track during the tour and removes it afterwards', async () => {
  const { startTour, stopTour } = renderIntake();

  await startTour();
  expect(artistField()).toHaveValue('Taylor Swift');
  expect(trackField()).toHaveValue('The Fate of Ophelia');

  await stopTour();
  expect(artistField()).toHaveValue('');
  expect(trackField()).toHaveValue('');
});

it('takes a signed-out first-time visitor through the whole tour', async () => {
  const { user } = renderIntake({ session: 'signed-out', firstVisit: true });

  await user.click(await screen.findByRole('button', { name: '[ INICIAR TOUR ]' }));
  expect(trackField()).toHaveValue('The Fate of Ophelia');
  for (let step = 1; step < 6; step++) {
    await user.click(await screen.findByRole('button', { name: 'Próximo' }));
  }
  await user.click(screen.getByRole('button', { name: 'Concluir' }));

  expect(trackField()).toHaveValue('');
  expect(submissions()).toEqual([]);
});
