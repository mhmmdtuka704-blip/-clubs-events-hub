# Phase 1 feedback and Phase 2 evidence

## 1. Tailwind and mobile-first layouts

Before the Tailwind refactor, `src/styles.css` had 1,995 lines and four desktop-first viewport queries. The refactor brought it to 1,469 lines. Moving the calendar filters and results toolbar to utilities and removing unused mock-login styles brought it to 1,383 lines, about 31% less than the original stylesheet. The only remaining CSS media query honors the system's reduced-motion preference. Custom CSS still handles parts of the visual design, including theme values and event artwork.

The calendar filter grid starts with one column on mobile, uses two at `sm`, and uses four at `lg`.

```jsx
<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
```

[Original Tailwind refactor, PR #6](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/6/files) · [Calendar source](../src/pages/Events.jsx) · [Stylesheet](../src/styles.css)

## 2. Version control

Phase 2 used separate feature branches and two rounds of merged PRs. API and schema work landed before the corresponding screens. The release followed through a separate merge to `main`. The original Phase 1 commit history is preserved.

[Phase 2 release, PR #17](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/17) · [Release tests](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/actions/runs/46673091352)

## 3. Useful component comments

- The route guard explains why it waits for session verification on refresh and treats logout and expiry differently. [RequireAuth](../src/components/RequireAuth.jsx)
- Form fields explain why React has to render validation attributes before focusing the first invalid input. [FormField](../src/components/FormField.jsx)
- The confirmation dialog explains the browser's native focus behavior. [ConfirmDialog](../src/components/ConfirmDialog.jsx)
- The dashboard explains request cancellation and why keyboard focus moves with the selected tab. [Dashboard](../src/pages/Dashboard.jsx)

## 4. Contribution evidence

The PRs show the GitHub accounts that submitted each change and the implementation in their diffs. The README records the team's responsibilities.

| Member            | Round 1                                                                                                          | Round 2                                                                                                        |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Badih             | [Users migration, auth and account API (#8)](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/8)      | [Login, registration and session UI (#11)](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/11)     |
| Mohamad Bleik     | [Clubs schema and API (#9)](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/9)                       | [RSVPs, Home and Club Details (#12)](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/12)           |
| Zeid              | [Events schema, CRUD and filters (#10)](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/10)          | [Event List and Event Details (#13)](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/13)           |
| Mohammad Al Touka | [Express, PostgreSQL and Swagger foundation (#7)](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/7) | [Event editor and dashboard integration (#14)](https://github.com/mhmmdtuka704-blip/-clubs-events-hub/pull/14) |

## Evidence to show during the presentation

- Capture the [live calendar](https://mhmmdtuka704-blip.github.io/-clubs-events-hub/#/events) at about 390 px and 1280 px. Show the filter grid in the same crop and put the Tailwind excerpt next to it. The [original mobile](screenshots/mobile-events.png) and [tablet](screenshots/tablet-events.png) captures are archived Phase 1 references.
- Capture the merged Phase 2 PR list and open one representative file diff for each teammate. Credit the work shown in the PRs.
- Capture the session guard or validation-focus comment with the relevant code beneath it. Pair it with the green release test showing the production build, PostgreSQL migration checks and smoke test.
