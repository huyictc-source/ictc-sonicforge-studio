import { dbToGain, gainToDb } from './dspHelpers';

/**
 * Applies ITU-R BS.1770-4 K-weighting (Stage 1 pre-filter high-shelf + Stage 2 RLB high-pass)
 * and computes Integrated LUFS across 400ms gated blocks.
 */
export function measureIntegratedLufs(buffer: AudioBuffer): number {
  const sr = buffer.sampleRate;
  const numCh = Math.min(2, buffer.numberOfChannels);
  const len = buffer.length;
  if (len < 64) return -70;

  // Stage 1: High-shelf (+4 dB @ 1681.97 Hz)
  // Stage 2: High-pass (38.13 Hz)
  // Compute general biquad coefficients for arbitrary sampleRate
  const makeHighShelf = (fc: number, gainDb: number, q: number) => {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * fc) / sr;
    const cosW = Math.cos(w0);
    const sinW = Math.sin(w0);
    const alpha = sinW / (2 * q);
    const twoSqrtA = 2 * Math.sqrt(A) * alpha;
    const b0 = A * (A + 1 + (A - 1) * cosW + twoSqrtA);
    const b1 = -2 * A * (A - 1 + (A + 1) * cosW);
    const b2 = A * (A + 1 + (A - 1) * cosW - twoSqrtA);
    const a0 = A + 1 - (A - 1) * cosW + twoSqrtA;
    const a1 = 2 * (A - 1 - (A + 1) * cosW);
    const a2 = A + 1 - (A - 1) * cosW - twoSqrtA;
    return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
  };

  const makeHighPass = (fc: number, q: number) => {
    const w0 = (2 * Math.PI * fc) / sr;
    const cosW = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const b0 = (1 + cosW) / 2;
    const b1 = -(1 + cosW);
    const b2 = (1 + cosW) / 2;
    const a0 = 1 + alpha;
    const a1 = -2 * cosW;
    const a2 = 1 - alpha;
    return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
  };

  const hs = makeHighShelf(1681.97, 4.0, 0.7071);
  const hp = makeHighPass(38.13, 0.5);

  const blockSize = Math.max(256, Math.floor(sr * 0.4));
  const hop = Math.max(128, Math.floor(sr * 0.1));
  const numBlocks = Math.max(1, Math.floor((len - blockSize) / hop) + 1);
  const blockPower = new Float64Array(numBlocks);

  for (let ch = 0; ch < numCh; ch++) {
    const src = buffer.getChannelData(ch);
    const filtered = new Float32Array(len);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    let p1 = 0, p2 = 0, q1 = 0, q2 = 0;

    for (let i = 0; i < len; i++) {
      const x = src[i];
      const s1 = hs.b0 * x + hs.b1 * x1 + hs.b2 * x2 - hs.a1 * y1 - hs.a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = s1;

      const s2 = hp.b0 * s1 + hp.b1 * p1 + hp.b2 * p2 - hp.a1 * q1 - hp.a2 * q2;
      p2 = p1; p1 = s1; q2 = q1; q1 = s2;
      filtered[i] = s2;
    }

    for (let b = 0; b < numBlocks; b++) {
      const start = b * hop;
      const end = Math.min(len, start + blockSize);
      let sum = 0;
      for (let i = start; i < end; i++) {
        const v = filtered[i];
        sum += v * v;
      }
      blockPower[b] += sum / Math.max(1, end - start);
    }
  }

  // Absolute gate at -70 LUFS
  const absGate = Math.pow(10, (-70 + 0.691) / 10);
  let gatedSum = 0;
  let gatedCount = 0;
  for (let b = 0; b < numBlocks; b++) {
    if (blockPower[b] > absGate) {
      gatedSum += blockPower[b];
      gatedCount++;
    }
  }
  if (gatedCount === 0) return -70;

  // Relative gate at -10 LU below ungated average
  const relGate = (gatedSum / gatedCount) * Math.pow(10, -10 / 10);
  let finalSum = 0;
  let finalCount = 0;
  for (let b = 0; b < numBlocks; b++) {
    if (blockPower[b] > relGate) {
      finalSum += blockPower[b];
      finalCount++;
    }
  }
  if (finalCount === 0) return -70;

  const lufs = -0.691 + 10 * Math.log10(finalSum / finalCount);
  return Number.isFinite(lufs) ? Math.max(-70, Math.min(0, lufs)) : -70;
}

export function normalizeBufferLufs(
  buffer: AudioBuffer,
  targetLufs = -16,
  ceilingDb = -1.0
): AudioBuffer {
  const currentLufs = measureIntegratedLufs(buffer);
  const deltaDb = currentLufs <= -65 ? 0 : Math.max(-18, Math.min(24, targetLufs - currentLufs));
  const gain = dbToGain(deltaDb);
  const ceiling = dbToGain(ceilingDb);

  const out = new AudioBuffer({
    length: buffer.length,
    numberOfChannels: buffer.numberOfChannels,
    sampleRate: buffer.sampleRate,
  });

  // Soft-knee peak limiter at ceiling so normalization never hard-clips
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = out.getChannelData(ch);
    for (let i = 0; i < src.length; i++) {
      let s = src[i] * gain;
      const abs = Math.abs(s);
      if (abs > ceiling) {
        s = Math.sign(s) * (ceiling * Math.tanh(abs / ceiling));
      }
      dst[i] = Math.max(-0.99, Math.min(0.99, s));
    }
  }
  return out;
}

export function trimBuffer(buffer: AudioBuffer, startSec: number, endSec: number): AudioBuffer {
  const sr = buffer.sampleRate;
  const s = Math.max(0, Math.min(buffer.length - 1, Math.floor(startSec * sr)));
  const e = Math.max(s + 1, Math.min(buffer.length, Math.floor(endSec * sr)));
  const newLen = e - s;

  const out = new AudioBuffer({
    length: newLen,
    numberOfChannels: buffer.numberOfChannels,
    sampleRate: sr,
  });

  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    out.getChannelData(ch).set(buffer.getChannelData(ch).subarray(s, e));
  }
  return out;
}

export function applyFadeBuffer(
  buffer: AudioBuffer,
  fadeInSec = 0.35,
  fadeOutSec = 0.45
): AudioBuffer {
  const sr = buffer.sampleRate;
  const len = buffer.length;
  const fadeInSamples = Math.min(Math.floor(len * 0.4), Math.floor(fadeInSec * sr));
  const fadeOutSamples = Math.min(Math.floor(len * 0.4), Math.floor(fadeOutSec * sr));

  const out = new AudioBuffer({
    length: len,
    numberOfChannels: buffer.numberOfChannels,
    sampleRate: sr,
  });

  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = out.getChannelData(ch);
    dst.set(src);

    for (let i = 0; i < fadeInSamples; i++) {
      const t = i / fadeInSamples;
      dst[i] *= 0.5 - 0.5 * Math.cos(Math.PI * t);
    }
    for (let i = 0; i < fadeOutSamples; i++) {
      const t = i / fadeOutSamples;
      const idx = len - fadeOutSamples + i;
      dst[idx] *= 0.5 + 0.5 * Math.cos(Math.PI * t);
    }
  }
  return out;
}

/**
 * AI Dead-Air Silence Trimmer:
 * Detects noise floor adaptively (10th percentile RMS), locates long silent gaps (> minSilenceSec),
 * preserves natural breath padding (paddingSec), and stitches speech segments with 15ms cosine crossfades.
 */
export function aiTrimDeadAir(
  buffer: AudioBuffer,
  minSilenceSec = 0.45,
  paddingSec = 0.12
): { buffer: AudioBuffer; removedSec: number; cuts: number } {
  const sr = buffer.sampleRate;
  const len = buffer.length;
  if (len < sr * 0.6) {
    return { buffer, removedSec: 0, cuts: 0 };
  }

  const ch0 = buffer.getChannelData(0);
  const winSize = Math.floor(sr * 0.02); // 20ms analysis window
  const numWins = Math.floor(len / winSize);
  const rmsDb = new Float32Array(numWins);

  for (let w = 0; w < numWins; w++) {
    const start = w * winSize;
    let sum = 0;
    for (let i = start; i < start + winSize; i++) {
      const v = ch0[i];
      sum += v * v;
    }
    rmsDb[w] = gainToDb(Math.sqrt(sum / winSize));
  }

  // Adaptive threshold: 10th percentile noise floor + 10 dB (clamped between -52 and -26 dB)
  const sorted = Float32Array.from(rmsDb).sort();
  const noiseFloor = sorted[Math.floor(numWins * 0.1)];
  const peakRms = sorted[Math.floor(numWins * 0.96)];
  if (peakRms < -58) {
    // Almost silent buffer — don't destroy it
    return { buffer, removedSec: 0, cuts: 0 };
  }
  const speechThresh = Math.max(-50, Math.min(-26, noiseFloor + 10));

  const minSilenceWins = Math.max(4, Math.floor(minSilenceSec / 0.02));
  const padWins = Math.max(1, Math.floor(paddingSec / 0.02));

  // Mark speech windows
  const keep = new Uint8Array(numWins);
  let silentRun = 0;
  for (let w = 0; w < numWins; w++) {
    if (rmsDb[w] >= speechThresh) {
      keep[w] = 1;
      silentRun = 0;
    } else {
      silentRun++;
      if (silentRun < minSilenceWins) {
        keep[w] = 1;
      }
    }
  }

  // Expand breath padding around kept speech windows
  const padded = new Uint8Array(numWins);
  for (let w = 0; w < numWins; w++) {
    if (keep[w]) {
      const a = Math.max(0, w - padWins);
      const b = Math.min(numWins - 1, w + padWins);
      for (let k = a; k <= b; k++) padded[k] = 1;
    }
  }

  // Collect contiguous kept sample ranges
  const segments: Array<[number, number]> = [];
  let inSeg = false;
  let segStart = 0;
  for (let w = 0; w < numWins; w++) {
    if (padded[w] && !inSeg) {
      inSeg = true;
      segStart = w * winSize;
    } else if (!padded[w] && inSeg) {
      inSeg = false;
      segments.push([segStart, Math.min(len, w * winSize)]);
    }
  }
  if (inSeg) {
    segments.push([segStart, len]);
  }

  if (segments.length === 0) {
    return { buffer, removedSec: 0, cuts: 0 };
  }

  const xfade = Math.floor(sr * 0.015); // 15ms crossfade
  let totalLen = 0;
  segments.forEach(([s, e], idx) => {
    const segLen = e - s;
    totalLen += idx === 0 ? segLen : Math.max(0, segLen - Math.min(xfade, segLen));
  });

  if (totalLen >= len - Math.floor(sr * 0.15) || totalLen < Math.floor(sr * 0.2)) {
    return { buffer, removedSec: 0, cuts: 0 };
  }

  const out = new AudioBuffer({
    length: totalLen,
    numberOfChannels: buffer.numberOfChannels,
    sampleRate: sr,
  });

  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = out.getChannelData(ch);
    let writePos = 0;

    segments.forEach(([s, e], idx) => {
      const segLen = e - s;
      if (idx === 0) {
        dst.set(src.subarray(s, e), 0);
        writePos = segLen;
      } else {
        const cf = Math.min(xfade, segLen, writePos);
        // Crossfade overlap region
        for (let i = 0; i < cf; i++) {
          const t = i / cf;
          const fadeOut = 0.5 + 0.5 * Math.cos(Math.PI * t);
          const fadeIn = 0.5 - 0.5 * Math.cos(Math.PI * t);
          dst[writePos - cf + i] = dst[writePos - cf + i] * fadeOut + src[s + i] * fadeIn;
        }
        // Copy remainder
        if (segLen > cf) {
          dst.set(src.subarray(s + cf, e), writePos);
          writePos += segLen - cf;
        }
      }
    });
  }

  const removedSec = Math.max(0, (len - totalLen) / sr);
  return { buffer: out, removedSec, cuts: Math.max(0, segments.length - 1) };
}
