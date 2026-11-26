# Ringpop

A one-finger arcade game: a glowing ball bounces inside a rotating ring with one or more breaches. Escape through a breach to pop the ring, collect the score, and carry on into the next one. Some rings have deadly red hazard arcs — touch one and the run ends.

Built mobile-first (Android via Capacitor), but fully playable in the browser on a PC.

---

## Gameplay

- **Play** on the menu starts the default **Gravity** mode.
- **Gravity mode:** the ball is pulled strongly downward, so its path curves into clear arcs. **Tap/click anywhere to slam the ball downward** — use it to drop through a breach or kick the ball off the rim to dodge a hazard. Rings carry **2–3 breaches and 1–2 hazards**.
- **Magnetism mode:** the ball is only gently pulled downward. **Tap/click ahead of the ball to pull it towards your finger**; hold to keep boosting and slide to keep steering. Rings carry a single breach.
- The ring you are inside is the **centre ring**. The **next two rings are visible outside it**, each rotating independently with its own breaches and hazard layout. When you pop the centre, the next ring slides inward and becomes the new centre.
- The ring is always rotating. A **breach** is the only safe way out — reach one and the ring pops.
- When the ball passes through a breach it **keeps its exact position, velocity and trail**. Only the ring disappears; there is no teleport or speed reset.
- Some rings carry **hazard arcs** (red + yellow teeth). Touching one is instant death. Their upper edge is also lethal if the ball lands on it.
- Your score is the number of rings popped in a run. The **highest score** is saved locally, overall and per mode.
- Beating a record mid-run shows a small gold **NEW RECORD** toast (gameplay continues). Beating it at the end of a run adds a gold results card and confetti.

### Game modes

The big **PLAY** button starts **Gravity**. The subtler **GAMEMODES** row under it opens the full list:

| Mode | Personality |
| --- | --- |
| **Gravity** (default) | Strong downward pull. Tap to slam. 2–3 breaches and 1–2 hazards per ring. |
| **Magnetism** | Gentle gravity. Tap ahead to pull the ball towards your finger. One breach per ring. |

### Controls

| Action | Gravity | Magnetism |
| --- | --- | --- |
| Tap / click | Slam the ball downward | Pull the ball towards the pointer |
| Hold | Repeated downward slams | Keep pulling towards the pointer |
| Drag | — | Keep steering towards the pointer |
| Start (from menu) | Tap **PLAY** / `Space` | Tap **GAMEMODES → Magnetism** |
| Pause | Pause button / `Esc` | Pause button / `Esc` |
| Play again (results) | **PLAY AGAIN** / `Enter` | **PLAY AGAIN** / `Enter` |

Audio unlocks on the first interaction (browser autoplay rules). The speaker button on the menu mutes sound; the setting is remembered.

---

## Tech stack

- **Vite 8** + **TypeScript 7**
- **Canvas 2D** rendering, plain DOM for UI
- **Capacitor 8** for the Android shell (`@capacitor/app`, `haptics`, `status-bar`)
- **WebAudio** synthesised sound effects — no audio assets to download
- `localStorage` for records, mute state and last mode

No game engine dependency; the physics, particles and effects are hand-rolled in `src/game/Game.ts`.

---

## Getting started (web / PC)

```bash
npm install
npm run dev        # http://localhost:5173
```

Production build:

```bash
npm run build      # type-check + bundle into dist/
npm run preview    # serve the production build
```

Type-check only:

```bash
npx tsc --noEmit
```

---

## Android build

The native project lives in `android/`. Web assets are copied there with Capacitor.

```bash
npm run build
npx cap sync android
```

Then either open it in Android Studio:

```bash
npx cap open android
```

…or build from the command line (requires the Android SDK + a JDK, typically bundled with Android Studio):

```bash
cd android
./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

Install on a connected device with ADB:

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

### Environment requirements

- **JDK 21** (Android Studio's bundled JBR works)
- **Android SDK** with a recent platform + build-tools
- `ANDROID_HOME` / `ANDROID_SDK_ROOT` pointing at the SDK
- Gradle is provided by the wrapper (`./gradlew`), so no separate Gradle install is needed

> On this machine the native project has been generated, but the Android SDK/Gradle toolchain is not installed, so the APK still needs to be built on a machine with Android Studio (or after installing the SDK and accepting licences).

### Release signing (short version)

1. Generate a keystore:
   ```bash
   keytool -genkey -v -keystore ringpop-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias ringpop
   ```
2. In `android/`, create `keystore.properties` with the store/key passwords and alias.
3. Add a `signingConfigs.release` block referencing it in `android/app/build.gradle` and use it for the `release` build type.
4. Build:
   ```bash
   cd android && ./gradlew bundleRelease
   # AAB: android/app/build/outputs/bundle/release/app-release.aab
   ```
5. Upload the `.aab` to Google Play Console.

App ID: `com.ringpop.game`. Rename it in `capacitor.config.ts` **before** your first store upload if you want a different package name.

### Launcher icon & splash

Icons and splash screens were generated from the game's ring mark:

- Adaptive icon foreground: `android/app/src/main/res/mipmap-*/ic_launcher_foreground.png`
- Legacy / round icons: `mipmap-*/ic_launcher*.png`
- Splash: `android/app/src/main/res/drawable-*/splash.png`
- Adaptive background colour: `values/ic_launcher_background.xml` (`#05060F`)

The web favicon is `public/favicon.svg`.

---

## iOS port (later)

The web app is already mobile-viewport-safe and uses safe-area insets, so the iOS port is mostly packaging:

1. On **macOS** with **Xcode** installed: `npm install @capacitor/ios`
2. `npx cap add ios`
3. `npm run build && npx cap sync ios`
4. `npx cap open ios` — set the signing team and bundle identifier in Xcode, then run on a simulator/device.
5. Provide iOS app icons/splash (Xcode asset catalogue) — the Android assets are a good visual reference.
6. Haptics already use `@capacitor/haptics` and degrade gracefully on web, so no code changes are required.

---

## Project structure

```
game/
├── index.html                 # DOM: menu, HUD, results, pause, modes sheet
├── capacitor.config.ts        # app ID, web dir, status bar
├── src/
│   ├── main.ts                # UI wiring, flow, input, native integration
│   ├── styles.css             # all UI styling, responsive + animations
│   └── game/
│       ├── Game.ts            # engine: physics, rings, hazards, particles
│       ├── modes.ts           # per-mode tuning values
│       ├── audio.ts           # WebAudio synth sound effects
│       ├── haptics.ts         # native haptics + web vibration fallback
│       ├── storage.ts         # records, mute, last mode (localStorage)
│       └── math.ts            # angle/arc/random helpers
├── public/favicon.svg
└── android/                   # generated Capacitor Android project
```

---

## How the loop works (implementation notes)

- The ball moves in continuous space and collides with a circle of radius `ring.radius - ball.r`.
- **Preview rings** live in slots 1 and 2 outside the active ring. They are visual only, rotate independently, show their breaches and hazards faintly, and keep their rotation when promoted.
- On a pop, slot 1 is promoted to the centre while its radius eases from the outer size down to the centre size; slot 2 shifts inward and a fresh ring fades in outside.
- Each ring stores a sorted `gaps` array of local angles. Breaches are spread around the ring (2–3 in Gravity, 1 in Magnetism) and the world position of each moves every frame with the ring's rotation.
- **Reaching any breach pops the ring immediately** (with angular padding for the ball radius). This avoids the ball rattling on a gap lip and makes scoring feel responsive.
- **A pop never moves the ball.** It keeps its current position, velocity and trail, so momentum carries straight into the next ring.
- Gravity is mode-specific: `1.15 × baseSpeed` per second in Gravity, `0.16 × baseSpeed` in Magnetism (and a softened value in the menu). The speed floor keeps the ball moving, the speed cap keeps it controllable, and a tiny `1.006×` nudge on each bounce stops rallies from fizzling out.
- Gravity mode taps add a fixed downward impulse (`slam`), never a directional boost. Magnetism keeps the original toward-pointer boost with a hold repeat.
- A minimum inward impulse after every wall bounce prevents the ball from orbiting the rim forever.
- Hazards are arcs placed so they never overlap any breach. They arm shortly after a ring appears, then kill on contact (including a small ball-radius pad).
- Rendering avoids `shadowBlur` and per-frame gradients: glows are layered translucent strokes, the ball uses a cached offscreen sprite, and preview rings use a reduced detail pass. The DOM avoids `backdrop-filter` over the live canvas. This keeps the game at 60 fps even under software rendering.
- Records are stored per overall and per mode: `ringpop.best.v1`. Mute: `ringpop.muted.v1`. Last mode: `ringpop.lastmode.v1`.
- In development builds only, `window.__ringpop` exposes the `Game` instance for debugging/automated tests.

---

## Credits

Design and code generated for this project. Font: [Outfit](https://fonts.google.com/specimen/Outfit) via `@fontsource-variable/outfit` (SIL Open Font License).
# Ringpop
# Ringpop
