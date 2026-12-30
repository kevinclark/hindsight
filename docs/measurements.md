# Measurements (2026-10-19)

Machine: the M5 Max MacBook Pro this was built on. Browser: Google Chrome 155.0.8059.80, headless (`--headless=new`),
fresh profile, `--enable-precise-memory-info`. Page: `hindsight.html` opened from `file://`. Logs loaded through the
page's own `<input type=file>` (CDP `DOM.setFileInputFiles`), so the real File → ArrayBuffer path is timed.
Script: `scripts/chrome-check.ts`. Each row is a fresh page in a fresh Chrome; three runs each.

| Load | Read files | Index + match model | All rules | Drop to rendered (wall) | JS heap after | Renderer RSS added at peak |
|---|---|---|---|---|---|---|
| Log A (52.6 MB) + its .dslog | 16–17 ms | 55–56 ms | 59–62 ms | 197–199 ms | 83–84 MB | +144–145 MB |
| Log B (54.1 MB) | 17 ms | 56–57 ms | 58–59 ms | 196–198 ms | 80 MB | +181–182 MB |
| Log C (56.5 MB) | 17–18 ms | 62–63 ms | 68 ms | 198–202 ms | 86 MB | +187–188 MB |
| All three + the .dslog | 19–21 ms | 47–56 ms each | 49–62 ms each | 398–399 ms | 244 MB | +319–320 MB |

(Re-measured after the review fixes, same method; the first pass was within 1–3 ms, except log C wall ~245 ms.)

- "All rules" includes decoding every signal the rules ask for (the reader decodes lazily) and the power model.
- "Renderer RSS added at peak": the largest sum of resident memory over this Chrome's renderer processes, sampled every
  50 ms during the load, minus the sum before the drop (≈ 773 MB across Chrome's renderer processes at idle). The JS
  heap figure is `performance.memory.usedJSHeapSize` after the page rendered.
- Node 26 on the same machine (`scripts/check.ts`): index 49–58 ms, rules 47–62 ms per log.

Not measured: Windows or Chromebook laptops, older/slower hardware, Safari timing (Safari was checked for rendering
only, through a test page with the logs embedded, because Safari's WebDriver is disabled on this Mac).

## Rendering checks

- Browser pane (Chromium, served from localhost because the pane can't open `file://`): both tabs, all three logs,
  375 px wide (no horizontal scroll).
- Chrome 155 from `file://` via the file input: both tabs, all three logs (screenshots in the session, not committed).
- Safari from `file://`: both tabs for logs A, B and C, via a test copy of `hindsight.html` with the log embedded
  (made outside the repo; the real file-picker path in Safari is not exercised).

## Foresight backtest (2026-10-19)

`node --experimental-strip-types scripts/foresight-backtest.ts <logs>` on 11 match logs: the three 2026
logs of 8033 (logs A, B and C, listed in the untracked local file `~/.hindsight/team-logs.json`) and the eight public logs in `8033/robot/public-logs/` (teams 1741 ×2,
2151, 2204, 340 ×2, 3602, and an unnamed 2026 team: 2024–2026, AdvantageKit and plain WPILib logs). All 11 had the
field attached before the first enable; none was excluded. Each was checked every 10 s from max(code start + 30 s,
field attach) to the first enable, with the live check's own engine (`src/foresight/engine.ts`), 14–35 checks per log,
over 138–345 s of disabled robot on the field. 91 s for all 11 on the M5 Max.

| Check | Logs it could judge | Fired on | Judged | Verdict colour |
|---|---|---|---|---|
| `power/rest-voltage` | 9 | log B (12.45–12.48 V; Hindsight also flags it before auto) | true | **red**, proven on 9 |
| `build/dirty` | 6 | log C (uncommitted) and one other team's public 2026 log (uncommitted) | both true | **red**, proven on 6 |
| `vision/time-sync` | 8 | none (start-up alerts clear before the 30 s settle) | — | amber: no real fire on our logs yet |
| `can/device-dropout` | 3 | none | — | amber: no real fire on our logs yet |
| `foresight/controllers` | 3 | none | — | amber: no real fire on our logs yet |
| `foresight/zero-sanity` | 3 | none | — | amber: no real fire on our logs yet |
| `vision/stale` (drop-outs only while disabled) | 3 | none | — | amber: no real fire on our logs yet |
| `alerts/passthrough` | 8 | one public 2026 log (QM36): "limelight name … is invalid" and "Vision Camera 0 Disconnected" | the Limelight-name alert is an always-on config nag: **false** | amber |
| `battery/identity` | 14 (2026-11-10) | one 2026 event, 20 logs that log the gauge's battery name (`gaugeName`): 5 name a battery (quiet), 14 enabled logs log it blank (fire), 1 never enabled (not checked) | the gauge's `/Battery/IsConnected` was never true in 15 of 15 blank-name logs and was true in 5 of 5 named ones: **true** | amber |
| `battery/gauge-capacity` | 0 | no log has the battery tracker's gauge keys yet | — | amber |
| `foresight/commit-matches` | 0 | needs a passing pit check on record | — | amber |
| `foresight/log-usb-stick` (2026-10-20) | 0 | no log has the companion library's `/Hindsight/LogDrive/*` keys yet (none of the three 2026 logs) | — | amber |
| `foresight/gyro-still-drift` | 3 | context only (grey): no line | — | grey |
| `foresight/motor-temperature` (2026-10-19) | 5 (our 2026 logs, 340 ×2) | none: the hottest motor before any enable was 31 °C (line 60 °C) | — | amber: no real fire on our logs yet |
| `foresight/values-updating` (2026-10-19) | 3 | none: all 16 readings changed in every 5 s window | — | amber: no real fire on our logs yet |
| `foresight/camera-sees-tag` (2026-10-19) | 3 | context only (grey): "Hold an AprilTag up to Back_Left / Back_Right" all along; no camera saw a tag before any match (0 of 62,681 results) | — | grey: a step, never a verdict |

Rerun 2026-10-19 (evening, PT) with the three new checks (59 s for all 11): every earlier row unchanged. The backtest now gives the
checks only the signals Foresight subscribes to (plus the DataLogManager keys and the log's struct schemas);
`--whole-log` gives the same report line for line.

"Could judge" means the check read its signals there; on other teams' logs the 8033 profile doesn't fit, so the
checks about our motors, devices, cameras and controllers skip them. The verdict colours are `src/foresight/proven.ts`;
red needs both a clean backtest and at least one real fire on 8033's own logs (Kevin, 2026-10-19: the five checks that
never fired stay amber until each catches a real fault on one of our logs). Today that leaves two reds, `power/rest-voltage`
(log B) and `build/dirty` (log C). When a later log gives one of the five a real fire, set its `ourFires` in `proven.ts` from
that backtest run.

What the base can and can't say:

- **Thin.** Zero false reds in n logs bounds the per-match false-red rate only loosely: the 95 % upper bound is
  1 − 0.05^(1/n), 63 % for n = 3, 39 % for 6, 31 % for 8, 28 % for 9. Five of the seven reds have never fired on any
  log, so nothing yet shows they fire when they should (the synthetic tests in `tests/foresight-rules.test.ts` do).
- **Field, not pit.** These are disabled stretches on the field; the pit and queue have more handling. Count pit
  false reds again on the first live uses.
- **Before any enable only.** Every stretch ends at the first enable, so nothing here covers a robot checked after a
  drive. After the match the battery read 12.12 / 11.82 / 11.69 V 10 s after the last disable (log A / log B / log C, 2 s
  medians), 12.27 / 12.04 / 12.19 V after 60 s, and log A 12.32 V after 160 s, against 12.64 / 12.45 / 12.65 V before
  auto. So after a drive the engine waits 10 s and then keeps `power/rest-voltage` amber, saying why
  (`src/foresight/engine.ts`).
- **Log B's number depends on the moment.** The brief's 12.43–12.47 V is the stretch before auto (2 s median 12.45 V);
  checked every 10 s across the disabled stretch it reads 12.45–12.49 V, all under 12.5 V.
- **What happened later** in each match is in the script's per-log output (Hindsight's findings in the match): log B went
  on to sag to 6.15 V, log C browned out 53 times on a weak battery that rested at 12.65 V (rest voltage would not have
  caught it), log A sagged to 6.28 V from 12.64 V. No pre-match check here would have caught log C's collapse.

Measured along the way (the 2026 logs, disabled on the field after the 30 s settle):

- Back_Right camera stale 37–40 % of the time, Back_Left 12.5–14 %: a disabled robot sees whatever tags are in view,
  so `vision/stale` judges only drop-outs before enable (its 15 % share line would have fired on all three).
- Gyro yaw drift per 20 s: 0.005–0.044° just before enable, 0.3–4.4° in the first one to two minutes after boot (log B
  stayed above 0.25° for ~100 s). No line is set.
- Intake pivot against its CANcoder (× 1.7778): within 0.24° at rest (median 0.04–0.08°), up to 6.7° while moving.

Measured for the three new checks (2026-10-19, three 2026 matches; "before" = code start + 30 s to the first
enable, "after" = 10 s after the last disable to the end of the log):

- **Motor temperatures** (19 Talon FX, `DeviceTemp`, the controller's own reading): 22–31 °C before, 60 °C the
  highest during a match (Back Right drive, log B; swerve drives 51–60 °C, steer 43–49 °C, everything else 27–40 °C), 26–54 °C
  after. Line: above 60 °C, hotter than any motor ended a match. Measured; where the Talon FX derates is not.
- **Readings that change at rest.** Stator current changed 41–49 times a second on 15 motors and never sat still longer
  than 0.16 s, before or after; the gyro's yaw rate 46–49 a second, still at most 0.12 s. Position and velocity are no
  use: some still motors' (the swerve drives, flywheels, indexer) sat unchanged for the whole stretch before the match
  (228–345 s), the intake pivot's (fused with its CANcoder) changed every 0.1–0.9 s, and the swerve turn positions sat
  still for anywhere from 2 s to 184 s; the four flywheel
  motors' every signal sat still too, and a still CANcoder's position up to 110 s (Front Left, log A). So `values-updating` watches stator
  current and yaw rate over 5 s (30× the longest still) and lists the CANcoders and flywheels as not checked.
- **Camera results and accepted poses.** 134,401 PhotonVision results from two cameras all parsed (`src/readers/photon.ts`).
  The accepted pose `/RealOutputs/Vision/<camera>/Pose2d` was logged in the same loop as a result with two or more tags
  every time (20,873 of 20,873), never for a one-tag result (0 of 19,095) and never without a tag: the code logs a pose
  only from the coprocessor's multi-tag result (`Camera.updateCamera`, `estimateCoprocMultiTagPose`). So
  `camera-sees-tag` passes a camera on its raw result showing one tag (or on a pose), not on the pose alone. Before
  any match no camera saw a tag: 0 of 62,681 results across the three field stretches.

## Foresight on-check backtest (2026-11-10)

`node --experimental-strip-types scripts/foresight-oncheck-backtest.ts --json <out> <log>`, one process per log, on all
51 logs of one 2026 event of 8033's (listed in the untracked `~/.hindsight/team-logs.json`, `pitEvent2026`). Each pit
log (the field never attached: 36; 15 matches excluded) is replayed the way `live.ts` reads a robot
(`src/foresight/replay.ts`: the subscribed signals in time order, prune and a check every second).

- **`mech/pair-decoupled` on the pit runs:** 16 of 36 were enabled. It went amber on the two with a kicker motor come
  free, each during its enable (80 s and 76.8 s after code start, within a check of the stretch reaching 0.5 s); the one
  that came back together reads amber with "together again for … s after". 13 read OK at the end, 1 enabled run never
  ran the kicker and 20 never enabled: "not checked". No healthy run flagged.
- **Over every log with the kicker's keys** (the 758-log library plus these 51; 59 with the keys): it fires on exactly
  the six with a motor come free (two pit runs 1.42 and 1.53 s, four matches 4.7–12.5 s); in the matches it sits under
  `mech/motor-running-free` (links.ts). The 32 healthy logs that ran the kicker while enabled never passed 0.14 s on the
  field or 0.10 s in the pit; the 0.5 s line was chosen after seeing the faults.
- **Start-up settles** (`SETTLE_BY_RULE`), from the first 90 s of the 36 pit logs with no settle at all: camera and alert
  checks flagged start-up drop-outs on 17 logs (`vision/time-sync` from 14.5–20.2 s); `foresight/controllers` a missing
  controller on 9, 3 of which cleared by themselves (the last at 25.4 s); `foresight/values-updating` nothing (an earlier
  replay saw it amber at 7–11 s on 3: kept a 20 s settle); `foresight/zero-sanity` a false "NaN° off" on 36 of 36 at
  1–6 s, a bug (a position first logged at that second), fixed. With the settles, the first 90 s flag nothing the old
  30 s settle didn't. `foresight/gyro-still-drift` (grey) waits 30 s: from the first second, one field log's first
  check read 162.53° of boot heading change.
- **The field backtest** (`foresight-backtest.ts`, the 74 logs above plus the public ones, 31 judged), main 60bf1c8
  against this change: every amber and red identical except `power/rest-voltage`, now context (grey) on 7 logs.
- **ms per check** (median, live-like replay, main 60bf1c8 → this change): 8.6 → 8.8, 18.5 → 20.2, 12.2 → 12.0 on three
  pit runs of 2–5 min, 133.7 → 142.2 on a 20-min one. Over the 36 pit logs (run before the last change, which only cuts
  long sessions) the median check took 62 ms; the 90th
  percentile was at most 669 ms (a 35-min never-enabled boot).

### Red since 2026-12-30

`mech/pair-decoupled` and `mech/motor-running-free` are errors, and the pair rule is in the proof table (`proven.ts`).

- **Pit runs replayed again** (same script, the event's dated and undated pit logs): 15 runs judged. The two with a kicker
  motor come free end NO-GO, red 80 s and 76.8 s after code start; the 13 others read OK.
- **Golden over 809 logs** (the library plus the event's folders), before and after: the only difference is the severity
  of 10 findings. The pair rule judged 38 logs and fired on 6; the running-free rule fired on 4, all among those 6.
- **A bar dropped:** the on-check line used to promise amber until the rule caught a fault outside the logs it was set on. It
  has not yet; it is red because a missed one cost a whole match.
- **Known limits:** the verdict reads NO-GO only after the robot is disabled and checked again, and Connect forgets the run.
  The same fault is two reds on the board (both rules name the mechanism).
- **What it rests on:** one robot, one mechanism, one event, and a 0.5 s line chosen after seeing the faults.
- **An on-check rule never makes the verdict NOT CHECKED.** Before the robot is enabled it could not have run, so its line
  says so and the verdict reads as it did before.

## Foresight live (2026-10-19)

- **Engine:** 1–26 ms per check in Node on the M5 Max (66 signals, the stretch growing to 345 s). With the 105 signals
  of 2026-10-19 (evening), log C at 345 s: 33 ms before the new signals, 207–276 ms with them (the 15 stator currents were 4/5 of the
  records), 67–74 ms once the "updating" readings are kept and written for their last 30 s only (`recentKeys`).
- **Replay, Node:** `tests/foresight-live.test.ts` replays the team's 2026 logs as NT4 (`tests/helpers/nt4-replay-server.ts`)
  into the real client: log C → `build/dirty`, log B → `power/rest-voltage` 12.45–12.48 V, log A → nothing flagged from settle
  to the first enable; with FMSAttached as logged, the socket closes at the attach (27.3–28.5 s robot time) and a new
  attempt is refused without connecting.
- **Replay, Chrome 155 headless, `hindsight.html` from `file://`** (`scripts/chrome-foresight-check.ts`): the same four
  scenarios; the page sent only `subscribe` frames, no binary frame, and made no request other than the page and the
  NT4 socket.
- **Real ntcore:** a pretend robot on pyntcore 2025.3.2 (the C++ ntcore, one version before the 2026 roboRIO image)
  publishing the AdvantageKit-style topics: Chrome from `file://` connected (Origin `null` accepted), decoded int,
  double, boolean, string and string[] values, showed the countdown then the verdict (rest voltage 12.40 V, uncommitted
  code), and closed when FMSAttached turned true at 45 s. The connection stayed up 45–60 s with no NT4 clock-sync pings
  from the page. ntcore kept the metadata's publish timestamp for a late subscriber, so code start came "from the
  metadata". Not measured: a roboRIO, a real field, Windows.

## Library and desktop app (2026-10-22, M5 Max, macOS 26)

- **Ingest** (`scripts/ingest-bench.ts`, 16 logs, 0.795 GB, folder on the same SSD; read, sha-256, describe, copy): 2.42 s first
  run = **3.0 s per GB**. A second run that remembers each file's size and modified time (what the app does): 0 s. A run that
  reads every file again: 2.0 s = 2.5 s per GB. Logs of about 52 MB; a 672 MB practice log was not measured (it is read whole into
  the utility process, one at a time).
- **Installers** (Electron 45, unsigned, from `npm run dist:app` on this Mac): macOS arm64 dmg 120.7 MB, zip 120.8 MB (the
  installed app is 263 MB); Windows x64 NSIS installer 113.7 MB; Linux x64 AppImage 127.9 MB. Only the Mac build was launched.
- **Page from `file://`** (`scripts/chrome-session-check.ts`, Chrome 155, 2 logs): 268 ms per log, longest stall 272 ms, as before.
