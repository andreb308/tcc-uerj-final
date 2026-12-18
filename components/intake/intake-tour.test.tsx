import { screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import {
  api,
  openSignIn,
  pause,
  renderIntake,
  submissions,
} from '@/test/intake/render-intake';
import {
  artistField,
  chooseLines,
  executeButton,
  pickTrack,
  trackField,
} from '@/test/intake/steps';

type User = ReturnType<typeof renderIntake>['user'];

const languageMenu = () => screen.getByRole('combobox', { name: 'Target_Lang' });

async function chooseLanguage(user: User, name: string) {
  await user.click(languageMenu());
  await user.click(await screen.findByRole('option', { name }));
}

beforeEach(() => {
  api.respond('tracks', [
    { id: 1, title: 'Halo', artist: 'Beyoncé', fullTitle: 'Halo by Beyoncé', albumCover: null },
  ]);
  api.respond('lyrics', [{ number: '01', text: 'First line' }]);
});

it('shows only the preset during the tour and gives the whole draft back afterwards', async () => {
  const { user, startTour, stopTour } = renderIntake();
  await pickTrack(user, 'halo', /Halo/);
  await chooseLines(user, 'First line');
  await chooseLanguage(user, 'French');

  await startTour();
  expect(artistField()).toHaveValue('Taylor Swift');
  expect(trackField()).toHaveValue('The Fate of Ophelia');
  expect(languageMenu()).toHaveTextContent('ENGLISH');
  expect(screen.queryByText('[01] First line')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '[ FETCH_EVIDENCE ]' })).toBeVisible();

  await stopTour();
  expect(artistField()).toHaveValue('Beyoncé');
  expect(trackField()).toHaveValue('Halo');
  expect(languageMenu()).toHaveTextContent('FRENCH');
  expect(screen.getByText('[01] First line')).toBeVisible();

  await user.click(executeButton());
  expect(submissions()).toEqual([
    {
      artist: 'Beyoncé',
      trackTitle: 'Halo',
      targetLanguage: 'FRENCH',
      artifactData: '[01] First line',
      albumCover: null,
    },
  ]);
});

it('gives back text that was typed but not picked, and still offers its results', async () => {
  const { user, startTour, stopTour } = renderIntake();
  await user.type(artistField(), 'Beyon');
  await user.type(trackField(), 'halo');
  await user.tab();

  await startTour();
  await stopTour();

  expect(artistField()).toHaveValue('Beyon');
  expect(trackField()).toHaveValue('halo');
  await user.click(trackField());
  expect(await screen.findByRole('option', { name: /Halo/ })).toBeVisible();
});

it.each(['signed-in', 'signed-out', 'loading'] as const)(
  'has no side effects whatever is pressed (%s)',
  async (session) => {
    const { user, startTour } = renderIntake({ session });
    await startTour();

    const targets = [
      artistField(),
      trackField(),
      languageMenu(),
      screen.getByText('Target_Lang'),
      screen.getByRole('button', { name: '[ FETCH_EVIDENCE ]' }),
      executeButton(),
    ];
    for (const target of targets) {
      await user.click(target);
      await user.keyboard('{Enter}');
      await user.keyboard('x ');
    }
    await pause(400);

    expect(artistField()).toHaveValue('Taylor Swift');
    expect(trackField()).toHaveValue('The Fate of Ophelia');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar' })).not.toBeInTheDocument();
    expect(api.requests()).toEqual([]);
    expect(submissions()).toEqual([]);
    expect(openSignIn).not.toHaveBeenCalled();
    expect(screen.queryByText('Selecione um trecho da letra')).not.toBeInTheDocument();
  }
);
