import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  api,
  holdNextSubmission,
  renderIntake,
  submissions,
  visitedPages,
} from '@/test/intake/render-intake';
import {
  artistField,
  chooseLines,
  executeButton,
  pickTrack,
  trackField,
} from '@/test/intake/steps';

const progressButton = () => screen.getByRole('button', { name: '[ EXECUTANDO PROTOCOLO... ]' });

beforeEach(() => {
  api.respond('artists', [{ id: 'beyonce', name: 'Beyoncé' }]);
  api.respond('tracks', [
    { id: 1, title: 'Halo', artist: 'Beyoncé', fullTitle: 'Halo by Beyoncé', albumCover: null },
  ]);
  api.respond('lyrics', [{ number: '01', text: 'First line' }]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function renderCompleteIntake() {
  const { user } = renderIntake();
  await user.type(artistField(), 'beyon');
  await user.click(await screen.findByRole('option', { name: 'Beyoncé' }));
  await pickTrack(user, 'halo', /Halo/);
  await chooseLines(user, 'First line');
  return user;
}

it('creates one Analysis Report for a double click', async () => {
  const user = await renderCompleteIntake();

  await user.dblClick(executeButton());

  await waitFor(() => expect(visitedPages()).toEqual(['/report/report-1']));
  expect(submissions()).toHaveLength(1);
});

it('shows progress and stays disabled until the Analysis Report opens', async () => {
  const user = await renderCompleteIntake();
  const submission = holdNextSubmission();

  await user.click(executeButton());
  expect(progressButton()).toBeDisabled();

  await submission.succeed();
  expect(visitedPages()).toEqual(['/report/report-1']);
  expect(progressButton()).toBeDisabled();
  await user.click(progressButton());
  expect(submissions()).toHaveLength(1);
});

it('keeps everything and can run again when creating the report fails', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const user = await renderCompleteIntake();
  const submission = holdNextSubmission();
  const cause = new Error('Database is down');

  await user.click(executeButton());
  await submission.fail(cause);

  expect(
    await screen.findByText('Não foi possível criar a análise. Tente novamente.')
  ).toBeVisible();
  expect(logged.mock.calls.flat()).toContain(cause);
  expect(artistField()).toHaveValue('Beyoncé');
  expect(trackField()).toHaveValue('Halo');
  expect(screen.getByText('[01] First line')).toBeVisible();
  expect(executeButton()).toBeEnabled();
});

it('asks for a Track from the list when a title was only typed', async () => {
  const { user } = renderIntake();
  await user.type(artistField(), 'Beyoncé');
  await user.type(trackField(), 'halo');
  await user.tab();

  await user.click(executeButton());

  expect(await screen.findByText('Selecione uma faixa da lista')).toBeVisible();
  expect(screen.getByText('Selecione um trecho da letra')).toBeVisible();
  expect(screen.queryByText('Informe o artista')).not.toBeInTheDocument();
  expect(submissions()).toEqual([]);
});

it('asks only for the Verse Selection when a Track is selected', async () => {
  const { user } = renderIntake();
  await pickTrack(user, 'halo', /Halo/);

  await user.click(executeButton());

  expect(await screen.findByText('Selecione um trecho da letra')).toBeVisible();
  expect(screen.queryByText('Selecione uma faixa da lista')).not.toBeInTheDocument();
  expect(submissions()).toEqual([]);
});
