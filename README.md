# Horizon Drive 🏁
**Realistic highway driving simulator** — BMW M & Mercedes-AMG, cockpit view, real vehicle physics, and a long endless highway.
Built with **Three.js + Electron**, packaged as a Windows `.exe` that opens **full screen** automatically.

**محاكي قيادة واقعي على طريق سريع طويل** — عربيات BMW M و Mercedes-AMG، قيادة من جوه العربية، فيزياء حقيقية، وبيتفتح **فول سكرين** تلقائيًا كـ `.exe` على الكمبيوتر. (الشرح بالعربي تحت 👇)

| Main menu | Cockpit (default) | Chase camera |
|---|---|---|
| ![menu](docs/menu.png) | ![interior](docs/interior.png) | ![chase](docs/chase.png) |

## Features
- **Start menu, Garage, Settings, Pause menu** — English / العربية (RTL) switch inside Settings.
- **4 cars**: BMW M5 Competition, BMW M3 Competition, Mercedes-AMG E 63 S, Mercedes-AMG GT R — each with its own power, gearing, drivetrain (AWD / RWD), weight, grip balance and engine sound. 6 paint colours each.
- **Cockpit driving** with animated instrument cluster (speed + RPM dials), infotainment screen, steering wheel that turns, mirrors, pillars — plus a HUD gauge in the corner.
- **Camera on `C`**: Interior → Chase (external) → Cinematic (auto-cutting shots: bumper, side tracking, helicopter-style, roadside).
- **Realistic physics** (see below): load transfer, tyre slip, friction circle, turbo torque curve, 8/9/7-speed gearboxes, ABS, traction control, aero drag & downforce, road slopes, handbrake drifts, reverse.
- **Endless 3+3 lane highway** with median barriers, lamps, overpasses, Cairo/Alexandria sign gantries, trees, a city skyline, gentle curves and hills.
- **Traffic AI**: cars, SUVs, buses (green stripe like the reference!) and trucks, with car-following, lane changes, oncoming lanes and collisions.
- **Day / Sunset / Night**, headlights, brake & reverse lights.
- **Audio**: the engine is a **real BMW recording** (`assets/audio/`) whose pitch follows the RPM through the gears (loaded / coasting loops, crossfaded by RPM). Blow-off, tyre squeal, wind, road noise, horn, crashes and a chilled generative lo-fi radio (`M` toggles) are still procedural.
- **Graphics settings**: quality presets (Low → Ultra), resolution scale, FOV, shadows, view distance, FPS limit, camera shake, FPS counter, fullscreen.
- **Keyboard + gamepad** support. Settings are saved automatically.

## Run it
```bash
npm install
npm start          # opens the game full screen (F11 toggles)
```
Requires Node.js 18+.

## Build the Windows `.exe`
**Option A — locally (on Windows):**
```bash
npm install
npm run dist       # → dist/HorizonDrive-Setup-1.0.0.exe (installer) + dist/HorizonDrive-Portable-1.0.0.exe
```
**Option B — GitHub does it for you:** push this repo to GitHub. The workflow in `.github/workflows/build.yml` builds the installer + portable `.exe` on every push (download from the *Actions → Artifacts* tab). Push a tag like `v1.0.0` to also publish a GitHub Release with the `.exe` files attached.

## Controls
| Key | Action | | Key | Action |
|---|---|---|---|---|
| `W` / `↑` | Accelerate | | `C` | Change camera |
| `S` / `↓` | Brake / reverse | | `L` | Headlights |
| `A` `D` / `←` `→` | Steer | | `H` | Horn |
| `Space` | Handbrake | | `R` | Reset car on the road |
| `E` / `Q` | Shift up / down (manual) | | `M` | Radio on / off |
| `T` | Auto ↔ manual gearbox | | `Esc` / `P` | Pause |
| Mouse drag | Look around (cockpit) | | `F3` / `F11` | FPS / fullscreen |

Gamepad: left stick steer, RT throttle, LT brake, A handbrake, Y camera, bumpers shift, Start pause.

## How the physics works (`js/physics.js`)
SAE axes, 4 wheels, fixed 120 Hz step. Each tyre gets a vertical load from static weight + longitudinal/lateral **load transfer** + aero downforce; lateral force follows a Pacejka-style saturating curve with **tyre relaxation**, combined with longitudinal force through a **friction ellipse** (so power-on oversteer, trail-braking and lock-up behave like the real thing). The engine has a turbo torque curve, rev limiter, engine braking, an automatic gearbox with kick-down and torque-cut shifts, grip-aware AWD torque split, ABS and traction control. Sanity-checked numbers: M5 0–100 km/h ≈ 3.3 s, 100→0 km/h ≈ 34 m, ~1 g lateral grip.

## Project layout
```
main.js / preload.js     Electron (fullscreen window, quit / fullscreen bridge)
index.html, css/         Menus + HUD
js/main.js               Game loop, state machine, collisions, glue
js/physics.js            Vehicle dynamics        js/cars.js      Car database
js/carModel.js           Procedural cars + cockpit   js/world.js   Highway, sky, lighting
js/traffic.js            AI traffic              js/cameras.js   Interior / chase / cinematic
js/audio.js              Engine recording + synth audio   js/input.js  Keyboard + gamepad
js/ui.js, settings.js    Menus, translations     vendor/         three.js (MIT)
```
Add a car by appending an entry to `js/cars.js` (mass, gearing, torque, `shape` for the body outline).

## Engine sound (`js/audio.js`, `assets/audio/`)
The old synthesised engine has been removed. `engine_bank.wav/.json` holds 7 seamless loops cut from the recording (4 under throttle at ~3.3k / 5.1k / 5.6k / 6.2k rpm, 3 coasting at ~2.7k–3.4k rpm), pitch-flattened so each one has a constant engine pitch. Every frame `mixEngine()` picks the two loops nearest to the current RPM, resamples them (`playbackRate`) so the pitch matches the RPM, crossfades them, and blends loaded ↔ coasting with the throttle. The recording has no idle, so below ~1.9k rpm the pitch is compressed and the lowest loops play at about half speed. `sound.rec` in `js/cars.js` is a per-car pitch multiplier. If the files in `assets/audio/` are missing the engine is silent (an error is logged to the console).

## Notes
- BMW, Mercedes-Benz and AMG names/logos are trademarks of their respective owners; this is a non-commercial fan project. The M3, E 63 S and GT R are procedural and original; the M5 uses a third-party model, see `assets/CREDITS` for its author and licence (CC BY-NC-SA 4.0: non-commercial use only).
- MIT licensed (three.js is MIT as well, see `vendor/THREE-LICENSE.txt`).

---

# 🇪🇬 بالعربي

**Horizon Drive** لعبة قيادة واقعية على طريق سريع طويل، تشتغل `exe` على الكمبيوتر وتفتح فول سكرين أول ما تدوس عليها.

**اللي فيها:** قائمة بداية، جراج لاختيار العربية واللون، إعدادات (جرافيك / صوت / لعب / تحكم) بالعربي والإنجليزي، وقائمة إيقاف مؤقت.
**العربيات:** BMW M5 و BMW M3 و Mercedes-AMG E63 و Mercedes-AMG GT R.
**القيادة:** من جوه العربية بعدادات شغالة ودركسيون بيلف، وبتغيّر الكاميرا بحرف **C** (داخلية ← خارجية ← سينمائية). فيزياء حقيقية: توازن العربية وانتقال الوزن والإطارات والتيربو وناقل الحركة والـ ABS والـ TC وفرملة اليد.
**الطريق:** سريع طويل مالوش نهاية، 3 حارات في كل اتجاه، سور في النص، كباري، لوحات "القاهرة / الإسكندرية"، أشجار ومباني، وزحمة عربيات وأتوبيسات وشاحنات. وفيه نهار وغروب وليل.

**التشغيل:**
```bash
npm install
npm start
```
**عمل ملف exe:** على ويندوز شغّل `npm run dist` وهتلاقي الملفات في فولدر `dist`. أو ارفع المشروع على GitHub وهو يبني الـ exe لوحده من تبويب **Actions** (الملف `.github/workflows/build.yml`)، ولو عملت tag زي `v1.0.0` هيطلّع Release جاهز للتحميل.

**التحكم:** `W/S` تسارع وفرامل ورجوع، `A/D` يمين وشمال، `Space` فرملة اليد، `C` الكاميرا، `L` النور، `H` الكلاكس، `R` رجّع العربية للطريق، `M` الراديو، `Esc` إيقاف مؤقت، `F11` فول سكرين. الدراع (Gamepad) مدعوم كمان.
