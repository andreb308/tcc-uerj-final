# Lyrics Analysis Protocol

The domain model for searching music tracks, configuring intake parameters, selecting verse blocks, and executing AI lyric analysis protocols.

## Brand & Product Identity

**Project Title**:
Semant_OS (or SemantOS) — The lyric semantics & intelligence protocol operating system.
_Avoid_: tcc-uerj-final, app, generic project

**Protocol**:
The complete automated sequence of fetching song metadata, selecting verse blocks, translating, and generating an analysis report.
_Avoid_: Workflow, backend job, pipeline

## Domain Terminology

**Intake**:
The initial configuration phase where the user defines the artist, track title, target language, and verse selections prior to execution.
_Avoid_: Search form, input step

**Track**:
A specific song entity identified by artist name, track title, and retrieved lyrics.
_Avoid_: Song, recording, audio file

**Verse Selection**:
The targeted stanza or lyric block extracted from a track chosen by the user for translation and deep analysis.
_Avoid_: Artifact data, raw string, lyric chunk

**Analysis Report**:
The final synthesized document produced by the protocol, containing stanza translations, linguistic/cultural interpretations, and interactive chat context.
_Avoid_: Output payload, report data, response JSON

**Owner**:
The signed-in user whose Intake started the Protocol that produced an Analysis Report. Anyone with the report's link can read it, but only the Owner sees and continues its chat and can rerun the Protocol.
_Avoid_: Author, creator, generic "user" when the owner is meant

**Corpus Inspector**:
The slide-over drawer interface on the Analysis Report that allows inspection of the source verse selection, live filtering, and in-situ idiom definitions.
_Avoid_: Sidebar, popup modal, lyrics box

