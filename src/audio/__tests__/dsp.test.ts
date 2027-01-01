import { beforeAll, describe, expect, it } from 'vitest';
import {
  aiTrimDeadAir,
  applyFadeBuffer,
  measureIntegratedLufs,
  normalizeBufferLufs,
  trimBuffer,
} from '../bufferEditor';
import { analyzeSpeechSegmentsLocal, exportSegmentsToSrt } from '../transcriptEngine';
import { analyzeVoiceBuffer, prescribeBroadcastParams } from '../voiceDoctor';

// Minimal AudioBuffer polyfill for Node Vitest environment
class MockAudioBuffer {
  public readonly sampleRate: number;
  public readonly length: number;
  public readonly numberOfChannels: number;
  public readonly duration: number;
  private readonly channels: Float32Array[];

  constructor(opts: { length: number; numberOfChannels: number; sampleRate: number }) {
    this.length = opts.length;
    this.numberOfChannels = opts.numberOfChannels;
    this.sampleRate = opts.sampleRate;
    this.duration = opts.length / opts.sampleRate;
    this.channels = Array.from({ length: opts.numberOfChannels }, () => new Float32Array(opts.length));
  }

  getChannelData(ch: number): Float32Array {
    return this.channels[ch];
  }
}

beforeAll(() => {
  if (typeof globalThis.AudioBuffer === 'undefined') {
    (globalThis as unknown as { AudioBuffer: typeof MockAudioBuffer }).AudioBuffer = MockAudioBuffer;
  }
});

function createSineBuffer(freqHz: number, durationSec: number, amp = 0.25, sr = 48000): AudioBuffer {
  const len = Math.floor(sr * durationSec);
  const buf = new AudioBuffer({ length: len, numberOfChannels: 2, sampleRate: sr });
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);
  for (let i = 0; i < len; i++) {
    const s = Math.sin((2 * Math.PI * freqHz * i) / sr) * amp;
    l[i] = s;
    r[i] = s;
  }
  return buf;
}

describe('ICTC SonicForge DSP & AI Engine', () => {
  it('measures silent buffer LUFS safely at -70 without NaN', () => {
    const silent = new AudioBuffer({ length: 48000, numberOfChannels: 2, sampleRate: 48000 });
    const lufs = measureIntegratedLufs(silent);
    expect(Number.isFinite(lufs)).toBe(true);
    expect(lufs).toBe(-70);
  });

  it('normalizes integrated LUFS accurately to -16 LUFS with peak ceiling', () => {
    const quiet = createSineBuffer(440, 2.0, 0.05);
    const before = measureIntegratedLufs(quiet);
    expect(before).toBeLessThan(-20);

    const normed = normalizeBufferLufs(quiet, -16, -1.0);
    const after = measureIntegratedLufs(normed);
    expect(after).toBeGreaterThan(-17.5);
    expect(after).toBeLessThan(-14.5);
  });

  it('trims and fades AudioBuffer immutably', () => {
    const buf = createSineBuffer(220, 3.0, 0.3);
    const trimmed = trimBuffer(buf, 0.5, 1.5);
    expect(trimmed.duration).toBeCloseTo(1.0, 2);

    const faded = applyFadeBuffer(trimmed, 0.2, 0.2);
    expect(Math.abs(faded.getChannelData(0)[0])).toBeLessThan(0.001);
    expect(Math.abs(faded.getChannelData(0)[faded.length - 1])).toBeLessThan(0.01);
  });

  it('AI Dead-Air Silence Trimmer removes long silent gaps cleanly', () => {
    const sr = 48000;
    const total = sr * 4;
    const buf = new AudioBuffer({ length: total, numberOfChannels: 1, sampleRate: sr });
    const ch = buf.getChannelData(0);
    // Speech from 0..1s and 2.5..3.5s, silence in between (1.5s gap)
    for (let i = 0; i < sr; i++) ch[i] = Math.sin((2 * Math.PI * 180 * i) / sr) * 0.35;
    for (let i = Math.floor(sr * 2.5); i < Math.floor(sr * 3.5); i++) {
      ch[i] = Math.sin((2 * Math.PI * 180 * i) / sr) * 0.35;
    }

    const res = aiTrimDeadAir(buf, 0.45, 0.12);
    expect(res.removedSec).toBeGreaterThan(0.8);
    expect(res.buffer.duration).toBeLessThan(buf.duration);
  });

  it('AI Voice Doctor estimates fundamental pitch and prescribes broadcast params', () => {
    const maleVoice = createSineBuffer(130, 1.5, 0.22);
    const fp = analyzeVoiceBuffer(maleVoice);
    expect(fp.fundamentalHz).toBeGreaterThan(115);
    expect(fp.fundamentalHz).toBeLessThan(145);
    expect(fp.broadcastScore).toBeGreaterThanOrEqual(25);

    const rx = prescribeBroadcastParams(fp, 'announcer');
    expect(rx.params.deEsser.enabled).toBe(true);
    expect(rx.params.compressor.enabled).toBe(true);
    expect(rx.summary).toContain('Hz');
  });

  it('generates valid SRT subtitles and detects local speech segments', () => {
    const srt = exportSegmentsToSrt([
      { id: '1', startSec: 0.5, endSec: 2.25, text: 'Xin chào quý vị khán giả', isFiller: false, selectedForCut: false },
      { id: '2', startSec: 2.3, endSec: 2.8, text: 'ừm', isFiller: true, selectedForCut: true },
    ]);
    expect(srt).toContain('00:00:00,500 --> 00:00:02,250');
    expect(srt).toContain('Xin chào quý vị khán giả');
    expect(srt).not.toContain('ừm');

    const buf = createSineBuffer(200, 1.5, 0.3);
    const segs = analyzeSpeechSegmentsLocal(buf);
    expect(segs.length).toBeGreaterThan(0);
  });
});
