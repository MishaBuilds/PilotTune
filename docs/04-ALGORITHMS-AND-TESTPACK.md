# Algorithms and Test Pack

| Field | Value |
| --- | --- |
| Status | Normative for PR-1…PR-6; version 0.1 |
| Date | 2026-12-22 |
| Related | `docs/03-DATA-CONTRACTS.md`, `docs/05-ADR/003`, `docs/05-ADR/004`, `docs/06-FIXTURES-AND-TESTING.md` |

## 1. Evidence levels

- **Normative:** definitions, invariants, formulas, clamps, and tests in this file. They are PilotTune's own clean-room design.
- **Initial default:** a tunable threshold marked as an initial default. It must be covered by tests and may be recalibrated, but never silently.
- **`[VERIFY]`:** an unresolved external fact. It must not be presented as assumed behavior. See section 12 and the register in `docs/01-PRD.md`.

The metric names `CPR`, `CMV`, and `MDI` are expanded here as PilotTune's own definitions: **Center Precision Radius**, **Comfortable Max Velocity**, and **Mid-range Distribution Index**. They are derived from continuous-time stick data and are not copied from `WTRateFinder` or any proprietary source.

## 2. Continuous-time foundation

### 2.1 Timebase measurement

For any stream with timestamps `t_0 < t_1 < ... < t_{N-1}` (seconds):

- A **valid interval** is `Δt_i = t_i - t_{i-1} > 0`.
- Intervals longer than `GAP_S = 0.250 s` are treated as capture/log gaps and excluded from rate statistics.
- `sampleRateHz = N_valid / Σ Δt_valid` (weighted mean rate over valid intervals). `0` or non-finite means `INVALID_TIMEBASE` and disables rate-dependent calculations.
- `effectiveRxRateHz` is measured as defined in section 3 for `BlackboxRcCommandStream`, and as the measured capture/poll rate for `RawStickStream`. It is never inferred from a nominal device spec.
- Gaps split data into **contiguous runs**. Windowed algorithms never build a window across a run boundary.

All derivatives, velocities, and quantiles use timestamps, not sample indices. For inverse-time quantities, never use `Δx * sampleRateHz` as a substitute for `Δx / Δt`.

### 2.2 Time-weighted quantiles and bins

For values `x_i` with local time weights:

```text
w_i = (t_{i+1} - t_{i-1}) / 2   for interior samples
w_0 = (t_1 - t_0) / 2, w_{N-1} = (t_{N-1} - t_{N-2}) / 2
```

(windows clipped at run boundaries). The time-weighted quantile `Q_q` is the smallest sorted value whose cumulative weight reaches `q * Σw_i`. Histogram shares use the same weights. This makes `CPR`, `CMV`, `MDI`, throttle percentiles, and `Roll+Yaw` percentiles invariant to uniform resampling density.

### 2.3 Low-rate degradation

- If `effectiveRxRateHz` is finite and `< 100`, or is missing:
  - Tremor analysis is **disabled** (`quality.status = 'disabled'`, reason `LOW_EFFECTIVE_RX_RATE` or `EFFECTIVE_RX_RATE_UNKNOWN`).
  - CMV is still computed when possible, but `quality.status = 'degraded'` with `LOW_EFFECTIVE_RX_RATE`.
- Rate-dependent algorithms also require enough valid samples. Insufficient data returns `null`/disabled with an explicit reason, never zero.
- Stick-First capture at 60 Hz is a valid use case, but it must show the low-rate warning and must not claim tremor analysis.

## 3. RX update detection (`BlackboxRcCommandStream`)

`rcCommand[0..3]` changes when a new RX packet is applied; Blackbox frames repeat the held values between updates.

Algorithm:

1. For each log frame, form the raw tuple `(rcCommand[0], rcCommand[1], rcCommand[2], rcCommand[3])`.
2. Mark frame `i` as an RX update when its tuple differs from frame `i-1`. The first frame is the origin update.
3. `updateCount` = number of marked updates.
4. Collect intervals between consecutive update timestamps. Discard intervals `> 250 ms` as gaps.
5. If `updateCount < 8` or total used update duration `< 0.5 s`, return `reliable: false`, `reason: 'TOO_FEW_UPDATES'`, and `effectiveRxRateHz` when computable (otherwise `null`).
6. Let `I_used` be the number of update intervals kept after gap removal. `effectiveRxRateHz = I_used / Σ Δt_update_used`. `timebase.effectiveRxRateHz` equals this value.
7. `plateauFraction` = number of non-update frames / (`N - 1`), clamped to `[0, 1]`. `medianPlateauMs` is the median of non-update run durations, or `null` when none.
8. If fewer than 2% of frame-to-frame transitions are non-updates (`plateauFraction < 0.02`), the RX rate is at or above the log rate. Return `reliable: false`, `reason: 'RX_RATE_AT_OR_ABOVE_LOG_RATE'`, and the observed value as a lower bound.
9. Otherwise return `reliable: true`, `reason: 'OK'`.

Never use the Blackbox log frame rate as `effectiveRxRateHz`.

## 4. Pilot metrics

### 4.1 Inputs and piloting set

- **Stick-First input:** `RawStickStream` (already normalized; roll/pitch/yaw in `[-1, 1]`, throttle in `[0, 1]`).
- **Full Loop input:** `BlackboxRcCommandStream`. Normalize axes 0–2 by dividing raw values by `scale.rollFullScale`, `scale.pitchFullScale`, `scale.yawFullScale`; normalize throttle as `(raw - scale.throttleMin) / (scale.throttleMax - scale.throttleMin)`. If `scale === null` or `scale.verified !== true`, stick-normalized metrics and throttle curve are disabled with `INPUT_SCALE_UNAVAILABLE`. The exact scale source/values are `[VERIFY] V-8`; they are never guessed.
- **Piloting set in Full Loop:** samples inside confirmed segments, excluding `land`. If there is no confirmed piloting segment, metrics are disabled with `NO_CONFIRMED_SEGMENTS`.
- **Piloting set in Stick-First:** the whole capture. A capture shorter than 1.0 s is insufficient.
- Roll/pitch are a 2D gimbal; yaw and throttle stay separate unless a formula names them.

### 4.2 CPR — Center Precision Radius

Measures how tightly the pilot holds the center of the roll/pitch gimbal.

```text
r(t) = sqrt(roll(t)^2 + pitch(t)^2)
R_CENTER = 0.35          (normalized stick units)
CPR = 100 * Q_0.90(r(t) | r(t) <= R_CENTER)
```

- Units: percent of one-axis full stick scale. Lower is tighter.
- Requires center-band time `>= 0.5 s` and at least 20 center samples. Otherwise `valuePct: null`, disabled, `INSUFFICIENT_CENTER_SAMPLES`.
- Do not fall back to all-flight radius when the center band is empty.

### 4.3 CMV — Comfortable Max Velocity

Measures how fast the pilot moves the roll/pitch gimbal in continuous time.

```text
v(t_i) = sqrt( (d roll/dt)^2 + (d pitch/dt)^2 )
```

Use a central difference `(x_{i+1} - x_{i-1}) / (t_{i+1} - t_{i-1})` for interior samples and a one-sided difference at run ends. Never divide by zero; invalid intervals are skipped and counted.

```text
V_ACTIVE = 0.25 stick/s
CMV = Q_0.95(v(t) | v(t) >= V_ACTIVE)
```

- Units: normalized stick units per second.
- Requires at least 0.5 s of active time and at least 20 active samples; otherwise `valueStickPerS: null`, disabled, `INSUFFICIENT_ACTIVE_SAMPLES`.
- `effectiveRxRateHz < 100` or unknown: keep the computed value when available, set `quality.status = 'degraded'` and the rate reason.

### 4.4 MDI — Mid-range Distribution Index

Measures how much of the non-centered stick activity stays in the mid-range rather than at the edges.

```text
R_ACTIVE_MIN = 0.05
R_MID_LOW = 0.20
R_MID_HIGH = 0.80

MDI = 100 * Time(0.20 <= r(t) <= 0.80, r(t) >= 0.05) / Time(r(t) >= 0.05)
```

- Units: percent `[0, 100]`. Higher means more time in the mid-range.
- Requires at least 0.5 s with `r >= 0.05`; otherwise `valuePct: null`, disabled, `INSUFFICIENT_ACTIVE_SAMPLES`.

### 4.5 Tremor

Detects high-frequency stick oscillation around intended movement. Requires `effectiveRxRateHz >= 100`, `sampleRateHz >= 100`, and at least 2.0 s of piloting data after edge trimming.

1. For each contiguous run, resample roll and pitch linearly to a uniform grid at `fs_u = floor(min(200, sampleRateHz))` Hz. Runs shorter than 2.5 s are skipped.
2. Apply a zero-phase 4th-order Butterworth low-pass at 2 Hz and a zero-phase 4th-order Butterworth band-pass at 4–15 Hz (forward-backward filtering).
3. Trim 0.5 s from each edge of each filtered run to avoid transient artifacts.
4. Compute RMS over the remaining samples for low-passed (`lp`) and band-passed (`bp`) roll and pitch. Accumulate sums of squares across runs.
5. Compute:

```text
TREMOR_PCT = 100 * sqrt( (RMS_bp_roll^2 + RMS_bp_pitch^2)
                       / (RMS_lp_roll^2 + RMS_lp_pitch^2 + EPS^2) )
EPS = 0.01 stick units
```

- Units: percent. The value is a relative oscillation index, not a medical or diagnostic measurement.
- If duration or data checks fail, return `valuePct: null` with the matching reason: `LOW_EFFECTIVE_RX_RATE` when `effectiveRxRateHz` is `< 100`, `EFFECTIVE_RX_RATE_UNKNOWN` when it is missing, `SAMPLE_RATE_TOO_LOW` when `sampleRateHz < 100` (even if effective RX rate is acceptable), or `INSUFFICIENT_ACTIVE_SAMPLES` when duration/edge-trimmed data is insufficient. If multiple reasons apply, include all applicable reasons in `quality.reasons`.

### 4.6 Throttle curve

- **Phase:** `pre-throttle-curve` for `RawStickStream`, `post-throttle-curve` for `BlackboxRcCommandStream`.
- Normalize throttle to `[0, 1]`; clamp only for histogram bin assignment and record the phase.
- Build 20 equal bins with edges `0, 0.05, ..., 1.0` using time weights. `timeShare` sums to `1.0` within floating-point tolerance.
- `p10`, `p50`, `p90` are time-weighted quantiles of normalized throttle.
- Missing scale or insufficient data returns `null` percentiles and disabled quality.

PR-14 adds a transparent visual preview (not a firmware claim): a monotonic map through `(0, 0)`, `(0.5, thr_mid)`, `(1, 1)` with expo exponent `1 + thr_expo / 100` around the midpoint, then `throttle_limit_type` (`OFF` / `SCALE` / `CLIP`) with `throttle_limit_percent` when both are present. Exact Betaflight throttle-curve parity and the `thr_hover` marker are `[VERIFY] V-9`: the marker is placed at the numeric stick position with an explicit `[VERIFY]` label, and no inverse formula is invented.

### 4.7 Roll+Yaw under `camera_angle` — `[VERIFY] V-7`

**Status: derived from first principles, not yet validated against simulation or signed real logs.**

Body frame convention: `x` forward, `y` right, `z` down (FRD, right-handed). `p = rollDps`, `q = pitchDps`, `r = yawDps` are body angular-rate components from `SetpointStream` (post-rates, post-RC-smoothing).

Camera is tilted up by `α = camera_angle` degrees. With `c = cos(α)`, `s = sin(α)`, the camera basis in body coordinates is:

```text
x_cam =  c * x_b - s * z_b      (optical axis, tilted up)
y_cam =  y_b
z_cam =  s * x_b + c * z_b      (camera down axis)
```

Let `R_body_to_cam` hold the camera axes expressed in body coordinates as rows:

```text
R_body_to_cam = [ c   0   -s ]
                [ 0   1    0 ]
                [ s   0    c ]
```

The angular velocity expressed in camera coordinates is `ω_cam = R_body_to_cam * ω_body`:

```text
p_cam =  c * p - s * r
q_cam =  q
r_cam =  s * p + c * r
p_cam^2 + q_cam^2 + r_cam^2 = p^2 + q^2 + r^2
```

Inverse relation:

```text
p = c * p_cam + s * r_cam
r = -s * p_cam + c * r_cam
```

For a pure camera roll `p_cam = K`, `q_cam = 0`, `r_cam = 0`, the body commands are `p = c * K`, `r = -s * K`.

Metric output:

- Read `camera_angle` from the gated CLI backup, or accept an explicitly user-supplied angle when the CLI value is absent. Store provenance in `angleSource: 'cli-backup' | 'user'`. `0` is valid. Range `[0, 90]`.
- If no `SetpointStream` exists (for example, Stick-First Mode), `PilotMetrics.cameraRollYaw` is `null`. If `SetpointStream` exists, always emit a `CameraRollYawMetric`: missing `camera_angle` gives `cameraAngleDeg: null`, `angleSource: null`, values `null`, `quality.status = 'disabled'`, reason `MISSING_CAMERA_ANGLE`; an out-of-range/non-finite angle gives `INVALID_CAMERA_ANGLE` with the same null shape. The angle is never replaced with zero.
- Compute `p_cam` and `r_cam` from `SetpointStream` over the piloting set.
- `rollCamAbsP95Dps = Q_0.95(|p_cam|)`, `yawCamAbsP95Dps = Q_0.95(|r_cam|)`, time-weighted.
- The signs above follow the FRD body + positive uptilt convention. Sign validation in simulation and signed real logs is `[VERIFY] V-7`; if the convention is wrong, the fix is a documented adapter change with updated tests, never a hidden sign switch.

### 4.8 Metric input summary

| Metric | RawStickStream | BlackboxRcCommandStream | SetpointStream | Continuous time | Low-rate handling |
| --- | --- | --- | --- | --- | --- |
| `CPR` | yes | yes (with scale) | no | yes | no special flag |
| `CMV` | yes | yes (with scale) | no | yes | degraded warning |
| `MDI` | yes | yes (with scale) | no | yes | no special flag |
| Tremor | yes | yes (with scale) | no | yes | disabled `< 100 Hz` |
| Throttle curve | yes (pre) | yes (post, with scale) | no | yes | records phase |
| `Roll+Yaw` | no | no | yes | yes | `[VERIFY]` |

`BlackboxRcCommandStream` rows marked "with scale" require `scale.verified === true` under `[VERIFY] V-8`; otherwise the metric is disabled with `INPUT_SCALE_UNAVAILABLE` and the raw stream remains available for RX detection.

## 5. FFT

Inputs: `GyroStream` (filtered and, if present, unfiltered). Never stick or `rcCommand` samples.

1. Split each input into contiguous runs (gap `> 250 ms`). For each run, native rate is the measured average for that run; set `fs_u = floor(nativeRateHz)` (never round up, never upsample). Require `fs_u >= 400 Hz`; otherwise disable with `SAMPLE_RATE_TOO_LOW`.
   - If `fs_u < nativeRateHz` (including a fractional floor such as `500.5 -> 500`), apply a zero-phase anti-alias low-pass at `0.45 * fs_u` and resample to `fs_u` even when the original samples are uniformly spaced; `ResampleInfo.method = 'lowpass-linear'`.
   - If `fs_u === nativeRateHz` and samples are already uniformly spaced, do not resample; `method = 'none'`.
   - If `fs_u === nativeRateHz` and spacing is non-uniform, linearly resample onto `fs_u`; `method = 'linear'`.
2. Select window length `N_fft = 2^clamp(floor(log2(fs_u)), 8, 10)`: 256, 512, or 1024 samples. Frequency resolution is `fs_u / N_fft`.
3. In-flight gating: keep windows where at least 50% of samples have normalized throttle `>= 0.15`. Throttle comes from the stream matching the session (pre- or post-curve) and is used only for gating. If throttle normalization is unavailable, analyze within confirmed segments and mark quality `degraded` with `THROTTLE_UNAVAILABLE`.
4. For each selected group (`all`, `hover`, `punch-outs`, `split-s`), windows must lie inside that group's confirmed segments; a window never straddles segments. Require at least 4 windows, otherwise disabled with `INSUFFICIENT_ACTIVE_SAMPLES`.
5. Detrend each window (remove its mean), multiply by a periodic Hann window `w[n] = 0.5 * (1 - cos(2πn/N_fft))`, compute the real FFT, and form the one-sided PSD using Welch averaging.
   - If `GyroStream.fullScaleDps === null` or `scaleSource === 'unavailable'` (`V-8`), clipping cannot be evaluated. Do not exclude windows for clipping; compute the FFT and set that report's quality `degraded` with `INPUT_SCALE_UNAVAILABLE`.
   - With a verified full scale, exclude clipped windows; if fewer than 4 unclipped windows remain, disable the FFT with `GYRO_CLIPPING`.
   - If no `GyroStream` exists, emit no FFT report; set `DspReport.quality` to `disabled` with `INPUT_STREAM_UNAVAILABLE`.

```text
P[k] = (1 / (fs_u * Σ w[n]^2)) * |X[k]|^2
P[0], P[Nyquist] are not doubled; other positive-frequency bins are multiplied by 2
```

6. Peaks: search `40 Hz <= f <= 0.45 * fs_u`. A peak is a local maximum whose PSD exceeds a running median floor by at least `6 dB`; the floor uses bins within ±`max(20 Hz, 10 * Δf)` excluding ±`max(3 * Δf, 5 Hz)` around the candidate. Report up to the top 5 peaks per axis with `frequencyHz`, `psd`, and `prominenceDb`.
7. `bandRmsDps = sqrt(∫ P(f) df)` over `[40 Hz, 0.45 * fs_u]`, computed by trapezoidal integration.
8. Quality is `ok` only when at least 4 windows were averaged. `ResampleInfo` records `sourceRateHz`, `targetRateHz = fs_u`, and `method`: `none` when already uniform at native rate, `linear` when only spacing differs at the native rate, `lowpass-linear` when `fs_u < nativeRateHz` required the anti-alias low-pass.

FFT is computed separately for `Hover`, `Punch-outs`, `Split-S`, and optional `all`. Results are never pooled across those groups.

## 6. Step Response

Inputs: `SetpointStream` (body setpoint, deg/s) and `GyroStream` (filtered gyro, deg/s). `rcCommand` is not an input. If either input stream is missing, emit no Step Response report (`DspReport.stepResponse: null`) and add `INPUT_STREAM_UNAVAILABLE` to `DspReport.quality` (`disabled` when no DSP result exists in the group, otherwise `degraded`).

1. Pair setpoint and gyro by timestamp within each contiguous run. Choose a uniform grid at `fs_u = min(2000, floor(sampleRateHz))` Hz (never round up). If `fs_u < 400 Hz`, disable with `SAMPLE_RATE_TOO_LOW`.
   - If `fs_u < nativeRateHz` (including `fs_u = 2000` cap or fractional floor), apply a zero-phase anti-alias low-pass at `0.45 * fs_u` and resample both to `fs_u`; record `method: 'lowpass-linear'`.
   - If `fs_u === nativeRateHz` and samples are already uniformly spaced, do not resample; `method: 'none'`.
   - If `fs_u === nativeRateHz` and spacing is non-uniform, linearly resample onto `fs_u`; `method: 'linear'`.
2. Window `W = 0.5 s`, hop `H = 0.1 s`. A window must lie fully inside one confirmed segment of the selected group (`hover`, `punch-outs`, `split-s`, or `all`). No window crosses segment or run boundaries.
3. Per-window, per-axis inclusion:
   - Peak absolute setpoint in the window `>= 100 deg/s`.
   - No gyro clipping (`|gyro| < 0.98 * full scale`). If `GyroStream.fullScaleDps === null` or `scaleSource === 'unavailable'` (`V-8`), do not claim clean: mark the axis `quality.status = 'degraded'` with `INPUT_SCALE_UNAVAILABLE`. If clipped samples are found, exclude those windows and mark `GYRO_CLIPPING`; if fewer than 3 accepted windows remain, disable the axis with `INSUFFICIENT_ACTIVE_SAMPLES`.
4. For each included window and axis, remove mean, apply a Hann window, compute spectra `X(f)` (setpoint) and `Y(f)` (gyro), and estimate the impulse response with regularized Wiener deconvolution:

```text
H(f) = Y(f) * conj(X(f)) / ( |X(f)|^2 + λ )
λ = 0.01 * max_f |X(f)|^2
h[n] = irfft(H(f))
```

5. Truncate `h[n]` to 0.25 s. The normalized step response is `s[n] = cumulative_sum(h[n]) / cumulative_sum(h[last])`. Discard a window if `|cumulative_sum(h[last])| < 0.2`.
6. Energy-weighted average the accepted step responses per axis. Derive:
   - `delayMs`: first time `s(t) >= 0.10`
   - `riseTimeMs`: time from `s = 0.10` to `s = 0.90`
   - `overshootPct = 100 * max(0, max(s) - 1)`
   - `bandwidthHz`: lowest frequency where `|H(f)| / |H(0)| <= 1/√2`, from the averaged transfer estimate
   - `trackingErrorRmsDps`: RMS of `gyro - setpoint` over included windows
   - `coherence`: magnitude-squared coherence `|S_xy|^2 / (S_xx * S_yy)` averaged over 10–100 Hz; report per axis. If coherence `< 0.5`, set that axis's `quality` to `degraded` with `COHERENCE_BELOW_THRESHOLD`; it is never silently treated as clean.
7. Require at least 3 accepted windows per group for a report; otherwise `null`/disabled with `INSUFFICIENT_ACTIVE_SAMPLES`. Report-level quality aggregates axis issues. `sampleRateHz = fs_u` and `ResampleInfo` (`sourceRateHz`, `targetRateHz`, `method` as in §5) are mandatory.

This is an independent, regularized deconvolution method. It does not copy code or formulas from Betaflight, PIDtoolbox, or any GPL/proprietary implementation.

## 7. Maneuver segmentation hints

Heuristics are **suggestions only** and apply to Full Loop timelines. They read `SetpointStream` (all `deg/s` thresholds below) plus normalized throttle from the session stream (`BlackboxRcCommandStream[3]` post-curve in Full Loop) for throttle-only rules. `RawStickStream` and `rcCommand` axes are never used as `deg/s` thresholds. Without `SetpointStream` (for example, Stick-First), no maneuver hints are produced. Candidates carry `suggestedByHeuristic: true`, `confirmedByPilot: false`, and `heuristicConfidence` in `[0, 1]`. They never overwrite confirmed labels. Thresholds are versioned defaults defined in `dsp-engine` and covered by tests. If throttle normalization is unavailable, throttle-based suggestions (`Hover`, `Slow throttle sweeps`, `Punch-outs`, `Split-S`, `Land`) are skipped with `THROTTLE_UNAVAILABLE`; setpoint-only suggestions (`Snap rolls`, `Snap flips`, `Yaw spins`) may still be emitted.

| Maneuver | Initial heuristic condition (default, configurable) |
| --- | --- |
| `Hover` | `>= 1.5 s` with roll/pitch setpoint p95 `< 40 deg/s`, yaw p95 `< 40 deg/s`, normalized throttle in `[0.15, 0.75]` |
| `Slow throttle sweeps` | `>= 1.5 s` monotonic or near-monotonic throttle sweep; roll/pitch setpoint p95 `< 50 deg/s` |
| `Snap rolls` | roll setpoint pulse `max |roll| >= 300 deg/s`, duration `0.1–0.6 s`, pitch activity low |
| `Snap flips` | pitch setpoint pulse `max |pitch| >= 300 deg/s`, duration `0.1–0.6 s`, roll activity low |
| `Yaw spins` | `|yaw setpoint| >= 200 deg/s` sustained `>= 0.3 s`, roll/pitch p95 `< 100 deg/s` |
| `Punch-outs` | throttle rises by `>= 0.35` within `<= 0.25 s` and stays high `>= 0.5 s`, low roll/pitch |
| `Split-S` | throttle cut plus negative pitch setpoint `<= -150 deg/s` and roll `>= 150 deg/s` within a `1.2 s` window (suggestion only) |
| `Land` | near the end, throttle `< 0.20` for `>= 1.0 s` with low rates; always a suggestion |

If the input rate is too low for a feature, the corresponding suggestion is disabled with a quality reason rather than forced.

## 8. Mechanical Health Check

Inputs: `diff all`/hardware audit, metrics quality, `GyroStream`, `MotorStream` when available, and confirmed labels. The thresholds are **initial defaults** for PR-2/PR-4 calibration; tests must pin the chosen values. The structural policy is normative.

| Check | Evidence | Initial default | Overall effect |
| --- | --- | --- | --- |
| `SIGNAL_VALIDITY` | stream timestamps, parse issues | any non-monotonic time or `> 10%` malformed frames = fail; minor issues = caution | fail/insufficient blocks aggressive rules |
| `LOG_DROPOUTS` | gaps `> max(100 ms, 10 × median frame interval)` | lost-time share `> 5%` or any gap `> 1.0 s` = fail; `> 0.5%` = caution | fail blocks analysis-dependent aggressive rules |
| `GYRO_CLIPPING` | in-flight filtered/unfiltered gyro vs `GyroStream.fullScaleDps` | any axis `>= 0.98 × full scale` in `> 0.1%` of in-flight samples = fail; any sample = caution; missing scale = insufficient-data (never "clean") | fail/insufficient blocks aggressive rules |
| `MOTOR_SATURATION` | `MotorStream`, in-flight samples | any motor `>= 0.98` in `> 2%` of in-flight samples = fail; `> 0.5%` = caution; absent `MotorStream` (no verified normalization, `V-8`) = insufficient-data | fail/insufficient blocks aggressive rules |
| `MOTOR_IMBALANCE` | per-motor mean in confirmed `Hover` (>= 1 s total), `MotorStream` | spread `max - min >= 0.15` = fail; `>= 0.08` = caution; absent data = insufficient-data | fail/insufficient blocks aggressive rules |
| `VIBRATION` | FFT on unfiltered gyro when available, else filtered; in-flight | 40 Hz–`0.45 fs` RMS per axis `> 500 deg/s` = fail; `> 200 deg/s` or narrowband peak prominence `>= 12 dB` = caution | fail blocks aggressive rules |
| `MOTOR_POLES` | `HardwareAudit` from `diff all` | missing = insufficient-data; mismatch vs profile hint = caution | non-pass blocks all aggressive rules |

Profile expectations for `motor_poles` are advisory context: typical `14` for 5-inch builds and `12` for 0702 / 0802 TinyWhoop motors. An unexpected value is reviewed before any RPM-filter advice; it is not itself proof of a wrong configuration.

**Required-check policy for Full Loop:** `SIGNAL_VALIDITY`, `LOG_DROPOUTS`, `GYRO_CLIPPING`, `MOTOR_SATURATION`, `VIBRATION`, `MOTOR_POLES`, and `MOTOR_IMBALANCE` (when Hover is labeled). Missing required evidence produces `insufficient-data`.

**Overall status (Full Loop):** any `fail` -> `fail`; else any `insufficient-data` -> `insufficient-data`; else any `caution` -> `caution`; else `pass`. `aggressiveTuningAllowed` is true only for `scope: 'full-loop'` **and** `status: 'pass'`.

**Stick-First:** `scope: 'stick-first'`. Flight-dynamics checks are not available. The report contains only backup-derived checks (`MOTOR_POLES` from `HardwareAudit`, plus audit diagnostics) and always has `status: 'insufficient-data'`; it never claims mechanical health. `aggressiveTuningAllowed` is always `false` for Stick-First; only safe deltas are allowed.

**Policy:** `status !== 'pass'` blocks all aggressive rules. For the `MOTOR_POLES` caution or insufficient-data state this includes every aggressive rule, including RPM-filter rules. Safe configuration rules remain eligible unless a specific plan blocker applies. An RPM-filter rule additionally requires `motorPolesStatus === 'ok'` and records `RPM_FILTER_MOTOR_POLES` when skipped.

## 9. Tuner rules and hard change-step clamps

### 9.1 Rule pipeline

1. Select the `FirmwareAdapter` from the gated `BetaflightFamily`. Missing firmware gate -> no adapter, no plan.
2. Audit CLI settings and hardware: `HardwareAudit` for both modes; `StickFirstAudit` (all seven `StickFirstAuditItemId` items) for Stick-First. Missing required values -> `MISSING_CLI_VALUE` diagnostic and skip the dependent rule; never assume a default.
3. Evaluate gates: Full Loop requires verified same-session; Stick-First requires backup-tagged mode and non-null `StickFirstAudit`, `StickCaptureRecord`, and `FlightSymptomQuestionnaire` for a plan. Missing backup -> `BACKUP_MISSING` blocker.
4. Compute and attach Mechanical Health. On non-pass, exclude aggressive rules and record a `MECHANICAL_HEALTH_BLOCK` diagnostic. In Stick-First, `scope: 'stick-first'`, `status: 'insufficient-data'`, `aggressiveTuningAllowed: false`.
5. Collect rule proposals from the profile's weight set (`5-inch-racing`, `5-inch-freestyle`, `tinywhoop-1s`). Unknown profile uses no aggressive rules. Stick-First rules are always safe rules; input evidence may reference `stickFirstAudit`, `stickCapture`, and `questionnaire`.
6. Conflict resolution:
   - Explicit safety rules dominate.
   - A rule that cannot be evaluated (missing input, unconfirmed segment, insufficient data) produces no delta and a diagnostic.
   - Among competing proposals for the same CLI key, choose by profile weight; ties keep the old value, emit no delta for that key, and record `CONFLICT_NO_CHANGE` as a diagnostic.
   - One final delta per CLI key.
7. Apply hard clamps to the final numeric proposal.
8. Format CLI tokens using the adapter and key's allowed precision. Generate the CLI and rollback blocks from the final deltas.
9. If a blocker exists, set `writeRecommendationsAllowed: false`, emit empty deltas and empty CLI blocks. Diagnostics remain separate from blockers and never empty a plan that is otherwise allowed.

### 9.2 Hard clamps

These limits are **normative** and apply after conflict resolution. They cannot be relaxed by a rule, profile, or user preference in v0.1. If a proposal exceeds a limit, clamp it toward the old value; if the clamped value equals the old value, emit no delta. When clamped, set `clamped: true`, keep `requestedValue`, and use the matching clamp reason code.

| Target | Hard limit per plan/iteration |
| --- | --- |
| D family: `D`, `D Max`, Base D (`d_min` in 4.5 or `d` in 2025.12+) | `abs(Δ) <= min(4.0, max(1.0, 0.10 * abs(old)))` CLI units |
| Feedforward numeric settings | `abs(Δ) <= min(3.0, max(1.0, 0.10 * abs(old)))` CLI units; the transition safety reset is exempt (always `0`) |
| P and I gains | `abs(Δ) <= min(5.0, max(1.0, 0.08 * abs(old)))` CLI units |
| Low-pass / notch cutoff frequencies in Hz | `old > 0`: `abs(Δ) <= 0.15 * abs(old)`; `old = 0`: re-enabling is a discrete topology change with no numeric step cap, but the new value must be a valid cutoff accepted by the adapter/CLI |
| Filter multipliers and dynamic-notch range bounds | `abs(Δ) <= max(0.05, 0.10 * abs(old))`; bounds cannot cross; 0 is valid if the key allows zero |
| Discrete filter changes (boolean/enum/presence, or cutoff enable from `old = 0`) | at most 1 per axis per plan; cannot be combined with a cutoff increase on the same axis |

Clamping procedure:

```text
cap = cap_for_key(old)
if abs(requested - old) > cap:
  candidate = old + sign(requested - old) * cap
  candidate = quantize_toward_old(candidate)  // adapter/key precision
  new = candidate
  clamped = true
```

- Rounding must move toward the old value so the formatted CLI token never exceeds the cap.
- Rules cannot evade a cap by splitting a change across related keys; each key is clamped and the plan remains one iteration.
- `old = 0` handling:
  - D / feedforward / P / I: the `max(1.0, ...)` floor applies, so an initial change up to the listed floor is allowed.
  - Filter multipliers/ranges: the `max(0.05, ...)` floor applies.
  - Cutoff frequencies: enabling a filter from `0` is exempt from the numeric percentage cap, counts as the single discrete topology change for that axis, and must use a cutoff valid for the adapter/CLI. A second discrete filter change on the same axis is rejected.
- Every clamp is covered by boundary tests: exactly at cap, one step over cap, `old = 0` for D/feedforward/P/I, multiplier/range, cutoff enable (allowed once, second discrete change rejected), sign changes, and decimal formatting.

### 9.3 Feedforward conflict rule

- `feedforward_jitter_factor` is active when its value is finite and `> 0`. `0` is valid and means inactive.
- When it is active and `feedforward_transition` is present with a non-zero value, emit a delta setting `feedforward_transition = "0"` with reason `FF_TRANSITION_RESET_FOR_JITTER`.
- This is the only safety reset exempt from the feedforward step cap.
- If either key is missing, do not assume a default. Emit `MISSING_CLI_VALUE` and no forced transition reset.
- The documented defaults (`7`, `0`, etc.) are never used to fill missing runtime values.

### 9.4 CLI and rollback blocks

- Format: one `set <key> = <raw token>` per line, LF line endings, in delta order. No comments, no `save`, no automatic execution.
- `rollbackCliBlock` sets each changed key back to its exact `oldValue` token.
- Enum values use their raw token (for example `2_POINT`). Zero is emitted as `0`.
- If `writeRecommendationsAllowed` is false, both blocks are empty.

## 10. Test pack

Tests use Vitest with deterministic synthetic inputs. Every test name should reference the invariant or requirement it protects.

### 10.1 PR-0 (this scaffold)

- Workspace packages resolve and build; web app builds; package smoke tests run.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm check:gpl` pass.
- `check:gpl` rejects a tracked text file containing a copyleft SPDX expression (including combined expressions such as `MIT OR GPL-3.0-only`), a GPL version shorthand, a GNU Affero/Lesser token, or a GNU copyleft license header; only `LICENSE` and the gate script/tests are excluded.
- `check:gpl` allows legitimate mentions of `betaflight` in adapters, enums, docs, and identifiers.
- CI installs with a frozen lockfile and runs all five gates.

### 10.2 PR-1 — `bb-parser`

- Version gate: accepts `4.5.x`, `2025.12.x`, `2026.12.x`; rejects `4.4.x`, `4.6.x`, `2026.06`, missing, and malformed versions before any key mapping.
- Raw CLI snapshot: line preservation, SHA-256 of exact raw text, `0` values preserved, missing keys remain `null`.
- `diff all` identity extraction: `craft_name`, `build_date`, `git_hash`; missing values stay `null`.
- Same input yields identical parse results across arbitrary chunk boundaries (including 1-byte chunks).
- Event order: `header` first on success; rejected version emits a single terminal `error` with no `header`/`batch`/`summary`; `summary` is last on success.
- Two synthetic fixtures load and parse end to end; raw header/field names are retained.
- Version-gate failure through the Worker returns an `error` response and emits no batches.
- Worker protocol: at most two unacknowledged chunks, transfer list detaches main-thread buffers, cancel releases work.
- 100 MB generated stream: bounded retained memory and no full main-thread copy; test method in section 11.

### 10.3 PR-2 — `dsp-engine`

- FFT: a known sine produces a peak at the expected frequency within one bin; amplitude/PSD tolerance; Parseval check on synthetic data; Hann/Welch scaling; `N_fft` selection; `ResampleInfo` method `none`/`linear`/`lowpass-linear` with anti-alias low-pass when `fs_u < nativeRateHz`, including a uniformly sampled fractional native rate such as `500.5 Hz -> fs_u 500`, `method: 'lowpass-linear'`.
- FFT missing-data paths: `fullScaleDps === null` or `scaleSource === 'unavailable'` computes the FFT and marks quality `degraded` with `INPUT_SCALE_UNAVAILABLE`; no `GyroStream` emits no report and sets `DspReport.quality` disabled with `INPUT_STREAM_UNAVAILABLE`.
- FFT groups: `Hover`, `Punch-outs`, `Split-S` windows never cross group or segment boundaries.
- Step Response: synthetic first-order/second-order plants recover expected delay, rise time, overshoot, and monotonicity within tolerance; low-coherence and clipped windows degrade correctly; per-axis `quality` and report `ResampleInfo`/`sampleRateHz` are populated; `399.6 Hz` floors to `399 Hz` and is disabled with `SAMPLE_RATE_TOO_LOW`.
- Step Response missing-input path: missing `SetpointStream` or `GyroStream` yields `DspReport.stepResponse === null` and adds `INPUT_STREAM_UNAVAILABLE` to `DspReport.quality` without removing an available FFT.
- `GyroStream.fullScaleDps === null` degrades Step Response clipping quality with `INPUT_SCALE_UNAVAILABLE`; unknown gyro scale never produces a clean clipping result.
- Hints: each of the 8 maneuvers gets a candidate on the synthetic test pack; all candidates have `suggestedByHeuristic: true`, `confirmedByPilot: false`; confirmed labels are never overwritten; without `SetpointStream` no hints are produced; missing throttle skips throttle-based hints with `THROTTLE_UNAVAILABLE`.
- Mechanical Health: each check boundary (pass/caution/fail/insufficient) and overall aggregation; `aggressiveTuningAllowed` is true only for `scope: 'full-loop'` + `pass`; Stick-First reports are always `scope: 'stick-first'`, `status: 'insufficient-data'`, `aggressiveTuningAllowed: false`; missing gyro full scale or `MotorStream` yields `insufficient-data`.

### 10.4 PR-3 — `stick-capture`

- Continuous-time invariance: same synthetic stick motion sampled at 100, 200, and 500 Hz (uniform and jittered timestamps) yields `CPR`, `CMV`, `MDI` within stated tolerance.
- `CPR` center-band edge cases: empty center band -> disabled; exact band boundary; P90 weighting.
- `CMV` active threshold, zero-motion input, invalid intervals; `60 Hz` capture keeps value but `quality.status = 'degraded'` and tremor disabled.
- `MDI`: 0%, 100%, mixed band usage, insufficient active time.
- Tremor: known 8 Hz oscillation detectable at 100 Hz; disabled at 60 Hz; edge trimming; duration threshold; high `effectiveRxRateHz` with `sampleRateHz < 100` disabled with `SAMPLE_RATE_TOO_LOW`.
- Throttle curve: pre- vs post-throttle-curve phase labeling; 20 bins; quantiles.
- `Roll+Yaw`: α = 0, 45°, 60°, 90°; basis orthonormality; norm preservation; pure camera roll inverse; `camera_angle = 0` valid; `angleSource` provenance `cli-backup` vs `user`; with `SetpointStream`, missing/invalid angle returns a disabled metric object with `cameraAngleDeg: null` and `MISSING_CAMERA_ANGLE` / `INVALID_CAMERA_ANGLE`; without `SetpointStream`, `cameraRollYaw` is `null`. Sign validation remains `[VERIFY] V-7`.
- RX update detection: 500 Hz log with 250 Hz updates -> `effectiveRxRateHz ≈ 250`; 500 Hz log with 500 Hz updates -> `RX_RATE_AT_OR_ABOVE_LOG_RATE`; sparse updates -> `TOO_FEW_UPDATES`; gaps excluded; raw-value tuple change includes `rcCommand[3]`.
- `scale === null` or `scale.verified !== true` disables normalized metrics and throttle curve with `INPUT_SCALE_UNAVAILABLE`; raw values and RX detection still work.
- `StickCaptureRecord` validation: all column lengths equal `sampleCount`, finite values, monotonic `timeS`, conversion to `RawStickStream` round-trips; a 60 Hz capture degrades CMV and disables tremor as specified.

### 10.5 PR-4 — `tuner-rules`

- Adapters: BF 4.5 vs 2025.12 vs 2026.12+ D-term alias matrix; `baseD`/`peakD` never swapped; one present + one missing field returns a `DTermSettings` with the missing field `null` and keeps the present raw value.
- Feedforward keys: exact CLI names, ranges, zero handling; BF 2025.12+ yaw-hold keys read only when present; missing values -> no default, `MISSING_CLI_VALUE`.
- FF conflict: active jitter + non-zero transition -> `"0"` delta; jitter `0` -> no forced reset; missing either key -> diagnostic, no reset.
- Same-session gate matrix: verified; every identity-field mismatch; firmware mismatch; missing identity; one-sided missing; whitespace trim rules (internal spaces preserved); Stick-First not-applicable. Full Loop writes blocked unless `verified`.
- Mechanical Health policy: non-pass excludes aggressive rules and records a `MECHANICAL_HEALTH_BLOCK` diagnostic; `MOTOR_POLES` caution/insufficient excludes all aggressive rules including RPM-filter rules, and RPM-filter rules additionally require `motorPolesStatus === 'ok'` with `RPM_FILTER_MOTOR_POLES` when skipped. Stick-First health is always insufficient-data, false aggressive.
- Conflict resolver: deterministic tie behavior; one delta per key; conflicting rule -> `CONFLICT_NO_CHANGE` diagnostic; plan may be allowed with diagnostics and zero deltas.
- Hard clamps: every row and boundary; exactly at cap; over cap -> clamped; `old = 0` for D/FF/P/I/multipliers/cutoff enable (one allowed, second discrete rejected); negative direction; decimal formatting never exceeds cap; `clamped`/`requestedValue` flags.
- Plan invariants: blocked plan has empty deltas and CLI blocks and non-empty blockers; diagnostics do not block; one delta per key; rollback restores exact old tokens; `oldValue = "0"` stays `"0"`; CLI formatting uses LF.
- Stick-First flow: backup-only, no log required, no aggressive deltas; `sameSession.status = 'not-applicable-stick-first'`; complete plan requires non-null `stickFirstAudit`, `stickCapture`, and `questionnaire`.
- Hardware / Stick-First audit: `StickFirstAudit` contains exactly one item for each of `firmware-version`, `rpm-filters`, `motor-poles`, `dyn-idle`, `thrust-linear`, `vbat-sag-compensation`, `yaw-spin-recovery`; adapter-resolved keys per family; missing items keep raw null and `MISSING_CLI_KEY`; `motor_poles` expected/unknown/missing and advisory status.
- Questionnaire: duplicate symptom ids/goals rejected; empty answers valid; JSON-safe capture and questionnaire round-trip through `PilotTuneProjectV1`.

### 10.6 PR-5 — `apps/web`

- Browser journey: load `diff all` + fixture log -> gate result visible -> confirm/edit heuristic labels -> confirm manual labels -> report -> copy CLI (stub clipboard) -> export JSON -> import JSON.
- Unsupported version, identity mismatch, low-rate stick capture, and mechanical health failure show explicit blocking/degraded UI states.
- JSON round-trip including Stick-First `stickFirstAudit`, `stickCapture`, and `questionnaire`; unsupported `schemaVersion` rejected without replacing state; incomplete Stick-First plan inputs rejected.
- Offline: app shell loads after first load; no runtime network requests (test asserts no external requests).
- Accessibility and responsive checks: keyboard-only path, focus visibility, mobile and desktop viewports.
- Clipboard action does nothing without a user gesture; no auto-write UI path exists in v0.1.
- `fc-client` is not present in the production runtime dependency graph for v0.1.

### 10.7 PR-6 — binary Blackbox decoder (`bb-parser`)

- Binary `.bbl` / `.bfl` fixtures for BF 4.5 and 2026.12 decode end to end: header first, `summary` last, no issues on clean logs, exact per-column equality against the generator value plan.
- Family gate: each fixture reports its own family; an unsupported revision produces one terminal `VERSION_UNSUPPORTED` error with no header, batch, or summary.
- Multi-session `.bbl`: two header events, inter-session bytes reported and skipped, batches keep one global `startIndex`.
- Chunk invariance: identical events for 1-byte, 3-byte, 997-byte, and multi-KiB chunks.
- Auto-detect: `Field I name:` routes to the binary decoder, `Field names:` to the text decoder, and each delegate result equals a direct call.
- Damage and truncation: a corrupted frame is reported (`MALFORMED_FRAME`) with a documented resync attempt, a cut tail keeps complete frames and reports `DROPPED_FRAME`, and an unknown event code triggers resync rather than silent continuation.
- 32-bit microsecond time wrap is carried forward as absolute time.
- Encoder/decoder agreement for every supported encoding: `SIGNED_VB`, `UNSIGNED_VB`, `NEG_14BIT` (including zero, not `-0`), `TAG8_8SVB` (bitmap and single-field form), `TAG2_3S32` (all four documented modes and 32-bit edges), `TAG8_4S16` (mixed sizes, odd-nibble pad, documented example bytes).
- Rejected encodings/predictors produce a typed `FIELD_MAPPING_UNAVAILABLE` diagnostic; no field is guessed.
- Opt-in `pnpm test:real` with `PILOTTUNE_REAL_LOGS` parses local real logs in place (header + summary + non-zero frames). It is skipped when the variable is unset; no real log is committed. `V-3` remains open until documented per family.

## 11. Large-log performance test method

- Generate a synthetic stream with a deterministic generator, total size 100 MB, valid headers, and repeated frames. Generate into the OS temp directory; never commit it.
- Feed the file in 1 MiB slices through the Worker protocol. Assert:
  - max unacknowledged chunks `<= 2`;
  - main-thread buffer is detached after transfer;
  - parsed frame count matches the synthetic source;
  - retained main-thread structures remain bounded (no array proportional to all decoded samples);
  - the job completes within a generous CI budget (for example 60 s on a standard runner), with no strict micro-benchmark timing.
- Run the same test with 1-byte/odd chunk boundaries on a small fixture to exercise line splitting.

## 12. Traceability to `[VERIFY]`

| ID | Test / evidence required before the dependent behavior ships |
| --- | --- |
| V-1 | PR-4 / v0.2+: exact Autotune 2026.12 CLI names verified against source/docs and a CLI dump; no names hard-coded before this |
| V-2 | PR-4 / v0.2+: chirp `debug_mode`, segment fields, and completion flag verified on a synthetic + real 2026.12 log |
| V-3 | PR-1 / PR-6: header-field delta fixtures for 4.5 and 2026.x; raw field names retained; unknown layouts rejected rather than guessed. PR-6 adds binary fixtures and an opt-in real-log run (`pnpm test:real`) |
| V-4 | PR-1 / PR-2: upstream `blackbox-log` 2025.12+/2026.12 support confirmed (PR #168) and tested behind `IBlackboxParser` |
| V-5 | PR-5 / v0.2: browser/device matrix for Gamepad/WebHID measured rates; WebSerial on installed Android Chrome PWA is v0.2 |
| V-6 | Before publishing the repo/package: direct search on github.com and npmjs.com by the owner |
| V-7 | PR-3: simulation and signed real-log validation of the `p_cam` / `r_cam` signs; update tests and ADR-003 |
| V-8 | PR-1 / PR-3: verify raw-to-standard scale sources for target families: `rcCommand[0..3]` full-scale/throttle min-max, gyro full-scale, motor output normalization; until verified, emit `INPUT_SCALE_UNAVAILABLE` / insufficient-data, never guessed scale |
| V-9 | PR-14: confirm the exact Betaflight throttle-curve formula and `thr_hover` semantics (2025.12+ / 2026.12+) against public docs and a real curve dump; until then the preview is documented as an approximation and the hover marker is labeled `[VERIFY]` |
