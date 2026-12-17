import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  api,
  openSignIn,
  pause,
  renderIntake,
  setSession,
  submissions,
} from '@/test/intake/render-intake';
import {
  artistField,
  chooseLines,
  executeButton,
  pickTrack,
  trackField,
} from '@/test/intake/steps';

const MESSAGE = 'Faça login para pesquisar faixas e gerar análises.';

const signInPanel = () => screen.queryByText('AUTENTICAÇÃO NECESSÁRIA');
const loginButton = () => screen.getByRole('button', { name: '[ FAZER LOGIN / CRIAR CONTA ]' });
const lockedExecuteButton = () =>
  screen.getByRole('button', { name: '[ ENTRAR PARA EXECUTAR PROTOCOLO ]' });
const languageMenu = () => screen.getByRole('combobox', { name: 'Target_Lang' });
const row = (label: string) => screen.getByText(label).closest<HTMLElement>('[id$="-row"]')!;

/** Nothing more may arrive after the first prompt, so give a second one time to show up. */
async function expectOneSignInPrompt() {
  await pause(50);
  expect(openSignIn).toHaveBeenCalledTimes(1);
  expect(screen.getAllByText(/Faça login para (pesquisar faixas|processar)/)).toHaveLength(1);
  expect(screen.getByText(MESSAGE)).toBeVisible();
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  expect(submissions()).toEqual([]);
}

beforeEach(() => {
  api.respond('tracks', [
    { id: 1, title: 'Halo', artist: 'Beyoncé', fullTitle: 'Halo by Beyoncé', albumCover: null },
  ]);
  api.respond('lyrics', [{ number: '01', text: 'First line' }]);
});

describe('signed out', () => {
  it.each<[string, () => HTMLElement]>([
    ['the artist field', artistField],
    ['the artist label', () => screen.getByText('Artist_Name')],
    ['the artist row', () => row('Artist_Name')],
    ['the title field', trackField],
    ['the title label', () => screen.getByText('Track_Title')],
    ['the title row', () => row('Track_Title')],
    ['the language menu', languageMenu],
    ['the language label', () => screen.getByText('Target_Lang')],
    ['the language row', () => row('Target_Lang')],
    ['the lyrics area', () => signInPanel()!],
    ['the login button', loginButton],
    ['the execute button', lockedExecuteButton],
  ])('asks for sign-in once when %s is clicked', async (_area, target) => {
    const { user } = renderIntake({ session: 'signed-out' });

    await user.click(target());

    await expectOneSignInPrompt();
  });

  it.each<[string, string, () => HTMLElement]>([
    ['Enter', 'the artist field', artistField],
    ['Space', 'the artist field', artistField],
    ['Enter', 'the title field', trackField],
    ['Space', 'the title field', trackField],
    ['Enter', 'the language menu', languageMenu],
    ['Space', 'the language menu', languageMenu],
    ['Enter', 'the login button', loginButton],
    ['Space', 'the login button', loginButton],
    ['Enter', 'the execute button', lockedExecuteButton],
    ['Space', 'the execute button', lockedExecuteButton],
  ])('asks for sign-in once when %s is pressed on %s', async (key, _area, target) => {
    const { user } = renderIntake({ session: 'signed-out' });

    while (document.activeElement !== target()) await user.tab();
    await user.keyboard(key === 'Enter' ? '{Enter}' : ' ');

    await expectOneSignInPrompt();
  });

  it('asks only once while a key is held down', async () => {
    const { user } = renderIntake({ session: 'signed-out' });

    while (document.activeElement !== loginButton()) await user.tab();
    await user.keyboard('{Enter>5/}');

    await expectOneSignInPrompt();
  });

  it('keeps the language menu closed for the arrow keys', async () => {
    const { user } = renderIntake({ session: 'signed-out' });

    while (document.activeElement !== languageMenu()) await user.tab();
    await user.keyboard('{ArrowDown}');
    await pause(50);

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(openSignIn).not.toHaveBeenCalled();
  });

  it('asks again on the next click', async () => {
    const { user } = renderIntake({ session: 'signed-out' });

    await user.click(artistField());
    await user.click(trackField());

    expect(openSignIn).toHaveBeenCalledTimes(2);
  });

  it('locks a Track and Verse Selection left from before signing out', async () => {
    const { user } = renderIntake();
    await pickTrack(user, 'halo', /Halo/);
    await chooseLines(user, 'First line');
    setSession('signed-out');

    await user.click(screen.getByRole('button', { name: '[ RESET ]' }));

    await expectOneSignInPrompt();
    expect(screen.getByText('[01] First line')).toBeVisible();
  });

  it('keeps the lyrics dialog closed and asks for no lyrics', async () => {
    const { user } = renderIntake();
    const lyrics = api.hold('lyrics');
    await pickTrack(user, 'halo', /Halo/);
    setSession('signed-out');
    await lyrics.fail();
    await pause(50);
    const before = api.requests('lyrics').length;

    await user.click(await screen.findByRole('button', { name: '[ FETCH_EVIDENCE ]' }));

    await expectOneSignInPrompt();
    expect(screen.queryByRole('button', { name: 'Confirmar' })).not.toBeInTheDocument();
    expect(api.requests('lyrics')).toHaveLength(before);
  });
});

describe('while the session loads', () => {
  it('never shows the locked form to someone who is signed in', () => {
    renderIntake({ session: 'loading' });
    expect(signInPanel()).not.toBeInTheDocument();
    expect(executeButton()).toBeVisible();

    setSession('signed-in');
    expect(signInPanel()).not.toBeInTheDocument();
  });

  it('ignores every click and key press', async () => {
    const { user } = renderIntake({ session: 'loading' });

    for (const target of [artistField(), trackField(), languageMenu(), executeButton()]) {
      await user.click(target);
      await user.keyboard('{Enter}');
      await user.keyboard(' ');
    }
    await pause(50);

    expect(openSignIn).not.toHaveBeenCalled();
    expect(within(document.body).queryByText(/Faça login/)).not.toBeInTheDocument();
    expect(screen.queryByText('Selecione uma faixa da lista')).not.toBeInTheDocument();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(submissions()).toEqual([]);
  });

  it('locks the form once the session turns out to be signed out', () => {
    renderIntake({ session: 'loading' });
    setSession('signed-out');
    expect(signInPanel()).toBeVisible();
  });
});
