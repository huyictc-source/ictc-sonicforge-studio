import { encodeWav, gainToDb } from './dspHelpers';

export interface TranscriptSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  isFiller: boolean;
  selectedForCut: boolean;
}

const VIETNAMESE_FILLER_RE = /\b(ừm|ờm|à|ờ|ừ|kiểu như|thì là|nói chung là|um|uh|erm)\b/i;

function formatSrtTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe % 1) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function exportSegmentsToSrt(segments: TranscriptSegment[]): string {
  const active = segments.filter((s) => !s.selectedForCut && s.text.trim().length > 0);
  return active
    .map((seg, idx) => `${idx + 1}\n${formatSrtTime(seg.startSec)} --> ${formatSrtTime(seg.endSec)}\n${seg.text.trim()}\n`)
    .join('\n');
}

/**
 * Local Zero-Key Speech & Pause/Hesitation Segmenter.
 * Detects spoken phrases vs long pauses/short low-energy hesitations for instant editing & SRT scaffolding.
 */
export function analyzeSpeechSegmentsLocal(buffer: AudioBuffer): TranscriptSegment[] {
  const sr = buffer.sampleRate;
  const ch0 = buffer.getChannelData(0);
  const len = ch0.length;
  const winSize = Math.floor(sr * 0.04); // 40ms
  const numWins = Math.floor(len / winSize);
  if (numWins < 2) return [];

  const rmsDb = new Float32Array(numWins);
  for (let w = 0; w < numWins; w++) {
    let sum = 0;
    const start = w * winSize;
    for (let i = start; i < start + winSize; i++) sum += ch0[i] * ch0[i];
    rmsDb[w] = gainToDb(Math.sqrt(sum / winSize));
  }

  const sorted = Float32Array.from(rmsDb).sort();
  const noiseFloor = sorted[Math.floor(numWins * 0.12)];
  const thresh = Math.max(-48, Math.min(-26, noiseFloor + 9));

  const segments: TranscriptSegment[] = [];
  let segStart = 0;
  let inSpeech = rmsDb[0] >= thresh;
  let phraseIdx = 1;

  for (let w = 1; w <= numWins; w++) {
    const curSpeech = w < numWins ? rmsDb[w] >= thresh : !inSpeech;
    if (curSpeech !== inSpeech || w === numWins) {
      const startSec = Number(((segStart * winSize) / sr).toFixed(2));
      const endSec = Number(((w * winSize) / sr).toFixed(2));
      const dur = endSec - startSec;

      if (dur >= 0.22) {
        if (inSpeech) {
          const isShortHesitation = dur < 0.42;
          segments.push({
            id: `seg-${segments.length + 1}`,
            startSec,
            endSec,
            text: isShortHesitation
              ? `[Ngập ngừng / ừm-à ngắn ${dur.toFixed(1)}s]`
              : `Đoạn lời thoại #${phraseIdx++} (${dur.toFixed(1)}s)`,
            isFiller: isShortHesitation,
            selectedForCut: false,
          });
        } else if (dur >= 0.5) {
          segments.push({
            id: `seg-${segments.length + 1}`,
            startSec,
            endSec,
            text: `[Khoảng lặng dài ${dur.toFixed(1)}s]`,
            isFiller: true,
            selectedForCut: false,
          });
        }
      }

      segStart = w;
      inSpeech = curSpeech;
    }
  }

  return segments;
}

/**
 * Downsamples an AudioBuffer to compact 16 kHz mono WAV base64 for multimodal Gemini transcription.
 */
async function bufferToCompactBase64Wav(buffer: AudioBuffer): Promise<string> {
  const targetSr = 16000;
  const maxSec = Math.min(buffer.duration, 180); // Cap at 3 minutes per request
  const offline = new OfflineAudioContext(1, Math.ceil(maxSec * targetSr), targetSr);
  const src = offline.createBufferSource();
  src.buffer = buffer;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  const wavBlob = encodeWav(rendered);
  const bytes = new Uint8Array(await wavBlob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Transcribes Vietnamese audio with timestamps & automatic filler-word tagging via Gemini 2.5 Flash.
 */
export async function transcribeWithGemini(
  buffer: AudioBuffer,
  apiKey: string
): Promise<{ segments: TranscriptSegment[]; engine: 'gemini' | 'local' }> {
  const key = apiKey.trim();
  if (!key) {
    return { segments: analyzeSpeechSegmentsLocal(buffer), engine: 'local' };
  }

  try {
    const base64Wav = await bufferToCompactBase64Wav(buffer);
    const prompt = `Transcribe this Vietnamese (or English) audio accurately into timestamped segments.
Mark "isFiller": true for any filler words/hesitations like "ừm", "à", "ờ", "kiểu như", "thì là", "um", "uh", or awkward false starts.
Return ONLY valid JSON:
{ "segments": [ { "startSec": number, "endSec": number, "text": string, "isFiller": boolean } ] }`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                { inlineData: { mimeType: 'audio/wav', data: base64Wav } },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        }),
      }
    );

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) throw new Error('Empty response');

    const parsed = JSON.parse(raw) as {
      segments?: Array<{ startSec: number; endSec: number; text: string; isFiller?: boolean }>;
    };
    if (!Array.isArray(parsed.segments) || parsed.segments.length === 0) {
      throw new Error('No segments');
    }

    const segments: TranscriptSegment[] = parsed.segments.map((s, idx) => {
      const filler = Boolean(s.isFiller) || VIETNAMESE_FILLER_RE.test(s.text);
      return {
        id: `gem-${idx + 1}`,
        startSec: Math.max(0, Number(s.startSec) || 0),
        endSec: Math.min(buffer.duration, Number(s.endSec) || buffer.duration),
        text: s.text || '',
        isFiller: filler,
        selectedForCut: false,
      };
    });
    return { segments, engine: 'gemini' };
  } catch {
    return { segments: analyzeSpeechSegmentsLocal(buffer), engine: 'local' };
  }
}

/**
 * Excises cut ranges from an AudioBuffer with smooth 15ms cosine crossfades.
 */
export function removeSegmentsFromBuffer(
  buffer: AudioBuffer,
  cutRanges: Array<[number, number]>
): AudioBuffer {
  if (cutRanges.length === 0) return buffer;
  const sr = buffer.sampleRate;
  const len = buffer.length;

  const sortedCuts = [...cutRanges]
    .map(([s, e]) => [Math.max(0, Math.floor(s * sr)), Math.min(len, Math.floor(e * sr))] as [number, number])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);

  const keepRanges: Array<[number, number]> = [];
  let cursor = 0;
  for (const [cs, ce] of sortedCuts) {
    if (cs > cursor) keepRanges.push([cursor, cs]);
    cursor = Math.max(cursor, ce);
  }
  if (cursor < len) keepRanges.push([cursor, len]);

  if (keepRanges.length === 0) return buffer;

  const xfade = Math.floor(sr * 0.015);
  let totalLen = 0;
  keepRanges.forEach(([s, e], idx) => {
    const segLen = e - s;
    totalLen += idx === 0 ? segLen : Math.max(0, segLen - Math.min(xfade, segLen));
  });
  if (totalLen < Math.floor(sr * 0.1)) return buffer;

  const out = new AudioBuffer({
    length: totalLen,
    numberOfChannels: buffer.numberOfChannels,
    sampleRate: sr,
  });

  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = out.getChannelData(ch);
    let writePos = 0;

    keepRanges.forEach(([s, e], idx) => {
      const segLen = e - s;
      if (idx === 0) {
        dst.set(src.subarray(s, e), 0);
        writePos = segLen;
      } else {
        const cf = Math.min(xfade, segLen, writePos);
        for (let i = 0; i < cf; i++) {
          const t = i / cf;
          const fadeOut = 0.5 + 0.5 * Math.cos(Math.PI * t);
          const fadeIn = 0.5 - 0.5 * Math.cos(Math.PI * t);
          dst[writePos - cf + i] = dst[writePos - cf + i] * fadeOut + src[s + i] * fadeIn;
        }
        if (segLen > cf) {
          dst.set(src.subarray(s + cf, e), writePos);
          writePos += segLen - cf;
        }
      }
    });
  }

  return out;
}
