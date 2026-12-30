# Production acceptance

Playwright suite for the live Animindly studio. It does not start a local server.

## Run

```bash
npx playwright install chromium   # once
ANIMINDLY_ACCEPTANCE_OUT=e2e/artifacts/acceptance-proof.json npm run test:prod
```

Default base URL is `https://animindly.com`. Override with `ANIMINDLY_E2E_BASE_URL`.

Login, Einstein cards, character creation, and episode generation run only when both of these are set:

- `ANIMINDLY_E2E_EMAIL`
- `ANIMINDLY_E2E_PASSWORD`

If either is unset, those steps skip and the proof file records `passed: false`. Health and layout checks still run. Do not put credential values in git, screenshots, traces, or command history.

Set `ANIMINDLY_E2E_EMAIL` and `ANIMINDLY_E2E_PASSWORD` in the environment from a secret store, then run `npm run test:prod`. The suite reads those names and never prints their values.

When `ANIMINDLY_ACCEPTANCE_OUT` is set, the suite writes its own JSON proof to that path. When it is unset, no proof file is written.

## What it checks

- `GET /api/health` returns a mode (`core`, `mock`, or `off`) and the studio is not `off`
- Desktop `1280x720` and mobile `390x844`
- Zero uncaught page errors and zero horizontal overflow in both projects
- After login: both Einstein cards (realistic and charge) show a loaded face and not `Pending`
- A character request from a prompt passes only when a finished avatar with a loaded face is shown. A block message, a progress state, or a labeled fixture fails the step. The assertion error includes the visible block text
- A monologue episode, a two-character dialogue episode, and a library Einstein episode pass only when the video element has loaded metadata, duration greater than 0, and `currentTime` advances after play
- Every generated episode also reads the finished job from the browser `GET /api/jobs/<id>` response and requires `status` `done`, every `result.rigged` entry `true`, `result.frameQa.mouthsMeasured` greater than 0, and `result.frameQa.pass` true. A playable placeholder with `rigged: [false]` fails
- The library Einstein episode starts from the existing realistic Einstein card, separate from the newly created character
- Paid creation runs once, on desktop. Mobile signs in and views the same avatar and videos

Avatar generation waits up to 6 minutes. Each episode waits up to 6 minutes.

Screenshots land in `e2e/artifacts/`.

The proof JSON has this shape:

```json
{
  "base_url": "https://animindly.com",
  "tool": "playwright",
  "passed": true,
  "both_einsteins_visible": true,
  "character_created": true,
  "episode_created": true,
  "dialogue_created": true,
  "screenshots": [],
  "run_at": "2026-12-30T15:00:00.000Z",
  "tests": [{ "title": "…", "project": "desktop", "status": "passed", "error": null }],
  "episodes": [{ "job_id": "…", "rigged": [true], "mouths_measured": 4, "frame_qa_pass": true, "duration_ms": 12000 }]
}
```

Every boolean comes from the test results. A skipped, missing, or failed test gives `false`. `episode_created` and `dialogue_created` are true only when those tests passed and the matching job QA fields hold. `passed` is true only if all tests ran and passed in both the desktop and mobile projects, including the library Einstein episode.

The default `npm run test:e2e` suite ignores this file so CI stays on the local mock.
