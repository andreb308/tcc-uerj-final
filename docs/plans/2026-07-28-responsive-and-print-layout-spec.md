# Spec: Responsive Design and Print Layout Optimization across All Pages

## Problem Statement

The user is experiencing severe visual and layout degradation across mobile and small screen viewports:
1. On `/chat/[id]`, the fixed side-by-side layout (`w-[35%]` left pane, `flex-1` right pane) compresses content, causing clipping, unreadable text, and impossible chat/lyric interaction on mobile.
2. On `/report/[id]`, the multi-column desktop grid squeezes tables and SVG charts on mobile, the header title (`text-5xl md:text-7xl`) overflows small screens, and printing the analysis report produces a broken, misaligned vertical document layout.
3. On the homepage (`/`), form label columns are fixed at 160px (`w-40`), leaving insufficient space for input typing on small screens. Additionally, card shadows and container padding lead to horizontal scroll on narrow mobile devices, and the system clock displays raw UTC ISO strings instead of localized time taking the user's timezone into account.

## Solution

Implement comprehensive responsive design and print layout improvements across all application views:
1. **Chat Page**: Introduce a mobile-responsive bottom drawer for the `EvidencePane` with a top handle/trigger in `InterrogationPane` for screen sizes under `md` (768px), maintaining the side-by-side layout for desktop viewports (`md`+).
2. **Analysis Report Page**: Fluidly stack sections into a single column on mobile with responsive typography scaling, horizontal scrolling for the Idiom Decoder table, and padded bounds for the SVG Dialect Map. Configure `@media print` with landscape orientation (`@page { size: landscape; margin: 1cm; }`) to automatically render the desktop 12-column grid when printing.
3. **Homepage & Main Shell**: Adapt `FormFieldRow` labels to `w-28 sm:w-40`, scale container padding (`p-3 sm:p-6`) and shadows (`shadow-[4px_4px_0px_0px_black] sm:shadow-[8px_8px_0px_0px_black]`), condense header/status bar items on small screens, and update time formatting to display the user's local datetime and timezone.

## User Stories

1. As a mobile user visiting `/chat/[id]`, I want to access the Evidence Pane inside a collapsible bottom drawer, so that I can easily view lyric lines without shrinking the chat interrogation stream.
2. As a mobile user visiting `/chat/[id]`, I want a clear trigger button and handle to open the lyric evidence drawer, so that I can inspect and select lyrics as evidence during a chat session.
3. As a desktop user visiting `/chat/[id]`, I want to retain the side-by-side Evidence and Interrogation panes, so that I have immediate access to both lyrics and chat simultaneously.
4. As a mobile user viewing an Analysis Report on `/report/[id]`, I want the header title and metadata to scale responsively, so that text does not overflow or wrap awkwardly on small viewports.
5. As a mobile user viewing Section 03 (Idiom Decoder) on `/report/[id]`, I want the terms and definitions table to scroll horizontally when needed, so that tabular content remains readable without breaking page layout.
6. As a mobile user viewing Section 02 (Data) on `/report/[id]`, I want the SVG Dialect Map and its surrounding axis labels to fit within container padding, so that labels are never cut off.
7. As a user printing an Analysis Report, I want the print document to automatically format in landscape orientation with the 12-column grid layout, so that the printed report retains the desktop structure cleanly.
8. As a user printing an Analysis Report, I want interactive navigation buttons and chat CTAs to be hidden automatically in print mode, so that only the formal analysis report is included.
9. As a mobile user configuring an Intake Protocol on the homepage, I want the form labels to adjust width responsively (`w-28 sm:w-40`), so that input boxes have adequate typing space on narrow screens.
10. As a mobile user on the homepage, I want container padding (`p-3 sm:p-6`) and card shadows (`shadow-4px` on mobile, `shadow-8px` on desktop) to fit within my screen bounds, so that no unwanted horizontal scrolling occurs.
11. As a user viewing the main application header, I want the system clock to display my local date, time, and timezone format, so that protocol execution timestamps reflect my actual local time.
12. As a mobile user, I want non-critical status bar metrics (`MEM: 64MB OK`, `TLS 1.3`) to hide gracefully on small viewports, so that the status bar remains uncluttered.

## Implementation Decisions

- **Chat Drawer Module**: Fetch and install the `drawer` component using shadcn MCP server tools (`get_add_command_for_items` / `npx shadcn add drawer`) into `components/ui/drawer.tsx`. Integrate the drawer component in `components/chat/` for viewports under `md`. Mount `EvidencePane` inside the drawer on mobile with a handle/drag trigger, conditionally hiding/showing desktop vs mobile views using Tailwind breakpoints (`hidden md:flex` and `md:hidden`).
- **Report Print & Micro-typography**: Apply `@media print` directives and `@page { size: landscape; margin: 1cm; }` in `globals.css` / report styles. Use Tailwind `print:grid-cols-12`, `print:divide-x`, `print:block`, and `print:hidden` to enforce horizontal printing layout.
- **Intake Form & Shell Styling**: Update `FormFieldRow` in `components/intake/intake-form.tsx` with responsive width utility classes (`w-28 sm:w-40`). Update `TerminalCard` in `components/intake/terminal-card.tsx` and `MainLayout` in `app/(main)/layout.tsx` to use responsive padding and shadow utilities.
- **Date & Time Formatting**: Refactor `lib/date.ts` and `hooks/use-utc-time.ts` to compute localized date and time strings using `Intl.DateTimeFormat` / `toLocaleTimeString` with the browser's local timezone.

## Testing Decisions

- **Good Test Practices**: Test purely against public component render output and layout class application without asserting private component state.
- **Modules Tested**: `components/chat/evidence-pane.tsx`, `components/chat/interrogation-pane.tsx`, `app/report/[id]/page.tsx`, `components/intake/intake-form.tsx`, `hooks/use-utc-time.ts`, and `lib/date.ts`.
- **Prior Art**: React Testing Library / Vitest / Playwright tests verifying responsive class application and DOM node presence under viewport constraints.

## Out of Scope

- Redesigning overall brand design system or color palette.
- Backend API schema changes or report database persistence modifications.
- Implementing offline mode or PWA offline caching.

## Further Notes

- Ensures seamless responsiveness from 320px ultra-small mobile screens up to 4K desktop displays while delivering a clean landscape PDF/print experience.
