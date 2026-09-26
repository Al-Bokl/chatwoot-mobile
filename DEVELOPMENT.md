# Local Development Guide (mobile)

This is the Chatwoot mobile app — **React Native 0.86 + Expo SDK 57** (not Flutter).
Package manager is **pnpm 10** (`packageManager` field in `package.json`).

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node | 20/22 LTS (26 works) | |
| pnpm | 10.11.0 | `corepack enable` or `npm i -g pnpm@10` |
| Java (JDK) | **21** | JDK 26 is NOT supported by Gradle 9.3 |
| Android SDK | Platform 36 + Build-tools 36.0.0 + Platform-tools | `ANDROID_HOME` must point at it |
| Android emulator (optional) | system-image `android-36;google_apis;x86_64` | KVM required on Linux |
| Xcode + CocoaPods | for iOS only | not available on Linux |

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
cp .env.example .env        # then fill in what you need (see below)
```

The app reads these at runtime/build time (see `.env.example`):

- `EXPO_PUBLIC_CHATWOOT_BASE_URL` — default server shown on the login screen
  (the user can still type any URL in the app). e.g. `https://stg-chat.albokl.com`
- `EXPO_PUBLIC_ANDROID_GOOGLE_SERVICES_FILE` — path to a `google-services.json`.

**Firebase / push (Android):** the `@react-native-firebase` config plugin requires a
`google-services.json` even for local debug builds. A placeholder file works (push
won't function, everything else does). `google-services.json` is gitignored —
never commit real Firebase credentials.

## Run

```bash
pnpm android              # build + install + launch on a connected device/emulator
pnpm start                # Metro dev server (dev client)
pnpm ios                  # macOS only
```

Emulator (Linux, headless):

```bash
avdmanager create avd -n test -k "system-images;android-36;google_apis;x86_64" -d pixel_5
$ANDROID_HOME/emulator/emulator -avd test -no-window -gpu swiftshader_indirect -no-audio
adb devices               # wait for `device` state, then: pnpm android
```

> **Fedora/SELinux note:** if the emulator segfaults during boot, SELinux is the
> likely cause. Verify with `sudo setenforce 0` (test only) — if the emulator then
> boots, add a proper SELinux policy module instead of leaving permissive.
> A physical device over USB (`pnpm android`) needs no emulator at all.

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
- `android/` and `ios/` are generated (`pnpm generate`). Delete and re-run prebuild
  when native config (`app.config.ts`) changes.
- `adb reverse tcp:8081 tcp:8081` may be needed for Metro on a physical device.
