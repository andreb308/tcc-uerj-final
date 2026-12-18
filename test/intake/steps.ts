// What a user does on the Intake form, shared by the Intake tests.
import { screen } from '@testing-library/react';
import type { renderIntake } from './render-intake';

type User = ReturnType<typeof renderIntake>['user'];

export const artistField = () => screen.getByLabelText('Artist_Name');
export const trackField = () => screen.getByLabelText('Track_Title');
export const executeButton = () => screen.getByRole('button', { name: '[ EXECUTE PROTOCOL ]' });

/** Types a title and picks the result whose title and artist match `option`. */
export async function pickTrack(user: User, title: string, option: RegExp) {
  await user.type(trackField(), title);
  await user.click(await screen.findByRole('option', { name: option }));
}

/** Opens the lyrics dialog of the selected Track and confirms the lines with these texts. */
export async function chooseLines(user: User, ...lines: string[]) {
  await user.click(await screen.findByRole('button', { name: '[ FETCH_EVIDENCE ]' }));
  for (const line of lines) await user.click(await screen.findByText(line));
  await user.click(screen.getByRole('button', { name: 'Confirmar' }));
}
