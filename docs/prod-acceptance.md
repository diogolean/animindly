# Production acceptance

Playwright suite for the live Animindly studio. It does not start a local server.

## Run

```bash
npx playwright install chromium   # once
npm run test:prod
```

Default base URL is `https://animindly.com`. Override with `ANIMINDLY_E2E_BASE_URL`.

Login, Einstein cards, character creation, and episode generation run only when both of these are set:

- `ANIMINDLY_E2E_EMAIL`
- `ANIMINDLY_E2E_PASSWORD`

If either is unset, those steps skip. Health and layout checks still run. Do not put credential values in git, screenshots, or command history.

Set `ANIMINDLY_E2E_EMAIL` and `ANIMINDLY_E2E_PASSWORD` in the environment from a secret store, then run `npm run test:prod`. The suite reads those names and never prints their values.

## What it checks

- `GET /api/health` returns a mode (`core`, `mock`, or `off`) and the studio is not `off`
- Desktop `1280x800` and mobile `390x844`, failing on horizontal overflow
- After login: both Einstein cards (realistic and charge) show a face and not `Pending`
- A character request from a prompt
- A monologue episode and a two-character dialogue episode, each with a playable video

Screenshots land in `e2e/artifacts/`.

The default `npm run test:e2e` suite ignores this file so CI stays on the local mock.
