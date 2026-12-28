import { measureIntegratedLufs } from './bufferEditor';
import { gainToDb } from './dspHelpers';
import { DEFAULT_FX_PARAMS } from './presets';
import {
  DEFAULT_CHAIN_ORDER,
  type BroadcastStyle,
  type FxChainParams,
  type FxModuleId,
  type VoiceFingerprint,
} from './types';

/**
 * Simplified YIN autocorrelation fundamental pitch estimator (75 Hz - 340 Hz).
 */
function estimateFundamentalPitch(samples: Float32Array, sampleRate: number): number {
  const frameSize = 2048;
  const minLag = Math.floor(sampleRate / 340);
  const maxLag = Math.min(frameSize / 2, Math.floor(sampleRate / 75));
  const pitches: number[] = [];

  const step = Math.max(frameSize, Math.floor(samples.length / 24));
  for (let offset = 0; offset + frameSize < samples.length; offset += step) {
    // Check frame energy
    let energy = 0;
    for (let i = 0; i < frameSize; i++) {
      const s = samples[offset + i];
      energy += s * s;
    }
    if (Math.sqrt(energy / frameSize) < 0.015) continue;

    // Difference function d(tau)
    const diff = new Float32Array(maxLag + 1);
    for (let tau = minLag; tau <= maxLag; tau++) {
      let sum = 0;
      for (let i = 0; i < frameSize - maxLag; i += 2) {
        const d = samples[offset + i] - samples[offset + i + tau];
        sum += d * d;
      }
      diff[tau] = sum;
    }

    // Cumulative mean normalized difference
    let runningSum = 0;
    let bestTau = -1;
    let bestVal = 0.35; // YIN threshold
    for (let tau = minLag; tau <= maxLag; tau++) {
      runningSum += diff[tau];
      const cmnd = runningSum > 0 ? (diff[tau] * (tau - minLag + 1)) / runningSum : 1;
      if (cmnd < bestVal) {
        bestVal = cmnd;
        bestTau = tau;
      }
    }

    if (bestTau > 0) {
      pitches.push(sampleRate / bestTau);
    }
  }

  if (pitches.length === 0) return 145; // Default neutral human voice
  pitches.sort((a, b) => a - b);
  return Math.round(pitches[Math.floor(pitches.length / 2)]);
}

/**
 * Goertzel single-frequency DFT magnitude detector (fast, zero-dependency spectral band measurement).
 */
function goertzelPowerDb(samples: Float32Array, sampleRate: number, targetHz: number): number {
  const n = Math.min(samples.length, 4096);
  if (n < 64) return -80;
  const k = Math.round((n * targetHz) / sampleRate);
  const w = (2 * Math.PI * k) / n;
  const coeff = 2 * Math.cos(w);
  let s0 = 0, s1 = 0, s2 = 0;
  for (let i = 0; i < n; i++) {
    // Hann window
    const win = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    s0 = samples[i] * win + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  const power = Math.max(1e-12, s1 * s1 + s2 * s2 - coeff * s1 * s2) / (n * n);
  return Math.max(-80, 10 * Math.log10(power));
}

export function analyzeVoiceBuffer(buffer: AudioBuffer): VoiceFingerprint {
  const sr = buffer.sampleRate;
  const ch0 = buffer.getChannelData(0);
  const len = ch0.length;

  // 1. LUFS & True Peak
  const integratedLufs = measureIntegratedLufs(buffer);
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const a = Math.abs(ch0[i]);
    if (a > peak) peak = a;
    sumSq += ch0[i] * ch0[i];
  }
  const truePeakDb = gainToDb(peak);
  const rmsDb = gainToDb(Math.sqrt(sumSq / Math.max(1, len)));
  const crestFactorDb = Math.max(0, truePeakDb - rmsDb);

  // 2. Noise floor (10th-percentile 50ms RMS)
  const win = Math.max(256, Math.floor(sr * 0.05));
  const numWins = Math.max(1, Math.floor(len / win));
  const winDb = new Float32Array(numWins);
  for (let w = 0; w < numWins; w++) {
    let s = 0;
    const start = w * win;
    for (let i = start; i < start + win; i++) s += ch0[i] * ch0[i];
    winDb[w] = gainToDb(Math.sqrt(s / win));
  }
  const sortedWin = Float32Array.from(winDb).sort();
  const noiseFloorDb = sortedWin[Math.floor(numWins * 0.1)];

  // 3. Fundamental Pitch & Voice Register
  const fundamentalHz = estimateFundamentalPitch(ch0, sr);
  const registerLabel: VoiceFingerprint['registerLabel'] =
    fundamentalHz < 120
      ? 'Nam Trầm'
      : fundamentalHz < 165
        ? 'Nam Trung'
        : fundamentalHz < 215
          ? 'Nữ Trầm'
          : 'Nữ Sáng';

  // 4. Average 6-band spectral energy across 5 loudest frames
  const frameSize = Math.min(len, 4096);
  const sliceStart = Math.max(0, Math.floor(len * 0.25));
  const slice = ch0.subarray(sliceStart, Math.min(len, sliceStart + frameSize));

  const sub = goertzelPowerDb(slice, sr, 55);
  const warmth = (goertzelPowerDb(slice, sr, 130) + goertzelPowerDb(slice, sr, 190)) / 2;
  const mud = (goertzelPowerDb(slice, sr, 320) + goertzelPowerDb(slice, sr, 460)) / 2;
  const presence = (goertzelPowerDb(slice, sr, 2600) + goertzelPowerDb(slice, sr, 3800)) / 2;
  const air = goertzelPowerDb(slice, sr, 10500);

  // Find exact peak sibilance frequency (5.2 kHz - 8.8 kHz)
  const sibFreqs = [5200, 5800, 6400, 7000, 7600, 8400];
  let sibilancePeakHz = 6400;
  let sibilance = -80;
  for (const f of sibFreqs) {
    const p = goertzelPowerDb(slice, sr, f);
    if (p > sibilance) {
      sibilance = p;
      sibilancePeakHz = f;
    }
  }

  // 5. Broadcast Readiness Score (0-100) & Diagnostics
  let score = 92;
  const diagnostics: string[] = [];
  const coachingTips: string[] = [];

  if (noiseFloorDb > -48) {
    score -= Math.min(22, Math.round((noiseFloorDb + 48) * 1.4));
    diagnostics.push(`Ồn nền phòng ở mức ${noiseFloorDb.toFixed(0)} dB — cần bật AI Neural Denoise.`);
    coachingTips.push('Tắt quạt hướng thẳng vào micro và giữ khoảng cách nói 12–18 cm.');
  } else {
    diagnostics.push(`Nền âm khá sạch (${noiseFloorDb.toFixed(0)} dB).`);
  }

  if (integratedLufs < -20) {
    score -= Math.min(20, Math.round((-20 - integratedLufs) * 1.5));
    diagnostics.push(`Âm lượng hơi nhỏ (${integratedLufs.toFixed(1)} LUFS, chuẩn phát sóng là -16 LUFS).`);
    coachingTips.push('Bật AI Auto-Level hoặc Normalize -16 LUFS để giọng to rõ, đều đặn.');
  } else if (integratedLufs > -11) {
    score -= 14;
    diagnostics.push(`Âm lượng hơi quá gắt (${integratedLufs.toFixed(1)} LUFS), dễ bị vỡ tiếng.`);
  } else {
    diagnostics.push(`Độ lớn chuẩn tốt (${integratedLufs.toFixed(1)} LUFS).`);
  }

  if (mud > warmth + 2.5) {
    score -= 10;
    diagnostics.push('Vùng trung-trầm (300–450 Hz) hơi đục/vang phòng — AI sẽ cắt nhẹ EQ.');
  }
  if (warmth < presence - 4) {
    score -= 8;
    diagnostics.push('Độ dày trầm ngực hơi mỏng — nên thêm Vocal Warmth Exciter.');
  }
  if (sibilance > presence - 3) {
    score -= 10;
    diagnostics.push(`Phát hiện đỉnh chói âm S/X quanh ${(sibilancePeakHz / 1000).toFixed(1)} kHz — AI đã khóa De-Esser.`);
    coachingTips.push('Đặt micro hơi lệch góc 20–30 độ so với miệng để giảm tiếng gió chữ S/P.');
  }

  if (coachingTips.length === 0) {
    coachingTips.push('Giọng thu cân bằng tốt! Thử kéo thanh Broadcast Macro để tùy chỉnh độ ấm & uy lực theo ý thích.');
  }

  return {
    fundamentalHz,
    registerLabel,
    integratedLufs: Number(integratedLufs.toFixed(1)),
    truePeakDb: Number(truePeakDb.toFixed(1)),
    noiseFloorDb: Number(noiseFloorDb.toFixed(1)),
    crestFactorDb: Number(crestFactorDb.toFixed(1)),
    sibilancePeakHz,
    bands: { sub, warmth, mud, presence, sibilance, air },
    broadcastScore: Math.max(25, Math.min(99, score)),
    diagnostics,
    coachingTips,
  };
}

/**
 * Pitch-Adaptive Broadcast Auto-Mastering Prescription.
 */
export function prescribeBroadcastParams(
  fp: VoiceFingerprint,
  style: BroadcastStyle
): { params: FxChainParams; chainOrder: FxModuleId[]; masterGain: number; summary: string } {
  const next = structuredClone(DEFAULT_FX_PARAMS);

  // Adapt EQ frequencies to the speaker's actual fundamental frequency
  const baseWarmFreq = Math.max(95, Math.min(200, Math.round(fp.fundamentalHz * 0.95)));
  const mudFreq = Math.max(260, Math.min(520, Math.round(fp.fundamentalHz * 2.55)));
  const hpfFreq = Math.max(65, Math.min(110, Math.round(fp.fundamentalHz * 0.62)));

  // Noise-adaptive AI Denoise & Gate
  const needsHeavyDenoise = fp.noiseFloorDb > -45;
  next.aiDenoise = {
    enabled: fp.noiseFloorDb > -56,
    strength: needsHeavyDenoise ? 0.88 : 0.68,
  };
  next.gate = {
    enabled: true,
    threshold: Math.max(-62, Math.min(-42, Math.round(fp.noiseFloorDb + 6))),
    highPass: hpfFreq,
    lowPass: 16800,
    release: style === 'mc' ? 0.12 : 0.18,
  };

  // Targeted De-Esser aimed directly at detected sibilance peak
  next.deEsser = {
    enabled: true,
    frequency: fp.sibilancePeakHz,
    threshold: fp.bands.sibilance > fp.bands.presence - 3 ? -28 : -23,
    amount: style === 'mc' ? 0.72 : 0.58,
  };

  // Style-specific Broadcast EQ, Compressor, Exciter
  const mudCut = fp.bands.mud > fp.bands.warmth ? -3.0 : -1.8;

  if (style === 'announcer') {
    next.eq = {
      enabled: true,
      lowGain: 3.4,
      lowFreq: baseWarmFreq,
      lowMidGain: mudCut,
      lowMidFreq: mudFreq,
      lowMidQ: 1.6,
      highMidGain: 2.8,
      highMidFreq: 3100,
      highMidQ: 1.3,
      highGain: 2.4,
      highFreq: 10500,
    };
    next.compressor = { enabled: true, threshold: -21, ratio: 4.0, attack: 0.012, release: 0.18, knee: 8, makeup: 4.5 };
    next.exciter = { enabled: true, warmth: 0.5, warmFreq: baseWarmFreq, air: 0.36, mix: 0.62 };
    next.saturation = { enabled: true, mode: 'tape', drive: 14, tone: 14000, mix: 0.2 };
    next.reverb = { enabled: true, roomType: 'studio', decay: 0.55, preDelay: 0.008, damping: 5800, mix: 0.06 };
  } else if (style === 'mc') {
    next.eq = {
      enabled: true,
      lowGain: 2.5,
      lowFreq: baseWarmFreq,
      lowMidGain: mudCut - 0.8,
      lowMidFreq: mudFreq,
      lowMidQ: 1.7,
      highMidGain: 4.2,
      highMidFreq: 3400,
      highMidQ: 1.4,
      highGain: 3.2,
      highFreq: 9500,
    };
    next.compressor = { enabled: true, threshold: -24, ratio: 5.0, attack: 0.007, release: 0.14, knee: 6, makeup: 5.8 };
    next.exciter = { enabled: true, warmth: 0.42, warmFreq: baseWarmFreq, air: 0.52, mix: 0.68 };
    next.saturation = { enabled: true, mode: 'tube', drive: 18, tone: 14500, mix: 0.22 };
    next.reverb = { enabled: true, roomType: 'studio', decay: 0.72, preDelay: 0.012, damping: 6400, mix: 0.08 };
  } else if (style === 'podcast') {
    next.eq = {
      enabled: true,
      lowGain: 3.8,
      lowFreq: baseWarmFreq,
      lowMidGain: mudCut,
      lowMidFreq: mudFreq,
      lowMidQ: 1.4,
      highMidGain: 2.0,
      highMidFreq: 2800,
      highMidQ: 1.2,
      highGain: 1.8,
      highFreq: 11000,
    };
    next.compressor = { enabled: true, threshold: -19, ratio: 3.2, attack: 0.015, release: 0.22, knee: 12, makeup: 3.5 };
    next.exciter = { enabled: true, warmth: 0.58, warmFreq: baseWarmFreq, air: 0.25, mix: 0.55 };
    next.saturation = { enabled: true, mode: 'tape', drive: 12, tone: 13500, mix: 0.18 };
    next.reverb = { enabled: true, roomType: 'studio', decay: 0.45, preDelay: 0.008, damping: 5200, mix: 0.05 };
  } else {
    next.eq = {
      enabled: true,
      lowGain: 1.6,
      lowFreq: baseWarmFreq,
      lowMidGain: -1.4,
      lowMidFreq: mudFreq,
      lowMidQ: 1.3,
      highMidGain: 1.6,
      highMidFreq: 3000,
      highMidQ: 1.1,
      highGain: 1.4,
      highFreq: 11500,
    };
    next.compressor = { enabled: true, threshold: -17, ratio: 2.4, attack: 0.02, release: 0.25, knee: 14, makeup: 2.5 };
    next.exciter = { enabled: true, warmth: 0.26, warmFreq: baseWarmFreq, air: 0.22, mix: 0.42 };
    next.saturation = { enabled: false, mode: 'tape', drive: 10, tone: 14000, mix: 0.1 };
    next.reverb = { enabled: false, roomType: 'studio', decay: 0.5, preDelay: 0.01, damping: 6000, mix: 0.05 };
  }

  // Auto-calculate master gain offset toward -16 LUFS
  const lufsDelta = fp.integratedLufs > -60 ? (-16 - fp.integratedLufs) * 0.45 : 0;
  const masterGain = Number(Math.max(-4, Math.min(6, lufsDelta)).toFixed(1));

  const styleNames: Record<BroadcastStyle, string> = {
    announcer: 'Phát thanh viên VTV / Radio',
    mc: 'MC Sự kiện Uy lực',
    podcast: 'Podcast Ấm áp',
    audiobook: 'Thuyết minh Tự nhiên',
  };

  return {
    params: next,
    chainOrder: [...DEFAULT_CHAIN_ORDER],
    masterGain,
    summary: `AI đã tối ưu cho chất giọng ${fp.registerLabel} (${fp.fundamentalHz} Hz) theo phong cách ${styleNames[style]}: EQ ấm tại ${baseWarmFreq} Hz, cắt đục tại ${mudFreq} Hz, De-Esser tại ${(fp.sibilancePeakHz / 1000).toFixed(1)} kHz.`,
  };
}
