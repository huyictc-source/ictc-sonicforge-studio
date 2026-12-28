# SONICFORGE v2 — AI Broadcast & MC Voice Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade SONICFORGE into a 3-layer AI-powered Broadcast & MC Voice Studio with real-time RNNoise WASM neural denoising, AI Voice Doctor pitch-adaptive auto-mastering, AI Vocal Rider, AI Dead-Air Silence Trimmer, De-Esser, Vocal Exciter, Broadcast Macro & FX Intensity controls, LUFS metering/normalization, interactive drag-and-drop EQ, and a Vietnamese AI Sound Director (local NLU + optional Gemini API).

**Architecture:** All real-time audio processing runs inside a 48 kHz Web Audio API graph (`src/audio/AudioEngine.ts`) with a lazy-loaded `RnnoiseWorkletNode` (`@sapphi-red/web-noise-suppressor`) and graceful fallback. Buffer analysis/editing (`bufferEditor.ts`, `voiceDoctor.ts`) and semantic/Gemini prompt reasoning (`aiDirector.ts`) live in pure TypeScript modules decoupled from React UI components (`BroadcastConsole.tsx`, `AiDirectorDrawer.tsx`, `EqCurveCanvas.tsx`, `WaveformStage.tsx`, `FxRack.tsx`, `StereoMeter.tsx`).

**Tech Stack:** React 19, TypeScript, Vite 8, Web Audio API (`AudioWorklet`, `OfflineAudioContext`), `@sapphi-red/web-noise-suppressor` (RNNoise WASM), `lucide-react`.

**Spec:** [2026-12-28-ai-broadcast-voice-studio-design.md](file:///d:/Du_an/Audio%20effect/docs/superpowers/specs/2026-12-28-ai-broadcast-voice-studio-design.md)

## Global Constraints

- **Sample Rate:** Initialize `AudioContext({ sampleRate: 48000 })` for native 480-sample (10 ms) RNNoise processing.
- **Zero-Key Default:** Every AI feature (AI Denoise, AI Vocal Rider, AI Dead-Air Trim, AI Voice Doctor, AI Sound Director) must work 100% locally with zero API keys; Gemini API is strictly an optional upgrade stored only in `localStorage`.
- **Offline WAV Parity:** `renderProcessedWav()` must apply all active modules including `aiDenoise`, `deEsser`, and `exciter`.
- **Quality Gate:** `npm run build` (`tsc -b && vite build`) and `npm run lint` (`oxlint`) must exit 0 with 0 errors and 0 warnings.

## Review Focus

- **AudioWorklet / WASM load failure:** If RNNoise WASM fails to load (unsupported browser or offline context error), `AudioEngine` must silently fall back to pass-through/spectral cleanup with status `'fallback'` instead of crashing playback.
- **Silent or ultra-short buffer in AI Voice Doctor / Dead-Air Trim:** Analyzing a 0-energy or <0.5s buffer must never produce `NaN`/`Infinity` LUFS or an empty 0-sample trimmed buffer.
- **Macro / FX Intensity vs Manual Rack edits:** Adjusting `FX Intensity (0–100%)` must scale active FX cleanly without corrupting stored base parameters when dialed down to 0% and back up.
- **Live Mic 4-second AI Voice Check:** Clicking AI Voice Doctor in Mic mode must cleanly request/reuse mic, record 4s, analyze without breaking live routing, and restore normal mic state.
- **Invalid or expired Gemini API key in AI Sound Director:** Network or HTTP 401/429 errors must gracefully fall back to the local Vietnamese Semantic Audio Engine with a clear status note.

---

### Task 1: Install RNNoise WASM & Upgrade Types and Broadcast Presets

**Files:**
- Modify: `package.json` (install `@sapphi-red/web-noise-suppressor`)
- Modify: `src/audio/types.ts`
- Modify: `src/audio/presets.ts`

**Interfaces:**
- Produces:
  - `FxModuleId` union expanded to 10 modules: `'aiDenoise' | 'gate' | 'eq' | 'deEsser' | 'compressor' | 'exciter' | 'saturation' | 'chorus' | 'delay' | 'reverb'`
  - `AiDenoiseParams`, `DeEsserParams`, `ExciterParams`, `BroadcastStyle`, `VoiceFingerprint`, `RackFilter`, `AiDirectorMessage`, `MeterData` (with `lufsShortTerm`, `deEsserReductionDb`, `vocalRiderGainDb`, `aiDenoiseStatus`)
  - `FACTORY_PRESETS` starting with 5 Vietnamese Broadcast/MC presets + existing creative presets

- [ ] **Step 1:** Run `npm install @sapphi-red/web-noise-suppressor` and verify the package exports `rnnoiseWorklet.js`, `rnnoise.wasm`, and `rnnoise_simd.wasm`.
- [ ] **Step 2:** Update `src/audio/types.ts` with all new module types, `DEFAULT_CHAIN_ORDER` (10 modules in broadcast-optimal order), `FX_MODULE_META`, `VoiceFingerprint`, `BroadcastStyle`, `RackFilter`, and extended `MeterData`.
- [ ] **Step 3:** Update `src/audio/presets.ts` with `DEFAULT_FX_PARAMS` for all 10 modules and 5 flagship Broadcast/MC Factory Presets (`Phát thanh viên VTV / Radio`, `MC Sự kiện — To rõ & Uy lực`, `Podcast Studio — Ấm & Gần gũi`, `Thuyết minh / Đọc sách`, `Livestream AI Clean`) plus existing creative presets.
- [ ] **Step 4:** Verify `npx tsc --noEmit` passes on `types.ts` and `presets.ts`.

---

### Task 2: Buffer DSP Editor, ITU-R BS.1770-4 LUFS & AI Dead-Air Silence Trimmer

**Files:**
- Create: `src/audio/bufferEditor.ts`

**Interfaces:**
- Produces:
  - `measureIntegratedLufs(buffer: AudioBuffer): number`
  - `normalizeBufferLufs(buffer: AudioBuffer, targetLufs: number, ceilingDb?: number): AudioBuffer`
  - `trimBuffer(buffer: AudioBuffer, startSec: number, endSec: number): AudioBuffer`
  - `applyFadeBuffer(buffer: AudioBuffer, fadeInSec: number, fadeOutSec: number): AudioBuffer`
  - `aiTrimDeadAir(buffer: AudioBuffer, minSilenceSec?: number, paddingSec?: number): { buffer: AudioBuffer; removedSec: number; cuts: number }`

- [ ] **Step 1:** Implement `measureIntegratedLufs(buffer)` in `src/audio/bufferEditor.ts` using cascaded K-weighting biquad coefficients (Stage 1 high-shelf +4 dB @ 1681 Hz, Stage 2 RLB high-pass @ 38 Hz) with safe clamping for silent buffers (`-70` floor).
- [ ] **Step 2:** Implement `normalizeBufferLufs`, `trimBuffer`, and `applyFadeBuffer` returning fresh `AudioBuffer` instances (immutable for Undo/Redo stack).
- [ ] **Step 3:** Implement `aiTrimDeadAir` with adaptive 10th-percentile noise-floor thresholding, hysteresis speech segments, 120 ms breath padding, 15 ms cosine crossfades, and safe guard so silent/tiny buffers return unchanged.

---

### Task 3: AI Voice Doctor (YIN Pitch + 6-Band Fingerprint) & AI Sound Director

**Files:**
- Create: `src/audio/voiceDoctor.ts`
- Create: `src/audio/aiDirector.ts`

**Interfaces:**
- Consumes: `measureIntegratedLufs` from `src/audio/bufferEditor.ts`, `DEFAULT_FX_PARAMS` from `src/audio/presets.ts`
- Produces:
  - `analyzeVoiceBuffer(buffer: AudioBuffer): VoiceFingerprint`
  - `prescribeBroadcastParams(fp: VoiceFingerprint, style: BroadcastStyle): { params: FxChainParams; chainOrder: FxModuleId[]; masterGain: number; summary: string }`
  - `runAiDirector(prompt: string, currentParams: FxChainParams, masterGain: number, fp: VoiceFingerprint | null, geminiApiKey?: string): Promise<{ params: FxChainParams; masterGain: number; reply: string; engine: 'local' | 'gemini' }>`

- [ ] **Step 1:** Implement `analyzeVoiceBuffer` in `src/audio/voiceDoctor.ts` with YIN autocorrelation fundamental pitch detection (75–340 Hz), voice register classification (`Nam Trầm`, `Nam Trung`, `Nữ Trầm`, `Nữ Sáng`), 6-band spectral energy estimation (DFT/Goertzel or windowed FFT), exact sibilance peak frequency (5–9 kHz), noise floor, dynamic crest factor, Integrated LUFS, Broadcast Readiness Score (0–100), and Vietnamese diagnostic & coaching tips.
- [ ] **Step 2:** Implement `prescribeBroadcastParams(fp, style)` mapping voice fingerprint + target style (`announcer`, `mc`, `podcast`, `audiobook`) to pitch-adaptive EQ frequencies, targeted De-Esser frequency/threshold, AI Denoise strength, Compressor, Vocal Exciter, and -16 LUFS master gain.
- [ ] **Step 3:** Implement `src/audio/aiDirector.ts` with:
  - Local Vietnamese/English Semantic Audio Intent Engine covering warmth, bass, clarity, presence, sibilance, de-mud/nasal, noise removal, loudness, reverb/room, radio/MC/VTV/podcast/storytelling styles, and intensity modifiers (*nhẹ, vừa, mạnh, bớt, tăng*).
  - Optional `gemini-2.5-flash` REST integration (`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`) with strict JSON schema extraction and automatic fallback to local engine on any network/auth error.

---

### Task 4: Upgrade `AudioEngine.ts` (48 kHz, RNNoise Worklet, De-Esser, Exciter, AI Vocal Rider, LUFS)

**Files:**
- Modify: `src/audio/AudioEngine.ts`

**Interfaces:**
- Consumes: `@sapphi-red/web-noise-suppressor`, `FxChainParams` (10 modules)
- Produces:
  - `setAiVocalRider(enabled: boolean): void`
  - `setFxIntensity(intensity: number): void` (0 to 1 global wet/depth scaling)
  - `recordMicSample(durationSec: number, onProgress?: (p: number) => void): Promise<AudioBuffer | null>` (for 4-second AI Voice Doctor mic check)
  - Updated `sampleMetersAndUpdateGate()` returning `lufsShortTerm`, `deEsserReductionDb`, `vocalRiderGainDb`, `aiDenoiseStatus`
  - Updated `renderProcessedWav()` with full 10-module parity (including RNNoise WASM in `OfflineAudioContext` when enabled)

- [ ] **Step 1:** Upgrade `AudioContext` creation to `{ sampleRate: 48000 }` and add lazy async `initAiDenoise(ctx)` loading `rnnoiseWorklet.js?url`, `rnnoise.wasm?url`, `rnnoise_simd.wasm?url` with safe fallback.
- [ ] **Step 2:** Build `buildAiDenoiseModule`, `buildDeEsserModule` (split-band LP/HP + fast high-band `DynamicsCompressorNode`), and `buildExciterModule` (Dry + Chest Warmth 100–220 Hz waveshaper + Broadcast Air >7.5 kHz waveshaper).
- [ ] **Step 3:** Add real-time `vocalRiderGain` node before master bus with VAD-gated smooth RMS leveling toward -16 LUFS, plus short-term K-weighted LUFS telemetry in `sampleMetersAndUpdateGate()`.
- [ ] **Step 4:** Add `recordMicSample(4)` helper and update `renderProcessedWav()` to reconstruct all 10 modules identically.

---

### Task 5: Interactive EQ Canvas, Waveform Quick Editor, StereoMeter LUFS & 10-Module FX Rack

**Files:**
- Modify: `src/components/EqCurveCanvas.tsx`
- Modify: `src/components/WaveformStage.tsx`
- Modify: `src/components/StereoMeter.tsx`
- Modify: `src/components/FxRack.tsx`

**Interfaces:**
- `EqCurveCanvas` accepts `onChangeBand: (patch: Partial<EqParams>) => void` for direct pointer drag of all 4 band handles.
- `WaveformStage` adds Undo/Redo, Trim, Fade In/Out, AI Dead-Air Trim, and Normalize (-16 / -14 LUFS) buttons.
- `StereoMeter` displays live `LUFS` readout and active `AI Rider` dB badge.
- `FxRack` renders `aiDenoise`, `deEsser`, `exciter` modules and accepts `rackFilter: RackFilter`.

- [ ] **Step 1:** Upgrade `EqCurveCanvas.tsx` with hit-testing and pointer drag on the 4 EQ band dots (`Low`, `Low-Mid`, `High-Mid`, `High`) with live frequency/gain tooltip.
- [ ] **Step 2:** Upgrade `WaveformStage.tsx` with the Quick Edit toolbar (`Trim`, `Fade`, `AI Cắt khoảng lặng`, `Normalize -16 LUFS`, `Undo`, `Redo`).
- [ ] **Step 3:** Upgrade `StereoMeter.tsx` to display real-time `LUFS` and `AI Rider` telemetry.
- [ ] **Step 4:** Upgrade `FxRack.tsx` to render `AI Denoise` (with status badge + Strength knob), `De-Esser` (with live GR dB + Frequency/Threshold/Amount), and `Vocal Exciter` (Warmth, Air, Warm Freq, Mix), filtered cleanly by `rackFilter`.

---

### Task 6: Broadcast Macro Strip, AI Voice Doctor, AI Sound Director & End-to-End Verification

**Files:**
- Create: `src/components/BroadcastConsole.tsx`
- Create: `src/components/AiDirectorDrawer.tsx`
- Modify: `src/App.tsx`
- Modify: `src/index.css`

- [ ] **Step 1:** Create `src/components/BroadcastConsole.tsx` featuring:
  - 4 Broadcast Style selector pills (`Phát thanh viên VTV`, `MC Sự kiện`, `Podcast Ấm`, `Thuyết minh`)
  - **AI Voice Doctor** 1-click button (analyzes loaded file or runs 4s Mic check) + collapsible Voice Fingerprint & Score (0–100) diagnostic card
  - 4 intuitive Macro sliders (`AI Clean`, `Độ ấm`, `Độ rõ`, `Uy lực`) + **FX Intensity (0–100%)** + **AI Auto-Level** toggle
- [ ] **Step 2:** Create `src/components/AiDirectorDrawer.tsx` — sleek side drawer for natural-language Vietnamese AI Sound Director with quick prompt chips, action explanation log, and optional Gemini API Key settings panel.
- [ ] **Step 3:** Wire everything cleanly in `src/App.tsx` (including Undo/Redo buffer history, Macro-to-Rack sync, FX Intensity scaling, Rack Filter pills, and AI Director trigger button in header) and polish styles in `src/index.css`.
- [ ] **Step 4:** Run `npm run build` and `npm run lint` — confirm 0 errors and 0 warnings.
- [ ] **Step 5:** Verify live in browser (`http://localhost:5173/`): test Demo Loop + AI Voice Doctor scan, Broadcast Macro sliders, FX Intensity, AI Sound Director Vietnamese prompt, Interactive EQ drag, AI Dead-Air Trim, and zero console errors.
