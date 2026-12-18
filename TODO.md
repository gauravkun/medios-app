# TODO: medios-app (frontend)

Pending work for the web app, ordered by priority. Pick the first unchecked item in the highest section.
Tick the box and note the commit when done.

## Context

- **What:** Expo (React Native + expo-router) app, web target live at https://medios-app.rajshivi1427.workers.dev.
  iOS/Android are not shipped yet.
- **API:** separate repo `medios-api` (FastAPI + MongoDB) on Render: https://medios-api-6z9n.onrender.com.
  Frontend only talks to it through `EXPO_PUBLIC_BACKEND_URL` + `/api`. Login is `POST /api/auth/google` with a Google ID token.
- **Setup:** see `README.md`. Env goes in `.env.local` (git-ignored); values are validated in `src/config/env.ts`.
- **Deploy:** see `docs/DEPLOY.md`. `EXPO_PUBLIC_*` values are baked in at build time.
- **Layout:** `src/app` (routes), `src/features/*`, `src/components`, `src/lib`, `src/theme`, `src/config`. Import with `@/` (= `src/`).

## Working rules

- Package manager is **bun** only. Do not add yarn/npm lockfiles.
- Before every commit run `bun run check` (lint, typecheck, Prettier check, tests). It must pass. Also run `bun run build:web` for anything touching routes, env or config.
- **Never add `Co-Authored-By` or any attribution trailer to commit messages.** Keep commits small and plain.
- Do not push; the owner pushes. Do not commit `.env*` files (git-ignored on purpose, including `.env.example`).
- Clinical screens: behaviour must not change in refactors. AI output is a draft needing review; never show unknown/not-assessed items as negatives.
- TypeScript 6 does not auto-load `@types/*`; add new type packages to `types` in `tsconfig.json`.

## P0: verify what was just refactored

- [ ] **Manual click-through on the live site (and `bun run web`)** of every screen touched in the lint/restructure work:
      Home stat cards, Profile rows, Admin stats, Encounter, History (index, checklist, summary, pulse-bp), ECG, pinned complaints,
      toasts, duration input. Confirm sign-in, sign-out, session restore on refresh, and that nothing remounts or loses typed input.
      Record any regressions as new items here.
- [ ] **Push to GitHub and confirm the CI workflow (`.github/workflows/ci.yml`) is green.** It has never run remotely.
      Note: remote `origin` is `https://github.com/medios-org/app.git` and still has the old combined history.
- [ ] **Confirm auto-deploy:** check that a push to `main` triggers a Cloudflare build, with `EXPO_PUBLIC_BACKEND_URL` and
      `EXPO_PUBLIC_GOOGLE_CLIENT_ID` set for Production (and Preview if used).

## P1: security and production hardening

- [ ] **Session token storage on web.** Token is in `localStorage` (`src/features/auth/AuthProvider.tsx`, `src/lib/storage`), readable by any injected script.
      Preferred: HttpOnly, Secure, SameSite cookie, which needs an API change in `medios-api` (set cookie on `/auth/google`, read it in `get_current_user`,
      CSRF consideration, CORS `allow_credentials`). At minimum: ship a strict CSP (next item) and keep the token out of URLs
      (`fileUrl`/`pdfUrl` in `src/lib/api.ts` currently put it in a `?token=` query string; consider the API's signed-URL scheme instead).
- [x] **Security headers** (`public/_headers`; confirm Google sign-in on the live site after deploy, the API origin is hardcoded there). Add `public/_headers` (Cloudflare) with a Content-Security-Policy (allow `accounts.google.com/gsi/`, the API origin,
      `'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `frame-ancestors 'none'` (Google's button
      iframe is framed by Google, not by us, so this is safe). Verify Google sign-in still works after.
- [ ] **Error monitoring** (e.g. Sentry for Expo/web) with source maps; scrub PHI from events. There is an `error-boundary` component to hook into.

## P2: code health

- [ ] **Split `src/components/ui/index.tsx`** (464 lines, 13 components, one shared `makeStyles`) into one file per component with a barrel `index.ts`.
      No visual change.
- [ ] **Break up large screens** into their feature folders: `src/app/encounter/[id].tsx` (~890 lines), `src/app/ecg/[id].tsx` (~525),
      `src/app/history/[id]/checklist.tsx` (~300). Routes stay thin and compose feature components/hooks.
- [ ] **Remove the 5 `eslint-disable` comments** on `react-hooks/set-state-in-effect` (`complaints/pinned`, `ecg/[id]`, `history/[id]/checklist`,
      `history/[id]/pulse-bp`, `history/[id]/summary`, `components/DurationInput`) and the `react-hooks/purity` one in `encounter/[id]`.
      They copy server data into editable drafts; replace with keyed forms, derived state or react-query-driven drafts.
      Highest regression risk; do after the click-through baseline and add tests first.
- [ ] **More tests** (jest-expo is set up; see `src/lib/__tests__/api.test.ts`): auth sign-in/out/restore, `env.ts`, theme, pulse-BP helpers,
      the hoisted components (`StatCard`, `Row`, `Stat`, `List`, `Calc`). Consider `@testing-library/react-native`.
- [ ] **Replace `any`** in props and API responses with types (see `: any` in hoisted components and `src/lib/api.ts`). Share types with the API contract.
- [ ] **Dependency updates:** Expo `57.0.19` to latest `57.0.x`, plus ~14 outdated packages. Run `bunx expo install --check`, then `bun run check` and `bun run build:web`.

## P3: web polish

- [ ] Page title, meta description, favicon, theme colour and a PWA manifest (`app.json` `web` block / `public/`). Check `app.json` `name`/`slug`.
- [ ] Mobile-browser pass (the UI is mobile-first): safe areas, keyboard overlap on forms, tap targets.
- [ ] Accessibility pass: labels on inputs and icon buttons, contrast, focus order, keyboard use of the Google button area.
- [ ] Custom domain on Cloudflare instead of `workers.dev`. Then add it to Google "Authorized JavaScript origins" (same OAuth client the API uses)
      and to Render `CORS_ORIGINS`. Preview URLs cannot sign in (Google has no wildcard origins).

## P4: mobile (later)

- [ ] Native Google sign-in for iOS/Android (the login screen currently shows "coming soon" on native): create iOS and Android OAuth clients and add their
      IDs to the API's `GOOGLE_CLIENT_ID` list. `src/features/auth/GoogleSignInButton.tsx` is the native stub.
- [ ] Final bundle IDs / package name (placeholder is `com.medios.app` in `app.json`), icons, splash, `eas.json`, Apple/Google developer accounts, EAS builds.
- [ ] Re-check native-only deps (`expo-camera`, `expo-image-picker`, `expo-secure-store`, `expo-print`) on devices.

## Known limits / notes

- Render free tier sleeps when idle; first API call after a pause takes ~30-60 s. Consider a paid instance or a keep-alive ping.
- `CORS_ORIGINS` on Render (note the S) must list every frontend origin exactly, with no trailing slash.
- `docs/` holds historical product/architecture reports from before the API split; some wording is out of date (marked "originally ...").
