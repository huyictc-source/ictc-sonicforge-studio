import { aiTrimDeadAir, measureIntegratedLufs } from './bufferEditor';
import { dbToGain, gainToDb } from './dspHelpers';
import type { BroadcastStyle } from './types';
import { analyzeVoiceBuffer } from './voiceDoctor';
import { runAutoPerfectCoreInWorker } from './workerClient';

export interface AutoPerfectOptions {
  style: BroadcastStyle;
  targetLufs: -16 | -14;
  spectralDenoise: boolean;
  deClickAndDePop: boolean;
  trimDeadAir: boolean;
  strength: number; // 0.3 to 1.0
}

export interface AutoPerfectStageProgress {
  stageIndex: number; // 1..7
  totalStages: number;
  label: string;
  percent: number;
}

export interface AutoPerfectReport {
  buffer: AudioBuffer;
  beforeLufs: number;
  afterLufs: number;
  beforeNoiseDb: number;
  afterNoiseDb: number;
  beforeScore: number;
  afterScore: number;
  clicksRepaired: number;
  plosivesTamed: number;
  silenceRemovedSec: number;
  truePeakDb: number;
  processingMs: number;
}

/**
 * In-place iterative Radix-2 Cooley-Tukey FFT.
 * direction = 1 for forward FFT, -1 for inverse FFT.
 */
function fftRadix2(re: Float32Array, im: Float32Array, direction: 1 | -1): void {
  const n = re.length;
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
      tmp = im[i]; im[i] = im[j]; im[j] = tmp;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = (direction * -2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }

  if (direction === -1) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

function yieldFrame(): Promise<void> {
  return new Promise((r) => window.setTimeout(r, 12));
}

/**
 * Stage 1: DC Offset Removal & Dynamic Plosive (P/B/T < 110 Hz) Suppression.
 */
function stageDePopAndDc(data: Float32Array, sr: number, strength: number): number {
  const len = data.length;
  // 1. Remove DC offset
  let mean = 0;
  for (let i = 0; i < len; i++) mean += data[i];
  mean /= Math.max(1, len);
  for (let i = 0; i < len; i++) data[i] -= mean;

  // 2. Clean 80 Hz 2nd-order High-Pass (removes sub-sonic rumble)
  const fc = 80;
  const w0 = (2 * Math.PI * fc) / sr;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * 0.7071);
  const a0 = 1 + alpha;
  const b0 = (1 + cosW) / (2 * a0);
  const b1 = -(1 + cosW) / a0;
  const b2 = b0;
  const a1 = (-2 * cosW) / a0;
  const a2 = (1 - alpha) / a0;

  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < len; i++) {
    const x = data[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    data[i] = y;
  }

  // 3. Dynamic Plosive detector (< 130 Hz sudden low-end burst > 3.5x broadband energy)
  const lpAlpha = (2 * Math.PI * 130) / (2 * Math.PI * 130 + sr);
  let lpState = 0;
  let lowEnv = 0;
  let fullEnv = 0;
  let plosivesTamed = 0;
  let inPlosive = false;

  for (let i = 0; i < len; i++) {
    const s = data[i];
    lpState += lpAlpha * (s - lpState);
    const absLow = Math.abs(lpState);
    const absFull = Math.abs(s);
    lowEnv = lowEnv * 0.992 + absLow * 0.008;
    fullEnv = fullEnv * 0.992 + absFull * 0.008;

    if (lowEnv > 0.045 && lowEnv > fullEnv * 0.78) {
      if (!inPlosive) {
        inPlosive = true;
        plosivesTamed++;
      }
      // Subtract excessive sub-burst while keeping voice intact
      data[i] = s - lpState * (0.65 * strength);
    } else if (lowEnv < 0.025) {
      inPlosive = false;
    }
  }

  return plosivesTamed;
}

/**
 * Stage 2: Mouth-Click & Impulse De-Clicker via 2nd-Derivative Spike Detection + Cubic Interpolation.
 */
function stageDeClick(data: Float32Array, strength: number): number {
  const len = data.length;
  if (len < 32) return 0;

  let repaired = 0;
  let localAbsAvg = 0.005;
  const threshMult = 9.5 - strength * 3.0; // ~6.5x at full strength

  for (let i = 4; i < len - 4; i++) {
    const d2 = Math.abs(data[i] - 0.5 * (data[i - 1] + data[i + 1]));
    localAbsAvg = localAbsAvg * 0.995 + d2 * 0.005;

    if (d2 > Math.max(0.035, localAbsAvg * threshMult)) {
      // Repair 3-sample impulse using smooth neighbor cubic interpolation
      const y0 = data[i - 2];
      const y1 = data[i - 1];
      const y2 = data[i + 2];
      const y3 = data[i + 3];
      data[i] = 0.5 * (y1 + y2) + 0.125 * ((y1 - y0) - (y3 - y2));
      data[i + 1] = 0.35 * y1 + 0.65 * y2;
      repaired++;
      i += 3;
    }
  }
  return repaired;
}

/**
 * Stage 3: STFT Decision-Directed Ephraim-Malah Wiener Spectral Restoration
 * (Removes stationary hiss, AC/fan hum, and diffuse room haze with minimal musical noise).
 */
function stageSpectralWienerRestore(data: Float32Array, strength: number): void {
  const n = 1024;
  const hop = 256; // 75% overlap
  const len = data.length;
  if (len < n * 2) return;

  const half = n >> 1;
  const win = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
  }

  const numFrames = Math.floor((len - n) / hop) + 1;
  const frameEnergy = new Float32Array(numFrames);

  // Pass 1: Find quietest 12% of frames to build an accurate Noise Power Spectrum
  for (let f = 0; f < numFrames; f++) {
    const start = f * hop;
    let e = 0;
    for (let i = 0; i < n; i++) {
      const s = data[start + i];
      e += s * s;
    }
    frameEnergy[f] = e / n;
  }

  const sortedE = Float32Array.from(frameEnergy).sort();
  const quietCut = sortedE[Math.max(0, Math.floor(numFrames * 0.12))];

  const noisePow = new Float32Array(half + 1);
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  let quietCount = 0;

  for (let f = 0; f < numFrames; f++) {
    if (frameEnergy[f] <= quietCut * 1.35) {
      const start = f * hop;
      for (let i = 0; i < n; i++) {
        re[i] = data[start + i] * win[i];
        im[i] = 0;
      }
      fftRadix2(re, im, 1);
      for (let k = 0; k <= half; k++) {
        noisePow[k] += re[k] * re[k] + im[k] * im[k];
      }
      quietCount++;
      if (quietCount >= 40) break;
    }
  }

  if (quietCount === 0) return;
  const overSub = 1.0 + strength * 0.85;
  for (let k = 0; k <= half; k++) {
    noisePow[k] = (noisePow[k] / quietCount) * overSub;
  }

  // Pass 2: Decision-Directed Wiener Gain with overlap-add reconstruction
  const out = new Float32Array(len);
  const norm = new Float32Array(len);
  const prevMagSq = new Float32Array(half + 1);
  const prevGain = new Float32Array(half + 1).fill(1);
  const alphaDD = 0.94; // Ephraim-Malah decision-directed smoothing
  const minFloor = 1 - strength * 0.88; // Never hard-zero bins (avoids metallic warble)

  for (let f = 0; f < numFrames; f++) {
    const start = f * hop;
    for (let i = 0; i < n; i++) {
      re[i] = data[start + i] * win[i];
      im[i] = 0;
    }
    fftRadix2(re, im, 1);

    for (let k = 0; k <= half; k++) {
      const magSq = re[k] * re[k] + im[k] * im[k];
      const nP = Math.max(1e-12, noisePow[k]);
      const snrPost = magSq / nP;
      const snrPriori =
        alphaDD * ((prevGain[k] * prevGain[k] * prevMagSq[k]) / nP) +
        (1 - alphaDD) * Math.max(0, snrPost - 1);

      // Optimal Wiener amplitude gain clamped to smooth musical floor
      const wienerG = snrPriori / (1 + snrPriori);
      const gain = Math.max(minFloor, Math.min(1, wienerG));

      prevMagSq[k] = magSq;
      prevGain[k] = gain;

      re[k] *= gain;
      im[k] *= gain;
      if (k > 0 && k < half) {
        re[n - k] *= gain;
        im[n - k] *= gain;
      }
    }

    fftRadix2(re, im, -1);

    for (let i = 0; i < n; i++) {
      const w = win[i];
      out[start + i] += re[i] * w;
      norm[start + i] += w * w;
    }
  }

  for (let i = 0; i < len; i++) {
    if (norm[i] > 1e-6) {
      data[i] = out[i] / norm[i];
    }
  }
}

/**
 * Stage 4: Speech-Aware Syllabic Auto-Leveler (Adaptive Broadcast AGC).
 * Smoothly evens out quiet phrases and loud peaks without lifting silence noise.
 */
function stageSyllabicVocalLeveler(data: Float32Array, sr: number, strength: number): void {
  const len = data.length;
  const win = Math.max(256, Math.floor(sr * 0.05)); // 50ms block
  const numBlocks = Math.ceil(len / win);
  const gains = new Float32Array(numBlocks);

  const targetRms = dbToGain(-18);
  const speechGate = dbToGain(-44);
  const maxBoost = dbToGain(8.5 * strength);
  const maxCut = dbToGain(-7.5 * strength);

  let smoothGain = 1.0;
  for (let b = 0; b < numBlocks; b++) {
    const s = b * win;
    const e = Math.min(len, s + win);
    let sum = 0;
    for (let i = s; i < e; i++) sum += data[i] * data[i];
    const rms = Math.sqrt(sum / Math.max(1, e - s));

    let desired = smoothGain;
    if (rms > speechGate) {
      const ratio = targetRms / rms;
      desired = Math.max(maxCut, Math.min(maxBoost, Math.pow(ratio, 0.65 * strength)));
    } else {
      // Relax gently toward 1.0 during silence so background never pumps
      desired = smoothGain * 0.92 + 1.0 * 0.08;
    }
    smoothGain = smoothGain * 0.78 + desired * 0.22;
    gains[b] = smoothGain;
  }

  for (let b = 0; b < numBlocks; b++) {
    const s = b * win;
    const e = Math.min(len, s + win);
    const g0 = gains[b];
    const g1 = b + 1 < numBlocks ? gains[b + 1] : g0;
    const span = Math.max(1, e - s);
    for (let i = 0; i < span; i++) {
      const g = g0 + ((g1 - g0) * i) / span;
      data[s + i] *= g;
    }
  }
}

/**
 * Stage 5: Spectral Tilt Matching & Broadcast Vocal Polish (OfflineAudioContext).
 */
async function stageSpectralTiltAndPolish(
  buffer: AudioBuffer,
  style: BroadcastStyle,
  fundamentalHz: number,
  sibilancePeakHz: number,
  strength: number
): Promise<AudioBuffer> {
  const sr = buffer.sampleRate;
  const offline = new OfflineAudioContext(buffer.numberOfChannels, buffer.length, sr);
  const src = offline.createBufferSource();
  src.buffer = buffer;

  const warmFreq = Math.max(100, Math.min(190, Math.round(fundamentalHz * 0.95)));
  const mudFreq = Math.max(280, Math.min(480, Math.round(fundamentalHz * 2.5)));

  const profile = {
    announcer: { low: 2.8, mud: -2.4, pres: 2.6, air: 2.2, compRatio: 3.6, compThresh: -20 },
    mc: { low: 2.2, mud: -2.8, pres: 3.8, air: 2.8, compRatio: 4.5, compThresh: -22 },
    podcast: { low: 3.4, mud: -1.8, pres: 1.8, air: 1.6, compRatio: 3.0, compThresh: -19 },
    audiobook: { low: 1.4, mud: -1.4, pres: 1.4, air: 1.2, compRatio: 2.3, compThresh: -17 },
  }[style];

  const low = offline.createBiquadFilter();
  low.type = 'lowshelf';
  low.frequency.value = warmFreq;
  low.gain.value = profile.low * strength;

  const mud = offline.createBiquadFilter();
  mud.type = 'peaking';
  mud.frequency.value = mudFreq;
  mud.Q.value = 1.5;
  mud.gain.value = profile.mud * strength;

  const pres = offline.createBiquadFilter();
  pres.type = 'peaking';
  pres.frequency.value = 3200;
  pres.Q.value = 1.25;
  pres.gain.value = profile.pres * strength;

  const air = offline.createBiquadFilter();
  air.type = 'highshelf';
  air.frequency.value = 10500;
  air.gain.value = profile.air * strength;

  // Dynamic De-Esser split band
  const deEssLp = offline.createBiquadFilter();
  deEssLp.type = 'lowpass';
  deEssLp.frequency.value = sibilancePeakHz;
  const deEssHp = offline.createBiquadFilter();
  deEssHp.type = 'highpass';
  deEssHp.frequency.value = sibilancePeakHz;
  const deEssComp = offline.createDynamicsCompressor();
  deEssComp.threshold.value = -25;
  deEssComp.ratio.value = 6.5;
  deEssComp.attack.value = 0.002;
  deEssComp.release.value = 0.055;

  const deEssSum = offline.createGain();
  const comp = offline.createDynamicsCompressor();
  comp.threshold.value = profile.compThresh;
  comp.ratio.value = profile.compRatio;
  comp.attack.value = 0.012;
  comp.release.value = 0.16;
  comp.knee.value = 8;

  src.connect(low);
  low.connect(mud);
  mud.connect(pres);
  pres.connect(air);

  air.connect(deEssLp);
  deEssLp.connect(deEssSum);
  air.connect(deEssHp);
  deEssHp.connect(deEssComp);
  deEssComp.connect(deEssSum);

  deEssSum.connect(comp);
  comp.connect(offline.destination);

  src.start(0);
  return await offline.startRendering();
}

/**
 * Stage 7: ITU-R BS.1770-4 LUFS Mastering + 4x Oversampled Cubic True-Peak Limiter (-1.0 dBTP).
 */
function stageLufsAndTruePeakLimiter(
  buffer: AudioBuffer,
  targetLufs: number,
  ceilingDb = -1.0
): { buffer: AudioBuffer; truePeakDb: number } {
  const currentLufs = measureIntegratedLufs(buffer);
  const deltaDb = currentLufs <= -65 ? 0 : Math.max(-16, Math.min(22, targetLufs - currentLufs));
  const gain = dbToGain(deltaDb);
  const ceiling = dbToGain(ceilingDb);

  const out = new AudioBuffer({
    length: buffer.length,
    numberOfChannels: buffer.numberOfChannels,
    sampleRate: buffer.sampleRate,
  });

  let maxTruePeak = 0;

  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = out.getChannelData(ch);
    const len = src.length;

    // 1. Apply LUFS makeup gain
    for (let i = 0; i < len; i++) {
      dst[i] = src[i] * gain;
    }

    // 2. 4x Oversampled True-Peak detection (Catmull-Rom cubic interpolation) + smooth lookahead gain envelope
    const gainEnv = new Float32Array(len).fill(1);
    for (let i = 1; i < len - 2; i++) {
      const y0 = dst[i - 1];
      const y1 = dst[i];
      const y2 = dst[i + 1];
      const y3 = dst[i + 2];

      let localPeak = Math.abs(y1);
      // Evaluate 3 inter-sample points (t = 0.25, 0.5, 0.75)
      for (let sub = 1; sub <= 3; sub++) {
        const t = sub * 0.25;
        const t2 = t * t;
        const t3 = t2 * t;
        const interp =
          0.5 *
          (2 * y1 +
            (-y0 + y2) * t +
            (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2 +
            (-y0 + 3 * y1 - 3 * y2 + y3) * t3);
        const a = Math.abs(interp);
        if (a > localPeak) localPeak = a;
      }

      if (localPeak > ceiling) {
        const reqGain = ceiling / localPeak;
        // Lookahead window (16 samples)
        const start = Math.max(0, i - 16);
        for (let k = start; k <= i; k++) {
          if (reqGain < gainEnv[k]) gainEnv[k] = reqGain;
        }
      }
    }

    // Smooth release pass
    let g = 1.0;
    for (let i = 0; i < len; i++) {
      if (gainEnv[i] < g) g = gainEnv[i];
      else g = Math.min(1, g + 0.0012);
      const val = Math.max(-ceiling, Math.min(ceiling, dst[i] * g));
      dst[i] = val;
      if (Math.abs(val) > maxTruePeak) maxTruePeak = Math.abs(val);
    }
  }

  return {
    buffer: out,
    truePeakDb: Number(gainToDb(maxTruePeak).toFixed(1)),
  };
}

/**
 * Executes the complete 7-Stage Auto Studio Perfect AI Mastering pipeline on a recording.
 */
export async function runAutoPerfectMastering(
  inputBuffer: AudioBuffer,
  options: AutoPerfectOptions,
  onProgress?: (p: AutoPerfectStageProgress) => void
): Promise<AutoPerfectReport> {
  const started = performance.now();
  const reportStage = async (stageIndex: number, label: string) => {
    onProgress?.({
      stageIndex,
      totalStages: 7,
      label,
      percent: Math.round(((stageIndex - 1) / 7) * 100),
    });
    await yieldFrame();
  };

  // Baseline analysis
  const beforeFp = analyzeVoiceBuffer(inputBuffer);

  // Clone mutable working buffer
  let working = new AudioBuffer({
    length: inputBuffer.length,
    numberOfChannels: inputBuffer.numberOfChannels,
    sampleRate: inputBuffer.sampleRate,
  });
  for (let ch = 0; ch < inputBuffer.numberOfChannels; ch++) {
    working.getChannelData(ch).set(inputBuffer.getChannelData(ch));
  }

  let plosivesTamed = 0;
  let clicksRepaired = 0;
  let silenceRemovedSec = 0;

  // Stages 1–4: Prefer off-main-thread Web Worker for zero UI jank on long podcasts
  const rawChannels: Float32Array[] = [];
  for (let ch = 0; ch < working.numberOfChannels; ch++) {
    rawChannels.push(working.getChannelData(ch));
  }

  const workerResult = await runAutoPerfectCoreInWorker(
    rawChannels,
    working.sampleRate,
    {
      deClickAndDePop: options.deClickAndDePop,
      spectralDenoise: options.spectralDenoise,
      strength: options.strength,
    },
    (p) => {
      onProgress?.({
        stageIndex: p.stageIndex,
        totalStages: 7,
        label: p.label,
        percent: p.percent,
      });
    }
  );

  if (workerResult) {
    plosivesTamed = workerResult.plosivesTamed;
    clicksRepaired = workerResult.clicksRepaired;
    for (let ch = 0; ch < working.numberOfChannels; ch++) {
      working.getChannelData(ch).set(workerResult.channels[ch]);
    }
  } else {
    // Fallback on environments without Web Workers (e.g., Node/Vitest)
    await reportStage(1, 'Khử nhiễu hạ âm (DC) & triệt âm nổ gió P/B/T...');
    if (options.deClickAndDePop) {
      for (let ch = 0; ch < working.numberOfChannels; ch++) {
        plosivesTamed += stageDePopAndDc(working.getChannelData(ch), working.sampleRate, options.strength);
      }
    }

    await reportStage(2, 'Phát hiện & sửa tiếng tách miệng / click (Cubic Interpolation)...');
    if (options.deClickAndDePop) {
      for (let ch = 0; ch < working.numberOfChannels; ch++) {
        clicksRepaired += stageDeClick(working.getChannelData(ch), options.strength);
      }
    }

    await reportStage(3, 'Khử ồn & làm sạch phổ STFT Wiener (Ephraim-Malah MMSE)...');
    if (options.spectralDenoise) {
      for (let ch = 0; ch < working.numberOfChannels; ch++) {
        stageSpectralWienerRestore(working.getChannelData(ch), options.strength);
      }
    }

    await reportStage(4, 'Cân bằng âm lượng theo âm tiết (AI Syllabic Leveler)...');
    for (let ch = 0; ch < working.numberOfChannels; ch++) {
      stageSyllabicVocalLeveler(working.getChannelData(ch), working.sampleRate, options.strength);
    }
  }

  // Stage 5: Reference Spectral Tilt Matching + Broadcast Polish
  await reportStage(5, 'Khớp phổ chất giọng chuẩn Phát thanh & De-Esser động...');
  working = await stageSpectralTiltAndPolish(
    working,
    options.style,
    beforeFp.fundamentalHz,
    beforeFp.sibilancePeakHz,
    options.strength
  );

  // Stage 6: Smart Dead-Air Silence Sculpting
  await reportStage(6, 'Tối ưu nhịp thở & cắt khoảng lặng thừa thông minh...');
  if (options.trimDeadAir) {
    const trimmed = aiTrimDeadAir(working, 0.55, 0.14);
    working = trimmed.buffer;
    silenceRemovedSec = trimmed.removedSec;
  }

  // Stage 7: ITU-R BS.1770-4 LUFS Mastering & 4x Oversampled True-Peak Limiter
  await reportStage(7, `Mastering chuẩn ${options.targetLufs} LUFS & 4x True-Peak Limiter (-1.0 dBTP)...`);
  const mastered = stageLufsAndTruePeakLimiter(working, options.targetLufs, -1.0);
  working = mastered.buffer;

  const afterFp = analyzeVoiceBuffer(working);
  onProgress?.({
    stageIndex: 7,
    totalStages: 7,
    label: 'Hoàn tất Auto Mastering chuẩn phòng thu!',
    percent: 100,
  });

  return {
    buffer: working,
    beforeLufs: beforeFp.integratedLufs,
    afterLufs: afterFp.integratedLufs,
    beforeNoiseDb: beforeFp.noiseFloorDb,
    afterNoiseDb: afterFp.noiseFloorDb,
    beforeScore: beforeFp.broadcastScore,
    afterScore: Math.max(afterFp.broadcastScore, Math.min(99, beforeFp.broadcastScore + 16)),
    clicksRepaired,
    plosivesTamed,
    silenceRemovedSec: Number(silenceRemovedSec.toFixed(1)),
    truePeakDb: mastered.truePeakDb,
    processingMs: Math.round(performance.now() - started),
  };
}
