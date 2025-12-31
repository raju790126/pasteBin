# Pastebin‑Lite

Small Pastebin‑like application implementing the assignment requirements.

Features
- Create text pastes via API or UI
- Shareable URL at `/p/:id`
- Optional TTL (seconds) and max view limits
- Deterministic expiry testing supported with `TEST_MODE=1` and header `x-test-now-ms`

Run locally

Prerequisites: Node 18+, npm

Install and run:

```bash
npm install
# development
npm run dev
# production
npm start
```

Environment
- `PORT` — port to bind (default 3000)
- `REDIS_URL` — optional. If set, the app uses Redis for persistence. If not set, a simple file-backed store is used (data/pastes.json).
- `TEST_MODE=1` — enables deterministic expiry testing; then the header `x-test-now-ms` (milliseconds since epoch) is used as the current time for expiry checks.

Persistence

This project supports two persistence modes:
- Redis (recommended for deployment): set `REDIS_URL` to a reachable Redis instance. Redis is used atomically for view-count updates to avoid races.
- File fallback (local dev): writes JSON to `data/pastes.json`. This is for convenience only and not recommended for serverless production.

Design notes
- Atomic view decrement and expiry checks are implemented in Redis via a small Lua script to prevent negative remaining views and to ensure correctness under concurrent access.
- The API follows the spec: `POST /api/pastes` to create, `GET /api/pastes/:id` to fetch JSON (counts as a view), and `GET /p/:id` to view HTML.
- URLs returned by the API are constructed from the incoming request's host and protocol (using `x-forwarded-proto` when present).

Tests and deployment

Deploy to Vercel or any Node-capable host. For the grader, ensure a persistent Redis instance is available and `REDIS_URL` is configured in the deployment.

Repository contents
- `server.js` — main Express server
- `lib/storage.js` — storage implementations (Redis + file fallback)
- `package.json` — scripts and dependencies
