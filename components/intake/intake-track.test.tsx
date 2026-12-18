import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { VERSE_SELECTION_MAX_LENGTH } from '@/lib/schemas/report';
import type { TrackSearchResult } from '@/lib/track-search';
import { api, pause, renderIntake, submissions } from '@/test/intake/render-intake';
import {
  artistField,
  chooseLines,
  executeButton,
  pickTrack,
  trackField,
} from '@/test/intake/steps';

function track(id: number, title: string, artist: string): TrackSearchResult {
  return {
    id,
    title,
    artist,
    fullTitle: `${title} by ${artist}`,
    albumCover: { small: `http://cdn-images.dzcdn.net/images/cover/${id}/56x56.jpg` },
  };
}

// What the Track search really answers to "hello": three Tracks with exactly this title.
const HELLO_NO_LIMIT = track(1, 'Hello', 'No Limit');
const HELLO_ADELE = track(2, 'Hello', 'Adele');
const HELLO_LIONEL = track(3, 'Hello', 'Lionel Richie');

const verseSelection = () => screen.queryByText(/\[\d+\] .* line/);
const languageMenu = () => screen.getByRole('combobox', { name: 'Target_Lang' });

beforeEach(() => {
  api.respond('artists', [
    { id: 'adele', name: 'Adele' },
    { id: 'coldplay', name: 'Coldplay' },
  ]);
  api.respond('tracks', [HELLO_NO_LIMIT, HELLO_ADELE, HELLO_LIONEL]);
  api.respond('lyrics', ({ params }) => [
    { number: '01', text: `${params.artist} first line` },
    { number: '02', text: `${params.artist} second line` },
  ]);
});

describe('choosing a Track', () => {
  it('selects the Track the user clicked when several share its title', async () => {
    const { user } = renderIntake();

    await pickTrack(user, 'hello', /Adele/);
    expect(await screen.findByText('Hello de Adele')).toBeVisible();

    await chooseLines(user, 'Adele first line');
    await user.click(executeButton());
    expect(submissions()).toEqual([
      {
        artist: 'Adele',
        trackTitle: 'Hello',
        targetLanguage: 'ENGLISH',
        artifactData: '[01] Adele first line',
        albumCover: HELLO_ADELE.albumCover,
      },
    ]);
  });

  it('shows the artist of the picked Track, whatever was typed before', async () => {
    const { user } = renderIntake();

    await user.type(artistField(), 'cold');
    await user.click(await screen.findByRole('option', { name: 'Coldplay' }));
    await pickTrack(user, 'hello', /Adele/);

    expect(artistField()).toHaveValue('Adele');
    expect(trackField()).toHaveValue('Hello');
  });

  it('keeps a typed artist when the user moves on without picking a suggestion', async () => {
    const { user } = renderIntake();

    await user.type(artistField(), 'Adel');
    await screen.findByRole('option', { name: 'Adele' });
    await user.click(trackField());
    await pause(50);

    expect(artistField()).toHaveValue('Adel');
  });

  it('keeps a typed title when the user moves on without picking a Track', async () => {
    const { user } = renderIntake();

    await user.type(trackField(), 'hell');
    await screen.findByRole('option', { name: /Adele/ });
    await user.click(artistField());
    await pause(50);

    expect(trackField()).toHaveValue('hell');
  });

  it('switches directly to another Track from the reopened results', async () => {
    const { user } = renderIntake();

    await pickTrack(user, 'hello', /No Limit/);
    expect(await screen.findByText('Hello de No Limit')).toBeVisible();
    await pause(400);
    await user.click(trackField());
    await user.click(await screen.findByRole('option', { name: /Lionel Richie/ }));

    expect(await screen.findByText('Hello de Lionel Richie')).toBeVisible();
    expect(artistField()).toHaveValue('Lionel Richie');
    expect(trackField()).toHaveValue('Hello');
  });

  it('switches directly between Tracks with different titles', async () => {
    api.respond('tracks', [HELLO_ADELE, track(4, 'Hello Again', 'Neil Diamond')]);
    const { user } = renderIntake();

    await pickTrack(user, 'hello', /Adele/);
    await user.click(trackField());
    await user.click(await screen.findByRole('option', { name: /Neil Diamond/ }));

    expect(await screen.findByText('Hello Again de Neil Diamond')).toBeVisible();
    expect(trackField()).toHaveValue('Hello Again');
  });
});

describe('changing a complete Intake', () => {
  async function completeIntake() {
    const { user } = renderIntake();
    await pickTrack(user, 'hello', /No Limit/);
    await chooseLines(user, 'No Limit first line');
    expect(verseSelection()).toBeVisible();
    return user;
  }

  it('keeps the Verse Selection when the same Track is picked again', async () => {
    const user = await completeIntake();

    await user.click(trackField());
    await user.click(await screen.findByRole('option', { name: /No Limit/ }));

    expect(verseSelection()).toHaveTextContent('[01] No Limit first line');
    expect(trackField()).toHaveValue('Hello');
  });

  it('clears the Track and its Verse Selection when the artist is edited', async () => {
    const user = await completeIntake();

    await user.clear(artistField());
    await user.type(artistField(), 'Coldplay');
    await user.tab();

    expect(verseSelection()).not.toBeInTheDocument();
    expect(artistField()).toHaveValue('Coldplay');
    expect(trackField()).toHaveValue('');
    await user.click(executeButton());
    expect(submissions()).toEqual([]);
  });

  it('clears the Track and its Verse Selection when another artist is picked', async () => {
    const { user } = renderIntake();
    await user.type(artistField(), 'a');
    await user.click(await screen.findByRole('option', { name: 'Adele' }));
    await pickTrack(user, 'hello', /No Limit/);
    await chooseLines(user, 'No Limit first line');

    await user.click(artistField());
    await user.click(await screen.findByRole('option', { name: 'Coldplay' }));

    expect(verseSelection()).not.toBeInTheDocument();
    expect(artistField()).toHaveValue('Coldplay');
    expect(trackField()).toHaveValue('');
    await user.click(executeButton());
    expect(submissions()).toEqual([]);
  });

  it('clears the Track and its Verse Selection when the title is edited', async () => {
    const user = await completeIntake();

    await user.type(trackField(), 's');

    expect(artistField()).toHaveValue('No Limit');
    expect(trackField()).toHaveValue('Hellos');
    expect(verseSelection()).not.toBeInTheDocument();
    expect(screen.queryByText('Hello de No Limit')).not.toBeInTheDocument();
  });

  it('clears the Verse Selection when another Track is picked', async () => {
    const user = await completeIntake();

    await user.click(trackField());
    await user.click(await screen.findByRole('option', { name: /Lionel Richie/ }));

    expect(verseSelection()).not.toBeInTheDocument();
    expect(await screen.findByText('Hello de Lionel Richie')).toBeVisible();
  });

  it('keeps the Track and Verse Selection when the target language changes', async () => {
    const user = await completeIntake();

    await user.click(languageMenu());
    await user.click(await screen.findByRole('option', { name: 'French' }));
    await user.click(executeButton());

    expect(submissions()).toMatchObject([
      { artist: 'No Limit', targetLanguage: 'FRENCH', artifactData: '[01] No Limit first line' },
    ]);
  });

  it('lets the user reset the Verse Selection and choose another part', async () => {
    const user = await completeIntake();

    await user.click(screen.getByRole('button', { name: '[ RESET ]' }));
    await chooseLines(user, 'No Limit second line');
    await user.click(executeButton());

    expect(submissions()).toMatchObject([
      { trackTitle: 'Hello', artifactData: '[02] No Limit second line' },
    ]);
  });
});

it('opens the lyrics dialog with nothing selected for each new Track', async () => {
  const { user } = renderIntake();

  await pickTrack(user, 'hello', /No Limit/);
  await user.click(await screen.findByRole('button', { name: '[ FETCH_EVIDENCE ]' }));
  await user.click(await screen.findByText('No Limit first line'));
  expect(screen.getByText('1 linha selecionada')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Cancelar' }));

  await user.click(trackField());
  await user.click(await screen.findByRole('option', { name: /Lionel Richie/ }));
  await user.click(await screen.findByRole('button', { name: '[ FETCH_EVIDENCE ]' }));

  expect(await screen.findByText('Lionel Richie first line')).toBeVisible();
  expect(screen.getByText('0 linhas selecionadas')).toBeInTheDocument();
});

it('says the Verse Selection is too long, and keeps it', async () => {
  const longLine = `Endless line ${'la '.repeat(VERSE_SELECTION_MAX_LENGTH / 3)}`;
  api.respond('lyrics', [{ number: '01', text: longLine }]);
  const { user } = renderIntake();
  await pickTrack(user, 'hello', /Adele/);
  await chooseLines(user, longLine.trim());

  await user.click(executeButton());

  expect(await screen.findByText(/O trecho selecionado é muito longo/)).toBeVisible();
  expect(submissions()).toEqual([]);
  expect(screen.getByText(/\[01\] Endless line/)).toBeInTheDocument();
});

describe('searching', () => {
  it('sends one search per pause in typing, not one per keystroke', async () => {
    const { user } = renderIntake();

    await user.type(artistField(), 'coldplay');
    await screen.findByRole('option', { name: 'Coldplay' });
    await pause(400);

    expect(api.requests('artists').map(({ params }) => params)).toEqual([{ q: 'coldplay' }]);
    expect(api.requests('tracks').map(({ params }) => params)).toEqual([
      { q: '', artist: 'coldplay' },
    ]);
  });

  it('narrows the Track search by a typed artist', async () => {
    const { user } = renderIntake();

    await user.type(artistField(), 'adele');
    await user.type(trackField(), 'hello');

    await waitFor(() =>
      expect(api.requests('tracks').at(-1)?.params).toEqual({ q: 'hello', artist: 'adele' })
    );
  });

  it('sends nothing when there is no text to search for', async () => {
    const { user } = renderIntake();

    await user.type(artistField(), '   ');
    await user.type(trackField(), '   ');
    await pause(400);

    expect(api.requests()).toEqual([]);
  });

  it('offers every Track the search returned, even when its title differs', async () => {
    api.respond('tracks', [track(5, 'Olá', 'Adele'), HELLO_LIONEL]);
    const { user } = renderIntake();

    await user.type(trackField(), 'helo');

    const results = await screen.findByRole('listbox');
    await within(results).findByRole('option', { name: /Olá/ });
    expect(within(results).getAllByRole('option')).toHaveLength(2);
  });

  it('offers the same results after a pick, without searching again', async () => {
    const { user } = renderIntake();
    await pickTrack(user, 'hello', /Adele/);
    await pause(400);

    await user.click(trackField());

    expect(await screen.findAllByRole('option')).toHaveLength(3);
    expect(api.requests('tracks')).toHaveLength(1);
    expect(api.requests('artists')).toEqual([]);
  });
});
