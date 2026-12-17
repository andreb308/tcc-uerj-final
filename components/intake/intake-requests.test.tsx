import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { TrackSearchResult } from '@/lib/track-search';
import { api, pause, renderIntake, submissions } from '@/test/intake/render-intake';
import { artistField, pickTrack, trackField } from '@/test/intake/steps';

const HALO: TrackSearchResult = {
  id: 101,
  title: 'Halo',
  artist: 'Beyoncé',
  fullTitle: 'Halo by Beyoncé',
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
