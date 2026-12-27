# Suez Vessel Monitor

A hybrid maritime operations platform for vessel arrival monitoring, Suez Canal transit event tracking, and voyage reporting.

## Project status
Repository initialized for development. Phase 1 implemented; awaiting code review.

## Core operating model
- The operator registers each vessel using vessel name, IMO number, voyage direction, destination/arrival side, and the ETA received from the vessel.
- The system monitors vessel observations from authorized AIS sources where access is available.
- Initial reference websites: VesselFinder, MarineTraffic, and FindShip. Ordinary website accounts do not imply API access. Do not scrape sites, bypass authentication, or claim live tracking without an authorized live data feed.
- Manual observations and operator-confirmed operational events are supported from day one.
- Every observation and event retains its source, timestamp, confidence/status, and audit history.

## Key event concepts
Suez-side approach markers supplied by the operator:
1. E.O.S.P — Line 1
2. Passed Limit Line — Buoy No. 1 — Line 2
3. Passed Buoy No. 2 — Line 3

Other operational events:
- Drop Anchor (record the actual anchorage area and actual time; AIS can only create a candidate)
- Berth (operator confirmation required)
- Canal Entry — Suez or Port Said
- Entry Bitter Lakes
- Exit Canal — Port Said or Suez

Anchorage labels to support as configurable areas: STS A, STS B, V1...Vn, E1...En, W1...Wn, C, B, A. Do not invent geographic coordinates. All geofences must be configured from verified coordinates before automatic detection is enabled.

## Technical direction
Preferred stack: Next.js App Router, TypeScript, Tailwind CSS, Prisma, SQLite for initial local development with a migration path to PostgreSQL, Leaflet/MapLibre, Turf.js, PDF and Excel exports.

Timezone: store timestamps in UTC; display in Africa/Cairo.

## Delivery priorities
1. Functional vessel registration, ETA management, dashboard, voyage timeline, manual AIS observations, source links, anchorage labels, reports, archive, persistence and backup.
2. Configurable map/geofences and candidate-event detection using authorized AIS data.
3. Official provider API integrations, background monitoring, notifications and cloud deployment.

Never use fabricated live vessel data or unverified maritime coordinates. Clearly label demo data.

## Run locally (Node.js 22+)
```
npm install
npm run db:migrate
npm run dev        # http://127.0.0.1:3000
```
Checks: `npm test`, `npm run typecheck`, `npm run build`.

The app has no login and listens on this computer only. Do not expose it to a network. Data is in `data.db`. Back up from the dashboard; to restore, stop the app and run `npm run restore -- backup.db`, then `npm run db:migrate`.
