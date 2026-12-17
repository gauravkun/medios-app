# Deploying the web app (Cloudflare Pages)

The app exports to static files (`bun run build:web` -> `dist/`), so any static host works.
Cloudflare Pages is used here: free tier, unlimited bandwidth, commercial use allowed.
API: `medios-api` on Render.

## 1. Cloudflare Pages project

1. Push this repo to GitHub.
2. Cloudflare dashboard -> Workers & Pages -> Create -> Pages -> Connect to Git -> pick the repo.
3. Build settings:

   | Setting                | Value                |
   | ---------------------- | -------------------- |
   | Framework preset       | None                 |
   | Build command          | `bun run build:web`  |
   | Build output directory | `dist`               |
   | Root directory         | (leave empty)        |
   | Production branch      | `main`               |

4. Environment variables (Production, and Preview if you use it):

   | Name                           | Value                                                    |
   | ------------------------------ | -------------------------------------------------------- |
   | `EXPO_PUBLIC_BACKEND_URL`      | `https://medios-api-6z9n.onrender.com` (no trailing `/`) |
   | `EXPO_PUBLIC_GOOGLE_CLIENT_ID` | the web OAuth client ID used by the API                  |
   | `BUN_VERSION`                  | `1.4.4` (matches `packageManager`; only if the default build image's Bun fails the install) |

   `EXPO_PUBLIC_*` values are baked in at build time. Changing one needs a new deploy.

5. Save and deploy. Note the URL, e.g. `https://medios-app.pages.dev`.

Deep links such as `/patient/123` work with no extra config: Pages serves `index.html` for unknown paths
when there is no `404.html`, and the export is a single-page app.

## 2. Allow the site in Google sign-in

Google Cloud Console -> APIs & Services -> Credentials -> the Web OAuth client:

- Authorized JavaScript origins: add `https://medios-app.pages.dev` (and your custom domain later).
  Keep `http://localhost:8081` for local work.
- No redirect URIs are needed (the app uses the Google ID-token button, not a redirect flow).
- Changes can take a few minutes to apply.

## 3. Allow the site in the API (CORS)

Render dashboard -> `medios-api` -> Environment:

- Set `CORS_ORIGINS` to the comma-separated origins, no trailing slashes:
  `https://medios-app.pages.dev` (add `,http://localhost:8081` if you want local dev against prod).
- Save. Render redeploys the service.

## 4. Verify

1. Open the Pages URL. The login screen shows the Google button.
2. Sign in. The browser should call `POST /api/auth/google` on the Render URL and return 200.
3. Open a deep link (e.g. `/patients`), refresh the page, and confirm it loads.
4. Browser console shows no CORS errors.

## Troubleshooting

| Symptom                                              | Likely cause                                                                 |
| ---------------------------------------------------- | ---------------------------------------------------------------------------- |
| Build fails: `Missing EXPO_PUBLIC_BACKEND_URL`       | Variable not set for that environment (Production vs Preview)               |
| Google button missing, "not configured" toast        | `EXPO_PUBLIC_GOOGLE_CLIENT_ID` unset at build time                           |
| Google popup: `origin_mismatch` / button blank       | Site origin not in Authorized JavaScript origins (step 2)                    |
| Sign-in fails with a CORS error in the console       | Origin missing from `CORS_ORIGINS` on Render (step 3)                        |
| Sign-in returns 401 "Invalid Google sign-in"         | API `GOOGLE_CLIENT_ID` differs from the one in the app                       |
| First request after a while is very slow             | Render free tier sleeps when idle and takes ~30-60 s to wake                 |
| Preview deploys (`<hash>.medios-app.pages.dev`) can't sign in | Google does not allow wildcard origins; test sign-in on production or a fixed custom domain |

## CI

`.github/workflows/ci.yml` runs lint, typecheck, format check, tests and a build on every push and PR.
Cloudflare builds and deploys separately from the same push.
