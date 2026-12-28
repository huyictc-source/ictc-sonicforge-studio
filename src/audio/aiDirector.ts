import { FACTORY_PRESETS } from './presets';
import type { FxChainParams, VoiceFingerprint } from './types';

export interface AiDirectorResult {
  params: FxChainParams;
  masterGain: number;
  reply: string;
  engine: 'local' | 'gemini';
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function runLocalSemanticDirector(
  prompt: string,
  currentParams: FxChainParams,
  currentMasterGain: number,
  fp: VoiceFingerprint | null
): AiDirectorResult {
  const q = prompt.toLowerCase();
  const next = structuredClone(currentParams);
  let masterGain = currentMasterGain;
  const actions: string[] = [];

  // Intensity multiplier
  const isStrong = /(mạnh|nhiều|rõ rệt|tối đa|cực|đậm|max)/.test(q);
  const isGentle = /(nhẹ|chút|ít|vừa phải|tự nhiên|dịu)/.test(q);
  const scale = isStrong ? 1.45 : isGentle ? 0.65 : 1.0;

  // 1. Style presets intent
  if (/(phát thanh|vtv|thời sự|radio|announcer)/.test(q)) {
    const p = FACTORY_PRESETS.find((x) => x.id === 'broadcast-announcer');
    if (p) {
      Object.assign(next, structuredClone(p.params));
      masterGain = p.masterGain;
      actions.push('Áp dụng cấu hình Phát thanh viên VTV/Radio (trầm ấm, cắt đục, nén chuẩn phát sóng)');
    }
  } else if (/(mc|sự kiện|sôi động|uy lực|hội trường|sân khấu)/.test(q)) {
    const p = FACTORY_PRESETS.find((x) => x.id === 'broadcast-mc');
    if (p) {
      Object.assign(next, structuredClone(p.params));
      masterGain = p.masterGain;
      actions.push('Áp dụng cấu hình MC Sự kiện (đẩy 3.4 kHz to rõ, nén chặt uy lực)');
    }
  } else if (/(podcast|tâm sự|gần gũi|trò chuyện)/.test(q)) {
    const p = FACTORY_PRESETS.find((x) => x.id === 'broadcast-podcast');
    if (p) {
      Object.assign(next, structuredClone(p.params));
      masterGain = p.masterGain;
      actions.push('Áp dụng cấu hình Podcast Studio ấm áp, gần micro');
    }
  } else if (/(đọc sách|thuyết minh|kể chuyện|audiobook)/.test(q)) {
    const p = FACTORY_PRESETS.find((x) => x.id === 'broadcast-audiobook');
    if (p) {
      Object.assign(next, structuredClone(p.params));
      masterGain = p.masterGain;
      actions.push('Áp dụng cấu hình Thuyết minh / Đọc sách tự nhiên, trong trẻo');
    }
  }

  // 2. Acoustic attribute adjustments
  if (/(ấm|trầm|dày|bass|nội lực|ngực)/.test(q)) {
    next.eq.enabled = true;
    next.eq.lowGain = clamp(next.eq.lowGain + 2.2 * scale, -12, 10);
    next.exciter.enabled = true;
    next.exciter.warmth = clamp(next.exciter.warmth + 0.22 * scale, 0, 1);
    next.exciter.mix = clamp(Math.max(next.exciter.mix, 0.55), 0, 1);
    actions.push(`Tăng độ trầm ấm (EQ Low ${next.eq.lowGain.toFixed(1)} dB + Vocal Warmth ${Math.round(next.exciter.warmth * 100)}%)`);
  }

  if (/(rõ|sáng|nét|sắc|air|trong trẻo|to rõ)/.test(q)) {
    next.eq.enabled = true;
    next.eq.highMidGain = clamp(next.eq.highMidGain + 2.0 * scale, -12, 10);
    next.eq.highGain = clamp(next.eq.highGain + 1.5 * scale, -12, 10);
    next.exciter.enabled = true;
    next.exciter.air = clamp(next.exciter.air + 0.2 * scale, 0, 1);
    actions.push(`Tăng độ rõ & sáng giọng (Presence ${next.eq.highMidGain.toFixed(1)} dB + Air ${Math.round(next.exciter.air * 100)}%)`);
  }

  if (/(nghẹt|đục|ồm|boxy|mũi|vang phòng|khử vang|echo)/.test(q)) {
    next.eq.enabled = true;
    next.eq.lowMidGain = clamp(next.eq.lowMidGain - 2.6 * scale, -10, 0);
    next.eq.lowMidFreq = fp ? Math.round(fp.fundamentalHz * 2.5) : 380;
    next.deReverb.enabled = true;
    next.deReverb.amount = clamp(0.65 * scale, 0.3, 1);
    next.reverb.enabled = false;
    actions.push(`Bật AI De-Reverb (${Math.round(next.deReverb.amount * 100)}%) khử vang phòng + cắt đục ${next.eq.lowMidGain.toFixed(1)} dB @ ${next.eq.lowMidFreq} Hz`);
  }

  if (/(chói|rít|âm s|xì|sibilan|gắt)/.test(q)) {
    next.deEsser.enabled = true;
    next.deEsser.threshold = clamp(next.deEsser.threshold - 4 * scale, -42, -12);
    next.deEsser.amount = clamp(next.deEsser.amount + 0.22 * scale, 0.2, 1);
    if (fp) next.deEsser.frequency = fp.sibilancePeakHz;
    actions.push(`Tăng De-Esser cắt chói âm S/X (${Math.round(next.deEsser.amount * 100)}% @ ${(next.deEsser.frequency / 1000).toFixed(1)} kHz)`);
  }

  if (/(ồn|nhiễu|quạt|sạch|lọc tạp âm|khử ồn|gió)/.test(q)) {
    next.aiDenoise.enabled = true;
    next.aiDenoise.strength = clamp(Math.max(next.aiDenoise.strength, 0.75) + 0.15 * scale, 0.3, 1);
    next.gate.enabled = true;
    next.gate.highPass = clamp(Math.max(next.gate.highPass, 85), 60, 130);
    actions.push(`Bật AI Neural Denoise (${Math.round(next.aiDenoise.strength * 100)}%) + High-Pass ${next.gate.highPass} Hz lọc tạp âm`);
  }

  if (/(to hơn|lớn hơn|nén|đều giọng|lực|punch)/.test(q)) {
    next.compressor.enabled = true;
    next.compressor.threshold = clamp(next.compressor.threshold - 3 * scale, -36, -10);
    next.compressor.ratio = clamp(next.compressor.ratio + 1.0 * scale, 2, 8);
    next.compressor.makeup = clamp(next.compressor.makeup + 2.0 * scale, 0, 12);
    masterGain = clamp(masterGain + 1.0 * scale, -6, 6);
    actions.push(`Tăng lực nén Broadcast (${next.compressor.ratio.toFixed(1)}:1, Makeup +${next.compressor.makeup.toFixed(1)} dB)`);
  }

  if (/(bớt vang|tắt vang|khô|dry)/.test(q)) {
    next.reverb.enabled = false;
    next.delay.enabled = false;
    actions.push('Tắt Reverb & Delay để giọng khô, gọn chuẩn phòng thu');
  } else if (/(thêm vang|reverb|không gian|rộng)/.test(q)) {
    next.reverb.enabled = true;
    next.reverb.mix = clamp(0.18 * scale, 0.08, 0.45);
    actions.push(`Thêm không gian Reverb (${Math.round(next.reverb.mix * 100)}%)`);
  }

  if (/(reset|gốc|mặc định|bỏ hết)/.test(q)) {
    const init = FACTORY_PRESETS.find((x) => x.id === 'factory-init');
    if (init) {
      Object.assign(next, structuredClone(init.params));
      masterGain = 0;
      actions.push('Đã đưa toàn bộ dàn FX về trạng thái sạch nguyên bản (Init)');
    }
  }

  if (actions.length === 0) {
    // Default helpful broadcast polish
    next.aiDenoise.enabled = true;
    next.eq.enabled = true;
    next.eq.lowGain = clamp(next.eq.lowGain + 1.5, -12, 8);
    next.eq.highMidGain = clamp(next.eq.highMidGain + 1.5, -12, 8);
    next.compressor.enabled = true;
    next.deEsser.enabled = true;
    actions.push('Tinh chỉnh cân bằng giọng phát thanh: bật AI Denoise, tăng nhẹ trầm ấm + độ rõ và nén đều giọng');
  }

  return {
    params: next,
    masterGain: Number(masterGain.toFixed(1)),
    reply: `Đã tinh chỉnh xong:\n• ${actions.join('\n• ')}`,
    engine: 'local',
  };
}

export async function runAiDirector(
  prompt: string,
  currentParams: FxChainParams,
  currentMasterGain: number,
  fp: VoiceFingerprint | null,
  geminiApiKey?: string
): Promise<AiDirectorResult> {
  const key = geminiApiKey?.trim();
  if (!key) {
    return runLocalSemanticDirector(prompt, currentParams, currentMasterGain, fp);
  }

  // Optional Pro Cloud AI via Gemini 2.5 Flash
  try {
    const sysPrompt = `You are an elite Vietnamese Broadcast & MC Audio Mastering Engineer inside ICTC SonicForge Studio.
Given the user's request, current FX JSON, and optional VoiceFingerprint JSON, return ONLY valid JSON with:
{
  "reply": "Short friendly Vietnamese explanation (2-3 bullet points) of what you changed and 1 vocal tip",
  "masterGain": number (-6 to 6),
  "patch": {
    "aiDenoise"?: { "enabled"?: boolean, "strength"?: number (0..1) },
    "gate"?: { "enabled"?: boolean, "threshold"?: number (-80..-10), "highPass"?: number (20..300) },
    "eq"?: { "enabled"?: boolean, "lowGain"?: number (-12..12), "lowFreq"?: number (60..250), "lowMidGain"?: number (-12..12), "lowMidFreq"?: number (220..900), "highMidGain"?: number (-12..12), "highMidFreq"?: number (1800..5500), "highGain"?: number (-12..12), "highFreq"?: number (7000..15000) },
    "deEsser"?: { "enabled"?: boolean, "frequency"?: number (4500..9500), "threshold"?: number (-45..-10), "amount"?: number (0..1) },
    "compressor"?: { "enabled"?: boolean, "threshold"?: number (-40..-6), "ratio"?: number (1.5..10), "makeup"?: number (0..12) },
    "exciter"?: { "enabled"?: boolean, "warmth"?: number (0..1), "air"?: number (0..1), "mix"?: number (0..1) },
    "reverb"?: { "enabled"?: boolean, "mix"?: number (0..0.5), "decay"?: number (0.3..4) }
  }
}`;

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
                {
                  text: `${sysPrompt}\n\nVoiceFingerprint: ${JSON.stringify(fp)}\nCurrentParams: ${JSON.stringify(currentParams)}\nUserRequest: ${prompt}`,
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.3,
          },
        }),
      }
    );

    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) throw new Error('Empty Gemini response');

    const parsed = JSON.parse(rawText) as {
      reply?: string;
      masterGain?: number;
      patch?: Partial<FxChainParams>;
    };

    const merged = structuredClone(currentParams);
    if (parsed.patch) {
      if (parsed.patch.aiDenoise) Object.assign(merged.aiDenoise, parsed.patch.aiDenoise);
      if (parsed.patch.gate) Object.assign(merged.gate, parsed.patch.gate);
      if (parsed.patch.eq) Object.assign(merged.eq, parsed.patch.eq);
      if (parsed.patch.deEsser) Object.assign(merged.deEsser, parsed.patch.deEsser);
      if (parsed.patch.compressor) Object.assign(merged.compressor, parsed.patch.compressor);
      if (parsed.patch.exciter) Object.assign(merged.exciter, parsed.patch.exciter);
      if (parsed.patch.reverb) Object.assign(merged.reverb, parsed.patch.reverb);
    }

    return {
      params: merged,
      masterGain: clamp(parsed.masterGain ?? currentMasterGain, -6, 6),
      reply: parsed.reply || 'Gemini AI đã tinh chỉnh dàn hiệu ứng theo yêu cầu của bạn.',
      engine: 'gemini',
    };
  } catch {
    const fallback = runLocalSemanticDirector(prompt, currentParams, currentMasterGain, fp);
    return {
      ...fallback,
      reply: `${fallback.reply}\n*(Ghi chú: Không kết nối được Gemini API key, đã tự động dùng AI cục bộ)*`,
      engine: 'local',
    };
  }
}
