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
- Do not push; the owner pushes. Do not commit `.env*` files with real values (git-ignored); `.env.example` is committed and holds placeholders only.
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

- [ ] **Encounter hub on the live site** (built 2026-12-23; the contract is `docs/specs/encounter-hub.md` in `medios-api`).
      Deploy the API first, then the app. Then check once with a real AI key and a real phone:
      - photo, PDF and ECG upload (the live security policy used to block every upload; uploads now send the picker's own file);
      - one prescription photo, one prescription PDF and one ECG read by the AI (ECG reading failed silently before this change);
      - full history and discharge summary drafts;
      - keyboard and safe areas on the prescription, neurology and checklist screens.
- [ ] **Review the general instructions** (owner): the hypertension, diabetes, fatty liver, chronic disease and home-measure
      texts are drafts in `app/data/instruction_bundles.py` of `medios-api`, and the app labels them so until they are approved.

## P1: security and production hardening

- [x] **Keep the token out of URLs** (2026-12-19, uncommitted): ECG images and PDFs use the API's short-lived signed links
      (`fileLink`/`pdfLink` in `src/lib/api.ts`) instead of `?token=`, which the API no longer accepts (its ADR-016).
      Confirm on the live site after deploy that ECG images load and "Export PDF" opens.
- [x] **Sign out on 401** (2026-12-19, uncommitted): any authenticated request that gets a 401 clears the session and AuthGate redirects to `/login`.
- [ ] **Session in an HttpOnly cookie instead of `localStorage`** (blocked on a custom domain). The token in `localStorage`
      (`src/features/auth/AuthProvider.tsx`) is readable by any script on the page, so one XSS exposes patient data.
      Blocker: app (`*.workers.dev`) and API (`*.onrender.com`) are different sites, so an API cookie is third-party and Safari
      (and increasingly Chrome) drops it. Plan:
      1. Put both under one domain, e.g. `app.<domain>` (Cloudflare) and `api.<domain>` (Render); see the custom-domain item in P3.
      2. API work first (its TODO, "Session in an HttpOnly cookie"): `/auth/google` sets `HttpOnly; Secure; SameSite=Lax` cookie,
         logout clears it, `get_current_user` accepts it, CORS `allow_credentials` with explicit origins, CSRF check on `Origin`.
      3. App: send `credentials: "include"` in `apiFetch` and `uploadForm`; on web stop storing the token (`persistToken`/`readToken`
         become no-ops) and restore the session by calling `/auth/me`; keep Bearer + SecureStore on native.
      4. Update `connect-src` in `public/_headers` to the new API origin, then test sign-in, refresh, sign-out and 401 on Safari and Chrome.
- [x] **Security headers** (`public/_headers`; confirm Google sign-in on the live site after deploy; the API origin is filled in at build time from `EXPO_PUBLIC_BACKEND_URL` by `scripts/set-csp-origin.ts`). Add `public/_headers` (Cloudflare) with a Content-Security-Policy (allow `accounts.google.com/gsi/`, the API origin,
      `'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `frame-ancestors 'none'` (Google's button
      iframe is framed by Google, not by us, so this is safe). Verify Google sign-in still works after.
- [ ] **Error monitoring** (e.g. Sentry for Expo/web) with source maps; scrub PHI from events. There is an `error-boundary` component to hook into.

## P2: code health

- [x] **Split `src/components/ui/index.tsx`** (2026-12-19, uncommitted): one file per component in `src/components/ui/`, barrel `index.ts`,
      styles moved verbatim. Confirm no visual change in the click-through.
- [ ] **Break up large screens** into their feature folders: `src/app/encounter/[id].tsx` (~890 lines), `src/app/ecg/[id].tsx` (~525),
      `src/app/history/[id]/checklist.tsx` (~300). Routes stay thin and compose feature components/hooks.
- [ ] **Remove the 5 `eslint-disable` comments** on `react-hooks/set-state-in-effect` (`complaints/pinned`, `ecg/[id]`, `history/[id]/checklist`,
      `history/[id]/pulse-bp`, `history/[id]/summary`, `components/DurationInput`) and the `react-hooks/purity` one in `encounter/[id]`.
      They copy server data into editable drafts; replace with keyed forms, derived state or react-query-driven drafts.
      Highest regression risk; do after the click-through baseline and add tests first.
- [ ] **More tests.** Done 2026-12-19: API client (timeout, 401, signed links, uploads, retry rule), auth restore/sign-in/sign-out/401
      (`src/features/auth/__tests__`, uses `@testing-library/react-native`), PDF export escaping. Still to do: `env.ts`, theme, the hoisted
      components (`StatCard`, `Row`, `Stat`, `List`, `Calc`), and the large clinical screens before they are split.
- [ ] **Replace `any`** in props and API responses with types. Done 2026-12-19: `src/lib` and `src/components/ui` are `any`-free (except the
      `apiFetch<T = any>` default), icon names are typed, and request bodies are checked against the API with `satisfies ApiBody<"...">`
      (types generated by `bun run api:types` from `../medios-api/tests/unit/snapshots/openapi.json` into `src/lib/api-types.gen.ts`;
      re-run after API contract changes). Still to do: response types (blocked until the API declares response models, see its TODO),
      then change the `apiFetch` default to `unknown` and type the screens.
- [ ] **Dependency updates:** Expo `57.0.19` to latest `57.0.x`, plus ~13 outdated packages. Run `bunx expo install --check`, then `bun run check` and `bun run build:web`.
      Also refresh the pins in `package.json` `resolutions`: `bun audit` (2026-12-19) reports 27 advisories (1 critical `shell-quote`, 11 high, mostly
      `undici`), largely from those old pins. `expo-doctor` fails 6 checks. CI runs both as report-only; when they pass, remove
      `continue-on-error` in `.github/workflows/ci.yml`. Dependabot (`.github/dependabot.yml`) opens weekly update PRs.

- [ ] **Older encounter form** (`src/app/encounter/[id].tsx`): closing the medicine sheet drops entries that were not added yet
      without asking.
- [ ] **New patient:** the sex starts as "Male" (`src/app/patient/new.tsx`), so a doctor who overlooks it stores a wrong value.
      Start with nothing chosen.
- [ ] **Offline reads:** a screen opened without a connection keeps its loading state until the connection is back.
- [ ] **Encounter hub, later:** screens for lab reports (the API is ready: read, save, list, retract); an app path for an admin
      to start or finalise an addendum; a revision check on general instructions edited on two devices at once; a "reviewed"
      mark that removes "Drafted with AI" from a PDF.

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
