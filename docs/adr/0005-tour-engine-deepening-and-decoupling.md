# 5. Tour Engine Deepening & Decoupling Architecture

Date: 2026-07-28

## Status

Accepted

## Context

The initial tour implementation in `components/ui/tour.tsx` combined high-level state machine orchestration with low-level DOM queries, multi-stage element polling retries, window event listeners (`scroll`, `resize`), viewport position math, global document click coordinate checking, and domain-specific UI dialogs (`TourAlertDialog` with app-specific copy).

This shallow structure created friction:
1. Low locality: Modifying viewport calculation or animation retries required editing the entire 620-line provider component.
2. Domain leakage: `@/components/ui/tour.tsx` contained domain-specific Portuguese copy for `SEMANT_OS`, violating UI primitive boundaries.
3. Fragile seam: Global window click listeners computed raw `(clickX, clickY)` bounding boxes instead of using DOM node containment.

## Decision

We execute three architectural refactorings:

1. **Extract `useSpotlightPosition` Hook**: Isolate element finding, viewport bounds calculation (`calculateContentPosition`), scroll/resize listeners, multi-stage retry timers, and `ResizeObserver` subscriptions into a dedicated, testable hook in `components/ui/use-spotlight-position.ts`.
2. **Decouple Domain Dialog (`TourWelcomeDialog`)**: Move `TourAlertDialog` out of `components/ui/tour.tsx` and place it into `components/intake/tour-welcome-dialog.tsx`. Keep `components/ui/tour.tsx` purely generic.
3. **DOM Node Containment in Click Interception**: Replace raw coordinate bounding-box math with DOM `element.contains(e.target as Node)` for 100% reliable click handling.

## Consequences

- `components/ui/tour.tsx` shrinks from 620 lines to ~250 lines, focusing exclusively on tour state orchestration and layout rendering.
- DOM viewport tracking and observer cleanup concentrate into a single deep module (`use-spotlight-position.ts`).
- UI primitive components under `components/ui/` remain completely domain-agnostic.
