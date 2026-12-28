import React, { useEffect, useRef, useState } from 'react';
import {
  FileAudio,
  Gauge,
  Headphones,
  Mic,
  MicOff,
  Redo2,
  Scissors,
  Sparkles,
  Square,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import type { SourceMode } from '../audio/types';

interface WaveformStageProps {
  sourceMode: SourceMode;
  audioBuffer: AudioBuffer | null;
  fileName: string;
  isPlaying: boolean;
  isLooping: boolean;
  loopStart: number;
  loopEnd: number;
  pitchSemitones: number;
  micActive: boolean;
  micMonitor: boolean;
  isRecording: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onFileSelected: (file: File) => void;
  onLoadDemo: () => void;
  onSeek: (sec: number) => void;
  onLoopRangeChange: (start: number, end: number) => void;
  onPitchChange: (semitones: number) => void;
  onToggleMic: () => void;
  onToggleMicMonitor: () => void;
  onToggleRecord: () => void;
  onTrimSelection: () => void;
  onApplyFade: () => void;
  onAiTrimSilence: () => void;
  onOpenAutoPerfect: () => void;
  onNormalizeLufs: (targetLufs: number) => void;
  onUndo: () => void;
  onRedo: () => void;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 10);
  return `${m}:${String(s).padStart(2, '0')}.${ms}`;
}

export const WaveformStage: React.FC<WaveformStageProps> = ({
  sourceMode,
  audioBuffer,
  fileName,
  isPlaying,
  isLooping,
  loopStart,
  loopEnd,
  pitchSemitones,
  micActive,
  micMonitor,
  isRecording,
  canUndo,
  canRedo,
  onFileSelected,
  onLoadDemo,
  onSeek,
  onLoopRangeChange,
  onPitchChange,
  onToggleMic,
  onToggleMicMonitor,
  onToggleRecord,
  onTrimSelection,
  onApplyFade,
  onAiTrimSilence,
  onOpenAutoPerfect,
  onNormalizeLufs,
  onUndo,
  onRedo,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragLoopStartRef = useRef<number | null>(null);

  useEffect(() => {
    if (sourceMode !== 'file') return;
    let rafId = 0;

    const buckets = 480;
    const peaksMin = new Float32Array(buckets);
    const peaksMax = new Float32Array(buckets);
    if (audioBuffer) {
      const ch0 = audioBuffer.getChannelData(0);
      const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : ch0;
      const step = Math.max(1, Math.floor(ch0.length / buckets));
      for (let b = 0; b < buckets; b++) {
        let min = 0;
        let max = 0;
        const start = b * step;
        const end = Math.min(ch0.length, start + step);
        const stride = Math.max(1, Math.floor((end - start) / 48));
        for (let i = start; i < end; i += stride) {
          const s = (ch0[i] + ch1[i]) * 0.5;
          if (s < min) min = s;
          if (s > max) max = s;
        }
        peaksMin[b] = min;
        peaksMax[b] = max;
      }
    }

    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas && audioBuffer) {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const tw = Math.max(100, Math.floor(rect.width * dpr));
        const th = Math.max(80, Math.floor(rect.height * dpr));
        if (canvas.width !== tw || canvas.height !== th) {
          canvas.width = tw;
          canvas.height = th;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          const w = rect.width;
          const h = rect.height;
          const midY = h / 2;

          ctx.fillStyle = '#0b0e13';
          ctx.fillRect(0, 0, w, h);

          if (isLooping && audioBuffer.duration > 0) {
            const x1 = (loopStart / audioBuffer.duration) * w;
            const x2 = ((loopEnd > loopStart ? loopEnd : audioBuffer.duration) / audioBuffer.duration) * w;
            ctx.fillStyle = 'rgba(242, 169, 59, 0.09)';
            ctx.fillRect(x1, 0, x2 - x1, h);
            ctx.fillStyle = 'rgba(242, 169, 59, 0.65)';
            ctx.fillRect(x1, 0, 1.5, h);
            ctx.fillRect(x2 - 1.5, 0, 1.5, h);
          }

          ctx.strokeStyle = 'rgba(255,255,255,0.06)';
          ctx.beginPath();
          ctx.moveTo(0, midY);
          ctx.lineTo(w, midY);
          ctx.stroke();

          const currentTime = audioEngine.getCurrentTime();
          const playX = (currentTime / audioBuffer.duration) * w;
          const barW = w / buckets;

          for (let b = 0; b < buckets; b++) {
            const x = b * barW;
            const yTop = midY - peaksMax[b] * (h * 0.44);
            const yBot = midY - peaksMin[b] * (h * 0.44);
            const barH = Math.max(1.5, yBot - yTop);
            ctx.fillStyle = x <= playX ? '#38bdf8' : '#3a4960';
            ctx.fillRect(x, yTop, Math.max(1, barW - 0.5), barH);
          }

          ctx.fillStyle = '#f2a93b';
          ctx.fillRect(playX - 1, 0, 2, h);

          ctx.font = '10px "JetBrains Mono", monospace';
          ctx.fillStyle = '#5c6678';
          const tickCount = 6;
          for (let i = 1; i < tickCount; i++) {
            const frac = i / tickCount;
            const tx = frac * w;
            ctx.fillText(formatTime(frac * audioBuffer.duration), tx + 3, 12);
          }

          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [sourceMode, audioBuffer, isLooping, loopStart, loopEnd, isPlaying]);

  const getTimeFromPointer = (e: React.PointerEvent<HTMLCanvasElement>): number => {
    if (!audioBuffer || !canvasRef.current) return 0;
    const rect = canvasRef.current.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    return frac * audioBuffer.duration;
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!audioBuffer) return;
    const t = getTimeFromPointer(e);
    if (e.shiftKey) {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragLoopStartRef.current = t;
    } else {
      onSeek(t);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragLoopStartRef.current === null || !audioBuffer) return;
    const t = getTimeFromPointer(e);
    const s = Math.min(dragLoopStartRef.current, t);
    const en = Math.max(dragLoopStartRef.current, t);
    if (en - s > 0.15) {
      onLoopRangeChange(s, en);
    }
  };

  const handleCanvasPointerUp = () => {
    dragLoopStartRef.current = null;
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onFileSelected(file);
  };

  const hasCustomSelection =
    audioBuffer !== null && (loopStart > 0.05 || loopEnd < audioBuffer.duration - 0.05);

  return (
    <div
      className="stage-panel"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={handleDrop}
      style={{ borderColor: isDraggingFile ? '#38bdf8' : undefined }}
    >
      <div className="panel-header">
        <span className="panel-header-title">
          {sourceMode === 'file' ? (
            <>
              <FileAudio size={14} color="#f2a93b" />
              <span style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {fileName || 'Waveform Timeline'}
              </span>
            </>
          ) : (
            <>
              <Mic size={14} color={micActive ? '#ef4444' : '#8f9aae'} />
              <span>Live Microphone Studio</span>
            </>
          )}
        </span>

        {sourceMode === 'file' ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onFileSelected(file);
                e.target.value = '';
              }}
            />
            {audioBuffer && (
              <>
                <button
                  type="button"
                  className="hw-btn icon-only"
                  style={{ width: 24, height: 24 }}
                  disabled={!canUndo}
                  onClick={onUndo}
                  title="Hoàn tác (Undo)"
                >
                  <Undo2 size={12} />
                </button>
                <button
                  type="button"
                  className="hw-btn icon-only"
                  style={{ width: 24, height: 24 }}
                  disabled={!canRedo}
                  onClick={onRedo}
                  title="Làm lại (Redo)"
                >
                  <Redo2 size={12} />
                </button>
              </>
            )}
            <button
              type="button"
              className="hw-btn"
              style={{ height: 24, padding: '0 8px', fontSize: 11 }}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={12} /> Nhập file
            </button>
            <button
              type="button"
              className="hw-btn"
              style={{ height: 24, padding: '0 8px', fontSize: 11 }}
              onClick={onLoadDemo}
            >
              <Sparkles size={12} color="#f2a93b" /> Demo Loop
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className={`hw-btn ${micMonitor ? 'active-cyan' : ''}`}
              style={{ height: 24, padding: '0 8px', fontSize: 11 }}
              onClick={onToggleMicMonitor}
              title="Bật/tắt nghe trực tiếp qua loa/tai nghe"
            >
              {micMonitor ? <Volume2 size={12} /> : <VolumeX size={12} />}
              {micMonitor ? 'Monitor ON' : 'Monitor OFF'}
            </button>
          </div>
        )}
      </div>

      {sourceMode === 'file' ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 170 }}>
          {audioBuffer ? (
            <>
              <div style={{ flex: 1, position: 'relative', minHeight: 116 }}>
                <canvas
                  ref={canvasRef}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  title="Nhấp để tua • Giữ Shift + kéo để chọn vùng Loop/Trim"
                  style={{ width: '100%', height: '100%', display: 'block', cursor: 'crosshair' }}
                />
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  padding: '5px 8px',
                  background: '#13171e',
                  borderTop: '1px solid var(--border-hairline)',
                  fontSize: 11,
                  color: 'var(--ink-secondary)',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="hw-btn primary"
                    style={{ height: 22, padding: '0 8px', fontSize: 10.5 }}
                    onClick={onOpenAutoPerfect}
                    title="Auto Hoàn Hảo 7 tầng AI DSP (STFT Wiener, De-Click, De-Pop, Syllabic AGC, 4x True-Peak -16/-14 LUFS)"
                  >
                    <Sparkles size={11} /> Auto Hoàn Hảo
                  </button>
                  <button
                    type="button"
                    className="hw-btn"
                    style={{ height: 22, padding: '0 7px', fontSize: 10.5 }}
                    disabled={!hasCustomSelection}
                    onClick={onTrimSelection}
                    title="Cắt giữ lại vùng đã chọn (giữ Shift + kéo trên sóng)"
                  >
                    <Scissors size={11} /> Trim
                  </button>
                  <button
                    type="button"
                    className="hw-btn"
                    style={{ height: 22, padding: '0 7px', fontSize: 10.5 }}
                    onClick={onApplyFade}
                    title="Tạo hiệu ứng vào/ra mượt (Fade In/Out)"
                  >
                    Fade In/Out
                  </button>
                  <button
                    type="button"
                    className="hw-btn active-cyan"
                    style={{ height: 22, padding: '0 7px', fontSize: 10.5 }}
                    onClick={onAiTrimSilence}
                    title="AI tự phát hiện và cắt các khoảng im lặng/ngập ngừng dài (>0.45s)"
                  >
                    <Wand2 size={11} /> AI Cắt khoảng lặng
                  </button>
                  <button
                    type="button"
                    className="hw-btn"
                    style={{ height: 22, padding: '0 7px', fontSize: 10.5 }}
                    onClick={() => onNormalizeLufs(-16)}
                    title="Chuẩn hóa âm lượng chuẩn Phát thanh / Podcast (-16 LUFS)"
                  >
                    <Gauge size={11} color="#f2a93b" /> -16 LUFS
                  </button>
                </div>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span>Pitch:</span>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={pitchSemitones}
                    onChange={(e) => onPitchChange(parseFloat(e.target.value))}
                    onDoubleClick={() => onPitchChange(0)}
                    style={{ width: 64, accentColor: '#f2a93b' }}
                  />
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      minWidth: 36,
                      color: pitchSemitones !== 0 ? '#f2a93b' : 'var(--ink-primary)',
                    }}
                  >
                    {pitchSemitones > 0 ? `+${pitchSemitones}` : pitchSemitones}st
                  </span>
                </label>
              </div>
            </>
          ) : (
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                padding: 18,
                background: '#0c0f14',
                textAlign: 'center',
              }}
            >
              <div style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>
                Kéo thả bản thu giọng nói / file âm thanh (MP3, WAV, FLAC) vào đây
              </div>
              <div style={{ color: 'var(--ink-secondary)', fontSize: 12 }}>
                Hoặc chuyển sang <b>Live Mic</b> để nói trực tiếp qua dàn AI Phát thanh viên, hoặc thử bản Demo
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <button type="button" className="hw-btn primary" onClick={onLoadDemo}>
                  <Sparkles size={14} /> Tạo Demo Studio
                </button>
                <button type="button" className="hw-btn" onClick={() => fileInputRef.current?.click()}>
                  <Upload size={14} /> Chọn file từ máy
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div
          style={{
            flex: 1,
            minHeight: 170,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: 18,
            background: '#0c0f14',
            textAlign: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              type="button"
              className={`hw-btn ${micActive ? 'active-red' : 'primary'}`}
              onClick={onToggleMic}
            >
              {micActive ? <MicOff size={14} /> : <Mic size={14} />}
              {micActive ? 'Ngắt Microphone' : 'Kích hoạt Microphone'}
            </button>

            <button
              type="button"
              className={`hw-btn ${isRecording ? 'active-red' : ''}`}
              disabled={!micActive}
              onClick={onToggleRecord}
            >
              <Square size={12} fill={isRecording ? '#ef4444' : 'currentColor'} />
              {isRecording ? 'Dừng & Đưa vào Editor' : 'Ghi âm qua dàn AI FX'}
            </button>
          </div>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 11.5,
              color: 'var(--ink-secondary)',
              maxWidth: 480,
            }}
          >
            <Headphones size={13} color="#38bdf8" />
            <span>
              Đeo tai nghe khi bật Monitor để tránh vọng hú. Bật <b>AI Neural Denoise</b> & <b>AI Auto-Level</b> để giọng to rõ chuẩn MC.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
