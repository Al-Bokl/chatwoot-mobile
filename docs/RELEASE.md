# Release Runbook (mobile)

Covers the audited gaps for shipping an **Albokl Chat** release build: versioning,
Sentry, signing, EAS vs local builds, env selection, UnifiedPush prerequisites,
deployment order, and the post-build verification battery. Day-to-day development
is documented in [`DEVELOPMENT.md`](../DEVELOPMENT.md).

## 0. Checklist (TL;DR)

```text
[ ] 1. Bump version + versionCode + buildNumber in app.config.ts
[ ] 2. Export SENTRY_AUTH_TOKEN in the build shell
[ ] 3. signing/keystore.properties + keystore present; backup verified
[ ] 4. EAS env secrets current (cloud)  /  .env values current (local)
[ ] 5. EXPO_PUBLIC_UNIFIEDPUSH_ENABLED=true in the release env
[ ] 6. Backend deployed BEFORE the mobile release (UnifiedPush endpoint + VAPID)
[ ] 7. pnpm lint / tsc --noEmit / test clean; pnpm generate (prebuild --clean)
[ ] 8. Verification battery (section 8) passes on the final artifact
```

## 1. Version bump — `app.config.ts` is the single source

```ts
version: '4.9.6',          // marketing version (also package.json "version" — keep in sync)
android: { versionCode: 2 },   // integer, monotonic — bump EVERY release, never reuse
ios: { buildNumber: '2' },     // string, monotonic — bump EVERY release
```

- `expo prebuild` (`pnpm generate`) propagates these into the generated natives:
  `versionCode` → `android/app/build.gradle`, `buildNumber` → `CFBundleVersion`
  and `version` → `CFBundleShortVersionString` in `ios/*/Info.plist`.
- **EAS builds auto-increment separately** (`eas.json`:
  `appVersionSource: "remote"`, production profile `autoIncrement: true`) —
  with a remote version source, EVERY `eas build` (cloud and `--local`) reads
  and increments the counter on EAS servers and IGNORES the `versionCode` /
  `buildNumber` baked by prebuild. Those baked values only govern the raw
  `./gradlew assembleRelease` path. Keep the two counters from diverging:
  run `eas build:version:sync` (or bump the EAS remote version) so a
  gradlew-built APK and an EAS-built AAB of the same release agree. Never
  lower either value; Android refuses an update with a lower `versionCode`.
- `android/` and `ios/` are generated and can be stale relative to
  `app.config.ts` — always run `pnpm generate` as part of the release, then
  sanity-check the generated `versionCode`/`versionName`.

## 2. Sentry — auth token at build time, DSN baked into the bundle

Two distinct mechanisms; both must be right or crashes arrive invisible.

1. **Native symbol upload — `SENTRY_AUTH_TOKEN` in the shell.**
   `android/sentry.properties` (generated; org `bokl-a985490d6`, project
   `albokl-chat`) carries no token — its last line is a comment saying the token
   comes from the `SENTRY_AUTH_TOKEN` environment variable. Export it before any
   release build:

   ```bash
   export SENTRY_AUTH_TOKEN=...   # from the password manager — NEVER committed
   ```

   Without it the Sentry Gradle plugin **fails the build** at
   `createBundleReleaseJsAndAssets_SentryUpload` ("Auth token is required for
   this request") — the failure is loud by design so releases can't ship
   unsymbolicated by accident. On a machine that legitimately has no token,
   set `SENTRY_DISABLE_AUTO_UPLOAD=true` in the same shell to skip the upload
   explicitly (accepting unsymbolicated crashes for that build). The value
   must be exactly `true` — the gradle script compares
   `System.getenv('SENTRY_DISABLE_AUTO_UPLOAD') != 'true'`, so `=1` does not
   disable anything. With the token exported, verify the build log shows the
   mapping-upload step actually running.
   Note: `ios/sentry.properties` currently holds a literal token on disk (inside
   the gitignored `ios/`). Treat that file as a secret; never copy it into a
   tracked file.

2. **JS crash reporting — `EXPO_PUBLIC_SENTRY_DSN` baked at bundle time.**
   `App.tsx` calls `Sentry.init({ dsn: process.env.EXPO_PUBLIC_SENTRY_DSN })`
   only when `!__DEV__`, and all `EXPO_PUBLIC_*` variables are **inlined into
   the JS bundle at build time** — whatever the build shell sees is what ships.
   Local release builds source the env via `dotenv -c` (loads `.env.local`, then
   `.env`), so the DSN must be set in `.env` (personal, gitignored).

## 3. Release signing — required, fails loudly, back it up

`signing/` (repo root, gitignored) must contain:

| File | Purpose |
|---|---|
| `signing/keystore.properties` | `storeFile`, `storePassword`, `keyAlias`, `keyPassword` |
| `signing/albokl-release.keystore` | the release keystore itself |

- The `with-android-signing.js` config plugin injects a check into
  `android/app/build.gradle`: release-producing tasks (any `assemble*Release`
  / `bundle*Release`, including via umbrella `build`/`assemble` invocations —
  the guard is attached to the tasks themselves, not the invocation string)
  throw a **`GradleException`** when `signing/keystore.properties` is missing.
  This loud failure is intentional — never "fix" it by letting a release build
  fall back to the debug keystore. Debug builds assemble without it.
- **EAS cloud interaction:** EAS cloud builders do not have the gitignored
  `signing/` directory, so the injected guard will fail a cloud release build
  unless EAS-managed credentials are configured to satisfy it (or the
  properties file is provided via EAS secrets). Decide this deliberately per
  release channel: local APK distribution = this keystore + this guard; EAS
  cloud = EAS credentials, and the guard's failure message will name the
  missing file if the two approaches are ever mixed.
- The existence check deliberately lives in the generated Gradle (not the
  plugin), so prebuild output is identical on machines with and without
  credentials (see section 8, reproducibility).
- **Backup:** `signing/` is gitignored on purpose, and losing the keystore
  permanently breaks upgrade-in-place — existing installs can never update to a
  build signed with a different key. Store an encrypted backup off this machine
  (password manager / encrypted archive) and verify the restore once.

## 4. EAS cloud builds vs local builds

**Env files are NOT uploaded to EAS.** A cloud build
(`pnpm build:android` → `eas build -p android --profile production`) only sees
variables registered on EAS (Expo dashboard → Project → Settings → Environment
Variables, or `eas env:create`). If they are missing the build still succeeds
and **silently ships without crash reporting and without push**. Keep the
production environment current with at least:

```text
EXPO_PUBLIC_SENTRY_DSN            (crash reporting)
EXPO_PUBLIC_UNIFIEDPUSH_ENABLED=true
EXPO_PUBLIC_ALBOKL_BASE_URL       (login-screen backend default)
EXPO_PUBLIC_MINIMUM_SERVER_VERSION
EXPO_PUBLIC_PROJECT_ID            (read by app.config.ts extra.eas)
EXPO_PUBLIC_APP_SLUG              (has a fallback; set for cleanliness)
EXPO_PUBLIC_JUNE_SDK_KEY          (analytics — omit to ship without it)
```

Local release builds use the repo scripts instead — `dotenv -c` loads `.env`
(and `.env.local` overrides) into the build shell:

```bash
pnpm build:android:local             # dotenv -c -- eas build -p android --profile production --local
pnpm submit:android                  # dotenv -c -- eas submit -p android --profile production
pnpm build-and-submit:android:local  # both in one go (picks up ./*.aab)
```

Output artifacts (`*.aab`) are gitignored.

## 5. Environment modes

| File | Backend | Selected by | UnifiedPush | Sentry DSN |
|---|---|---|---|---|
| `.env.development` | `http://localhost:3001` | `start:dev`, `android:dev`, `ios:dev` (`dotenv -e`) | `true` | unset (crash reporting off) |
| `.env.prd` | `https://chat.albokl.com` | `start:prd`, `android:prd`, `ios:prd` (`dotenv -e`) | `true` | set |
| `.env.production` | — | **Expo CLI itself in production mode** (`@expo/env` loads `.env.production` on top of `.env`) — i.e. inside `eas build` and `expo export`/`--no-dev` | `true` (only line in the file) | — |
| `.env` | personal | plain `pnpm start`, and `dotenv -c` local builds | set as needed | set as needed |

- `EXPO_PUBLIC_UNIFIEDPUSH_ENABLED=true` must be present in **every** build that
  must receive push (see section 6). Unsetting it is the complete rollback.
- Only `.env.example` is tracked; the `.env*` gitignore rule covers the rest.
  On a fresh clone, recreate `.env.development` / `.env.prd` /
  **`.env.production`** from `.env.example` (URLs and the
  `EXPO_PUBLIC_UNIFIEDPUSH_ENABLED=true` line — no secrets; without it local
  release builds silently ship without push) and `.env` for personal values.

## 6. Push (UnifiedPush) prerequisites

- **Backend first.** The backend must have the UnifiedPush commits deployed
  **before** devices register: registration fetches the VAPID public key from
  `notification_subscriptions`; against an old backend the app logs
  `No VAPID public key from backend; skipping push registration` and push is
  silently off (registration is non-fatal by design).
- **Devices need a distributor app** (e.g. **ntfy**) installed. The connector's
  embedded FCM distributor is deliberately excluded (`!d.isInternal` in
  `unifiedPushProvider.ts`) — this project carries no Firebase config by design;
  never add `google-services.json` to "fix" UnifiedPush. With no distributor
  installed the app says so explicitly
  (`[push] No UnifiedPush distributor app (e.g. ntfy) installed`) plus a Sentry
  breadcrumb, and skips registration.
- The `EXPO_PUBLIC_UNIFIEDPUSH_ENABLED=true` gate lives in `pushBootstrap.ts`;
  with any other value the null provider stays active and push never registers.

## 7. Deployment order — backend first

```text
1. Backend (../web): UnifiedPush endpoint + any API changes the release needs
2. Verify:  curl -s https://chat.albokl.com/api | jq .version
3. Mobile release build → verify (section 8) → distribute
```

New app on an old backend loses push (no VAPID key); old app on a new backend is
unaffected. The in-app server version check (`GET {installationUrl}api` →
`checkServerSupport`) is **advisory only** — it compares against
`EXPO_PUBLIC_MINIMUM_SERVER_VERSION` and shows an Alert; it never blocks
anything.

## 8. Verification battery — run on the final artifact

Production EAS/local builds emit an `.aab`; `aapt2`/`apksigner` inspect APKs, so
build an APK once with the same env for inspection:

```bash
set -a; source .env.prd; set +a          # bake the release env (PRD values)
export SENTRY_AUTH_TOKEN=...             # password manager, never committed
pnpm generate                            # expo prebuild --clean
cd android && ./gradlew assembleRelease  # → app/build/outputs/apk/release/app-release.apk
```

(`eas.json`'s production profile is the shipping artifact; alternatively inspect
the `.aab` with `bundletool dump manifest --bundle=app-release.aab`.)

```bash
AAPT2=$ANDROID_HOME/build-tools/36.0.0/aapt2
APK=android/app/build/outputs/apk/release/app-release.apk

# 1. versionCode / versionName — must equal the values bumped in section 1
$AAPT2 dump badging $APK | head -1

# 2. allowBackup=false (C2) and cleartext traffic NOT enabled — expect one hit,
#    value false; the usesCleartextTraffic grep must print nothing
$AAPT2 dump xmltree --file AndroidManifest.xml $APK | grep allowBackup
$AAPT2 dump xmltree --file AndroidManifest.xml $APK | grep usesCleartextTraffic

# 3. intent filters — https filter with autoVerify=true and TWO sibling
#    <data> elements (OR'd): pathPrefix=/app/accounts/ and
#    pathPattern=/*/conversations/*; plus the chatwootapp:// scheme filter
$AAPT2 dump xmltree --file AndroidManifest.xml $APK | grep -A6 autoVerify

# 4. signing cert — must be the albokl release cert (keyAlias from
#    signing/keystore.properties), NOT "Android Debug"
$ANDROID_HOME/build-tools/36.0.0/apksigner verify --print-certs $APK

# 5. dev backend must not leak into the release bundle (Hermes binary: use
#    strings) — must print nothing
unzip -p $APK assets/index.android.bundle | strings | grep -F "localhost:3001"
```

**Prebuild reproducibility:** `pnpm generate` (`expo prebuild --clean`) must
produce identical `android/`/`ios/` on machines with and without
`signing/` credentials — the credential check lives in the generated Gradle, not
the plugin. `--clean` wipes `android/` and `ios/`; never hand-edit them, change
`app.config.ts` (or a `with-*.js` plugin) and regenerate.

## Known gaps at the time of this runbook

- ~~C2 regression (allowBackup)~~ — **resolved and verified**: `allowBackup:
  false` lives in the top-level `android` block of `app.config.ts`, and the
  generated manifest + a built release APK were verified with
  `android:allowBackup="false"` (aapt2).
- The checked-in `android/` can still go stale vs `app.config.ts` between
  edits. Always run the prebuild step above and verify the GENERATED output
  (versionCode, `<data>` elements in the https filter, `allowBackup`) —
  never verify against a tree you did not just regenerate.
