import React, { useRef } from 'react';
import {
  Cable,
  Headphones,
  Mic,
  Music,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import type { AudioDeviceOption, BgmParams } from '../audio/types';

interface BgmDuckingDeckProps {
  bgmName: string;
  bgmLoaded: boolean;
  bgmPlaying: boolean;
  bgmParams: BgmParams;
  bgmDuckDb: number;
  devices: AudioDeviceOption[];
  selectedInputId: string;
  selectedOutputId: string;
  onLoadBgmFile: (file: File) => void;
  onLoadDemoBgm: () => void;
  onToggleBgmPlay: () => void;
  onBgmParamsChange: (patch: Partial<BgmParams>) => void;
  onRefreshDevices: () => void;
  onSelectInput: (deviceId: string) => void;
  onSelectOutput: (deviceId: string) => void;
}

export const BgmDuckingDeck: React.FC<BgmDuckingDeckProps> = ({
  bgmName,
  bgmLoaded,
  bgmPlaying,
  bgmParams,
  bgmDuckDb,
  devices,
  selectedInputId,
  selectedOutputId,
  onLoadBgmFile,
  onLoadDemoBgm,
  onToggleBgmPlay,
  onBgmParamsChange,
  onRefreshDevices,
  onSelectInput,
  onSelectOutput,
}) => {
  const bgmFileRef = useRef<HTMLInputElement | null>(null);

  const inputs = devices.filter((d) => d.kind === 'audioinput');
  const outputs = devices.filter((d) => d.kind === 'audiooutput');
  const selectedOutputObj = outputs.find((d) => d.deviceId === selectedOutputId);

  return (
    <section className="bgm-routing-deck">
      {/* Left: BGM Track & AI Auto-Ducking */}
      <div className="deck-card">
        <div className="deck-card-head">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <Music size={13} color="#a78bfa" />
            <span>Nhạc nền MC (BGM) & AI Auto-Ducking</span>
          </span>

          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            {bgmPlaying && bgmParams.duckingEnabled && (
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10,
                  padding: '1px 6px',
                  borderRadius: 3,
                  background: bgmDuckDb < -2 ? 'rgba(242,169,59,0.2)' : 'rgba(56,189,248,0.12)',
                  color: bgmDuckDb < -2 ? '#fbbf24' : '#38bdf8',
                }}
              >
                {bgmDuckDb < -2 ? `DUCK ${bgmDuckDb.toFixed(1)} dB` : 'READY'}
              </span>
            )}
            <input
              ref={bgmFileRef}
              type="file"
              accept="audio/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onLoadBgmFile(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="hw-btn"
              style={{ height: 24, padding: '0 8px', fontSize: 11 }}
              onClick={() => bgmFileRef.current?.click()}
            >
              <Upload size={11} /> Nạp nhạc
            </button>
            <button
              type="button"
              className="hw-btn"
              style={{ height: 24, padding: '0 8px', fontSize: 11 }}
              onClick={onLoadDemoBgm}
              title="Tạo sẵn nhạc nền bản tin / Podcast ấm áp"
            >
              <Sparkles size={11} color="#a78bfa" /> Nhạc Studio
            </button>
            <button
              type="button"
              className={`hw-btn ${bgmPlaying ? 'active-cyan' : 'primary'}`}
              style={{ height: 24, padding: '0 8px', fontSize: 11 }}
              disabled={!bgmLoaded}
              onClick={onToggleBgmPlay}
            >
              {bgmPlaying ? <Square size={10} /> : <Play size={11} />}
              {bgmPlaying ? 'Dừng' : 'Phát BGM'}
            </button>
          </div>
        </div>

        <div className="deck-card-controls">
          <span
            style={{
              fontSize: 11,
              color: bgmLoaded ? 'var(--ink-primary)' : 'var(--ink-muted)',
              maxWidth: 160,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {bgmName || 'Chưa nạp nhạc nền'}
          </span>

          <label className="deck-inline-slider">
            <Volume2 size={12} color="#a78bfa" />
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(bgmParams.volume * 100)}
              onChange={(e) => onBgmParamsChange({ volume: parseInt(e.target.value, 10) / 100 })}
              style={{ width: 68, accentColor: '#a78bfa' }}
            />
            <span className="macro-val">{Math.round(bgmParams.volume * 100)}%</span>
          </label>

          <button
            type="button"
            className={`hw-btn ${bgmParams.duckingEnabled ? 'active-amber' : ''}`}
            style={{ height: 24, padding: '0 8px', fontSize: 11 }}
            onClick={() => onBgmParamsChange({ duckingEnabled: !bgmParams.duckingEnabled })}
            title="AI tự hạ nhỏ nhạc nền mỗi khi MC cất giọng nói"
          >
            AI Ducking {bgmParams.duckingEnabled ? 'ON' : 'OFF'}
          </button>

          <label className="deck-inline-slider" title="Mức hạ nhỏ nhạc nền khi có giọng nói">
            <span>Hạ:</span>
            <input
              type="range"
              min={-24}
              max={-3}
              step={1}
              value={bgmParams.duckDepthDb}
              onChange={(e) => onBgmParamsChange({ duckDepthDb: parseInt(e.target.value, 10) })}
              style={{ width: 60, accentColor: '#f2a93b' }}
            />
            <span className="macro-val">{bgmParams.duckDepthDb}dB</span>
          </label>
        </div>
      </div>

      {/* Right: Input / Output Audio Routing (Virtual Mic for OBS, Zoom, Teams) */}
      <div className="deck-card">
        <div className="deck-card-head">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <Cable size={13} color="#10b981" />
            <span>Định tuyến Mic & Micro Ảo (OBS / Zoom / Live)</span>
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {selectedOutputObj?.isVirtualCable && (
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 9.5,
                  padding: '1px 6px',
                  borderRadius: 3,
                  background: 'rgba(16,185,129,0.18)',
                  color: '#34d399',
                }}
              >
                VIRTUAL MIC ACTIVE
              </span>
            )}
            <button
              type="button"
              className="hw-btn icon-only"
              style={{ width: 24, height: 24 }}
              onClick={onRefreshDevices}
              title="Quét lại danh sách Micro & Loa / VB-Cable"
            >
              <RefreshCw size={11} />
            </button>
          </div>
        </div>

        <div className="deck-card-controls">
          <label className="deck-select-group">
            <Mic size={12} color="#38bdf8" />
            <select
              className="studio-select"
              style={{ height: 26, fontSize: 11, maxWidth: 185 }}
              value={selectedInputId}
              onChange={(e) => onSelectInput(e.target.value)}
              title="Chọn Microphone đầu vào"
            >
              <option value="default">Mic mặc định hệ thống</option>
              {inputs.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>

          <label className="deck-select-group">
            <Headphones size={12} color="#10b981" />
            <select
              className="studio-select"
              style={{ height: 26, fontSize: 11, maxWidth: 215 }}
              value={selectedOutputId}
              onChange={(e) => onSelectOutput(e.target.value)}
              title="Chọn Loa hoặc VB-Cable Input để phát giọng sang OBS/Zoom/Teams"
            >
              <option value="default">Loa / Tai nghe mặc định</option>
              {outputs.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.isVirtualCable ? '★ [Virtual] ' : ''}
                  {d.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </section>
  );
};
