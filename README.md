# MediOS app

Expo (React Native + expo-router) frontend. Web is the current target; iOS/Android later.
The API lives in the separate `medios-api` repo.

## Setup

```
bun install
```

Copy `.env.example` to `.env.local` (git-ignored) and fill in the values:

```
EXPO_PUBLIC_BACKEND_URL=https://<your-api-host>
EXPO_PUBLIC_GOOGLE_CLIENT_ID=<web-oauth-client-id>.apps.googleusercontent.com
```

The Google client ID must be the same one the API accepts (`GOOGLE_CLIENT_ID`), and the app's origin
(`http://localhost:8081`, your deployed domain) must be an authorized JavaScript origin on it.
See `docs/DEPLOY.md` to deploy. `EXPO_PUBLIC_*` values are baked in at build time and validated in `src/config/env.ts`.

## Scripts

| Command                | What it does                                     |
| ---------------------- | ------------------------------------------------ |
| `bun run web`          | Dev server at http://localhost:8081              |
| `bun run check`        | Lint, typecheck, format check and tests (as CI)  |
| `bun run format`       | Format with Prettier                             |
| `bun run build:web`    | Static web export to `dist/`                     |

## Structure

```
src/
  app/          expo-router routes (screens)
  features/     auth, history, knowledge, pulse-bp, ecg: feature-specific code
  components/   shared UI (ui/, Icon, toast, ...)
  lib/          api client, storage, query client, upload
  theme/        colour theme and design tokens
  config/       validated environment
  constants/    shared constants
docs/           product and architecture notes
```

Imports use the `@/` alias for `src/` (e.g. `@/lib/api`).
