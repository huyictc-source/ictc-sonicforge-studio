import type { ReverbRoomType, SaturationMode } from './types';
import { encodeMp3InWorker } from './workerClient';

export function dbToGain(db: number): number {
  if (db <= -96) return 0;
  return Math.pow(10, db / 20);
}

export function gainToDb(gain: number): number {
  if (gain <= 0.00001) return -96;
  return 20 * Math.log10(gain);
}

export function semitonesToRate(semitones: number): number {
  return Math.pow(2, semitones / 12);
}

/**
 * Generates an algorithmic stereo Impulse Response for Convolution Reverb.
 */
export function createImpulseResponse(
  ctx: BaseAudioContext,
  roomType: ReverbRoomType,
  decay: number,
  dampingHz: number
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const duration = Math.max(0.25, Math.min(8, decay));
  const length = Math.floor(sampleRate * duration);
  const impulse = ctx.createBuffer(2, length, sampleRate);

  // One-pole lowpass coefficient for natural HF damping over time
  const dampRatio = Math.min(0.99, Math.max(0.05, dampingHz / (sampleRate * 0.5)));

  // Room-specific acoustic profile
  const profile = {
    studio: { power: 2.8, earlyCount: 12, earlySpread: 0.028, stereoDecorrelation: 0.65 },
    hall: { power: 1.9, earlyCount: 22, earlySpread: 0.065, stereoDecorrelation: 0.9 },
    plate: { power: 2.2, earlyCount: 6, earlySpread: 0.012, stereoDecorrelation: 0.8 },
    cave: { power: 1.35, earlyCount: 30, earlySpread: 0.11, stereoDecorrelation: 0.98 },
  }[roomType];

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lpState = 0;
    // Deterministic pseudo-random per channel so L/R have rich stereo width
    let seed = ch === 0 ? 133791 : 982451;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };

    for (let i = 0; i < length; i++) {
      const t = i / length;
      const envelope = Math.pow(1 - t, profile.power);
      const raw = rand() * envelope;
      // Progressive high-frequency air absorption
      const alpha = Math.max(0.02, dampRatio * (1 - t * 0.65));
      lpState = lpState + alpha * (raw - lpState);
      data[i] = lpState * 0.85;
    }

    // Add distinct early reflections for realistic room placement
    for (let r = 0; r < profile.earlyCount; r++) {
      const delaySec =
        ((r + 1) / profile.earlyCount) * profile.earlySpread * (1 + (ch === 1 ? 0.07 : 0));
      const idx = Math.floor(delaySec * sampleRate);
      if (idx < length) {
        const gain = (1 - r / profile.earlyCount) * 0.45 * (r % 2 === 0 ? 1 : -1);
        data[idx] += gain * profile.stereoDecorrelation;
      }
    }
  }

  return impulse;
}

/**
 * Creates a WaveShaper curve for analog-modeled saturation & distortion.
 */
export function createDistortionCurve(
  mode: SaturationMode,
  drive: number
): Float32Array<ArrayBuffer> {
  const samples = 2048;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const amount = Math.max(0, Math.min(100, drive));

  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    if (amount < 0.5) {
      curve[i] = x;
      continue;
    }

    switch (mode) {
      case 'tape': {
        const k = 1 + (amount / 100) * 14;
        curve[i] = Math.tanh(x * k) / Math.tanh(k);
        break;
      }
      case 'tube': {
        // Asymmetric even-harmonic warmth
        const k = 1 + (amount / 100) * 22;
        const shifted = x + 0.12 * (amount / 100);
        curve[i] = Math.tanh(shifted * k) / Math.tanh(k) - Math.tanh(0.12 * (amount / 100) * k) / Math.tanh(k);
        break;
      }
      case 'fuzz': {
        const k = 1 + (amount / 100) * 65;
        curve[i] = Math.max(-0.85, Math.min(0.85, Math.atan(x * k) * 0.72));
        break;
      }
      case 'bitcrush': {
        // Quantized step curve (24 down to 3 levels)
        const steps = Math.max(3, Math.round(32 - (amount / 100) * 29));
        curve[i] = Math.round(x * steps) / steps;
        break;
      }
    }
  }
  return curve;
}

/**
 * Generates an 8-second studio-quality musical demo track (warm chords + bass + drums)
 * so users can immediately audition all effects without uploading a file.
 */
export async function generateDemoTrack(): Promise<AudioBuffer> {
  const sampleRate = 44100;
  const duration = 8.0; // 4 bars at 120 BPM
  const offline = new OfflineAudioContext(2, Math.floor(sampleRate * duration), sampleRate);

  const bpm = 120;
  const beat = 60 / bpm; // 0.5s

  // Master bus
  const master = offline.createGain();
  master.gain.value = 0.75;
  master.connect(offline.destination);

  // 1. Warm Electric Piano / Synth Pad Chords (Am9 -> Fmaj7 -> Cmaj9 -> G6)
  const chords = [
    [220.0, 261.63, 329.63, 392.0, 493.88],
    [174.61, 220.0, 261.63, 329.63, 392.0],
    [196.0, 261.63, 329.63, 392.0, 493.88],
    [196.0, 246.94, 293.66, 329.63, 440.0],
  ];

  chords.forEach((notes, barIdx) => {
    const startTime = barIdx * 4 * beat;
    const endTime = startTime + 3.85 * beat;

    notes.forEach((freq, nIdx) => {
      const osc = offline.createOscillator();
      const osc2 = offline.createOscillator();
      const filter = offline.createBiquadFilter();
      const env = offline.createGain();
      const panner = offline.createStereoPanner();

      osc.type = 'triangle';
      osc2.type = 'sawtooth';
      osc.frequency.value = freq;
      osc2.frequency.value = freq * 1.003; // gentle analog detune

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1800, startTime);
      filter.frequency.exponentialRampToValueAtTime(520, endTime);
      filter.Q.value = 1.2;

      const osc2Gain = offline.createGain();
      osc2Gain.gain.value = 0.18;

      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(0.095, startTime + 0.04);
      env.gain.exponentialRampToValueAtTime(0.04, startTime + 0.8);
      env.gain.exponentialRampToValueAtTime(0.0001, endTime);

      panner.pan.value = ((nIdx % 2 === 0 ? -1 : 1) * (0.18 + nIdx * 0.08));

      osc.connect(filter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(filter);
      filter.connect(env);
      env.connect(panner);
      panner.connect(master);

      osc.start(startTime);
      osc2.start(startTime);
      osc.stop(endTime + 0.05);
      osc2.stop(endTime + 0.05);
    });
  });

  // 2. Deep Sub Bass
  const bassNotes = [110.0, 87.31, 130.81, 98.0];
  bassNotes.forEach((freq, barIdx) => {
    for (let hit = 0; hit < 2; hit++) {
      const t = barIdx * 4 * beat + hit * 2 * beat;
      const osc = offline.createOscillator();
      const env = offline.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.28, t + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 1.8 * beat);
      osc.connect(env);
      env.connect(master);
      osc.start(t);
      osc.stop(t + 1.9 * beat);
    }
  });

  // 3. Crisp Drum Groove (Kick, Snare, Hi-Hat)
  const noiseBuffer = offline.createBuffer(1, sampleRate * 0.3, sampleRate);
  const noiseData = noiseBuffer.getChannelData(0);
  for (let i = 0; i < noiseData.length; i++) {
    noiseData[i] = Math.random() * 2 - 1;
  }

  for (let step = 0; step < 32; step++) {
    const t = step * (beat / 2);

    // Kick on 0, 6, 8, 14...
    if (step % 8 === 0 || step % 8 === 5) {
      const osc = offline.createOscillator();
      const env = offline.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
      env.gain.setValueAtTime(0.42, t);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc.connect(env);
      env.connect(master);
      osc.start(t);
      osc.stop(t + 0.25);
    }

    // Snare on 2, 6 (steps 2, 6, 10, 14...)
    if (step % 4 === 2) {
      const src = offline.createBufferSource();
      src.buffer = noiseBuffer;
      const hp = offline.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 1800;
      const env = offline.createGain();
      env.gain.setValueAtTime(0.22, t);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      src.connect(hp);
      hp.connect(env);
      env.connect(master);
      src.start(t);
      src.stop(t + 0.16);
    }

    // Closed Hi-Hat on every 8th note
    const hat = offline.createBufferSource();
    hat.buffer = noiseBuffer;
    const hp = offline.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7500;
    const env = offline.createGain();
    const vel = step % 2 === 0 ? 0.08 : 0.045;
    env.gain.setValueAtTime(vel, t);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    hat.connect(hp);
    hp.connect(env);
    env.connect(master);
    hat.start(t);
    hat.stop(t + 0.05);
  }

  return await offline.startRendering();
}

/**
 * Encodes an AudioBuffer into a standard 16-bit PCM WAV Blob.
 */
export function encodeWav(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      const int16 = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/**
 * Encodes an AudioBuffer into a high-quality 320 kbps Stereo MP3 Blob.
 * Runs off-main-thread inside dspWorker (and lazy-loads lamejs to shrink main bundle).
 */
export async function encodeMp3(buffer: AudioBuffer, kbps = 320): Promise<Blob> {
  const workerBlob = await encodeMp3InWorker(buffer, kbps);
  if (workerBlob) return workerBlob;

  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const encoder = new Mp3Encoder(numChannels, sampleRate, kbps);
  const blockSize = 1152;
  const chunks: Uint8Array<ArrayBuffer>[] = [];

  const left = buffer.getChannelData(0);
  const right = numChannels > 1 ? buffer.getChannelData(1) : left;

  const toInt16 = (src: Float32Array, start: number, len: number) => {
    const out = new Int16Array(len);
    for (let i = 0; i < len; i++) {
      const s = Math.max(-1, Math.min(1, src[start + i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  };

  for (let i = 0; i < buffer.length; i += blockSize) {
    const len = Math.min(blockSize, buffer.length - i);
    const lChunk = toInt16(left, i, len);
    const mp3buf =
      numChannels === 2
        ? encoder.encodeBuffer(lChunk, toInt16(right, i, len))
        : encoder.encodeBuffer(lChunk);
    if (mp3buf.length > 0) {
      chunks.push(new Uint8Array(mp3buf));
    }
  }

  const end = encoder.flush();
  if (end.length > 0) {
    chunks.push(new Uint8Array(end));
  }

  return new Blob(chunks, { type: 'audio/mpeg' });
}

/**
 * Generates a subtle 12-second Studio Broadcast / Podcast BGM bed
 * so MC/Announcer users can test AI Auto-Ducking immediately.
 */
export async function generateBroadcastBgm(): Promise<AudioBuffer> {
  const sampleRate = 48000;
  const duration = 12.0;
  const offline = new OfflineAudioContext(2, sampleRate * duration, sampleRate);

  const master = offline.createGain();
  master.gain.value = 0.42;
  const lpf = offline.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.value = 1800; // Warm, voice-friendly BGM bed
  master.connect(lpf);
  lpf.connect(offline.destination);

  // Soft ambient corporate/news chord progression (Cmaj9 -> Am9 -> Fmaj7 -> G6)
  const chords = [
    [130.81, 196.0, 246.94, 293.66, 329.63],
    [110.0, 164.81, 220.0, 246.94, 329.63],
    [87.31, 174.61, 220.0, 261.63, 329.63],
    [98.0, 196.0, 246.94, 293.66, 329.63],
  ];

  chords.forEach((notes, idx) => {
    const start = idx * 3.0;
    const end = start + 3.05;
    notes.forEach((freq, nIdx) => {
      const osc = offline.createOscillator();
      osc.type = nIdx === 0 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      const env = offline.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(nIdx === 0 ? 0.22 : 0.08, start + 0.45);
      env.gain.setValueAtTime(nIdx === 0 ? 0.18 : 0.065, end - 0.5);
      env.gain.linearRampToValueAtTime(0.0001, end);

      const pan = offline.createStereoPanner();
      pan.pan.value = nIdx === 0 ? 0 : (nIdx % 2 === 0 ? -0.35 : 0.35);

      osc.connect(env);
      env.connect(pan);
      pan.connect(master);
      osc.start(start);
      osc.stop(end + 0.05);
    });
  });

  // Gentle muted pulse every 0.5s
  for (let i = 0; i < 24; i++) {
    const t = i * 0.5;
    const osc = offline.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.08);
    const env = offline.createGain();
    env.gain.setValueAtTime(i % 2 === 0 ? 0.14 : 0.06, t);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(env);
    env.connect(master);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  return await offline.startRendering();
}
