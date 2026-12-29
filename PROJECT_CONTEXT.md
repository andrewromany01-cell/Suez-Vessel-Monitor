# PROJECT_CONTEXT.md — Suez Vessel Monitor

## Product goal
Build a dependable hybrid vessel arrival and Suez Canal transit monitoring application for a single maritime operations user, with a future path to broader shipping-agency use.

## Roles
- Project owner/operator: provides vessel details, ship-reported ETA, operational knowledge, validates geographic boundaries, and confirms events that cannot be reliably inferred.
- Claude: primary implementation developer.
- ChatGPT: architecture, maritime workflow review, code review, test design, and task breakdown.
- GitHub: shared source of truth for code, decisions, and project status.

## Confirmed requirements
- English-only UI; responsive desktop/mobile.
- Single-user first release.
- Operator enters vessel name, IMO, ETA received from vessel, voyage direction (Northbound/Southbound), arrival side/port (Suez/Port Said), optional reference and notes.
- Keep original operator ETA immutable as the reference; store later reported/AIS ETA separately.
- Reference tracking sites: VesselFinder, MarineTraffic, FindShip.
- Do not assume ordinary website subscriptions grant API access. Use official APIs only when credentials/licensing are available. No scraping or access-control bypass.
- Support manual source observations from reviewed websites, plus future authorized AIS feeds.
- Store UTC timestamps; display Africa/Cairo local time.
- Keep source provenance, observation time, freshness, conflicts, and audit history.

## Events and route logic
### Suez approach markers supplied by operator
- Line 1: E.O.S.P.
- Line 2: Passed Limit Line — Buoy No. 1.
- Line 3: Passed Buoy No. 2.

### Other voyage events
- Drop Anchor: actual area and actual time; AIS/geofence can create a candidate only. Operator confirmation required for actual anchor-drop time.
- Berth: candidate detection is not proof of berthing; operator confirmation required.
- Canal Entry — Suez / Canal Entry — Port Said.
- Entry Bitter Lakes.
- Exit Canal — Port Said / Exit Canal — Suez.

### Anchorage area labels
- STS A Area, STS B Area.
- V1, V2, V3, V4 and extensible.
- E1, E2, E3, E4 and extensible.
- W1, W2, W3, W4 and extensible.
- C, B, A.
These are labels, not verified coordinates. Do not invent boundaries.

## Geographic requirements
- Separate configurable Northbound and Southbound route profiles.
- Configurable lines, polygons, berths, anchorages, canal entry/exit boundaries and Bitter Lakes boundary.
- Operator's screenshot identified three Suez approach lines, but exact coordinates must be digitized/validated before geofencing is activated.
- Do not assume standard canal geography is sufficient to define operational event boundaries.

## Event data quality
Statuses: CONFIRMED, ESTIMATED, PENDING, CONFLICT.
Every event should store event type, event time, source, lat/lon when available, status, notes, created/updated timestamps, and audit history.
Never silently turn AIS inference into confirmed actual time.
Never overwrite original ETA.
Preserve corrections and prior values.

## Reports
Generate voyage PDF and Excel with vessel particulars, original ETA, direction, applicable event timeline, source/evidence, actual vs estimated distinction, elapsed durations where inputs exist, remarks, and report generation timestamp. Archive completed voyages. Do not mark voyage complete without a verified exit event.

## Implementation priorities
1. Working app shell, persistent database, dashboard, vessel/voyage registration, ETA, manual AIS observations, source links, event timeline, anchorage label management, PDF/Excel report, archive/search, backup.
2. Configurable map/geofences and candidate-event detection.
3. Authorized provider APIs, persistent background worker, notifications, cloud deployment.

## Immediate next developer actions
1. Inspect repository and initialize the application.
2. Implement Phase 1 end-to-end; avoid static mockups.
3. Add seed/demo data only if clearly labeled.
4. Run build/type checks and report exact commands/results.
5. Update this file with completed features, known issues, and next tasks after each milestone.

## Implementation status (27 December 2026)
### Completed (Phase 1 core)
- Next.js App Router, TypeScript, Prisma, SQLite.
- Voyage registration with IMO check digit; original ETA locked by database trigger.
- Dashboard with search, latest reported ETA, last event and conflict flag.
- Manual source observations; event timeline; status change with a stated basis.
- Tracking-site events cannot be entered as CONFIRMED; append-only audit history.
- Anchorage labels (add); Cairo input and display, UTC storage.
- Event voiding with reason; completion only with a confirmed exit event; reopen; archive view.
- PDF and Excel voyage reports (executive summary, timeline, durations, source observations).
- Canal Entry Port stored separately from Arrival Side. Northbound: enters Suez, exits Port Said. Southbound: enters Port Said, exits Suez.
- Anchor Aweigh and Unberth events added to measure anchorage and berth durations.
- Direction/arrival-side check; no future CONFIRMED events; server-side anchorage check.

- E.O.S.P. (End of Sea Passage) is standard for both directions: Northbound at the Suez approach, Southbound at the Port Said approach. ETA variance uses only a CONFIRMED E.O.S.P.
- Anchor Aweigh closes anchorage, Unberth closes berthing; duration is Actual only when both ends are confirmed.
- Conflicts are separate records and never change event times or status: conflicting confirmed times, AIS discrepancy, estimate discrepancy, possible duplicate. Tolerances are editable per event type; seeded values are placeholders pending operator validation.
- Conflicts are re-evaluated on add, status change, correction, void and tolerance change (active voyages), with audit entries. Unresolved confirmed mismatches block completion and the affected report figures.
- FindShip is labelled as an external application link, not a live web AIS source.
- Observation freshness (Fresh under 1h, Ageing under 6h, Stale), SOG/COG, editable source links, retiring anchorage labels.
- Database backup download and `npm run restore -- file`; form entries kept after errors; Tailwind installed.

### Phase 1 status
Feature-complete, pending independent code review and operator acceptance. Phase 2 has not started.

### Known issues
- PDF replaces non-Latin characters with '?'; Excel keeps them.
- Time discrepancies are checked only for once-per-voyage events; anchoring and berthing get duplicate checks only.
- Observation positions and reported ETAs are not compared for conflicts.
- Events stored before the conflict table existed are evaluated on their next change or when a tolerance is saved.
- Most styling is custom CSS; Tailwind is installed without its base reset.
- FindShip has no confirmed web vessel page; its default link is the App Store listing.
- Migrations run through `scripts/migrate.mjs`, not Prisma Migrate.
- Ambiguous or skipped Cairo clock-change times are rejected.
- No login; local use only.

## Code review fixes (after 007424a)
- A CONFIRMED event requires an evidence type and reference on every write path, with a database trigger as backstop. Tracking sites and AIS are not evidence. The original source is preserved.
- Completion requires evidenced Canal Entry and Exit Canal matching the direction, entry earlier than exit, and no open confirmed mismatch.
- CONFIRMED events and observations cannot be in the future (no tolerance). Estimated and pending times and reported ETAs can.
- Legacy CONFIRMED events without evidence are kept unchanged but shown as Unverified and excluded from actual figures until re-confirmed. Voyages completed earlier stay completed, with a warning if they fail the new checks.
- Evidence is an operator attestation: the app cannot verify the referenced document, and there is no user identity.
