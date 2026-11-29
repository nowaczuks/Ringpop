# Ringpop

A one-finger arcade game: a glowing ball bounces inside a rotating ring with one or more breaches. Escape through a breach to pop the ring, collect the score, and carry on into the next one. Some rings have deadly red hazard arcs — touch one and the run ends.

Built mobile-first (Android via Capacitor), but fully playable in the browser on a PC.

---

## Gameplay

- **Play** (or a tap anywhere on the menu) starts the default **Gravity** mode.
- **Gravity mode:** the ball is pulled strongly downward, so its path curves into clear arcs. **Tap/click anywhere to slam the ball downward** — use it to drop through a breach or kick the ball off the rim to dodge a hazard. Rings carry **1–4 breaches** (slow rings more, fast rings fewer) **and up to 2 hazards**.
- **Magnetism mode:** the ball is only gently pulled downward. **Tap/click ahead of the ball to pull it towards your finger**; hold to keep boosting and slide to keep steering. Rings carry a single breach and **2–3 hazards** (every ring after the first).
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
| **Gravity** (default) | Strong downward pull. Tap to slam. 1–4 breaches (fewer the faster the ring spins) and up to 2 hazards per ring. |
| **Magnetism** | Gentle gravity. Tap ahead to pull the ball towards your finger. One breach and 2–3 hazards per ring. |

### Controls

| Action | Gravity | Magnetism |
| --- | --- | --- |
| Tap / click | Slam the ball downward | Pull the ball towards the pointer |
| Hold | Repeated slams until the ball touches a wall; then tap again | Keep pulling towards the pointer |
| Drag | — | Keep steering towards the pointer |
| Start (from menu) | Tap anywhere / **PLAY** / `Space` | Tap **GAMEMODES → Magnetism** |
| Pause | Pause button / `Esc` | Pause button / `Esc` |
| Play again (results) | **PLAY AGAIN** / `Enter` | **PLAY AGAIN** / `Enter` |

Audio unlocks on the first interaction (browser autoplay rules). The speaker button on the menu mutes sound; the setting is remembered.

---

## Tech stack

- **Vite 8** + **TypeScript 7**
- **Canvas 2D** rendering, plain DOM for UI
- **Capacitor 8** for the Android shell (`@capacitor/app`, `haptics`, `status-bar`)
- **WebAudio** sound: recorded samples for ring breaks, bounces, the tap swoosh, death and new records (generated with [Mirelo](https://mirelo.ai)); UI clicks and the start whoosh are synthesised at runtime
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

## Dev tuning panel

A **DEV** pill in the bottom-left corner opens a panel for tuning the physics live while you play. It is compiled in only for dev builds; normal builds contain none of its code.

| Build | Dev panel |
| --- | --- |
| `npm run dev` | ✅ always |
| `npm run build:dev` / `npm run apk:dev` | ✅ |
| `npm run build` / `npm run apk` | ❌ compiled out |

The switch is the `__DEV_PANEL__` constant in `vite.config.ts` (on for the dev server and `--mode devtools` builds).

What the panel does:

- **Gravity / Magnetism tabs** pick which mode's values you edit (it opens on the mode you're playing).
- **Physics:** gravity, wall bounce (`restitution`), wall friction, friction cap, bounce chaos, speed floor, cruise speed, speed bleed (`overspeedDrag`), max speed. **Taps:** slam and first bounce (Gravity) or pull (Magnetism), tap cooldown. **Rings:** spin min/max, gap size, gaps on slow/fast rings, hazards min/max (new rings only).
- Each value has a slider plus −/+ buttons for fine steps; the hint shows the shipped default, and changed values turn the mode's accent colour.
- The live readout shows the ball's current speed and the effective gravity in px/s².
- **No death** makes hazards act as plain wall (for this session only).
- **Reset best scores** wipes the saved records on this device (overall and per mode). It takes two taps: the first arms the button for 4 s, the second resets.
- Tuning applies on the next frame and is **saved on the device** (`ringpop.dev.tuning.v1`) until you press **Reset**.
- **Copy values** exports the current mode's values in `modes.ts` format, marking what changed (`gravity: 1.6, // was 1.4`), ready to paste into `src/game/modes.ts` to make them the new defaults.

---

## Android build

The native project lives in `android/`. Web assets are copied there with Capacitor.

One-liners that build the web bundle, sync it and assemble the debug APK:

```bash
npm run apk        # normal APK (no dev panel)
npm run apk:dev    # testing APK with the dev tuning panel
```

Or step by step:

```bash
npm run build      # or: npm run build:dev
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

> On the dev machine the SDK lives in `~/Android/Sdk` (user-owned, so `sdkmanager` / `android sdk` can write to it without sudo). Gradle finds it through `android/local.properties` (`sdk.dir=…`, gitignored), which takes priority over a system-wide `ANDROID_HOME`. Installed packages: `platform-tools`, `platforms/android-36`, `build-tools/35.0.0`.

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
│   ├── env.d.ts               # __DEV_PANEL__ build flag type
│   ├── dev/
│   │   └── devPanel.ts        # dev tuning panel (dev builds only)
│   └── game/
│       ├── Game.ts            # engine: physics, rings, hazards, particles
│       ├── modes.ts           # per-mode tuning values
│       ├── audio.ts           # WebAudio: sample playback + synth effects
│       ├── haptics.ts         # native haptics + web vibration fallback
│       ├── storage.ts         # records, mute, last mode (localStorage)
│       └── math.ts            # angle/arc/random helpers
├── public/
│   ├── favicon.svg
│   └── sfx/                   # game-ready sounds (built by scripts/process-sfx.py)
├── sfx-src/                   # raw Mirelo takes the sounds are cut from (not shipped)
├── scripts/process-sfx.py     # trims, tone-matches and levels sfx-src/ into public/sfx/
└── android/                   # generated Capacitor Android project
```

---

## How the loop works (implementation notes)

- The ball moves in continuous space and collides with a circle of radius `ring.radius - ball.r`.
- **Preview rings** live in slots 1 and 2 outside the active ring. They are visual only, rotate independently, show their breaches and hazards faintly, and keep their rotation when promoted.
- On a pop, slot 1 is promoted to the centre while its radius eases from the outer size down to the centre size; slot 2 shifts inward and a fresh ring fades in outside.
- Each ring stores a sorted `gaps` array of local angles. Breaches are spread around the ring and the world position of each moves every frame with the ring's rotation.
- **Reaching any breach pops the ring immediately** (with angular padding for the ball radius). This avoids the ball rattling on a gap lip and makes scoring feel responsive.
- **A pop never moves the ball.** It keeps its current position, velocity and trail, so momentum carries straight into the next ring.
- Gravity is mode-specific: `1.4 × baseSpeed` per second in Gravity, `0.16 × baseSpeed` in Magnetism (and a softened value in the menu). Speed above `baseSpeed` slowly bleeds off and `maxSpeed` caps it.
- Walls are tuned per mode in `modes.ts`: `restitution` (share of into-wall speed kept on a bounce), `wallFriction` (along-wall speed lost per bounce, proportional to impact), `frictionCap` (most of the along-wall speed friction may remove in one hit), `bounceChaos` (random rebound tilt, degrees) and `speedFloor` (speed the ball is always topped back up to).
  - **Bounce chaos vs. straight lines:** if friction could remove *all* sideways speed, every steep hit would rebound exactly through the ring's centre, and the ball locked onto a straight up-and-down line. Capping friction at 50% and tilting each real rebound by up to `bounceChaos` degrees (≈0.7° on average) breaks that up. The tilt leans the same way for several bounces (`BOUNCE_LEAN_MEMORY` in `Game.ts`), so the nudges add up instead of cancelling. Measured with random tapping: the ball moves vertically ~11% of the time instead of ~90%, with no straight stretch longer than a few seconds.
  - **Gravity:** `restitution 0.78`, `wallFriction 0.12`, `frictionCap 0.5`, `bounceChaos 2`, `speedFloor 0`. The walls soak up energy, so an untouched ball calms down and comes to rest at the bottom of the ring within a few seconds. A resting ball drops through a breach when one rotates under it — or dies if a hazard gets there first. A slam from rest bounces it most of the way across the ring.
  - **Magnetism:** `restitution 1.006`, `wallFriction 0`, `speedFloor 310`. The ball never settles; a minimum inward impulse after every bounce stops it orbiting the rim forever.
  - **Menu demo:** always uses the lively Magnetism-style walls, whatever the mode. Its occasional speed boosts follow the ball's own direction; once a ring has held the ball for 4 s (`MENU_SEEK_AFTER`), wall bounces are aimed at a breach (leading the ring's rotation and gravity's drop). It only ever steers at a wall, never in mid-air.
- Gravity mode taps add a fixed downward impulse (`slam`), never a directional boost. Holding repeats slams only until the ball's first wall touch; that touch ends the hold, so each further slam needs a fresh tap (a held Space key's auto-repeat is ignored too). The first wall hit after a slam bounces with `firstBounce` (default 0.5) instead of `restitution`; later bounces are normal. Magnetism keeps the original toward-pointer boost with a hold repeat.
- Wall bounces only make a sound (no sparks or screen shake): a crystal note whose volume follows the impact. Impacts slower than 40 px/s are silent, so a resting ball is quiet.
- **Recorded sounds** (`public/sfx/`): every ring break plays one of seven neon-crystal glass-shatter takes at random (never the same one twice in a row); every wall bounce plays one of seven 1-second takes of a sharp glass hit over a quiet medium-pitch cymbal note (the hit is clearly audible, the note only adds depth; never the same take twice in a row, volume follows the impact); every Gravity slam press plays one airy 0.5 s swoosh that swells and fades by itself (picked in the Mirelo playground and used whole; a new slam fades the previous one out instead of stacking) and every Magnetism pull press a short one, both quiet (~21–24 dB under a ring break) and high-passed so they never cover anything; holding repeats the slam / pull but not the swoosh; death, the mid-run record chime and the results-screen record fanfare have one take each. They were generated with Mirelo's text-to-SFX, picked by measurement and listening analysis, and processed by `scripts/process-sfx.py`: leading silence cut, trimmed with fades, and each family of seven (ring breaks 0.6 s, bounces 1.0 s) EQ'd towards its shared tone (at most ±6 dB) and loudness-matched on the opening hit so it sounds like one family. Each family was picked from 12 takes of one prompt: the breaks are the most alike minus a take with a double impact; the bounces are the takes whose hit stands furthest above the ringing note. Re-run the script after changing a length or swapping a take in `sfx-src/`. Playback levels are `SAMPLE_GAIN` in `audio.ts`.
- Samples are fetched at boot and decoded when the AudioContext is created (first sound or first tap, ~50 ms). Until then, or if a file fails to load, the old synth version of that sound plays, so the game is never silent. UI clicks, the start whoosh and the plain game-over tone are still synthesised.
- Hazards are arcs placed so they never overlap any breach. A ring's hazards are live the moment it becomes the centre ring, so escaping a breach straight into the next ring's hazard is a death.
- Each ring rolls its own spin (`spinMin`–`spinMax`, random direction) and re-rolls if it would turn almost like the ring just inside it.
- **Breach count follows the spin** (`gapCountFor` in `Game.ts`): the slowest rings get `gapCountMax`, the fastest `gapCountMin`, and in between the count is rounded up or down at random, weighted by the speed. Gravity uses 1–4 (slowest band averages ~3.7 breaches, fastest ~1.3); Magnetism is fixed at 1.
- **Hazard count:** every armed ring gets `hazardMin`, then chance rolls (`hazardChance`, growing by `hazardStep` per ring) add more up to `hazardMax`. Gravity: 0–2. Magnetism: 2–3, with 3 becoming the norm on later rings (~46% at ring 1, ~90% by ring 15). Rings below `safeRings` (the one you start in) have none.
- Rendering avoids `shadowBlur` and per-frame gradients: glows are layered translucent strokes, the ball uses a cached offscreen sprite, and preview rings use a reduced detail pass. The DOM avoids `backdrop-filter` over the live canvas. This keeps the game at 60 fps even under software rendering.
- Records are stored per overall and per mode: `ringpop.best.v1`. Mute: `ringpop.muted.v1`. Last mode: `ringpop.lastmode.v1`.
- In development builds only, `window.__ringpop` exposes the `Game` instance for debugging/automated tests.

---

## Credits

Design and code generated for this project. Font: [Outfit](https://fonts.google.com/specimen/Outfit) via `@fontsource-variable/outfit` (SIL Open Font License).
# Ringpop
# Ringpop
