# Clubs & Events Hub

**CSC443 · Phase 2 · Team Async Await**

Mohammad El Touka, Zeid Alsarraj, Mohammad Bleik, and Badih El Halabi

Clubs & Events Hub is our assigned project topic. Students can discover campus events and RSVP. Event creators can publish, edit, and delete their own events.

[Phase 2 website](https://mhmmdtuka704-blip.github.io/-clubs-events-hub/) · [Live backend health](https://csc443-async-await-api.onrender.com/api/health) · [Swagger API docs](https://csc443-async-await-api.onrender.com/api/docs/) · [OpenAPI JSON](https://csc443-async-await-api.onrender.com/api/openapi.json) · [GitHub repository](https://github.com/mhmmdtuka704-blip/-clubs-events-hub)

## Run locally

Install Node.js 24, pnpm 11.25.0 and PostgreSQL. Create an empty local database and a PostgreSQL user that owns it. From a terminal, run:

```sh
npm install --global pnpm@11.25.0
git clone https://github.com/mhmmdtuka704-blip/-clubs-events-hub.git clubs-events-hub
cd clubs-events-hub
pnpm install --frozen-lockfile
```

Copy `server/.env.example` to `server/.env`. Set `DATABASE_URL` to your local database connection string and set `JWT_SECRET` to a fresh random value. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. The root `.env.example` documents the optional frontend API override. The Vite dev proxy uses the local API by default.

Run `pnpm db:migrate` and `pnpm dev:api` in the first terminal. Run `pnpm dev` from the repository root in a second terminal. Open the URL Vite prints, usually `http://127.0.0.1:5173/`. Swagger runs at `http://127.0.0.1:3001/api/docs/`. Register a local account and create a club before publishing your first event.

```sh
pnpm test
pnpm test:api
pnpm format:check
pnpm build
pnpm preview
```

The production build is in `dist/`. GitHub Actions runs the format check, tests, and build on pushes to main and on pull requests.

## What you can do

Phase 2 uses an Express API and PostgreSQL for users, clubs, events and RSVPs. The [Phase 2 setup and API contract](docs/phase2-contract.md) covers local startup, Swagger, migrations, API ownership rules and deployment settings. Open `http://127.0.0.1:3001/api/docs/` after starting the API to use Swagger.

| View              | Route                                  | Features                                                                                        |
| ----------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Homepage          | `/`                                    | See this week's events and browse clubs.                                                        |
| Event List        | `/events`                              | Search and combine club, date, and category filters.                                            |
| Event Details     | `/events/:eventId`                     | Read event information, open the host club, and RSVP or cancel.                                 |
| Club Details      | `/clubs/:clubId`                       | See the club profile and its events.                                                            |
| Create/Edit Event | `/events/new`, `/events/:eventId/edit` | Create an event or edit one you own. The form checks required fields, date, time, and capacity. |
| My Events & RSVPs | `/dashboard`                           | See your RSVPs and events. Cancel RSVPs or manage your own events.                              |
| Login             | `/login`                               | Sign in with a registered account.                                                              |
| Register          | `/register`                            | Create an account. The API checks the name, email, and password.                                |

Start the API and migrate the database before using the app. Register or log in, select **Create a club** on Home, fill in its public profile, and save. Create, edit and delete only events you own. RSVP data, capacities and ownership checks come from PostgreSQL. Owners can edit their clubs and delete clubs without linked events.

The navigation works across all pages. It has a menu on smaller screens and a light/dark switch. Forms have labels and show errors beside the relevant fields. You can use the keyboard to open event notes, switch dashboard tabs, and close the delete dialog.

## How the demo data works

| Entity | What it holds                                          |
| ------ | ------------------------------------------------------ |
| Clubs  | Club name, profile, and category                       |
| Events | Date, time, location, capacity, host club, and creator |
| Users  | Name, unique email, and bcrypt password hash           |
| RSVPs  | The link between a user and an event                   |

Every required view reads or writes the Phase 2 API. Empty databases show empty lists. The setup guide explains how to seed six clubs and nine campus events for registered users. Bookings use the authenticated RSVP endpoints, and the dashboard reads the signed-in user's real event and RSVP records.

The frontend uses React, React Router, Tailwind CSS, and Vite. Reusable cards, fields, and layout components receive data through props. The tests cover rules such as ownership, duplicate RSVPs, capacity, and validation.

## Screenshots

![Live Phase 2 homepage](docs/screenshots/phase2-home.jpg)

![Live Phase 2 dashboard showing the host's events](docs/screenshots/phase2-dashboard.jpg)

[Phase 2 event calendar](docs/screenshots/phase2-calendar.jpg) · [Live Swagger](https://csc443-async-await-api.onrender.com/api/docs/) · [Archived Phase 1 screenshots and tests](docs/TESTING.md)

## Team responsibilities

Each team member owns two views. The table records the work in both phases. The pull requests below show the implementation.

| Team member       | Phase 1                                                                                                                                                                                                                                                 | Phase 2                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Mohammad El Touka | Event form and dashboard ownership. Added booked-capacity feedback in [#1](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/1) and coordinated the Tailwind refactor in [#6](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/6). | Express foundation, migrations, Swagger, API-backed event editor and dashboard, CI and deployment. |
| Zeid Alsarraj     | Event List and Event Details ownership. Improved multi-word search in [#3](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/3).                                                                                                              | Events migration, CRUD API, combined filters and API-backed event views.                           |
| Mohammad Bleik    | Homepage and Club Details ownership. Corrected upcoming event selection and ordering in [#2](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/2).                                                                                            | Clubs API, RSVP transactions, and API-backed Home and Club Details.                                |
| Badih El Halabi   | Login and Register ownership. Fixed password visibility on registration in [#4](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/4).                                                                                                         | Users migration, bcrypt and JWT API, session handling and account controls.                        |

The table records the team's agreed page ownership. Pull requests document completed changes.

- **Accounts and sessions — Badih.** Users migration, registration, login, JWT session middleware, profile management and the Login/Register views. [API PR #8](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/8) · [UI PR #11](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/11)

- **Clubs and RSVPs — Mohamad Bleik.** Owner-managed club profiles, RSVP transactions, and API-backed Homepage and Club Details views. [API PR #9](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/9) · [View PR #12](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/12)

- **Events — Zeid.** Events schema and API, combined filters, event details, and frontend RSVP feedback. [API PR #10](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/10) · [View PR #13](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/13)

- **Foundation, integration and deployment — Mohammad Touka.** Express, PostgreSQL migrations, Swagger, shared API client, event form, dashboard and hosting. [Foundation PR #7](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/7) · [Integration PR #14](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/14) · [Hosting PR #15](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/15) · [Pages and release tests PR #16](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/16)

## Project notes

[Response to Phase 1 feedback](docs/FEEDBACK.md) · [Phase 1 verification record](docs/TESTING.md) · [Phase 2 setup and API contract](docs/phase2-contract.md) · [Submission links](docs/SUBMISSION.md)

## Technical challenges

- **Concurrent bookings.** RSVP requests and capacity changes lock the same event row. Seat counts and writes stay in one database transaction, and a unique user/event constraint blocks duplicate reservations.
- **Session restoration and ownership.** Protected views wait for session verification after a reload. The API derives the caller from the JWT and checks ownership before changing events or club profiles.
- **Separate frontend and API deployments.** GitHub Pages builds with the public API URL, Express allows the exact Pages origin, and Render applies migrations before starting the server. The database connection string and signing secret stay on Render.

## API reference

Paths below start at the live API base `https://csc443-async-await-api.onrender.com/api`. Send JSON for requests with a body. **Bearer** means `Authorization: Bearer <JWT>`. Swagger and the [OpenAPI document](https://csc443-async-await-api.onrender.com/api/openapi.json) include complete schemas, examples, validation errors and status codes. The [API contract](docs/phase2-contract.md) explains setup, seeding, ownership and response conventions.

| Method and path                | Request                                                          | Successful response      | Access                                   |
| ------------------------------ | ---------------------------------------------------------------- | ------------------------ | ---------------------------------------- |
| `GET /health`                  | None                                                             | `200 { status }`         | Public                                   |
| `GET /docs/`                   | None                                                             | `200` Swagger UI         | Public                                   |
| `GET /openapi.json`            | None                                                             | `200` OpenAPI document   | Public                                   |
| `POST /auth/register`          | `{ name, email, password, confirmPassword }`                     | `201 { token, user }`    | Public                                   |
| `POST /auth/login`             | `{ email, password }`                                            | `200 { token, user }`    | Public                                   |
| `GET /users/me`                | None                                                             | `200 User`               | Bearer                                   |
| `PATCH /users/me`              | `{ name?, email? }`                                              | `200 User`               | Bearer                                   |
| `DELETE /users/me`             | `{ password }`                                                   | `204`, no body           | Bearer                                   |
| `GET /clubs`                   | None                                                             | `200 { items: Club[] }`  | Public                                   |
| `GET /clubs/{id}`              | Club ID                                                          | `200 Club`               | Public                                   |
| `POST /clubs`                  | Club fields                                                      | `201 Club`               | Bearer                                   |
| `PATCH /clubs/{id}`            | Club ID and changed club fields                                  | `200 Club`               | Club owner                               |
| `DELETE /clubs/{id}`           | Club ID                                                          | `204`, no body           | Club owner                               |
| `GET /events`                  | Optional query `q`, `club`, `category`, `date`, `period`, `mine` | `200 { items: Event[] }` | Public, Bearer for `mine=true`           |
| `GET /events/{id}`             | Event ID                                                         | `200 Event`              | Public, optional Bearer for viewer flags |
| `POST /events`                 | Event fields                                                     | `201 Event`              | Bearer                                   |
| `PATCH /events/{id}`           | Event ID and changed event fields                                | `200 Event`              | Event creator                            |
| `DELETE /events/{id}`          | Event ID                                                         | `204`, no body           | Event creator                            |
| `GET /users/me/rsvps`          | None                                                             | `200 { items: RSVP[] }`  | Bearer                                   |
| `POST /events/{id}/rsvps`      | Event ID, no body                                                | `201 RSVP`               | Bearer                                   |
| `DELETE /events/{id}/rsvps/me` | Event ID, no body                                                | `204`, no body           | Bearer, own RSVP                         |

- **User** returns `id`, `name` and `email`. Hashes stay in the database.
- **Club fields** are `name`, `category`, `initials`, `members`, `tagline`, `description`, `contact` and `founded`. Responses add `id` and `ownerId`.
- **Event fields** are `title`, `summary`, `description`, `clubId`, `category`, `location`, `date`, `time`, `capacity` and optional `bring`. Responses add `id`, `creatorId`, `startsAt`, `rsvpCount`, `viewerHasRsvp` and `viewerCanManage`.
- **RSVP** returns `id` and `eventId`. A reservation is a user/event pair. The supported change is to cancel it or book another event.
- **Errors** return `{ error: { code, message, fields? } }` with the relevant HTTP status.
