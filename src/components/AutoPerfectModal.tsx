import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Play,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import {
  runAutoPerfectMastering,
  type AutoPerfectOptions,
  type AutoPerfectReport,
  type AutoPerfectStageProgress,
} from '../audio/autoPerfectEngine';
import type { BroadcastStyle } from '../audio/types';

interface AutoPerfectModalProps {
  open: boolean;
  audioBuffer: AudioBuffer | null;
  fileName: string;
  defaultStyle: BroadcastStyle;
  onClose: () => void;
  onApplyBuffer: (buffer: AudioBuffer, summary: string) => void;
}

const STYLES: Array<{ id: BroadcastStyle; label: string }> = [
  { id: 'announcer', label: 'Phát thanh viên VTV' },
  { id: 'mc', label: 'MC Sự kiện' },
  { id: 'podcast', label: 'Podcast Ấm' },
  { id: 'audiobook', label: 'Thuyết minh' },
];

export const AutoPerfectModal: React.FC<AutoPerfectModalProps> = ({
  open,
  audioBuffer,
  fileName,
  defaultStyle,
  onClose,
  onApplyBuffer,
}) => {
  const [options, setOptions] = useState<AutoPerfectOptions>({
    style: defaultStyle,
    targetLufs: -16,
    spectralDenoise: true,
    deClickAndDePop: true,
    trimDeadAir: false,
    strength: 0.85,
  });

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<AutoPerfectStageProgress | null>(null);
  const [report, setReport] = useState<AutoPerfectReport | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState<'none' | 'before' | 'after'>('none');

  const previewCtxRef = useRef<AudioContext | null>(null);
  const previewSrcRef = useRef<AudioBufferSourceNode | null>(null);

  const stopPreview = () => {
    if (previewSrcRef.current) {
      try {
        previewSrcRef.current.stop();
        previewSrcRef.current.disconnect();
      } catch {
        // ignore
      }
      previewSrcRef.current = null;
    }
    setPreviewPlaying('none');
  };

  useEffect(() => {
    return () => {
      stopPreview();
      if (previewCtxRef.current) {
        void previewCtxRef.current.close();
        previewCtxRef.current = null;
      }
    };
  }, []);

  if (!open) return null;

  const handlePreview = (which: 'before' | 'after') => {
    const targetBuf = which === 'before' ? audioBuffer : report?.buffer ?? null;
    if (!targetBuf) return;

    if (previewPlaying === which) {
      stopPreview();
      return;
    }

    stopPreview();
    if (!previewCtxRef.current) {
      previewCtxRef.current = new AudioContext();
    }
    const ctx = previewCtxRef.current;
    if (ctx.state === 'suspended') void ctx.resume();

    const src = ctx.createBufferSource();
    src.buffer = targetBuf;
    src.connect(ctx.destination);
    src.onended = () => setPreviewPlaying('none');
    src.start(0);
    previewSrcRef.current = src;
    setPreviewPlaying(which);
  };

  const handleRun = async () => {
    if (!audioBuffer || running) return;
    stopPreview();
    setRunning(true);
    setReport(null);
    try {
      const res = await runAutoPerfectMastering(audioBuffer, options, (p) => setProgress(p));
      setReport(res);
    } finally {
      setRunning(false);
    }
  };

  const handleApply = () => {
    if (!report) return;
    stopPreview();
    onApplyBuffer(
      report.buffer,
      `Auto Hoàn Hảo xong (${report.beforeLufs} → ${report.afterLufs} LUFS • Điểm ${report.beforeScore} → ${report.afterScore}/100 • Sửa ${report.clicksRepaired} click)`
    );
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      onClick={() => {
        stopPreview();
        onClose();
      }}
    >
      <div className="settings-modal" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                background: 'linear-gradient(135deg, #38bdf8, #f2a93b)',
                display: 'grid',
                placeItems: 'center',
                color: '#0b0e13',
              }}
            >
              <Wand2 size={18} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                ICTC Auto Hoàn Hảo — Studio AI Mastering 7 Tầng
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                STFT Ephraim-Malah Wiener • Cubic De-Click • Plosive De-Pop • Syllabic AGC • 4x True-Peak (-1.0 dBTP)
              </div>
            </div>
          </div>
          <button
            type="button"
            className="hw-btn icon-only"
            style={{ width: 28, height: 28 }}
            onClick={() => {
              stopPreview();
              onClose();
            }}
          >
            <X size={14} />
          </button>
        </div>

        <div className="settings-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {!audioBuffer ? (
            <div style={{ textAlign: 'center', padding: 24, color: 'var(--ink-secondary)' }}>
              Vui lòng tải file ghi âm hoặc thu giọng từ Live Mic trước khi chạy Auto Hoàn Hảo.
            </div>
          ) : (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 12px',
                  borderRadius: 6,
                  background: 'var(--bg-well)',
                  border: '1px solid var(--border-hairline)',
                  fontSize: 12,
                }}
              >
                <span>
                  File đang xử lý: <b style={{ color: '#38bdf8' }}>{fileName}</b>
                </span>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--ink-secondary)' }}>
                  {audioBuffer.duration.toFixed(1)}s • {audioBuffer.sampleRate / 1000} kHz
                </span>
              </div>

              {/* Options */}
              <div className="settings-field">
                <label className="settings-label">1. Phong cách giọng mục tiêu</label>
                <div className="segmented-control" style={{ display: 'flex', width: '100%' }}>
                  {STYLES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={`segmented-btn ${options.style === s.id ? 'active-amber' : ''}`}
                      style={{ flex: 1, justifyContent: 'center', padding: '6px 8px' }}
                      onClick={() => setOptions((o) => ({ ...o, style: s.id }))}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="settings-field">
                  <label className="settings-label">2. Chuẩn độ lớn phát hành (LUFS)</label>
                  <div className="segmented-control" style={{ display: 'flex' }}>
                    <button
                      type="button"
                      className={`segmented-btn ${options.targetLufs === -16 ? 'active' : ''}`}
                      style={{ flex: 1, justifyContent: 'center' }}
                      onClick={() => setOptions((o) => ({ ...o, targetLufs: -16 }))}
                    >
                      -16 LUFS (Podcast / Đài)
                    </button>
                    <button
                      type="button"
                      className={`segmented-btn ${options.targetLufs === -14 ? 'active' : ''}`}
                      style={{ flex: 1, justifyContent: 'center' }}
                      onClick={() => setOptions((o) => ({ ...o, targetLufs: -14 }))}
                    >
                      -14 LUFS (YouTube / TikTok)
                    </button>
                  </div>
                </div>

                <div className="settings-field">
                  <label className="settings-label">
                    3. Mức độ can thiệp AI ({Math.round(options.strength * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={30}
                    max={100}
                    value={Math.round(options.strength * 100)}
                    onChange={(e) =>
                      setOptions((o) => ({ ...o, strength: parseInt(e.target.value, 10) / 100 }))
                    }
                    style={{ width: '100%', accentColor: '#f2a93b', marginTop: 6 }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 12 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={options.spectralDenoise}
                    onChange={(e) => setOptions((o) => ({ ...o, spectralDenoise: e.target.checked }))}
                    style={{ accentColor: '#10b981' }}
                  />
                  Khử ồn phổ STFT Wiener (MMSE)
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={options.deClickAndDePop}
                    onChange={(e) => setOptions((o) => ({ ...o, deClickAndDePop: e.target.checked }))}
                    style={{ accentColor: '#38bdf8' }}
                  />
                  Khử click miệng & âm nổ P/B/T
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={options.trimDeadAir}
                    onChange={(e) => setOptions((o) => ({ ...o, trimDeadAir: e.target.checked }))}
                    style={{ accentColor: '#f2a93b' }}
                  />
                  Tự cắt khoảng lặng dài (&gt;0.55s)
                </label>
              </div>

              {/* Live 7-Stage Progress */}
              {running && progress && (
                <div className="pro-benefits-box" style={{ borderColor: 'rgba(56,189,248,0.45)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#38bdf8' }}>
                    <span>
                      Tầng {progress.stageIndex}/{progress.totalStages}: {progress.label}
                    </span>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>{progress.percent}%</span>
                  </div>
                  <div style={{ height: 6, background: '#0b0e13', borderRadius: 4, overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${progress.percent}%`,
                        height: '100%',
                        background: 'linear-gradient(90deg, #38bdf8, #f2a93b)',
                        transition: 'width 120ms ease',
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Before vs After Mastering Report */}
              {report && !running && (
                <div
                  className="voice-doctor-card"
                  style={{ borderColor: 'rgba(16,185,129,0.5)', background: 'rgba(12,24,22,0.75)' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, color: '#34d399' }}>
                      <CheckCircle2 size={15} /> Hoàn tất Auto Studio Mastering ({report.processingMs} ms)
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className={`hw-btn ${previewPlaying === 'before' ? 'active-amber' : ''}`}
                        style={{ height: 26, fontSize: 11 }}
                        onClick={() => handlePreview('before')}
                      >
                        {previewPlaying === 'before' ? <Square size={10} /> : <Play size={11} />} Nghe Gốc
                      </button>
                      <button
                        type="button"
                        className={`hw-btn ${previewPlaying === 'after' ? 'active-emerald' : 'active-cyan'}`}
                        style={{ height: 26, fontSize: 11 }}
                        onClick={() => handlePreview('after')}
                      >
                        {previewPlaying === 'after' ? <Square size={10} /> : <Play size={11} />} Nghe Sau Auto
                      </button>
                    </div>
                  </div>

                  <div className="settings-info-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                    <div className="info-box">
                      <div className="info-box-k">Điểm Phát sóng</div>
                      <div className="info-box-v" style={{ color: '#34d399', display: 'flex', alignItems: 'center', gap: 4 }}>
                        {report.beforeScore} <ArrowRight size={11} /> <b>{report.afterScore}/100</b>
                      </div>
                    </div>
                    <div className="info-box">
                      <div className="info-box-k">Độ lớn LUFS</div>
                      <div className="info-box-v" style={{ color: '#38bdf8', display: 'flex', alignItems: 'center', gap: 4 }}>
                        {report.beforeLufs} <ArrowRight size={11} /> <b>{report.afterLufs}</b>
                      </div>
                    </div>
                    <div className="info-box">
                      <div className="info-box-k">True Peak (4x OS)</div>
                      <div className="info-box-v" style={{ color: '#fbbf24' }}>
                        {report.truePeakDb} dBTP
                      </div>
                    </div>
                    <div className="info-box">
                      <div className="info-box-k">Ồn nền (Noise Floor)</div>
                      <div className="info-box-v">
                        {report.beforeNoiseDb} → {report.afterNoiseDb} dB
                      </div>
                    </div>
                    <div className="info-box">
                      <div className="info-box-k">Khử lỗi ghi âm</div>
                      <div className="info-box-v">
                        {report.clicksRepaired} click • {report.plosivesTamed} âm nổ P/B
                      </div>
                    </div>
                    <div className="info-box">
                      <div className="info-box-k">Rút gọn khoảng lặng</div>
                      <div className="info-box-v">
                        {report.silenceRemovedSec > 0 ? `-${report.silenceRemovedSec}s` : 'Giữ nguyên'}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Footer Actions */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 2 }}>
                <button
                  type="button"
                  className="hw-btn"
                  onClick={() => {
                    stopPreview();
                    onClose();
                  }}
                >
                  Đóng
                </button>
                <button
                  type="button"
                  className={`hw-btn ${report ? 'active-cyan' : 'primary'}`}
                  disabled={running}
                  onClick={() => void handleRun()}
                >
                  <Sparkles size={13} />
                  {running ? 'Đang chạy 7 tầng AI...' : report ? 'Chạy lại với tùy chọn mới' : 'Chạy Auto Hoàn Hảo ngay'}
                </button>
                {report && !running && (
                  <button type="button" className="hw-btn primary" onClick={handleApply}>
                    <CheckCircle2 size={13} /> Áp dụng vào Editor
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
