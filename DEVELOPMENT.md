# Local Development Guide (mobile)

This is the **Albokl Chat** mobile app (a fork of the upstream Chatwoot mobile
app) — **React Native 0.86 + Expo SDK 57** (not Flutter).
Package manager is **pnpm 10** (`packageManager` field in `package.json`).

## Architecture — exactly two environments

```text
                    ┌── Local Dev Backend  (isolated, this machine)
Local Mobile ───────┤
   (Metro)          └── PRD Backend        (https://chat.albokl.com — REAL DATA)

STG no longer exists — it was decommissioned (VPS stack, DNS, CI workflow all
removed). Do not reintroduce it.
```

The app **always runs from local source via Metro/Fast Refresh** — nothing is
ever deployed by starting either mode. The only difference is which backend the
env file selects.

| Mode | Backend | Env file | Run command | VS Code |
|---|---|---|---|---|
| **Local Dev** | `http://localhost:3001` | `.env.development` | `pnpm android:dev` | Run & Debug → **Local Dev** |
| **PRD** | `https://chat.albokl.com` | `.env.prd` | `pnpm android:prd` | Run & Debug → **PRD** |

> **PRD warning:** the PRD mode talks to **real production data**. Anything you
> do in the app (messages, labels, settings) changes production. Be deliberate.

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node | 20/22 LTS (26 works) | |
| pnpm | 10.11.0 | `corepack enable` or `npm i -g pnpm@10` |
| Java (JDK) | **21** | JDK 26 is NOT supported by Gradle 9.3 |
| Android SDK | Platform 36 + Build-tools 36.0.0 + Platform-tools | `ANDROID_HOME` must point at it |
| Android emulator (optional) | system-image `android-36;google_apis;x86_64` | KVM required on Linux |
| Xcode + CocoaPods | for iOS only | not available on Linux |
| watchman | latest | required on this host — Metro's node watcher is flaky without it |

### Fedora / Linux one-time setup

```bash
# JDK 21 (Homebrew)
brew install openjdk@21
export JAVA_HOME=$(brew --prefix openjdk@21)

# Android SDK
mkdir -p ~/Android/Sdk/cmdline-tools
curl -o /tmp/cmdtools.zip https://dl.google.com/android/repository/commandlinetools-linux-13114758_latest.zip
unzip /tmp/cmdtools.zip -d ~/Android/Sdk/cmdline-tools
mv ~/Android/Sdk/cmdline-tools/cmdline-tools ~/Android/Sdk/cmdline-tools/latest
export ANDROID_HOME=$HOME/Android/Sdk
yes | $ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager --sdk_root=$ANDROID_HOME --licenses
$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager --sdk_root=$ANDROID_HOME \
  "platform-tools" "platforms;android-36" "build-tools;36.0.0" \
  "emulator" "system-images;android-36;google_apis;x86_64"
```

Add `ANDROID_HOME` / `JAVA_HOME` exports to your shell profile.

## Setup

```bash
pnpm install
cp .env.example .env        # personal overrides (gitignored — never commit)
```

- `EXPO_PUBLIC_ALBOKL_BASE_URL` — backend shown on the login screen; set per
  mode by `.env.development` / `.env.prd` (committed, URLs only).

## Local Dev backend (run the Rails server on this machine)

The local backend lives in the sibling `web` repo (Chatwoot Rails monorepo).
Port **3001** is used because 3000 is taken on this workstation.

```bash
cd ../web

# dev Postgres (pgvector, port 5433) + Redis (port 6380) — after a reboot:
docker start cwdev-pg cwdev-redis

# first time only:
bundle install --jobs 8 && pnpm install --frozen-lockfile
bin/rails db:chatwoot_prepare

# every day:
bin/rails s -p 3001
curl -f http://localhost:3001/health    # → 200
```

This backend is **fully isolated from PRD**: it uses the local `chatwoot_dev`
database and a local Redis (see `web/docs/local-development.md`). Create your
own dev account via the sign-up page at `http://localhost:3001`.

## Run the app against the Local Dev backend

1. Start the Rails backend (above) and leave it running.
2. Connect the physical device (USB debugging) — or start an emulator.
3. Physical device only: expose the local backend to the device:

   ```bash
   adb reverse tcp:3001 tcp:3001
   ```

   (VS Code: Terminal → Run Task → "Android: reverse backend port (:3001)").
4. `pnpm android:dev` (builds/installs the debug app, then starts Metro) — or,
   with the app already installed, just `pnpm start:dev`.

The login screen pre-fills `http://localhost:3001` and Metro prints
`[Albokl Chat] Mode: Local Dev — backend: http://localhost:3001`. Code edits apply
instantly via Fast Refresh (if they stop applying, check watchman is running).

**Android emulator:** instead of `adb reverse`, the device reaches the host
loopback through `10.0.2.2` — point the login field at
`http://10.0.2.2:3001` (or set `EXPO_PUBLIC_ALBOKL_BASE_URL=http://10.0.2.2:3001`
in a personal `.env`).

## Run the app against PRD

```bash
pnpm android:prd     # build+install+Metro with .env.prd
# or, app already installed:
pnpm start:prd
```

No `adb reverse` needed (the backend is public). Again: **real production data**.

## URL scheme handling

The backend scheme is preserved end-to-end: `http://…` produces `ws://…/cable`
and `https://…` produces `wss://…/cable` (see `buildInstallationUrls` in
`src/store/settings/settingsUtils.ts`). A plain-HTTP local backend therefore
works over plain WS — nothing forces `https`/`wss`.

## Git workflow

```text
SWE-Abdullah  →  beta  →  main
 development     release branches
```

`origin` = `https://github.com/Al-Bokl/chatwoot-mobile.git`,
`upstream` = `chatwoot/chatwoot-mobile-app` (kept for future merges).
There is no staging step — STG was decommissioned.

## Releasing

The full release runbook lives in [`docs/RELEASE.md`](docs/RELEASE.md):
version bumps, Sentry, signing, EAS vs local builds, env modes, UnifiedPush
prerequisites, deployment order (backend first), and the post-build
verification battery.

```bash
pnpm build:android:local   # local release .aab — dotenv -c sources .env; needs
                           # SENTRY_AUTH_TOKEN exported and signing/ present
pnpm submit:android        # upload the .aab (internal track)
```

Versioning is single-sourced in `app.config.ts` (`version`,
`android.versionCode`, `ios.buildNumber` — bump `versionCode`/`buildNumber` on
**every** release; prebuild propagates them into the generated natives).

## Legacy / plain commands

```bash
pnpm start                # Metro with whatever .env contains (personal file)
pnpm android              # expo run:android without a mode env
pnpm ios                  # macOS only
```

## Checks

```bash
pnpm lint                 # eslint (must be clean)
npx tsc --noEmit          # type check (must be clean)
pnpm test                 # jest
```

## Gotchas

- **pnpm 10 reads project settings from `pnpm-workspace.yaml`** (overrides,
  patchedDependencies) — the `pnpm` field in `package.json` is ignored. Keep both
  in sync when updating.
- If Gradle fails with a class-file version error, your `JAVA_HOME` is pointing at
  JDK 26 — switch it to JDK 21.
- `expo run:android -d` fails non-interactively; with a single connected device,
  omit the flag.
- The Android emulator segfaults at boot on this host (SELinux enforcing, no
  sudo) — use the physical device.
- `adb reverse tcp:8081 tcp:8081` may be needed for Metro on a physical device.
- `android/` and `ios/` are generated (`pnpm generate`). Delete and re-run prebuild
  when native config (`app.config.ts`) changes.
