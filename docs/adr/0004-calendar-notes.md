# ADR-0004: Calendar and Notes interaction model

- Status: Accepted for P04
- Date: 2026-10-07

## Context

P04 needs a calendar that can show events spanning day/month boundaries, plus Thai note search and safe text/Markdown storage. The selected web/mobile stack already includes Angular and Ionic; no external calendar or Markdown rendering package is required for this scope.

## Decisions

- Use a Monday-first month grid with a selected-day agenda. Keep the grid and agenda in one responsive Angular page so the same flow works in web and Capacitor views.
- Render and enter event times in the signed-in profile's IANA timezone. Store offset-aware instants in `timestamptz`; query the half-open range `[start_at, end_at)`. An event with no end is treated as an instant at `start_at`.
- Reject nonexistent and repeated local wall-clock times around DST transitions. Users choose a nearby unambiguous time rather than having the app guess an offset.
- Store note Markdown as plain text. The UI displays it through Angular text interpolation with preserved whitespace; it does not parse HTML or use `[innerHTML]`.
- Add server-owned `version` fields to events and notes for optimistic concurrency, matching the task editing model.
- Implement month layout and Thai substring search with the existing Angular/Ionic and PostgreSQL stack. No third-party calendar or Markdown dependency is added, so there is no new license surface to approve.

## Consequences

- Calendar overlap and timezone behavior are covered with live PostgreSQL/API tests, including cross-midnight events and DST offset changes.
- The calendar grid is custom and intentionally limited to month-plus-agenda; day/week views and drag-and-drop are out of scope for P04.
- Markdown syntax remains readable source text in Notes until a separately reviewed safe renderer is selected.
- Search uses a bounded page and parameterized `ILIKE` matching; it favors simple Thai substring search over stemming or ranking.
