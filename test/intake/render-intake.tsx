// Renders the real Intake form for tests, inside the real homepage tour, with its real pickers,
// lyrics dialog and notifications. Only the edges in ./edges.ts are fake.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getConfig, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HomepageTourWrapper } from '@/components/intake/homepage-tour-wrapper';
import { Toaster } from '@/components/ui/sonner';
import {
  api,
  holdNextSubmission,
  openSignIn,
  setSession,
  submissions,
  visitedPages,
  type SessionState,
} from './edges';

interface RenderIntakeOptions {
  /** Who is using the page. Change it later with `setSession`. Default: signed in. */
  session?: SessionState;
  /** Opens the tour's welcome dialog, as on a first visit. Default: the tour was already seen. */
  firstVisit?: boolean;
}

/**
 * Script the endpoints with `api` before or after rendering. `user` acts as the person at the
 * page; query what they see with Testing Library's `screen`.
 */
export function renderIntake({
  session = 'signed-in',
  firstVisit = false,
}: RenderIntakeOptions = {}) {
  setSession(session);
  if (!firstVisit) localStorage.setItem('SEMANT_OS_has_seen_tour', 'true');

  const user = userEvent.setup();
  // Failed requests are retried as in the app, only without the seconds of waiting in between.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });

  render(
    <QueryClientProvider client={queryClient}>
      <HomepageTourWrapper />
      <Toaster />
    </QueryClientProvider>
  );

  return {
    user,
    /** Starts the tour from the floating guide, as a returning user does. */
    async startTour() {
      await user.click(screen.getByRole('button', { name: 'Abrir guia interativo' }));
      await user.click(await screen.findByRole('button', { name: '[ REINICIAR TOUR ]' }));
      await screen.findByRole('button', { name: 'Pular tour' });
    },
    /** Leaves the tour before its last step. */
    async stopTour() {
      await user.click(screen.getByRole('button', { name: 'Pular tour' }));
      await screen.findByRole('button', { name: 'Abrir guia interativo' });
    },
  };
}

/**
 * Lets real time pass, e.g. to show that something did not happen. Don't wait inside `act`
 * instead: React holds back every update until `act` ends, so debounced requests never go out.
 */
export function pause(ms: number): Promise<void> {
  return getConfig().asyncWrapper(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
}

export { api, holdNextSubmission, openSignIn, setSession, submissions, visitedPages };
