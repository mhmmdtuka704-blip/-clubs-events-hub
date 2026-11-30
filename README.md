# Clubs & Events Hub

**CSC443 · Phase 1 · Team Async Await**

Mohammad Touka, Zeid, Mohamad Bleik, and Badih

Clubs & Events Hub is our assigned project topic. Students can discover campus events and RSVP. Event creators can publish, edit, and delete their own events.

[Live website](https://mhmmdtuka704-blip.github.io/-clubs-events-hub/) · [GitHub repository](https://github.com/mhmmdtuka704-blip/-clubs-events-hub)

## Run locally

Install Node.js 24 and pnpm 11.25.0. From a terminal, run:

```sh
npm install --global pnpm@11.25.0
git clone https://github.com/mhmmdtuka704-blip/-clubs-events-hub.git clubs-events-hub
cd clubs-events-hub
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL Vite prints, usually `http://127.0.0.1:5173/`.

```sh
pnpm test
pnpm format:check
pnpm build
pnpm preview
```

The production build is in `dist/`. GitHub Actions runs the format check, tests, and build on pushes to main and on pull requests.

## What you can do

The Phase 2 backend foundation runs separately from the Phase 1 demo. The
[Phase 2 setup and API contract](docs/phase2-contract.md) covers PostgreSQL,
local startup, Swagger, tests, and the interfaces for the feature branches.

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

Accounts now use the Phase 2 API, so start the API and database first (see the setup guide above), then use **Register** to create an account. The demo accounts no longer exist. Events, clubs, and RSVPs are still the Phase 1 demo data until their pages move to the API. Try creating an event, finding it in the calendar, and editing or deleting it from **My hub**.

The navigation works across all pages. It has a menu on smaller screens and a light/dark switch. Forms have labels and show errors beside the relevant fields. You can use the keyboard to open event notes, switch dashboard tabs, and close the delete dialog.

## How the demo data works

| Entity | What it holds                                          |
| ------ | ------------------------------------------------------ |
| Clubs  | Club name, profile, and category                       |
| Events | Date, time, location, capacity, host club, and creator |
| Users  | Name, email, and demo login details                    |
| RSVPs  | The link between a user and an event                   |

The demo starts with six clubs, nine events, two users, and two RSVPs. Event dates are set relative to the day you open the app.

React state keeps the pages in sync. Creating or editing an event updates the calendar, club page, and dashboard. Deleting an event also clears its RSVPs. New accounts, events, RSVPs, and sign-in state reset on refresh. The app keeps the theme setting in local storage. Use a sample password if you register.

The frontend uses React, React Router, Tailwind CSS, and Vite. Reusable cards, fields, and layout components receive data through props. The tests cover rules such as ownership, duplicate RSVPs, capacity, and validation.

## Screenshots

![Homepage](docs/screenshots/home.png)

![My Events and RSVPs dashboard](docs/screenshots/dashboard.png)

[Event filters](docs/screenshots/events.png) · [Event details](docs/screenshots/event-details-rsvp.png) · [Club details](docs/screenshots/club.png) · [Event form](docs/screenshots/event-form.png) · [Login](docs/screenshots/login.png) · [Registration validation](docs/screenshots/register-validation.png) · [Mobile layout](docs/screenshots/mobile-home.png)

## Team responsibilities

Each team member owns two views. Mohammad Touka also coordinates how event and RSVP changes reach the dashboard.

| Team member    | Views                                   | Responsibilities                                                                   |
| -------------- | --------------------------------------- | ---------------------------------------------------------------------------------- |
| Mohammad Touka | Create/Edit Event and My Events & RSVPs | Event form validation, event management, and keeping the dashboard in sync.        |
| Zeid           | Event List and Event Details            | Search, filters, event information, and RSVP controls.                             |
| Mohamad Bleik  | Homepage and Club Details               | This week's events, club profiles, and links from clubs to their events.           |
| Badih          | Login and Register                      | Mock accounts, form validation, and returning users to the right page after login. |

The table records the team's agreed page ownership. Pull requests document completed changes.

- **Create/Edit Event and My Events & RSVPs.** The dashboard shows booked places, and the edit form shows the minimum capacity based on current RSVPs. [PR #1](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/1)

- **Homepage and Club Details — Mohamad Bleik.** The homepage features the earliest event that has yet to start. Club pages list upcoming events in chronological order, with matching counts and an empty state. [PR #2](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/2)

- **Event List and Event Details** – Zeid. Updated event search to support multi-word, cross-field matching in any order. [PR #3](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/3)

- **Login and Register** — Badih. Register's Show/Hide button now controls both password fields, while Login still controls its single password field. [PR #4](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/4)

## Project notes

[Verification record](docs/TESTING.md) · [Requirements map](docs/REQUIREMENTS.md) · [Submission links](docs/SUBMISSION.md)
