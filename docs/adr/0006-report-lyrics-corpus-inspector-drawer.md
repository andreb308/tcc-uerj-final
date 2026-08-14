# 6. Report Lyrics Corpus Inspector & Idiom Definition HoverCard Architecture

Date: 2026-08-14

## Status

Accepted

## Context

The Analysis Report page (`/report/[id]`) presents synthesized linguistic analysis (Thesis, Data/Radar Map, and Idiom Decoder), but users could not view the primary source lyrics (`report.artifactData`) without navigating to the chat session. 

Furthermore:
1. Exploring lyrics requires cross-referencing against the Idiom Decoder (Section 03). If a drawer opens from the right, it occludes Section 03, preventing simultaneous inspection.
2. In the Chat view (`/chat/[id]`), the `EvidencePane` is positioned on the left side (`w-[35%]`), establishing an existing mental model for lyrics on the left.
3. Reading lyrics with cultural slang requires immediate in-situ definitions without forcing the user to search the table manually.

## Decision

1. **Left-Sided Slide-Over Drawer (`side="left"`)**:
   Implement the Corpus Inspector as a slide-over sheet anchored on the left. This overlays Section 01 (Thesis) while leaving Section 02 (Dialect Radar) and Section 03 (Idiom Decoder) on the right fully visible and interactive.
2. **In-Situ Minimal `HoverCard` for Idioms**:
   Wrap highlighted idiom matches in Base UI `HoverCard` popovers with compact monospace definitions, supporting desktop hover and touch/mobile tap-to-pin.
3. **Interactive Two-Way Synchronization with Section 03**:
   Clicking any row in the Section 03 Idiom Decoder table opens the Left-Sided Drawer, highlights the matching term in the lyrics, and focuses the containing lyric line.
4. **Header Trigger**:
   Provide a primary `[ ⇥ Inspect Lyrics ]` button in the report metadata header.

## Consequences

- Users can cross-reference the raw verse selection and detected idioms simultaneously without leaving the report page.
- Visual consistency is maintained between the Report page and the Chat view (both anchor source lyrics on the left).
- Section 03 transitions from a static table into an interactive navigation surface.
