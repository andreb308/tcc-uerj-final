# Specification: Interactive Homepage Tour & Unauthenticated Access Control

## Problem Statement

New users visiting **SEMANT_OS** homepage may not immediately understand the intelligence protocol flow for analyzing song lyrics and linguistic complexity. Furthermore, unauthenticated users can attempt to type into form fields without clear feedback that authentication (via Clerk) is required to execute live protocol analyses. Early testers are primarily Portuguese speakers, requiring localized tour instructions.

## Solution

1. **Guided Onboarding Tour (Portuguese Copy):** Integrate an interactive 6-step tour using `TourProvider` that walks users through the intake protocol. All tour step content, titles, buttons, and popover guidance will be presented in Portuguese (pt-BR). An automatic welcome dialog introduces the app on initial load, and a persistent floating question-mark button (`?`) at the bottom-right allows users to reopen a popover to restart the tour anytime.
2. **Fixed Guided Preset:** During the tour, form fields are locked in read-only mode and populated with a curated preset track (_"The Fate of Ophelia" by Taylor Swift_). This automatically unlocks and highlights the album cover, target status indicator, and lyrics extraction modal button (`[ EXTRACT LYRICS ]`).
3. **Signed-Out Input Locking & Sign-In Integration:** For signed-out users outside of the tour, form fields are locked in read-only mode. Clicking anywhere on the form fields displays a lock state and triggers the Clerk Sign-In modal (`openSignIn()`). The tour concludes with an explicit step directing the user to sign in to run real protocol analyses.

## User Stories

1. As a Portuguese-speaking first-time visitor, I want to see a welcome dialog in Portuguese introducing SEMANT_OS, so that I can decide whether to start a guided tour or skip to the interface.
2. As a user taking the tour, I want to learn what the app does through Portuguese step-by-step visual spotlights, so that I understand how to select artists, songs, languages, and lyrics.
3. As a user taking the tour, I want sample track data (_The Fate of Ophelia by Taylor Swift_) automatically loaded, so that I can see the **[ EXTRACT LYRICS ]** button and target acquired indicator without having to search or type manually.
4. As a user taking the tour, I want form inputs to be read-only while guided, so that accidental typing does not interrupt or ruin the tutorial presentation.
5. As a signed-out user browsing the home page outside the tour, I want clicking on form fields to prompt me to sign in via Clerk, so that I clearly know authentication is required before submitting.
6. As a signed-out user completing the final step of the tour, I want to be prompted to log in (in Portuguese), so that I can immediately transition from learning the app to creating an account and analyzing songs.
7. As any user, I want a floating `?` button at the bottom right, so that I can click it anytime to open a popover and restart the onboarding tour.
8. As a user who finishes or skips the tour, I want the temporary preset data cleared, so that the form returns to a clean state.

## Implementation Decisions

### Language & Localization

- **Language Target:** Portuguese (pt-BR) for all tour tooltips, step headlines, welcome dialog text, floating popover buttons, and lock status alerts.
- **Future Extension:** Multi-language (i18n) selector can be layered on top in future iterations without changing the tour structure.

### Modules & UI Hierarchy

1. **Tour Context & Provider (`components/ui/tour.tsx`):**
   - Provide `TourProvider`, `useTour`, and `TourAlertDialog`.
   - Standardize step animations, backdrop masking, positioning logic, Portuguese button labels (_Próximo_, _Anterior_, _Concluir_, _Pular_), and keyboard shortcuts (`Escape`, `ArrowLeft`, `ArrowRight`).

2. **Homepage Tour Configuration & Floating Trigger (`app/(main)/page.tsx` & `components/intake/homepage-tour.tsx`):**
   - Define the 6-step tour sequence targeting component element IDs (`#artist-id`, `#track-title`, `#target-lang`, `#artifact-data-container`, `#execute-protocol-btn`) with Portuguese text.
   - Render `TourAlertDialog` on page load.
   - Render a fixed floating `?` button in the bottom-right viewport corner (`bottom-6 right-6 z-40`) triggering a themed popover with a "Reiniciar Tour" option.

3. **Intake Form State & Clerk Integration (`components/intake/intake-form.tsx`):**
   - Integrate `@clerk/nextjs` hooks (`useUser()`, `useClerk()`).
   - Add unique HTML IDs to form row wrappers for tour target positioning.
   - Maintain state for `isTourActive` and preset injection (_Taylor Swift — The Fate of Ophelia_).
   - Enforce read-only / lock behavior when `!isSignedIn`. Clicking locked inputs invokes `clerk.openSignIn()`.

## Testing Decisions

### Seams for Testing

- **Primary Seam:** Component-level integration of `IntakeForm` + `TourProvider` + `ClerkProvider` mock.
- Testing external behaviors:
  1. Verifying step index progression and active spotlight target element matching.
  2. Verifying form input lock & `openSignIn()` call when unauthenticated user clicks input fields.
  3. Verifying preset song injection when tour reaches track selection step.
  4. Verifying Portuguese text rendering and form reset on tour skip/completion.

## Out of Scope

- Backend modifications to song search APIs or report generation schema.
- Full multi-language i18n dynamic switching system (deferred to future update; pt-BR is primary for now).
- Customizing Clerk auth UI modals beyond trigger calls (`openSignIn()`).

## Further Notes

- Cyberpunk / brutalist design token consistency (`font-mono`, uppercase labels, neon primary borders, dark backdrop mask) must be maintained across all tour bubbles and popovers.
