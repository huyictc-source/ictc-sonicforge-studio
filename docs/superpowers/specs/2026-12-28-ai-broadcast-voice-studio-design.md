# SONICFORGE v2 — AI Broadcast & MC Voice Studio Design Spec

**Date:** 2026-12-28  
**Project:** `SONICFORGE — Pro Audio FX Studio` (`d:\Du_an\Audio effect`)  
**Status:** Draft — Pending User Approval

---

## 1. Intent & Why

The user wants to upgrade **SONICFORGE** into a comprehensive, AI-assisted **Broadcast & MC Voice Studio** tailored for making their own voice sound **warm, full-bodied, loud, crystal-clear, and studio-grade**—like a professional MC, radio/TV announcer, or broadcast podcaster—with intuitive controls to dial effect intensity up or down, while retaining full pro-level rack control.

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. **True Client-Side AI Noise Suppression**: Remove fan, AC, keyboard, and room hum in real time (and during offline WAV export) using an `AudioWorklet` neural network (`@sapphi-red/web-noise-suppressor` / RNNoise WASM) with a smooth **AI Clean Strength (0–100%)** control.
2. **AI Voice Doctor (1-Click Voice Analysis & Auto-Mastering)**: Analyze 3–5 seconds of the user's loaded audio or live microphone speech (measuring Low/Mid/High spectral balance, noise floor, 5–9 kHz sibilance energy, dynamic range, and Integrated LUFS), display a plain-Vietnamese diagnosis, and automatically tune the entire 9-module FX chain toward a chosen broadcast style:
   - **Phát thanh viên (VTV / Radio)**: Deep authoritative chest warmth, controlled dynamics, crisp diction, zero harshness.
   - **MC Sự kiện (Sôi động / Uy lực)**: Punchy presence, tight compression, energetic upper-mid clarity.
   - **Podcast Ấm áp (Close-Mic)**: Intimate warm low-end, gentle glue compression, subtle studio room air.
   - **Đọc sách / Thuyết minh (Tự nhiên)**: Clean transparent denoiser, gentle de-essing, smooth natural leveling.
3. **Broadcast-Grade Vocal DSP Modules**:
   - **De-Esser**: Split-band dynamic compression targeting sibilant consonants (`S`, `X`, `Tr`, `Ch`) in the 4.5–9.5 kHz range so vocal brightness never sounds piercing.
   - **Vocal Exciter & Chest Warmth**: Dual-band harmonic enhancer—adds rich chest resonance (100–220 Hz) and silky broadcast "air" (>7 kHz) without muddying the midrange.
4. **Broadcast Macro Strip (Intuitive Intensity Control)**:
   - Four high-level macro controls (**Độ sạch AI**, **Độ ấm**, **Độ rõ**, **Độ uy lực**) plus a global **FX Intensity (0–100%)** slider that smoothly scales the active effect depth from subtle/natural to full broadcast radio—synchronized bidirectionally with the 9-module Pro Rack below.
5. **Broadcast Loudness (LUFS) & Quick Waveform Editing**:
   - Real-time **K-weighted Short-Term & Integrated LUFS** readout (ITU-R BS.1770-4 approximation) + 1-click **Normalize to -16 LUFS (Podcast/Broadcast)** or **-14 LUFS (YouTube/Streaming)**.
   - Non-destructive-feeling Waveform editing with **Undo/Redo** stack: **Trim to Loop/Selection**, **Fade In**, **Fade Out**.
   - **Interactive Parametric EQ Canvas**: Drag the 4 colored band nodes directly on the EQ graph to adjust frequency and gain visually (FabFilter Pro-Q style).

### Non-Goals
- No backend server, user accounts, or mandatory cloud API keys.
- No multi-track DAW timeline (keep the fast, focused single-voice/audio workstation flow).
- No neural voice cloning / voice-to-voice resynthesis (heavy multi-GB GPU models).

### Anti-Goals
- **Over-processed / robotic voice**: AI Denoise and Exciter must default to musical, natural wet/dry blends and allow instant intensity dialing.
- **Audio glitches or mic feedback**: Adding `AudioWorklet` RNNoise must not break playback or cause clicks when toggling; graceful fallback to Noise Gate + Filter if `AudioWorklet` fails to load.
- **Cluttered UI**: The Broadcast Macro Strip + AI Voice Doctor should feel like a cohesive upper console deck, not a pile of bolted-on widgets.

## 3. Constraints
- **Platform**: Vite + React 19 + TypeScript + Web Audio API (existing codebase in `d:\Du_an\Audio effect`).
- **AudioContext Sample Rate**: Prefer `48000 Hz` when initializing `AudioContext` so RNNoise WASM processes 480-sample (10 ms) frames natively with minimal resampling.
- **Offline WAV Export Parity**: Exported `.wav` files must apply the exact active chain (including De-Esser, Vocal Exciter, LUFS makeup gain, and—when enabled—AI RNNoise).
- **Zero-error build & lint**: Must pass `tsc -b`, `vite build`, and `oxlint` cleanly.

## 4. Approaches Considered

1. **Approach A (Chosen): 100% Client-Side AI Broadcast Voice Suite**
   - Uses `@sapphi-red/web-noise-suppressor` (RNNoise WASM in `AudioWorklet`) + local DSP spectral AI Voice Doctor + De-Esser + Vocal Exciter + Broadcast Macro Strip + LUFS Metering/Normalize + Waveform Trim/Fade/Undo + Interactive EQ.
   - *Why chosen*: Zero API keys, zero latency to external servers, works offline, privacy-preserving, directly solves the user's MC/Announcer voice goal.
2. **Approach B: Hybrid Client DSP + Cloud LLM (Gemini API) Sound Director**
   - Adds natural-language prompt tuning via cloud API.
   - *Trade-off*: Requires user API key management, internet dependency, and per-call cost.
3. **Approach C: Pure DSP + Waveform Editor (No AI WASM)**
   - Faster to build, but lacks neural noise suppression and 1-click AI Voice Doctor analysis.

## 5. Architecture & Technical Design

### 5.1 Upgraded Signal Chain (9 Modules)
Default broadcast-optimal order (still fully reorderable via the Signal Chain bar):
```
Input (File / Live Mic)
  → 1. AI Denoise (RNNoise WASM AudioWorklet + Wet/Dry Blend)
  → 2. Noise Gate & Filter (HPF/LPF + RMS Gate)
  → 3. Parametric 4-Band EQ (Interactive Drag-and-Drop Graph)
  → 4. De-Esser (Split-Band Sibilance Dynamics 4.5–9.5 kHz)
  → 5. Dynamics Compressor (Broadcast Leveling + GR Meter)
  → 6. Vocal Exciter (Chest Warmth 120Hz + Broadcast Air 8kHz)
  → 7. Analog Saturation (Tape / Tube / Fuzz / Bitcrush)
  → 8. Stereo Chorus
  → 9. Ping-Pong Delay & Convolution Reverb (kept as 2 separate modules: Delay + Reverb = 10 total? Let's keep 9 clean modules!)
```
*Builder Call*: We currently have 7 modules (`gate`, `eq`, `compressor`, `saturation`, `chorus`, `delay`, `reverb`). Adding `aiDenoise`, `deEsser`, and `exciter` makes **10 modular FX units** in total—each independently bypassable, reorderable, and resettable. To keep the rack scannable, we will add a quick Rack Filter pill (`Tất cả (10)` | `Giọng nói / Broadcast` | `Sáng tạo / Không gian`) so MC/Announcer users can focus on the 6 vocal/broadcast modules (`AI Denoise`, `Gate`, `EQ`, `De-Esser`, `Compressor`, `Exciter`) or view all 10 at any time!

### 5.2 New DSP Modules Specification

1. **AI Denoise (`aiDenoise`)**
   - Uses `@sapphi-red/web-noise-suppressor` (`RnnoiseWorkletNode`, `loadRnnoise`) with Vite `?url` imports for `rnnoiseWorklet.js`, `rnnoise.wasm`, and `rnnoise_simd.wasm`.
   - Parallel Wet/Dry blend (`strength`: `0.0` to `1.0`) so users can dial from subtle room taming (50–70%) to maximum noise removal (100%).
   - Lazy-loaded on AudioContext initialization with a status indicator (`AI READY` / `LOADING` / `FALLBACK`). If unavailable, falls back to a smooth spectral-cleanup bandpass + gentle expander so the module never errors.
   - Supported in `OfflineAudioContext` WAV export as well.

2. **De-Esser (`deEsser`)**
   - Split-band Web Audio topology:
     - `lowBand`: Lowpass at `frequency` (default 6200 Hz) passes untouched.
     - `highBand`: Highpass at `frequency` feeds a fast `DynamicsCompressorNode` (`attack: 0.002s`, `release: 0.06s`, `ratio: 6`, controllable `threshold` `-45` to `-10 dB`) + adjustable `amount` (`0–100%`) so only harsh sibilant peaks get attenuated, then recombined with `lowBand`.
   - Exposes live sibilance reduction telemetry (`deEsserReductionDb`) in the module header.

3. **Vocal Exciter & Chest Warmth (`exciter`)**
   - Parallel 3-path harmonic enhancer:
     - **Dry Path**: Main voice signal.
     - **Chest Warmth Path**: Bandpass (`100–220 Hz`) → soft warm `WaveShaperNode` (2nd-order even harmonics) → `warmth` gain (`0–100%`).
     - **Broadcast Air Path**: Highpass (`7500 Hz`) → subtle asymmetric `WaveShaperNode` → `air` gain (`0–100%`).
   - Controls: `Warmth (%)`, `Air / Clarity (%)`, `Warm Freq (Hz)`, `Mix (%)`.

### 5.3 Deep 3-Layer AI Architecture

To make AI a first-class, genuinely useful core of **SONICFORGE** (both offline out-of-the-box and optionally cloud-enhanced), we structure AI into three cooperating layers:

#### Layer 1 — Real-Time Neural Audio & Adaptive AI (`AudioWorklet` + DSP)
1. **Neural Noise Suppression (`AI Denoise`)**:
   - Real GRU recurrent neural network (`@sapphi-red/web-noise-suppressor` — RNNoise WASM inside `AudioWorklet` at 48 kHz) with smooth Wet/Dry `Strength (0–100%)` and graceful fallback.
2. **AI Vocal Rider (Smart Auto-Leveler)**:
   - Continuously tracks speech RMS/LUFS only during active speech (ignoring pauses/silence so room noise is never boosted) and smoothly rides gain in real time to keep the MC/announcer's voice locked near **-16 LUFS** (toggleable `AI Auto-Level` button + live Rider Gain dB indicator).
3. **AI Auto-Trim Dead Air (Smart Silence Cutter)**:
   - Analyzes loaded/recorded voice buffers with adaptive noise-floor + speech-envelope detection to automatically trim long dead-air pauses (>0.45s, keeping natural 0.12s breath padding + 15ms cosine crossfades) in 1 click, with full Undo/Redo support.

#### Layer 2 — AI Voice Doctor & Pitch-Adaptive Mastering (`src/audio/voiceDoctor.ts`)
- **Input**: Loaded `AudioBuffer` (instant) OR a **4-second Live Mic Calibration** with countdown progress bar.
- **6-Dimension Voice Fingerprint**:
  1. **Fundamental Pitch & Voice Register** (YIN autocorrelation pitch detector → classifies *Nam Trầm / Nam Trung / Nữ Trầm / Nữ Sáng* and exact fundamental Hz).
  2. **Integrated LUFS & True Peak** (ITU-R BS.1770-4 K-weighting).
  3. **Noise Floor (dBFS)** (10th-percentile windowed RMS).
  4. **6-Band Spectral Energy Profile** (Sub `<80Hz`, Chest Warmth `100–250Hz`, Boxiness/Mud `250–500Hz`, Presence `2–4.5kHz`, Sibilance `5–9kHz`, Air `>10kHz`).
  5. **Peak Sibilance Frequency** (finds the user's exact harsh `S/X` frequency between 5–9 kHz to aim the De-Esser precisely).
  6. **Broadcast Readiness Score (0–100)** + plain-Vietnamese diagnostic bullets & actionable mic/speaking coaching tips.
- **Pitch-Adaptive Auto-Mastering**:
  - Dynamically sets EQ Low Shelf & Mud-Cut frequencies based on the user's detected fundamental pitch, tunes De-Esser to their exact sibilance peak, sets AI Denoise strength from measured noise floor, and targets **-16 LUFS** according to the selected style (**Phát thanh viên VTV/Radio**, **MC Sự kiện**, **Podcast Ấm áp**, **Thuyết minh / Đọc sách**).

#### Layer 3 — AI Sound Director (Natural Language Assistant — `src/audio/aiDirector.ts`)
- Interactive **AI Đạo diễn Âm thanh** drawer/panel where users type requests in natural Vietnamese (or click quick prompt chips like *"Ấm như phát thanh viên VTV"*, *"Bớt chói âm S"*, *"Giọng to rõ hơn cho MC"*, *"Giảm vang & nghẹt mũi"*).
- **Zero-Key Local Semantic Engine (Always Available)**: Parses Vietnamese & English acoustic intent + combines it with the user's current Voice Fingerprint & FX state to apply precise, incremental DSP adjustments and explain *why* each knob moved.
- **Optional Gemini API Upgrade**: Settings toggle where users can optionally paste a Gemini API key (stored only in browser `localStorage`) to route prompts + measured Voice Fingerprint JSON to `gemini-2.5-flash` for bespoke natural-language sound engineering & vocal coaching.

### 5.4 Broadcast Macro Strip & FX Intensity
- Compact horizontal console strip positioned right above the Signal Chain bar (collapsible if desired):
  - **AI Voice Doctor** button + 4 Broadcast Style quick pills (`Phát thanh viên`, `MC Sự kiện`, `Podcast Ấm`, `Thuyết minh`).
  - **4 Macro Sliders** (0–100%):
    - **AI Clean** → adjusts `aiDenoise.strength` + `gate.threshold`
    - **Độ ấm (Warmth)** → adjusts `exciter.warmth` + `eq.lowGain`
    - **Độ rõ (Clarity)** → adjusts `eq.highMidGain` + `exciter.air` + `deEsser.amount`
    - **Uy lực (Punch)** → adjusts `compressor.threshold/ratio/makeup`
  - **FX Intensity (0–100%)**: Global wet/effect depth multiplier (interpolates between neutral clean settings and the current FX preset/rack settings) so the user can dial the entire broadcast sound up or down with a single control.

### 5.5 LUFS Metering, Normalization & Waveform Quick Editing (`src/audio/bufferEditor.ts`)
- **StereoMeter upgrade**: Adds a live **Short-Term LUFS** readout (K-weighted) alongside Peak dBFS, plus a **-16 LUFS / -14 LUFS** Auto-Normalize button in the Waveform toolbar.
- **Waveform Quick Editor** (operates on `AudioBuffer` with an **Undo / Redo** stack of up to 15 states):
  - **Trim**: Crop audio to the current Shift+drag Loop selection.
  - **Fade In / Fade Out**: Smooth cosine fade (0.4s or selection edges).
  - **Normalize (-16 LUFS / -14 LUFS)**: Measures Integrated LUFS of the buffer and scales gain cleanly with -1.0 dBTP peak protection.
- **Interactive Parametric EQ (`EqCurveCanvas.tsx`)**:
  - Pointer drag directly on the 4 band handles (`Low`, `Low-Mid`, `High-Mid`, `High`) updates frequency (X-axis, log scale) and gain (Y-axis, -18 to +18 dB) in real time, with hover cursor and live tooltip.

### 5.6 Factory Broadcast Presets
Update `src/audio/presets.ts` with dedicated Vietnamese/Broadcast-ready presets:
1. `Phát thanh viên VTV / Radio`
2. `MC Sự kiện — To rõ & Uy lực`
3. `Podcast Studio — Ấm & Gần gũi`
4. `Thuyết minh / Đọc sách — Tự nhiên`
5. `Livestream Khử ồn Mạnh (AI Clean)`
6. Plus existing creative presets (`Warm Analog Vocal`, `Lo-Fi Cassette Tape`, `Arena Hall`, `Cyberpunk Bitcrush`, `Init — Clean`).

---

## 6. Builder Decisions Made (For Your Review)
- **Rack organization**: With 10 total modules, I added a 1-click Rack Filter (`Giọng nói / Broadcast` vs `Tất cả (10)` vs `Không gian / Sáng tạo`) defaulting to `Giọng nói / Broadcast` when Broadcast mode/preset is active, so the screen stays focused and uncluttered.
- **AudioContext sample rate**: Upgraded to `48000 Hz` for native RNNoise compatibility.
- **LUFS calculation**: Pure TypeScript ITU-R BS.1770-4 K-weighting implementation (zero extra WASM overhead, exact for both live short-term readout and offline buffer normalization).
