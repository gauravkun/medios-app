# Deploying the web app (Cloudflare)

The app exports to static files (`bun run build:web` -> `dist/`), so any static host works.
Cloudflare (Workers static assets) is used here: free tier, unlimited bandwidth, commercial use allowed.
API: `medios-api` on Render.

## 1. Cloudflare project (Workers with static assets)

`wrangler.jsonc` in the repo root serves `dist/` and falls back to `index.html` for deep links.
Its `name` (`medios-app`) must match the project name in Cloudflare.

1. Push this repo to GitHub.
2. Cloudflare dashboard -> Workers & Pages -> Create -> Import a repository -> pick the repo.
3. Settings:

   | Field                              | Value                                  |
   | ---------------------------------- | -------------------------------------- |
   | Project name                       | `medios-app`                           |
   | Production branch                  | `main`                                 |
   | Build command                      | `bun install --frozen-lockfile && bun run build:web` |
   | Deploy command                     | `bunx wrangler deploy`                  |
   | Non-production branch deploy cmd   | `bunx wrangler versions upload`         |
   | Path (root directory)              | `/`                                    |
   | API token                          | leave the default (Cloudflare creates one for builds) |
   | API token name                     | keep the suggested name                |

4. Build variables (variable name -> value):

   | Name                           | Value                                                                  |
   | ------------------------------ | ---------------------------------------------------------------------- |
   | `EXPO_PUBLIC_BACKEND_URL`      | `https://medios-api-6z9n.onrender.com` (no trailing `/`)               |
   | `EXPO_PUBLIC_GOOGLE_CLIENT_ID` | the web OAuth client ID used by the API                                |
   | `BUN_VERSION`                  | `1.4.4` (only if the default Bun fails the install)                    |

   `EXPO_PUBLIC_*` values are baked in at build time. Changing one needs a new deploy.

5. Leave "Protect with Cloudflare Access" off for the production URL. Users must reach the login page.
   Turning it on for preview URLs is optional; previews cannot sign in with Google anyway (see below).
6. Save and deploy. Note the URL, e.g. `https://medios-app.<your-subdomain>.workers.dev`.

## 2. Allow the site in Google sign-in

Google Cloud Console -> APIs & Services -> Credentials -> the Web OAuth client:

- Authorized JavaScript origins: add `https://medios-app.<your-subdomain>.workers.dev` (and your custom domain later).
  Keep `http://localhost:8081` for local work.
- No redirect URIs are needed (the app uses the Google ID-token button, not a redirect flow).
- Changes can take a few minutes to apply.

## 3. Allow the site in the API (CORS)

Render dashboard -> `medios-api` -> Environment:

- Set `CORS_ORIGINS` (with an S; `CORS_ORIGIN` is ignored) to the comma-separated origins, no trailing slashes:
  `https://medios-app.<your-subdomain>.workers.dev` (add `,http://localhost:8081` if you want local dev against prod).
- Save. Render redeploys the service.

## 4. Verify

1. Open the deployed URL. The login screen shows the Google button.
2. Sign in. The browser should call `POST /api/auth/google` on the Render URL and return 200.
3. Open a deep link (e.g. `/patients`), refresh the page, and confirm it loads.
4. Browser console shows no CORS errors.

## Troubleshooting

| Symptom                                              | Likely cause                                                                 |
| ---------------------------------------------------- | ---------------------------------------------------------------------------- |
| Build fails: `Missing EXPO_PUBLIC_BACKEND_URL`       | Variable not set for that environment (Production vs Preview)               |
| Google button missing, "not configured" toast        | `EXPO_PUBLIC_GOOGLE_CLIENT_ID` unset at build time                           |
| Google popup: `origin_mismatch`, or `invalid_client` / "no registered origin" | Site origin not saved under Authorized JavaScript origins on the same OAuth client the API uses (step 2); can take minutes to apply |
| Sign-in fails with a CORS error in the console       | Origin missing from `CORS_ORIGINS` on Render (step 3)                        |
| Sign-in returns 401 "Invalid Google sign-in"         | API `GOOGLE_CLIENT_ID` differs from the one in the app                       |
| First request after a while is very slow             | Render free tier sleeps when idle and takes ~30-60 s to wake                 |
| Preview deploys (`<hash>.medios-app.pages.dev`) can't sign in | Google does not allow wildcard origins; test sign-in on production or a fixed custom domain |

## CI

`.github/workflows/ci.yml` runs lint, typecheck, format check, tests and a build on every push and PR.
Cloudflare builds and deploys separately from the same push.
