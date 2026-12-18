import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TrackSearchResult } from '@/lib/track-search';
import { api, pause, renderIntake, setSession, submissions } from '@/test/intake/render-intake';
import { artistField, pickTrack, trackField } from '@/test/intake/steps';
import { searchStatus } from './search-feedback';

const HALO: TrackSearchResult = {
  id: 101,
  title: 'Halo',
  artist: 'Beyoncé',
  fullTitle: 'Halo by Beyoncé',
  albumCover: null,
};

const retryButton = () => screen.queryByRole('button', { name: 'Tentar novamente' });

describe.each([
  {
    endpoint: 'artists' as const,
    field: artistField,
    found: () => api.respond('artists', [{ id: 'beyonce', name: 'Beyoncé' }]),
    option: 'Beyoncé',
    loading: 'Buscando artistas...',
    empty: /Nenhum artista encontrado/,
    failed: /Não foi possível buscar artistas/,
    idle: /Digite o nome do artista/,
  },
  {
    endpoint: 'tracks' as const,
    field: trackField,
    found: () => api.respond('tracks', [HALO]),
    option: /Halo/,
    loading: 'Buscando faixas...',
    empty: /Nenhuma faixa encontrada/,
    failed: /Não foi possível buscar faixas/,
    idle: /Digite um título/,
  },
])('searching $endpoint', ({ endpoint, field, found, option, loading, empty, failed, idle }) => {
  it('says it is searching from the first key until the results arrive', async () => {
    const search = api.hold(endpoint);
    const { user } = renderIntake();

    await user.type(field(), 'b');
    // Still waiting for a pause in typing: nothing was sent yet.
    expect(api.requests(endpoint)).toEqual([]);
    expect(screen.getByText(loading)).toBeVisible();
    expect(screen.queryByText(empty)).not.toBeInTheDocument();

    await waitFor(() => expect(api.requests(endpoint)).toHaveLength(1));
    expect(screen.getByText(loading)).toBeVisible();

    await search.respond([]);
    expect(await screen.findByText(empty)).toBeVisible();
    expect(screen.queryByText(loading)).not.toBeInTheDocument();
    expect(retryButton()).not.toBeInTheDocument();
  });

  it('says a search failed, and finds results when the user retries', async () => {
    api.fail(endpoint);
    const { user } = renderIntake();

    await user.type(field(), 'b');
    expect(await screen.findByText(failed)).toBeVisible();
    expect(screen.queryByText(empty)).not.toBeInTheDocument();
    // One automatic second attempt, so the failure shows within seconds.
    expect(api.requests(endpoint)).toHaveLength(2);

    found();
    await user.click(retryButton()!);
    expect(await screen.findByRole('option', { name: option })).toBeVisible();
    expect(screen.queryByText(failed)).not.toBeInTheDocument();
    expect(field()).toHaveValue('b');
    expect(field()).toHaveFocus();
  });

  it('lets a keyboard user retry a failed search', async () => {
    api.fail(endpoint);
    const { user } = renderIntake();
    await user.type(field(), 'b');
    await screen.findByText(failed);

    expect(screen.getByText(failed)).toHaveTextContent(/Enter/);

    found();
    await user.keyboard('{Enter}');

    expect(await screen.findByRole('option', { name: option })).toBeVisible();
    expect(field()).toHaveFocus();
    expect(submissions()).toEqual([]);
  });

  it('asks for text, instead of reporting no results, when nothing was searched', async () => {
    const { user } = renderIntake();

    await user.click(field());

    expect(await screen.findByText(idle)).toBeVisible();
    expect(screen.queryByText(empty)).not.toBeInTheDocument();
  });
});

it('reports a failed refetch of an empty search as failed, with a retry', () => {
  // An empty result stays cached when a later refetch fails: the failure must still show.
  expect(searchStatus(true, false, { data: [], isError: true })).toBe('failed');
  expect(searchStatus(true, false, { data: [], isError: false })).toBe('empty');
});

it('does not report "no artists" for an artist filled in by picking a Track', async () => {
  api.respond('tracks', [HALO]);
  const { user } = renderIntake();
  await pickTrack(user, 'halo', /Halo/);
  await pause(400);

  await user.click(artistField());

  expect(artistField()).toHaveValue('Beyoncé');
  expect(await screen.findByText(/Digite o nome do artista/)).toBeVisible();
  expect(screen.queryByText(/Nenhum artista encontrado/)).not.toBeInTheDocument();
});

it('never offers results of an earlier search while the next one is pending', async () => {
  api.respond('tracks', [HALO]);
  const { user } = renderIntake();
  await user.type(trackField(), 'halo');
  await screen.findByRole('option', { name: /Halo/ });

  await user.type(trackField(), 's');

  expect(screen.getByText('Buscando faixas...')).toBeVisible();
  expect(screen.queryByRole('option')).not.toBeInTheDocument();
});

describe('without a connection', () => {
  afterEach(() => {
    window.dispatchEvent(new Event('online'));
  });

  it('says the search failed instead of searching forever', async () => {
    api.fail('tracks');
    const { user } = renderIntake();
    window.dispatchEvent(new Event('offline'));

    await user.type(trackField(), 'halo');

    expect(await screen.findByText(/Não foi possível buscar faixas/)).toBeVisible();
  });
});

describe('lyrics', () => {
  const LINES = [
    { number: '01', text: 'First line' },
    { number: '02', text: 'Second line' },
  ];
  // Waits for the dialog to finish appearing: it starts transparent for a frame.
  const openLyrics = async (user: ReturnType<typeof renderIntake>['user']) => {
    await user.click(await screen.findByRole('button', { name: '[ FETCH_EVIDENCE ]' }));
    await waitFor(() => expect(screen.getByText('Selecionar evidência')).toBeVisible());
  };

  beforeEach(() => api.respond('tracks', [HALO]));

  it('loads as soon as a Track is picked, before the dialog opens', async () => {
    const { user } = renderIntake();

    await pickTrack(user, 'halo', /Halo/);

    await waitFor(() => expect(api.requests('lyrics')).toHaveLength(1));
  });

  it('says they are loading, then shows them', async () => {
    const lyrics = api.hold('lyrics');
    const { user } = renderIntake();
    await pickTrack(user, 'halo', /Halo/);

    await openLyrics(user);
    expect(screen.getByText('Carregando a letra...')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeDisabled();

    await lyrics.respond(LINES);
    expect(await screen.findByText('First line')).toBeVisible();
    expect(screen.queryByText('Carregando a letra...')).not.toBeInTheDocument();
  });

  it('says a Track has no lyrics, and still lets the user ask again', async () => {
    api.fail('lyrics', 404);
    const { user } = renderIntake();
    await pickTrack(user, 'halo', /Halo/);

    await openLyrics(user);

    expect(await screen.findByText(/Não encontramos a letra desta faixa/)).toBeVisible();
    expect(screen.queryByText(/Não foi possível carregar a letra/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeDisabled();

    // The sources can be wrong about a Track that has lyrics: asking again must not dead-end.
    api.respond('lyrics', LINES);
    await user.click(retryButton()!);
    expect(await screen.findByText('First line')).toBeVisible();
    expect(api.requests('lyrics')).toHaveLength(2);
  });

  it('says the same when the lyrics come back empty', async () => {
    api.respond('lyrics', []);
    const { user } = renderIntake();
    await pickTrack(user, 'halo', /Halo/);

    await openLyrics(user);

    expect(await screen.findByText(/Não encontramos a letra desta faixa/)).toBeVisible();
  });

  it('says loading the lyrics failed, asks only once, and loads them on retry', async () => {
    api.fail('lyrics');
    const { user } = renderIntake();
    await pickTrack(user, 'halo', /Halo/);

    await openLyrics(user);
    expect(await screen.findByText(/Não foi possível carregar a letra/)).toBeVisible();
    expect(screen.queryByText(/Não encontramos a letra/)).not.toBeInTheDocument();
    // Each request already tries every lyrics source, so the user decides about a second one.
    expect(api.requests('lyrics')).toHaveLength(1);

    api.respond('lyrics', LINES);
    await user.click(retryButton()!);
    expect(await screen.findByText('First line')).toBeVisible();
    expect(api.requests('lyrics')).toHaveLength(2);
  });

  it('says loading failed when asking again after "not found" fails', async () => {
    api.fail('lyrics', 404);
    const { user } = renderIntake();
    await pickTrack(user, 'halo', /Halo/);
    await openLyrics(user);
    await screen.findByText(/Não encontramos a letra desta faixa/);

    api.fail('lyrics', 500);
    await user.click(retryButton()!);

    expect(await screen.findByText(/Não foi possível carregar a letra/)).toBeVisible();
    expect(screen.queryByText(/Não encontramos a letra/)).not.toBeInTheDocument();
    expect(retryButton()).toBeVisible();
  });

  it('closes and clears the dialog when the session signs out', async () => {
    api.respond('lyrics', LINES);
    const { user } = renderIntake();
    await pickTrack(user, 'halo', /Halo/);
    await openLyrics(user);
    await user.click(await screen.findByText('First line'));
    expect(screen.getByText('1 linha selecionada')).toBeInTheDocument();

    setSession('signed-out');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Confirmar' })).not.toBeInTheDocument()
    );
    expect(submissions()).toEqual([]);

    setSession('signed-in');
    await openLyrics(user);
    expect(await screen.findByText('0 linhas selecionadas')).toBeInTheDocument();
  });

  it('speaks Portuguese while lines are chosen', async () => {
    api.respond('lyrics', LINES);
    const { user } = renderIntake();
    await pickTrack(user, 'halo', /Halo/);
    await openLyrics(user);

    await user.click(await screen.findByText('First line'));
    expect(screen.getByText('1 linha selecionada')).toBeInTheDocument();
    await user.click(screen.getByText('Second line'));
    expect(screen.getByText('2 linhas selecionadas')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Limpar' })).toBeVisible();
    expect(screen.getByText('Selecionar a música inteira')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(screen.getByText(/\[01\] First line/)).toBeInTheDocument();
  });
});
