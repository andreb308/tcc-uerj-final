import { screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { api, renderIntake } from '@/test/intake/render-intake';
import {
  artistField,
  chooseLines,
  executeButton,
  pickTrack,
  trackField,
} from '@/test/intake/steps';

const verseSelection = () => screen.getByRole('region', { name: 'Verse_Selection' });

beforeEach(() => {
  api.respond('tracks', [
    { id: 1, title: 'Halo', artist: 'Beyoncé', fullTitle: 'Halo by Beyoncé', albumCover: null },
  ]);
  api.respond('lyrics', [{ number: '01', text: 'First line' }]);
});

it('announces the target language menu with its label', () => {
  renderIntake();
  expect(screen.getByRole('combobox', { name: 'Target_Lang' })).toHaveTextContent('ENGLISH');
});

it('opens the target language menu when its label is clicked', async () => {
  const { user } = renderIntake();

  await user.click(screen.getByText('Target_Lang'));
  await user.click(await screen.findByRole('option', { name: 'French' }));

  expect(screen.getByRole('combobox', { name: 'Target_Lang' })).toHaveTextContent('FRENCH');
});

it('names the region that holds the Verse Selection', async () => {
  const { user } = renderIntake();
  expect(verseSelection()).toBeVisible();
  expect(screen.queryByText(/Artifact_Data/)).not.toBeInTheDocument();

  await pickTrack(user, 'halo', /Halo/);
  await chooseLines(user, 'First line');

  expect(within(verseSelection()).getByText('[01] First line')).toBeVisible();
});

it('guides the user in Portuguese', async () => {
  const { user } = renderIntake();
  expect(artistField()).toHaveAttribute('placeholder', 'DIGITE O ARTISTA...');
  expect(trackField()).toHaveAttribute('placeholder', 'DIGITE O TÍTULO...');
  expect(within(verseSelection()).getByText('Aguardando a escolha da faixa')).toBeVisible();
  expect(
    within(verseSelection()).getByText('Busque e selecione uma faixa para continuar')
  ).toBeVisible();

  await user.type(trackField(), 'halo');
  const option = await screen.findByRole('option', { name: /Halo/ });
  expect(within(option).getByText('Sem capa')).toBeVisible();
  await user.click(option);

  expect(await screen.findByText('Faixa selecionada')).toBeVisible();
  expect(screen.getByText('Halo de Beyoncé')).toBeVisible();
  expect(screen.getByText('Pronto para extrair a letra')).toBeVisible();
});

it('confirms in Portuguese that the Protocol started', async () => {
  const { user } = renderIntake();
  await pickTrack(user, 'halo', /Halo/);
  await chooseLines(user, 'First line');

  await user.click(executeButton());

  expect(await screen.findByText('Protocolo iniciado com sucesso!')).toBeVisible();
});
