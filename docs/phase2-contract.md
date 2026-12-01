# Phase 2 setup and API contract

Clubs & Events Hub keeps the Phase 1 React frontend and adds an Express API backed by PostgreSQL. The foundation implements health checks, database migrations, and Swagger. The domain routes below are the interfaces for the upcoming feature PRs.

## Run locally

Install Node.js 24, pnpm 11.25.0, and PostgreSQL. Create a local PostgreSQL user and database that you can use for development. From the repository root, run:

```sh
pnpm install --frozen-lockfile
```

Copy `server/.env.example` to `server/.env`. Set `DATABASE_URL` for that database. Generate a random local `JWT_SECRET` with the command below and save it only in `server/.env`.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
pnpm db:migrate
pnpm dev:api
```

Run `pnpm dev` in a second terminal for the frontend. The Vite proxy sends requests under `/api` to `127.0.0.1:3001`. A different API port can be used by setting `VITE_API_URL` in the frontend configuration and allowing its origin on the backend. The API serves these routes:

| Route                   | Purpose                                                  |
| ----------------------- | -------------------------------------------------------- |
| `GET /api/health`       | Check the PostgreSQL connection. Returns `200` or `503`. |
| `GET /api/docs/`        | Open Swagger UI to explore and try the API.              |
| `GET /api/openapi.json` | Read the machine-readable OpenAPI document.              |

For a local smoke check, open `http://127.0.0.1:3001/api/docs/` and execute the health request. Set `TEST_DATABASE_URL` to a disposable PostgreSQL database before running the migration integration test. The test creates and drops its own isolated schema. Without that variable, the HTTP and frontend tests still run, and the PostgreSQL integration test reports a skip.

```sh
pnpm test
pnpm test:api
pnpm format:check
pnpm build
```

For a hosted backend, set `HOST=0.0.0.0`, use the hosting provider's `PORT`, and set a hosted `DATABASE_URL`, a random `JWT_SECRET`, and `CLIENT_ORIGINS` in the provider's environment settings. Use exact origins such as `https://mhmmdtuka704-blip.github.io`, without the repository path. Set `VITE_API_URL` to your public backend URL with `/api` before building the frontend. Keep all database credentials and signing secrets on the server. Use the database provider's recommended TLS configuration. Run `pnpm db:migrate` before starting a release with `pnpm start:api`.

## Where each feature goes

- Submit feature PRs to `phase2` from the latest integration branch after the required PRs merge.
- Register each feature router in `server/src/routes.js`. Pass the pool and config to routers as needed. Keep route definitions and database queries in files specific to the feature.
- Put each feature's OpenAPI paths in its own module under `server/src/openapi/`. Import its path fragment and schemas in `server/src/openapi.js`. The Swagger server URL is `/api`, so document paths starting with `/auth`, `/events`, and so on. Put `security: [{ bearerAuth: [] }]` on protected operations.
- Use `http://127.0.0.1:3001/api/docs/` to verify that your feature appears in Swagger and the operation can run with a development account. Use disposable rows when testing writes.
- In React, import `apiRequest` from `src/lib/api.js`. Pass the path without `/api` and pass the session token separately. The client supports JSON bodies, abort signals, field errors, and empty responses.

```js
const result = await apiRequest('/events', { signal });
const saved = await apiRequest('/events', { method: 'POST', body: formValues, token });
```

## Database and ownership

Place versioned SQL files in `server/migrations/`. Use the following order so foreign keys always refer to tables that already exist.

| Migration        | Owner         | Key relationships                                                              |
| ---------------- | ------------- | ------------------------------------------------------------------------------ |
| `001_users.sql`  | Badih         | Unique normalized email and a bcrypt password hash.                            |
| `002_clubs.sql`  | Mohamad Bleik | Club owner references a user.                                                  |
| `003_events.sql` | Zeid          | Club and creator are foreign keys. A club with events cannot be deleted.       |
| `004_rsvps.sql`  | Mohamad Bleik | User and event are foreign keys. Unique user/event pair, with cascade cleanup. |

The runner applies new migrations in filename order, records their checksums, and takes a transaction lock so concurrent runs cannot apply them twice. Once a migration has been applied, add a new migration for a schema change. Let the runner manage transactions. Keep optional demo data separate from the schema and document how to load it. For the initial demo data, keep existing club and event slug IDs where practical. Use opaque text IDs for newly created records so the React route parameters work with both kinds.

Check authorization on the server using the authenticated user's ID. Derive `ownerId`, `creatorId`, and RSVP `userId` from the session. Reject account deletion with a `409` while the user owns clubs or events; ask the user to remove those dependencies first. Delete the user's RSVP rows when deleting their account. Removing an event cascades to its RSVPs. A repeated RSVP must never create a duplicate. Take a row lock on the same event when admitting an RSVP and changing capacity. Check available places inside that transaction.

Treat `date` (YYYY-MM-DD) and `time` (HH:mm) as campus wall time in `APP_TIME_ZONE`. Return a UTC ISO `startsAt` for ordering and comparing against the current time. Use the campus zone for today, Monday–Sunday week boundaries, and validating an event date. Validate club existence, event fields, whether the event has started, and capacity on the server. Preserve the Phase 1 search behavior by requiring every query word to appear somewhere across the title, summary, and location. Apply the club, date, period, and category filters together.

## HTTP conventions

Use JSON for requests with bodies. Return one object for a detail or newly created record and `{ "items": [...] }` for a list. Use `201` for a creation, `200` for reads and updates, and `204` for successful deletions with an empty body. Use uppercase error codes so the UI can handle expected cases.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Please check the highlighted fields.",
    "fields": { "title": "Enter an event title." }
  }
}
```

Use `400` for invalid input, `401` for missing or invalid authentication, `403` for a signed-in user without permission, `404` for a missing record, and `409` for conflicts such as a duplicate email or a full event. Internal errors must exclude SQL, credentials, and stack traces. The API client exposes the response status, error code, message, and optional field errors.

### Badih — accounts and sessions

| Method and path       | Request and result                                                           | Access |
| --------------------- | ---------------------------------------------------------------------------- | ------ |
| `POST /auth/register` | `{ name, email, password, confirmPassword }` → `201 { token, user }`.        | Public |
| `POST /auth/login`    | `{ email, password }` → `200 { token, user }`.                               | Public |
| `GET /users/me`       | Current `{ id, name, email }`.                                               | Bearer |
| `PATCH /users/me`     | Change `name` and/or `email`; respond with the updated user.                 | Bearer |
| `DELETE /users/me`    | Confirm the account password in the request body; return `204` when removed. | Bearer |

Store only bcrypt hashes and enforce bcrypt's 72-byte input limit. Put the user ID in the JWT subject and set an explicit expiration, issuer, audience, and verified algorithm. Expose a shared `requireAuth` middleware that looks up the current user and sets `req.user`. An optional auth variant for public event details should accept requests without a token and reject an invalid token. Never send password hashes in responses. The frontend session provides the token and public user to other feature views.

### Mohamad Bleik — clubs and RSVPs

| Method and path               | Request and result                           | Access     |
| ----------------------------- | -------------------------------------------- | ---------- |
| `GET /clubs`                  | List club profiles with their public fields. | Public     |
| `GET /clubs/:id`              | Single club profile.                         | Public     |
| `POST /clubs`                 | Create a profile and return the saved club.  | Bearer     |
| `PATCH /clubs/:id`            | Update owner-managed profile fields.         | Club owner |
| `DELETE /clubs/:id`           | Delete a club without dependent events.      | Club owner |
| `GET /users/me/rsvps`         | List the viewer's RSVP records.              | Bearer     |
| `POST /events/:id/rsvps`      | Create an RSVP for the viewer.               | Bearer     |
| `DELETE /events/:id/rsvps/me` | Cancel the viewer's RSVP.                    | Bearer     |

A club uses `id`, `ownerId`, `name`, `category`, `initials`, `members`, `tagline`, `description`, `contact`, and `founded`. An RSVP response uses `id` and `eventId` for the viewer's own record. On RSVP conflicts, return a code the event view can distinguish, such as `EVENT_FULL`, `EVENT_STARTED`, or `ALREADY_RSVPED`. Cancellation can return `204` if the viewer has already cancelled. Public endpoints never disclose other users' RSVP records.

#### Create a club and load the optional demo profiles

Any registered user can create a club. In `/api/docs/`, register or log in under Accounts, copy the returned token into **Authorize**, then execute `POST /clubs` with the example profile. Use a contact email intended for public display. A successful request returns `201` with the full club, its generated text ID and your user ID as `ownerId`. Use the returned club ID for event links. The owner can send a subset of profile fields with `PATCH /clubs/{id}`.

After migrating a development database, register a demo owner and copy its `user.id`. From the repository root, replace `DEMO_OWNER_ID` in this command with that ID:

```sh
node --env-file=server/.env server/seeds/load-clubs.js DEMO_OWNER_ID
```

The optional seed inserts the six Phase 1 profiles. Re-running it preserves existing IDs, owners and edits. Stable IDs are `tech-collective`, `creative-studio`, `trail-society`, `founders-circle`, `sound-society` and `campus-kind`. Normal API creates receive database-generated IDs.

Zeid's events migration must declare `events.club_id text NOT NULL REFERENCES clubs (id) ON DELETE RESTRICT`. Deleting a club with **any** referencing event, including a past event, returns `409 CLUB_HAS_EVENTS`. Remove or reassign those events before retrying. Club ownership also restricts account deletion through `clubs.owner_id REFERENCES users (id) ON DELETE RESTRICT`.

### Zeid — events

| Method and path         | Request and result                                                       | Access  |
| ----------------------- | ------------------------------------------------------------------------ | ------- |
| `GET /events`           | List events with optional `q`, `club`, `category`, `date`, and `period`. | Public  |
| `GET /events?mine=true` | List the signed-in viewer's events.                                      | Bearer  |
| `GET /events/:id`       | Return the event with its RSVP count and viewer state.                   | Public  |
| `POST /events`          | Create an event using the body below.                                    | Bearer  |
| `PATCH /events/:id`     | Update accepted event fields.                                            | Creator |
| `DELETE /events/:id`    | Delete an event and its RSVP records.                                    | Creator |

Event inputs use `title`, `summary`, `description`, `clubId`, `category`, `location`, `date`, `time`, `capacity`, and a `bring` array of strings. The client splits the optional notes textarea into that array. Event responses add `id`, `creatorId`, `startsAt`, `rsvpCount`, `viewerHasRsvp`, and `viewerCanManage`. Optional viewer state on public routes is false for guests. The count becomes authoritative when the RSVP migration and integration land.

#### Seed demo events and coordinate RSVP row locking

After migrating the database and loading the six demo clubs with `server/seeds/load-clubs.js`, pass one or two registered user IDs (for example Alex and Maya) to load the nine Phase 1 demo events:

```sh
node --env-file=server/.env server/seeds/load-events.js DEMO_OWNER_ID SECOND_DEMO_USER_ID
```

Re-running the seed keeps existing slugs (`web-workshop`, `film-evening`, `sunset-walk`, `pitch-night`, `open-mic`, `community-day`, `design-lab`, `ai-discussion`, and `weekend-hike`), creators, and edits intact. Dates are anchored relative to today in `APP_TIME_ZONE`.

`server/src/events/store.js` exports `withLockedEvent(pool, eventId, work)` and `countEventRsvps(db, eventId)`. Both `PATCH /events/:id` and `POST /events/:id/rsvps` lock the target `events` row with `SELECT ... FOR UPDATE` inside a transaction before checking `startsAt`, `capacity`, and current RSVPs, preventing concurrent overbooking or shrinking `capacity` below confirmed seats (`409 CAPACITY_BELOW_RSVPS`). `004_rsvps.sql` must declare `event_id text NOT NULL REFERENCES events (id) ON DELETE CASCADE` so `DELETE /events/:id` removes dependent RSVPs automatically; `GET /events` and `GET /events/:id` read `rsvpCount` and `viewerHasRsvp` from `rsvps` as soon as that table exists without exposing other users' RSVP rows.

## Release

The Render Blueprint at the repository root provisions the Express service and PostgreSQL in the same region. Select the `phase2` branch when connecting the Blueprint. Render supplies `DATABASE_URL` over its private network and generates `JWT_SECRET`. The service applies migrations before listening. `CLIENT_ORIGINS` contains the exact GitHub Pages origin.

The GitHub Pages workflow builds from `main` with `VITE_API_URL` set to the [public Render API](https://csc443-async-await-api.onrender.com/api). A GitHub repository variable with that name can override the URL. GitHub Pages serves the frontend over HTTPS, and Express allows browser requests from the Pages origin. Keep the Postgres connection URL and signing secret in the hosting settings.

Run the release check from the repository root. It checks the published bundle, PostgreSQL health, Swagger, creator authorization and RSVP persistence using two temporary accounts.

```sh
node server/scripts/smoke-release.js https://csc443-async-await-api.onrender.com/api https://mhmmdtuka704-blip.github.io/-clubs-events-hub/
```

Render's Free Postgres plan expires after 30 days. Move the data to a longer-lived plan if the site needs to remain available past that date.
