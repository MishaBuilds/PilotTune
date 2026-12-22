# ADR-003: Separate input streams, continuous-time metrics, and camera-frame transform

- **Status:** Accepted (camera sign convention marked `[VERIFY] V-7`)
- **Date:** 2026-12-22
- **Deciders:** PilotTune maintainers
- **Related:** `docs/02-ARCHITECTURE.md` §6, `docs/03-DATA-CONTRACTS.md` §5–8, `docs/04-ALGORITHMS-AND-TESTPACK.md` §2–7

## Context

Betaflight produces several related but distinct signals:

- **Sticks / radio input:** pre-rates. In Stick-First this is `RawStickStream` from Gamepad API or WebHID.
- **`rcCommand`:** `rcCommand[0..2]` are pre-rates / pre-mixer values; `rcCommand[3]` is post-throttle-curve. It updates at RX packet rate, not necessarily at Blackbox frame rate.
- **`setpoint`:** post-rates and post-RC-smoothing body-rate target in `deg/s`.
- **Gyro:** measured body rate response, filtered and optionally unfiltered.

Treating these as one "stick/rate" stream corrupts results. For example, using `rcCommand` for Step Response mixes throttle-curve and pre-rate data into a response measurement; using log frame count as RX rate overstates stick update speed; and sample-count formulas break when the rate changes or capture is 60 Hz.

Metrics and camera-frame view are PilotTune's own transparent definitions. `WTRateFinder` is proprietary; no code or formulas are copied.

## Decision

### 1. Four distinct stream types

| Type | Stage | Primary consumers |
| --- | --- | --- |
| `RawStickStream` | Pre-rates, pre-throttle-curve; normalized capture | Stick-First pilot metrics |
| `BlackboxRcCommandStream` | `rcCommand[0..2]` pre-rates / pre-mixer; `rcCommand[3]` post-throttle-curve | Full Loop pilot metrics, RX update detection, throttle curve |
| `SetpointStream` | Post-rates, post-RC-smoothing, deg/s | Step Response, `Roll+Yaw`, maneuver hint features |
| `GyroStream` | Filtered and optional unfiltered body gyro, deg/s | FFT (only gyro input), Step Response, mechanical health |

No generic helper may accept a union and guess which signal it received. Each consumer declares the stream type it needs. `SetpointStream` is not an FFT input.

Raw-to-standard conversions (`rcCommand[0..3]` scale, gyro full scale, motor normalization) are `[VERIFY] V-8`. Only verified metadata is usable; missing/unverified metadata disables the dependent metric or makes the health check `insufficient-data`, never a guessed scale.

### 2. RX rate detection uses plateaus and update events

- Mark an update when the raw `rcCommand[0..3]` tuple changes.
- Compute `effectiveRxRateHz` from update timestamps, excluding gaps `> 250 ms`.
- Low plateau rate -> unreliable (`RX_RATE_AT_OR_ABOVE_LOG_RATE`); too few updates -> `TOO_FEW_UPDATES`.
- Blackbox frame rate is never used as `effectiveRxRateHz`.

### 3. Continuous time everywhere

- Every metric and rate uses timestamps (`Δt`), not sample counts.
- Quantiles, bins, and percentile metrics are time-weighted.
- `sampleRateHz` and `effectiveRxRateHz` are mandatory metadata on `PilotMetrics`.
- Below `100 Hz`, tremor is disabled and CMV is flagged degraded with explicit reasons. Stick-First at 60 Hz is supported with this degradation, not hidden.

### 4. Pilot metrics are own transparent definitions

- `CPR` — Center Precision Radius: `Q_0.90` of 2D stick radius inside the center band `r <= 0.35`, as percent full scale.
- `CMV` — Comfortable Max Velocity: `Q_0.95` of gimbal speed over active samples (`v >= 0.25 stick/s`), in stick/s.
- `MDI` — Mid-range Distribution Index: time share in `0.20 <= r <= 0.80` among samples with `r >= 0.05`, as percent.
- Tremor: band-limited 4–15 Hz vs 2 Hz low-pass RMS ratio, only when rate is at least 100 Hz.
- Throttle curve: 20-bin time-share histogram and time-weighted percentiles; records pre- vs post-throttle-curve phase.
- `Roll+Yaw`: camera-frame P95 absolute roll and yaw rates from `SetpointStream`, transformed by `camera_angle`.

Exact formulas, constants, and quality flags are in `docs/04-ALGORITHMS-AND-TESTPACK.md`.

### 5. Camera transform derived from first principles — `[VERIFY] V-7`

Body frame is FRD (`x` forward, `y` right, `z` down); camera is tilted up by `α` around body `y`. For body rates `(p, q, r)` in `deg/s`:

```text
p_cam =  cos(α) * p - sin(α) * r
q_cam =  q
r_cam =  sin(α) * p + cos(α) * r
```

`camera_angle` is read from the verified CLI backup, or supplied explicitly by the user when absent; provenance is stored as `angleSource: 'cli-backup' | 'user'`. `0` is valid. If `SetpointStream` is absent, `cameraRollYaw` is `null`. If `SetpointStream` exists but the angle is missing or out of `[0, 90]`, emit a disabled `CameraRollYawMetric` with `cameraAngleDeg: null`, `angleSource: null`, null values, and reason `MISSING_CAMERA_ANGLE` or `INVALID_CAMERA_ANGLE`; never replace the angle with zero. The sign convention is derived but must be validated in simulation and signed real logs before being treated as verified (`V-7`).

### 6. No proprietary metric source

PilotTune does not copy formulas, constants, names of proprietary scoring methods, source, or assets from `WTRateFinder`. The expansions and definitions of `CPR`, `CMV`, and `MDI` are documented in this repository and tested against synthetic fixtures.

## Consequences

### Positive

- DSP and pilot metrics cannot silently mix pre-rate, post-rate, and measured-rate data.
- Metrics are robust to variable log rates and 60 Hz captures.
- Users see explicit degraded/disabled states instead of false precision.
- Camera frame behavior has a sign convention and a validation plan.

### Negative / costs

- More stream types and metadata than a single "sticks" array.
- Raw `rcCommand` normalization, gyro full scale, and motor normalization need verified scale metadata (`V-8`); missing or unverified metadata disables the dependent metric or check.
- Tremor and `Roll+Yaw` validation require simulation or signed real logs before trust.

## Alternatives considered

| Alternative | Why rejected |
| --- | --- |
| One generic stick/rate stream | Mixes pre-rates, post-throttle-curve, and setpoint, producing wrong metrics |
| Use log frame count as RX rate | Overstates RX rate when the log rate exceeds RX packet rate |
| Use sample counts for rates | Breaks under jitter, gaps, and variable sample rates |
| Assume 0° camera angle when CLI lacks `camera_angle` | Silent false metric; missing angle must be explicit |
| Copy RateFinder/WTRateFinder metrics | Proprietary; forbidden |
| Flip camera sign ad hoc in UI | Makes evidence non-reproducible; any correction needs a documented contract change and tests |

## Verification

- PR-3 tests: continuous-time invariance at 100/200/500 Hz, 60 Hz degradation, RX plateau patterns, `CPR`/`CMV`/`MDI` edge cases, tremor synthetic oscillation, camera matrix tests at `0°/45°/60°/90°`, pure camera-roll inverse, norm preservation, camera provenance and missing/invalid angle states, and unverified-scale disabled states.
- `V-7` closes only after simulation and signed real-log validation; PR-3 tests lock the sign and update this ADR if needed. `V-8` closes only when scale provenance is verified for every accepted firmware family; PR-1/PR-3 tests cover missing/unverified scale behavior.

## Revisit triggers

- Real logs show `rcCommand` update patterns that differ from the plateau model -> adapt `RxUpdateDetection` and add fixtures.
- `V-5` measures real Gamepad/WebHID rates in target browsers -> document actual limits and keep explicit degradation.
- `V-7` rejects the sign convention -> correct the matrix, update tests, and mark the ADR verified with evidence.
