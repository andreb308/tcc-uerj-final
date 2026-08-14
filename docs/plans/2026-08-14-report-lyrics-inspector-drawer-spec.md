# Spec: Report Lyrics Corpus Inspector & Idiom Definition HoverCard

## Problem Statement

When analyzing a music track on the Semant_OS Analysis Report page (`/report/[id]`), users can inspect the generated thesis, dialect mapping radar, and idiom decoder table, but the original source verse selection (`report.artifactData`) is not visible. 

To cross-reference an idiom or metric back to the original lyrics, users currently have to leave the report and enter the chat interrogation session. Furthermore, when reading lyrics, users encounter highlighted cultural/dialect idioms but have no immediate in-situ way to view their definitions without manually searching the Section 03 Idiom Decoder table on the other side of the report.

## Solution

1. **Left-Sided Corpus Inspector Drawer**: Implement a slide-over sheet docking from the left side of the screen (`side="left"`). This keeps the right side of the report (Section 02 Dialect Map & Section 03 Idiom Decoder) completely unobstructed for simultaneous side-by-side reading and cross-referencing.
2. **In-Situ Minimal Definition `HoverCard`**: Wrap every detected idiom term inside the lyrics drawer in a compact, high-contrast monospace `HoverCard`. Hovering (or tapping on touch devices) instantly surfaces the decoded definition without navigating away.
3. **Interactive Two-Way Synchronization**: Clicking any row in the Section 03 Idiom Decoder table automatically opens the Left-Sided Drawer, highlights the matching idiom, and focuses the containing lyric line.

---

## User Stories

1. As a linguistics researcher reviewing an Analysis Report, I want to open the source lyrics drawer from the report header, so that I can inspect the verbatim transcription without navigating away to the chat session.
2. As a user reading the lyrics inside the Corpus Inspector drawer, I want detected idiom terms to be visually distinct and highlighted, so that I immediately notice which phrases have cultural significance.
3. As a user viewing a highlighted idiom in the lyrics drawer, I want to hover over (or tap) the term to see a clean, minimal definition popover, so that I can understand its meaning in the context of the song.
4. As a user exploring Section 03 (Idiom Decoder table), I want to click an idiom row to open the left drawer and highlight that term in the lyrics, so that I can see the exact line and context where the artist used it.
5. As a user with the left drawer open on desktop, I want Section 02 (Data & Dialect Map) and Section 03 (Idiom Decoder) on the right side of the report to remain visible and interactive, so that I can cross-reference metrics and lyrics simultaneously.
6. As a user searching for a specific word in long song lyrics, I want a search filter at the top of the lyrics drawer, so that I can filter matching lines in real time.
7. As a user analyzing lyric evidence, I want a "Copy All" button in the drawer header, so that I can copy the entire verbatim corpus to my clipboard with one click.
8. As a touch/mobile user without mouse hover capabilities, I want tapping a highlighted idiom to open and pin the definition card, so that I have the same access to idiom intelligence as desktop users.
9. As a user closing the drawer or clicking outside, I want the active idiom target highlight to clear gracefully without leaving lingering state on the report page.

---

## Implementation Decisions

1. **Left-Sided Drawer Placement (`side="left"`)**:
   - The drawer uses the project's `Sheet` component (`components/ui/sheet.tsx`) configured with `side="left"`.
   - Rationale: A right-sided drawer would occlude Section 03 (Idiom Decoder), breaking the ability to click a table row and see the highlighted lyric simultaneously. Placing it on the left also mirrors the left-hand Evidence Pane in `/chat/[id]`.

2. **Minimal Definition `HoverCard`**:
   - Uses Base UI `HoverCard` (`components/ui/hover-card.tsx`).
   - Styled as a compact, high-contrast monospace popover (`bg-paper`, `border-2 border-ink`, `shadow-[4px_4px_0px_0px_black]`).
   - Contains the decoded definition text with zero unnecessary header/footer clutter.

3. **Two-Way Synchronization Between Section 03 and Drawer**:
   - `ReportPage` holds `isDrawerOpen` and `activeIdiomTerm` states.
   - Each row in Section 03 table has an `onClick` handler passing the idiom's `term`.
   - When triggered, `isDrawerOpen` is set to `true`, `activeIdiomTerm` is set to the term, and the drawer highlights the corresponding line with an alert border and badge.

4. **Triggers & Access Points**:
   - Primary Header Action: `[ ⇥ Inspect Lyrics ]` button in the report metadata bar.
   - Section 03 Table Rows: Clickable rows with hover indicator `⇥`.
   - No keyboard shortcuts for initial release (deferred to a future iteration).

5. **Decoupled Lyrics Inspector Module**:
   - Extract the lyrics parsing, line formatting, and hovercard components into a dedicated module (`components/report/lyrics-inspector-sheet.tsx`) used by `/report/[id]`.

---

## Testing Decisions

### What Makes a Good Test
- Tests should verify external user-visible behavior (e.g., clicking a table row opens the drawer, lines render with correct line numbers, hovering an idiom term displays the definition), rather than testing internal state implementation details.

### Testing Seams
1. **Primary Component Seam**: `<LyricsInspectorSheet report={report} open={isOpen} onOpenChange={setOpen} activeIdiomTerm={term} />`
   - Test that lyrics lines are parsed correctly from `report.artifactData`.
   - Test that lines containing idioms from `report.reportData.idioms` render with `HoverCardTrigger`.
   - Test that passing `activeIdiomTerm` applies the active highlight styling to matching lines.
   - Test search filter input reduces visible lines to matching query results.

2. **Integration Seam**: `<ReportPage />` (`app/report/[id]/page.tsx`)
   - Test that clicking `[ ⇥ Inspect Lyrics ]` opens the drawer.
   - Test that clicking an idiom row in Section 03 opens the left drawer and sets the active idiom term.

---

## Out of Scope

- Keyboard shortcuts (e.g. `⌘L`) for toggling the drawer (deferred for future release).
- Inline lyric editing or re-annotation from within the report drawer.
- Exporting isolated lyrics to PDF/Print (the drawer is hidden during `window.print()`, while the main report prints in standard manifesto format).

---

## Further Notes

- Maintains complete visual fidelity with SEMANT_OS brutalist design tokens (`bg-paper`, `border-ink`, `font-mono`, `text-alert`).
- Reusable across both standard report views and legacy/test environments.
