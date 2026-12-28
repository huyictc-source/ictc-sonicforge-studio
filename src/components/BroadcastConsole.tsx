import React, { useState } from 'react';
import {
  Activity,
  Bot,
  ChevronDown,
  ChevronUp,
  Radio,
  Sliders,
  Sparkles,
  Stethoscope,
} from 'lucide-react';
import type { BroadcastStyle, FxChainParams, VoiceFingerprint } from '../audio/types';

interface BroadcastConsoleProps {
  broadcastStyle: BroadcastStyle;
  params: FxChainParams;
  fxIntensity: number;
  aiVocalRider: boolean;
  fingerprint: VoiceFingerprint | null;
  isScanningVoice: boolean;
  scanProgress: number;
  onSelectStyle: (style: BroadcastStyle) => void;
  onRunVoiceDoctor: () => void;
  onFxIntensityChange: (val: number) => void;
  onToggleAiVocalRider: () => void;
  onMacroChange: (macro: 'clean' | 'warmth' | 'clarity' | 'punch', value: number) => void;
  onOpenAiDirector: () => void;
}

const STYLE_LABELS: Array<{ id: BroadcastStyle; label: string }> = [
  { id: 'announcer', label: 'Phát thanh viên VTV' },
  { id: 'mc', label: 'MC Sự kiện' },
  { id: 'podcast', label: 'Podcast Ấm' },
  { id: 'audiobook', label: 'Thuyết minh' },
];

export const BroadcastConsole: React.FC<BroadcastConsoleProps> = ({
  broadcastStyle,
  params,
  fxIntensity,
  aiVocalRider,
  fingerprint,
  isScanningVoice,
  scanProgress,
  onSelectStyle,
  onRunVoiceDoctor,
  onFxIntensityChange,
  onToggleAiVocalRider,
  onMacroChange,
  onOpenAiDirector,
}) => {
  const [showReport, setShowReport] = useState(true);

  // Derive visual 0-100 macro positions from current FX params
  const cleanPct = params.aiDenoise.enabled ? Math.round(params.aiDenoise.strength * 100) : 0;
  const warmthPct = Math.round(
    Math.max(0, Math.min(100, ((params.eq.lowGain + 2) / 8) * 50 + (params.exciter.enabled ? params.exciter.warmth * 50 : 0)))
  );
  const clarityPct = Math.round(
    Math.max(0, Math.min(100, ((params.eq.highMidGain + 2) / 8) * 50 + (params.exciter.enabled ? params.exciter.air * 50 : 0)))
  );
  const punchPct = params.compressor.enabled
    ? Math.round(Math.max(0, Math.min(100, ((params.compressor.ratio - 1) / 6) * 60 + (params.compressor.makeup / 10) * 40)))
    : 0;

  return (
    <section className="broadcast-console">
      <div className="broadcast-row">
        {/* Left: Broadcast Styles & AI Voice Doctor */}
        <div className="broadcast-group">
          <span className="broadcast-badge">
            <Radio size={13} /> AI MC / BROADCAST
          </span>

          <div className="segmented-control">
            {STYLE_LABELS.map((st) => (
              <button
                key={st.id}
                type="button"
                className={`segmented-btn ${broadcastStyle === st.id ? 'active-amber' : ''}`}
                onClick={() => onSelectStyle(st.id)}
                style={{ padding: '4px 9px', fontSize: 11.5 }}
              >
                {st.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="hw-btn active-cyan"
            disabled={isScanningVoice}
            onClick={onRunVoiceDoctor}
            title="AI phân tích chất giọng thật (từ file hoặc 4 giây mic) và tự chỉnh toàn bộ dàn FX"
          >
            <Stethoscope size={13} />
            {isScanningVoice
              ? `Đang đo giọng ${Math.round(scanProgress * 100)}%...`
              : 'AI Voice Doctor'}
          </button>

          <button
            type="button"
            className={`hw-btn ${aiVocalRider ? 'active-emerald' : ''}`}
            onClick={onToggleAiVocalRider}
            title="AI tự động đẩy/hãm âm lượng giữ giọng luôn đều và to rõ quanh -16 LUFS"
          >
            <Activity size={13} />
            AI Auto-Level {aiVocalRider ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            className="hw-btn ictc-ai-btn"
            onClick={onOpenAiDirector}
            title="Mở Trợ lý AI Đạo diễn Âm thanh điều khiển bằng tiếng Việt tự nhiên"
          >
            <Bot size={13} /> AI Đạo diễn
          </button>
        </div>

        {/* Right: Global FX Intensity */}
        <div className="macro-intensity">
          <Sliders size={13} color="#f2a93b" />
          <span style={{ fontSize: 11.5, color: 'var(--ink-secondary)', whiteSpace: 'nowrap' }}>
            Cường độ FX:
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(fxIntensity * 100)}
            onChange={(e) => onFxIntensityChange(parseInt(e.target.value, 10) / 100)}
            style={{ width: 96, accentColor: '#f2a93b' }}
          />
          <span className="macro-val" style={{ color: '#f2a93b' }}>
            {Math.round(fxIntensity * 100)}%
          </span>
        </div>
      </div>

      {/* 4 Broadcast Macro Sliders */}
      <div className="macro-strip">
        <label className="macro-slider-card">
          <div className="macro-slider-head">
            <span>Độ sạch (AI Clean)</span>
            <span className="macro-val" style={{ color: '#10b981' }}>{cleanPct}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={cleanPct}
            onChange={(e) => onMacroChange('clean', parseInt(e.target.value, 10) / 100)}
            style={{ accentColor: '#10b981' }}
          />
        </label>

        <label className="macro-slider-card">
          <div className="macro-slider-head">
            <span>Độ ấm (Warmth)</span>
            <span className="macro-val" style={{ color: '#f2a93b' }}>{warmthPct}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={warmthPct}
            onChange={(e) => onMacroChange('warmth', parseInt(e.target.value, 10) / 100)}
            style={{ accentColor: '#f2a93b' }}
          />
        </label>

        <label className="macro-slider-card">
          <div className="macro-slider-head">
            <span>Độ rõ & Sáng (Clarity)</span>
            <span className="macro-val" style={{ color: '#38bdf8' }}>{clarityPct}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={clarityPct}
            onChange={(e) => onMacroChange('clarity', parseInt(e.target.value, 10) / 100)}
            style={{ accentColor: '#38bdf8' }}
          />
        </label>

        <label className="macro-slider-card">
          <div className="macro-slider-head">
            <span>Độ uy lực (Broadcast Punch)</span>
            <span className="macro-val" style={{ color: '#f97316' }}>{punchPct}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={punchPct}
            onChange={(e) => onMacroChange('punch', parseInt(e.target.value, 10) / 100)}
            style={{ accentColor: '#f97316' }}
          />
        </label>
      </div>

      {/* AI Voice Doctor Diagnostic Scorecard */}
      {fingerprint && (
        <div className="voice-doctor-card">
          <div className="voice-doctor-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 600, color: '#38bdf8' }}>
                <Sparkles size={13} /> Hồ sơ giọng nói AI
              </span>
              <span className="fp-chip">
                Chất giọng: <b>{fingerprint.registerLabel}</b> ({fingerprint.fundamentalHz} Hz)
              </span>
              <span className="fp-chip">
                LUFS: <b>{fingerprint.integratedLufs}</b>
              </span>
              <span className="fp-chip">
                Ồn nền: <b>{fingerprint.noiseFloorDb} dB</b>
              </span>
              <span className="fp-chip">
                Đỉnh âm S: <b>{(fingerprint.sibilancePeakHz / 1000).toFixed(1)} kHz</b>
              </span>
              <span
                className="fp-chip"
                style={{
                  borderColor: fingerprint.broadcastScore >= 80 ? '#10b981' : '#f2a93b',
                  color: fingerprint.broadcastScore >= 80 ? '#34d399' : '#fbbf24',
                }}
              >
                Điểm Phát sóng: <b>{fingerprint.broadcastScore}/100</b>
              </span>
            </div>
            <button
              type="button"
              className="hw-btn icon-only"
              style={{ width: 22, height: 22 }}
              onClick={() => setShowReport((v) => !v)}
              title="Thu gọn / Mở rộng báo cáo"
            >
              {showReport ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          </div>
          {showReport && (
            <div className="voice-doctor-body">
              <div>
                {fingerprint.diagnostics.map((d, i) => (
                  <div key={i} style={{ fontSize: 11.5, color: 'var(--ink-primary)' }}>
                    • {d}
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 11.5, color: '#93c5fd', borderLeft: '2px solid #38bdf8', paddingLeft: 10 }}>
                <b>Mẹo thu âm MC:</b> {fingerprint.coachingTips[0]}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
