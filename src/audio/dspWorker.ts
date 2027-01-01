/**
 * Dedicated Module Web Worker for CPU-intensive DSP:
 * 1. Auto Perfect Stages 1-4 (DC/De-Pop, Cubic De-Click, STFT Ephraim-Malah Wiener, Syllabic AGC)
 * 2. MP3 320 kbps Encoding via dynamically imported @breezystack/lamejs
 * Runs off the Main UI Thread using zero-copy Transferable ArrayBuffers.
 */

function fftRadix2(re: Float32Array, im: Float32Array, direction: 1 | -1): void {
  const n = re.length;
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

function dbToGain(db: number): number {
  return db <= -96 ? 0 : Math.pow(10, db / 20);
}

function stageDePopAndDc(data: Float32Array, sr: number, strength: number): number {
  const len = data.length;
  let mean = 0;
  for (let i = 0; i < len; i++) mean += data[i];
  mean /= Math.max(1, len);
  for (let i = 0; i < len; i++) data[i] -= mean;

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

  const lpAlpha = (2 * Math.PI * 130) / (2 * Math.PI * 130 + sr);
  let lpState = 0;
  let lowEnv = 0;
  let fullEnv = 0;
  let plosivesTamed = 0;
  let inPlosive = false;

  for (let i = 0; i < len; i++) {
    const s = data[i];
    lpState += lpAlpha * (s - lpState);
    lowEnv = lowEnv * 0.992 + Math.abs(lpState) * 0.008;
    fullEnv = fullEnv * 0.992 + Math.abs(s) * 0.008;

    if (lowEnv > 0.045 && lowEnv > fullEnv * 0.78) {
      if (!inPlosive) {
        inPlosive = true;
        plosivesTamed++;
      }
      data[i] = s - lpState * (0.65 * strength);
    } else if (lowEnv < 0.025) {
      inPlosive = false;
    }
  }
  return plosivesTamed;
}

function stageDeClick(data: Float32Array, strength: number): number {
  const len = data.length;
  if (len < 32) return 0;
  let repaired = 0;
  let localAbsAvg = 0.005;
  const threshMult = 9.5 - strength * 3.0;
  for (let i = 4; i < len - 4; i++) {
    const d2 = Math.abs(data[i] - 0.5 * (data[i - 1] + data[i + 1]));
    localAbsAvg = localAbsAvg * 0.995 + d2 * 0.005;
    if (d2 > Math.max(0.035, localAbsAvg * threshMult)) {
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

function stageSpectralWienerRestore(data: Float32Array, strength: number): void {
  const n = 1024;
  const hop = 256;
  const len = data.length;
  if (len < n * 2) return;

  const half = n >> 1;
  const win = new Float32Array(n);
  for (let i = 0; i < n; i++) win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));

  const numFrames = Math.floor((len - n) / hop) + 1;
  const frameEnergy = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    const start = f * hop;
    let e = 0;
    for (let i = 0; i < n; i++) e += data[start + i] * data[start + i];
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
      for (let k = 0; k <= half; k++) noisePow[k] += re[k] * re[k] + im[k] * im[k];
      quietCount++;
      if (quietCount >= 40) break;
    }
  }
  if (quietCount === 0) return;

  const overSub = 1.0 + strength * 0.85;
  for (let k = 0; k <= half; k++) noisePow[k] = (noisePow[k] / quietCount) * overSub;

  const out = new Float32Array(len);
  const norm = new Float32Array(len);
  const prevMagSq = new Float32Array(half + 1);
  const prevGain = new Float32Array(half + 1).fill(1);
  const alphaDD = 0.94;
  const minFloor = 1 - strength * 0.88;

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
      const gain = Math.max(minFloor, Math.min(1, snrPriori / (1 + snrPriori)));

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
    if (norm[i] > 1e-6) data[i] = out[i] / norm[i];
  }
}

function stageSyllabicVocalLeveler(data: Float32Array, sr: number, strength: number): void {
  const len = data.length;
  const win = Math.max(256, Math.floor(sr * 0.05));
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
      desired = Math.max(maxCut, Math.min(maxBoost, Math.pow(targetRms / rms, 0.65 * strength)));
    } else {
      desired = smoothGain * 0.92 + 0.08;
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
      data[s + i] *= g0 + ((g1 - g0) * i) / span;
    }
  }
}

self.onmessage = async (event: MessageEvent) => {
  const msg = event.data as
    | {
        type: 'auto-perfect-core';
        id: number;
        channels: Float32Array[];
        sampleRate: number;
        deClickAndDePop: boolean;
        spectralDenoise: boolean;
        strength: number;
      }
    | {
        type: 'encode-mp3';
        id: number;
        left: Float32Array;
        right?: Float32Array;
        sampleRate: number;
        kbps: number;
      };

  try {
    if (msg.type === 'auto-perfect-core') {
      let plosivesTamed = 0;
      let clicksRepaired = 0;

      if (msg.deClickAndDePop) {
        self.postMessage({ type: 'progress', id: msg.id, stageIndex: 1, label: 'Khử nhiễu hạ âm (DC) & triệt âm nổ gió P/B/T...', percent: 12 });
        for (const ch of msg.channels) {
          plosivesTamed += stageDePopAndDc(ch, msg.sampleRate, msg.strength);
        }
        self.postMessage({ type: 'progress', id: msg.id, stageIndex: 2, label: 'Phát hiện & sửa tiếng tách miệng / click (Cubic Interpolation)...', percent: 28 });
        for (const ch of msg.channels) {
          clicksRepaired += stageDeClick(ch, msg.strength);
        }
      }

      if (msg.spectralDenoise) {
        self.postMessage({ type: 'progress', id: msg.id, stageIndex: 3, label: 'Khử ồn & làm sạch phổ STFT Wiener (Web Worker)...', percent: 48 });
        for (const ch of msg.channels) {
          stageSpectralWienerRestore(ch, msg.strength);
        }
      }

      self.postMessage({ type: 'progress', id: msg.id, stageIndex: 4, label: 'Cân bằng âm lượng theo âm tiết (AI Syllabic Leveler)...', percent: 64 });
      for (const ch of msg.channels) {
        stageSyllabicVocalLeveler(ch, msg.sampleRate, msg.strength);
      }

      const transferables = msg.channels.map((c) => c.buffer);
      (self as unknown as Worker).postMessage(
        { type: 'auto-perfect-done', id: msg.id, channels: msg.channels, plosivesTamed, clicksRepaired },
        transferables
      );
      return;
    }

    if (msg.type === 'encode-mp3') {
      const { Mp3Encoder } = await import('@breezystack/lamejs');
      const numChannels = msg.right ? 2 : 1;
      const encoder = new Mp3Encoder(numChannels, msg.sampleRate, msg.kbps);
      const blockSize = 1152;
      const chunks: Uint8Array<ArrayBuffer>[] = [];

      const toInt16 = (src: Float32Array, start: number, len: number) => {
        const out = new Int16Array(len);
        for (let i = 0; i < len; i++) {
          const s = Math.max(-1, Math.min(1, src[start + i]));
          out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        return out;
      };

      for (let i = 0; i < msg.left.length; i += blockSize) {
        const len = Math.min(blockSize, msg.left.length - i);
        const lChunk = toInt16(msg.left, i, len);
        const mp3buf =
          numChannels === 2 && msg.right
            ? encoder.encodeBuffer(lChunk, toInt16(msg.right, i, len))
            : encoder.encodeBuffer(lChunk);
        if (mp3buf.length > 0) chunks.push(new Uint8Array(mp3buf));
      }
      const end = encoder.flush();
      if (end.length > 0) chunks.push(new Uint8Array(end));

      const blob = new Blob(chunks, { type: 'audio/mpeg' });
      self.postMessage({ type: 'encode-mp3-done', id: msg.id, blob });
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: msg.id, error: String(err) });
  }
};
