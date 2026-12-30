# Upload approved charge heads

PR #4 stores the approved charge Einstein heads in Vercel Blob and serves them from `GET /api/packs/charge-approved/[file]`. Admins can replace a file with `PUT /api/packs/charge-approved/[file]`. This script uploads the three local PNGs in one run.

The PNG files stay on disk under the gitignored folder `private/characters/einstein-charge-approved/`. Keep them out of git.

## Files and keys

The folder must contain exactly these names:

| Local file | Blob key | Admin PUT |
| --- | --- | --- |
| `head_front.png` | `packs/charge-approved/head_front.png` | `/api/packs/charge-approved/head_front.png` |
| `head_3q_left.png` | `packs/charge-approved/head_3q_left.png` | `/api/packs/charge-approved/head_3q_left.png` |
| `head_3q_right.png` | `packs/charge-approved/head_3q_right.png` | `/api/packs/charge-approved/head_3q_right.png` |

Default folder: `./private/characters/einstein-charge-approved/einstein_v1`

Each file must start with PNG magic bytes (`89 50 4E 47 0D 0A 1A 0A`) and be at most 10MB, matching the admin PUT checks.

## Commands

From the repo root:

```bash
node scripts/upload-charge-heads.mjs --dry-run
node scripts/upload-charge-heads.mjs ./private/characters/einstein-charge-approved/einstein_v1 --dry-run
node scripts/upload-charge-heads.mjs --via blob
node scripts/upload-charge-heads.mjs --via api --origin https://animindly.com
```

`--dry-run` reads and validates the three files, prints the destination keys, and skips Blob and HTTP.

The script loads `.env` then `.env.local` the same way the seed and import scripts do. Existing process variables win. `ANIMINDLY_SKIP_ENV_FILE=1` skips those files.

## Blob mode

`--via blob` is the default when `BLOB_READ_WRITE_TOKEN` is set.

The script calls `@vercel/blob` `put` with:

- pathname `packs/charge-approved/<file>`
- `addRandomSuffix: false`
- `allowOverwrite: true`
- `contentType: image/png`
- `access` equal to `blobAccess()` in `lib/accounts/config.ts`

`blobAccess()` is `private` only when `ANIMINDLY_BLOB_ACCESS` is exactly `private`. If that name is unset or blank, `ANIMIND_BLOB_ACCESS` is read. Any other value, including empty, is `public`. Set the env var to match the store.

`BLOB_READ_WRITE_TOKEN` is required for a real Blob upload. The script never prints the token.

## Admin PUT mode

`--via api` (or `--via-api`) sends each PNG to the running app:

```http
PUT {origin}/api/packs/charge-approved/{file}
Content-Type: image/png
Cookie: animind_session=<session>
```

Set the session value in `ANIMINDLY_SESSION_COOKIE`. If that name is unset or blank, `ANIMIND_SESSION_COOKIE` is read. The value may be the raw cookie or a full `animind_session=...` header. The signed-in account must be `admin` or `super_admin`.

Origin comes from `--origin`, then `ANIMINDLY_AUTH_URL`, then `ANIMIND_AUTH_URL`. Production origin is `https://animindly.com`.

The script never prints the cookie.

## What this does not do

The script does not generate heads, does not call Gemini or fal, and does not need local BiRefNet. Runtime serving stays on Vercel. After a successful upload, the app reads Blob first, then the local approved folder, then the committed front fallback for `head_front.png`.
