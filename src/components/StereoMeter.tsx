import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import type { AiDenoiseStatus } from '../audio/types';
import { RotaryKnob } from './RotaryKnob';

interface StereoMeterProps {
  masterGainDb: number;
  aiVocalRider: boolean;
  onMasterGainChange: (db: number) => void;
  onMeterUpdate?: (telemetry: {
    compReductionDb: number;
    deEsserReductionDb: number;
    deReverbReductionDb: number;
    vocalRiderGainDb: number;
    bgmDuckDb: number;
    gateOpen: boolean;
    aiDenoiseStatus: AiDenoiseStatus;
  }) => void;
}

const DB_MARKS = [0, -6, -12, -24, -48];

function dbToPercent(db: number): number {
  const clamped = Math.max(-60, Math.min(0, db));
  return ((clamped + 60) / 60) * 100;
}

export const StereoMeter: React.FC<StereoMeterProps> = ({
  masterGainDb,
  aiVocalRider,
  onMasterGainChange,
  onMeterUpdate,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const clipBtnRef = useRef<HTMLButtonElement | null>(null);
  const peakDbRef = useRef<HTMLSpanElement | null>(null);
  const lufsRef = useRef<HTMLSpanElement | null>(null);
  const riderRef = useRef<HTMLSpanElement | null>(null);
  const peakHoldL = useRef(-60);
  const peakHoldR = useRef(-60);
  const onMeterUpdateRef = useRef(onMeterUpdate);

  useEffect(() => {
    onMeterUpdateRef.current = onMeterUpdate;
  }, [onMeterUpdate]);

  useEffect(() => {
    let rafId = 0;
    let frameCount = 0;

    const render = () => {
      const data = audioEngine.sampleMetersAndUpdateGate();

      peakHoldL.current = Math.max(data.leftPeakDb, peakHoldL.current - 0.35);
      peakHoldR.current = Math.max(data.rightPeakDb, peakHoldR.current - 0.35);

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          const drawBar = (x: number, barW: number, rmsDb: number, peakDb: number, holdDb: number) => {
            ctx.fillStyle = '#0a0c10';
            ctx.fillRect(x, 0, barW, h);

            const segments = 22;
            const segGap = 2;
            const segH = (h - (segments - 1) * segGap) / segments;
            const peakPct = dbToPercent(peakDb);
            const rmsPct = dbToPercent(rmsDb);
            const holdPct = dbToPercent(holdDb);

            for (let i = 0; i < segments; i++) {
              const segBottomPct = (i / segments) * 100;
              const y = h - (i + 1) * segH - i * segGap;

              let activeColor = '#22c55e';
              if (segBottomPct > 86) activeColor = '#ef4444';
              else if (segBottomPct > 68) activeColor = '#f2a93b';

              if (segBottomPct < rmsPct) {
                ctx.fillStyle = activeColor;
              } else if (segBottomPct < peakPct) {
                ctx.fillStyle = activeColor;
                ctx.globalAlpha = 0.55;
              } else {
                ctx.fillStyle = '#1b212c';
              }
              ctx.fillRect(x, y, barW, segH);
              ctx.globalAlpha = 1;
            }

            if (holdDb > -58) {
              const holdY = h - (holdPct / 100) * h;
              ctx.fillStyle = holdDb > -1 ? '#ef4444' : '#e8ecf2';
              ctx.fillRect(x, Math.max(0, holdY - 1), barW, 2);
            }
          };

          drawBar(2, 13, data.leftRmsDb, data.leftPeakDb, peakHoldL.current);
          drawBar(19, 13, data.rightRmsDb, data.rightPeakDb, peakHoldR.current);
        }
      }

      if (clipBtnRef.current) {
        clipBtnRef.current.style.background = data.clipped ? '#ef4444' : '#1b212c';
        clipBtnRef.current.style.color = data.clipped ? '#fff' : '#5c6678';
      }

      frameCount++;
      if (frameCount % 3 === 0) {
        if (peakDbRef.current) {
          const maxPeak = Math.max(data.leftPeakDb, data.rightPeakDb);
          peakDbRef.current.textContent = maxPeak <= -60 ? 'PK -∞' : `PK ${maxPeak.toFixed(1)}`;
        }
        if (lufsRef.current) {
          lufsRef.current.textContent =
            data.lufsShortTerm <= -65 ? '-∞ LUFS' : `${data.lufsShortTerm.toFixed(1)} LUFS`;
          lufsRef.current.style.color =
            data.lufsShortTerm >= -18 && data.lufsShortTerm <= -13 ? '#22c55e' : '#38bdf8';
        }
        if (riderRef.current) {
          const g = data.vocalRiderGainDb;
          riderRef.current.textContent = `AI ${g >= 0 ? '+' : ''}${g.toFixed(1)}dB`;
        }
        onMeterUpdateRef.current?.({
          compReductionDb: data.compReductionDb,
          deEsserReductionDb: data.deEsserReductionDb,
          deReverbReductionDb: data.deReverbReductionDb,
          vocalRiderGainDb: data.vocalRiderGainDb,
          bgmDuckDb: data.bgmDuckDb,
          gateOpen: data.gateOpen,
          aiDenoiseStatus: data.aiDenoiseStatus,
        });
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="stage-panel" style={{ padding: '7px 8px 8px', gap: 5, alignItems: 'center' }}>
      <div
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 10.5,
          fontWeight: 600,
          color: 'var(--ink-secondary)',
        }}
      >
        <span>MASTER</span>
        <button
          ref={clipBtnRef}
          type="button"
          onClick={() => audioEngine.resetClip()}
          title="Đèn báo quá tải (Clip) — Nhấn để đặt lại"
          style={{
            border: '1px solid #2b3342',
            borderRadius: 3,
            fontSize: 9,
            fontWeight: 700,
            padding: '1px 5px',
            background: '#1b212c',
            color: '#5c6678',
          }}
        >
          CLIP
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'stretch', gap: 6 }}>
        <canvas ref={canvasRef} width={34} height={96} style={{ display: 'block' }} />
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            fontFamily: 'var(--font-mono)',
            fontSize: 9,
            color: 'var(--ink-muted)',
            padding: '1px 0',
          }}
        >
          {DB_MARKS.map((m) => (
            <span key={m}>{m}</span>
          ))}
        </div>
      </div>

      <div
        style={{
          width: '100%',
          background: '#0a0c10',
          border: '1px solid #222935',
          borderRadius: 4,
          padding: '3px 5px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          fontFamily: 'var(--font-mono)',
          fontSize: 9.5,
          lineHeight: 1.35,
        }}
      >
        <span ref={lufsRef} style={{ color: '#38bdf8', fontWeight: 600 }}>
          -∞ LUFS
        </span>
        <span ref={peakDbRef} style={{ color: 'var(--ink-secondary)' }}>
          PK -∞
        </span>
        {aiVocalRider && (
          <span ref={riderRef} style={{ color: '#10b981' }}>
            AI +0.0dB
          </span>
        )}
      </div>

      <RotaryKnob
        label="Output"
        value={masterGainDb}
        min={-24}
        max={12}
        defaultValue={0}
        step={0.1}
        bipolar
        size={38}
        accent="#f2a93b"
        formatValue={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`}
        onChange={onMasterGainChange}
      />
    </div>
  );
};
