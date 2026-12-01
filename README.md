# Clubs & Events Hub

**CSC443 · Phase 2 · Team Async Await**

Mohammad Touka, Zeid, Mohamad Bleik, and Badih

Clubs & Events Hub is our assigned project topic. Students can discover campus events and RSVP. Event creators can publish, edit, and delete their own events.

[Phase 2 website](https://mhmmdtuka704-blip.github.io/-clubs-events-hub/) · [API health](https://csc443-async-await-api.onrender.com/api/health) · [Swagger API docs](https://csc443-async-await-api.onrender.com/api/docs/) · [GitHub repository](https://github.com/mhmmdtuka704-blip/-clubs-events-hub)

## Run locally

Install Node.js 24 and pnpm 11.25.0. From a terminal, run:

```sh
npm install --global pnpm@11.25.0
git clone https://github.com/mhmmdtuka704-blip/-clubs-events-hub.git clubs-events-hub
cd clubs-events-hub
pnpm install --frozen-lockfile
```

Copy `server/.env.example` to `server/.env`, set a local PostgreSQL `DATABASE_URL` and a random `JWT_SECRET`, then run `pnpm db:migrate` and `pnpm dev:api`. In another terminal, run `pnpm dev`. Open the URL Vite prints, usually `http://127.0.0.1:5173/`.

```sh
pnpm test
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
| Users  | Name, email, and demo login details                    |
| RSVPs  | The link between a user and an event                   |

Every required view reads or writes the Phase 2 API. Empty databases show empty lists. The setup guide explains how to seed six clubs and nine campus events for registered users. Bookings use the authenticated RSVP endpoints, and the dashboard reads the signed-in user's real event and RSVP records.

The frontend uses React, React Router, Tailwind CSS, and Vite. Reusable cards, fields, and layout components receive data through props. The tests cover rules such as ownership, duplicate RSVPs, capacity, and validation.

## Screenshots

![Homepage](docs/screenshots/home.png)

![My Events and RSVPs dashboard](docs/screenshots/dashboard.png)

[Event filters](docs/screenshots/events.png) · [Event details](docs/screenshots/event-details-rsvp.png) · [Club details](docs/screenshots/club.png) · [Event form](docs/screenshots/event-form.png) · [Login](docs/screenshots/login.png) · [Registration validation](docs/screenshots/register-validation.png) · [Mobile layout](docs/screenshots/mobile-home.png)

## Team responsibilities

Each team member owns two views. Mohammad Touka also coordinates how event and RSVP changes reach the dashboard.

| Team member    | Views                                   | Responsibilities                                                             |
| -------------- | --------------------------------------- | ---------------------------------------------------------------------------- |
| Mohammad Touka | Create/Edit Event and My Events & RSVPs | API integration for event creation, edits, deletion, and the real dashboard. |
| Zeid           | Event List and Event Details            | Events migration, CRUD API, search filters, event views and RSVP controls.   |
| Mohamad Bleik  | Homepage and Club Details               | Clubs API, RSVP API, home and club API-backed views.                         |
| Badih          | Login and Register                      | Users migration, bcrypt and JWT API, session UI and account controls.        |

The table records the team's agreed page ownership. Pull requests document completed changes.

- **Accounts and sessions — Badih.** Users migration, registration, login, JWT session middleware, profile management and the Login/Register views. [API PR #8](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/8) · [UI PR #11](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/11)

- **Clubs and RSVPs — Mohamad Bleik.** Owner-managed club profiles, RSVP transactions, and API-backed Homepage and Club Details views. [API PR #9](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/9) · [View PR #12](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/12)

- **Events — Zeid.** Events schema and API, combined filters, event details, and frontend RSVP feedback. [API PR #10](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/10) · [View PR #13](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/13)

- **Foundation, integration and deployment — Mohammad Touka.** Express, PostgreSQL migrations, Swagger, shared API client, event form, dashboard and hosting. [Foundation PR #7](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/7) · [Integration PR #14](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/14) · [Hosting PR #15](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/15) · [Pages and release tests PR #16](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/16)

## Project notes

[Response to Phase 1 feedback](docs/FEEDBACK.md) · [Phase 1 verification record](docs/TESTING.md) · [Phase 2 setup and API contract](docs/phase2-contract.md) · [Submission links](docs/SUBMISSION.md)
