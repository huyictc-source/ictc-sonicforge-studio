import React, { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import type { EqParams } from '../audio/types';

interface EqCurveCanvasProps {
  eq: EqParams;
  onChangeBand: (patch: Partial<EqParams>) => void;
}

const GRID_FREQS = [50, 100, 250, 500, 1000, 2500, 5000, 10000];
const MIN_LOG = Math.log10(20);
const MAX_LOG = Math.log10(20000);

type BandKey = 'low' | 'lowMid' | 'highMid' | 'high';

interface BandMeta {
  key: BandKey;
  label: string;
  freq: number;
  gain: number;
  minFreq: number;
  maxFreq: number;
  color: string;
}

function buildBands(eq: EqParams): BandMeta[] {
  return [
    { key: 'low', label: 'Low', freq: eq.lowFreq, gain: eq.lowGain, minFreq: 40, maxFreq: 300, color: '#f2a93b' },
    { key: 'lowMid', label: 'Low-Mid', freq: eq.lowMidFreq, gain: eq.lowMidGain, minFreq: 200, maxFreq: 1500, color: '#38bdf8' },
    { key: 'highMid', label: 'High-Mid', freq: eq.highMidFreq, gain: eq.highMidGain, minFreq: 1200, maxFreq: 6000, color: '#2dd4bf' },
    { key: 'high', label: 'High', freq: eq.highFreq, gain: eq.highGain, minFreq: 4000, maxFreq: 16000, color: '#a78bfa' },
  ];
}

export const EqCurveCanvas: React.FC<EqCurveCanvasProps> = ({ eq, onChangeBand }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [activeBand, setActiveBand] = useState<BandKey | null>(null);
  const [hoverBand, setHoverBand] = useState<BandKey | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 104;
    canvas.width = w * dpr;
    canvas.height = h * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#0b0e13';
    ctx.fillRect(0, 0, w, h);

    const freqToX = (hz: number) => ((Math.log10(hz) - MIN_LOG) / (MAX_LOG - MIN_LOG)) * w;
    const dbToY = (db: number) => h / 2 - (db / 20) * (h * 0.44);

    // Grid
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    for (const hz of GRID_FREQS) {
      const x = freqToX(hz);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (const db of [-12, -6, 0, 6, 12]) {
      const y = dbToY(db);
      ctx.strokeStyle = db === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.05)';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Frequency response
    const count = 160;
    const freqs = new Float32Array(new ArrayBuffer(count * 4));
    for (let i = 0; i < count; i++) {
      freqs[i] = Math.pow(10, MIN_LOG + (i / (count - 1)) * (MAX_LOG - MIN_LOG));
    }

    let responseDb = audioEngine.getEqFrequencyResponse(freqs);
    const allZero = responseDb.every((v) => Math.abs(v) < 0.001);
    if (allZero && (eq.lowGain !== 0 || eq.lowMidGain !== 0 || eq.highMidGain !== 0 || eq.highGain !== 0)) {
      responseDb = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const f = freqs[i];
        const low = eq.lowGain / (1 + Math.pow(f / eq.lowFreq, 2));
        const hi = eq.highGain / (1 + Math.pow(eq.highFreq / f, 2));
        const lm = eq.lowMidGain * Math.exp(-Math.pow(Math.log2(f / eq.lowMidFreq) * eq.lowMidQ, 2));
        const hm = eq.highMidGain * Math.exp(-Math.pow(Math.log2(f / eq.highMidFreq) * eq.highMidQ, 2));
        responseDb[i] = low + lm + hm + hi;
      }
    }

    ctx.beginPath();
    ctx.moveTo(0, dbToY(0));
    for (let i = 0; i < count; i++) {
      const x = (i / (count - 1)) * w;
      const y = dbToY(Math.max(-20, Math.min(20, responseDb[i])));
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, dbToY(0));
    ctx.closePath();
    ctx.fillStyle = eq.enabled ? 'rgba(56, 189, 248, 0.16)' : 'rgba(143, 154, 174, 0.08)';
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = (i / (count - 1)) * w;
      const y = dbToY(Math.max(-20, Math.min(20, responseDb[i])));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = eq.enabled ? '#38bdf8' : '#64748b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Interactive band handles
    const bands = buildBands(eq);
    for (const b of bands) {
      const bx = freqToX(b.freq);
      const by = dbToY(b.gain);
      const isFocused = activeBand === b.key || hoverBand === b.key;

      if (isFocused) {
        ctx.beginPath();
        ctx.arc(bx, by, 10, 0, Math.PI * 2);
        ctx.fillStyle = `${b.color}30`;
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(bx, by, isFocused ? 6 : 5, 0, Math.PI * 2);
      ctx.fillStyle = eq.enabled ? b.color : '#525d70';
      ctx.fill();
      ctx.strokeStyle = '#0e1013';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Tooltip for dragged/hovered band
    const focusKey = activeBand || hoverBand;
    if (focusKey) {
      const b = bands.find((x) => x.key === focusKey);
      if (b) {
        const freqText = b.freq >= 1000 ? `${(b.freq / 1000).toFixed(1)}kHz` : `${Math.round(b.freq)}Hz`;
        const gainText = `${b.gain >= 0 ? '+' : ''}${b.gain.toFixed(1)}dB`;
        const txt = `${b.label}: ${freqText} / ${gainText}`;
        ctx.font = '10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(txt).width + 10;
        const tx = Math.min(w - tw - 4, Math.max(4, freqToX(b.freq) - tw / 2));
        const ty = Math.max(4, dbToY(b.gain) - 24);
        ctx.fillStyle = 'rgba(14, 16, 22, 0.9)';
        ctx.fillRect(tx, ty, tw, 16);
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 1;
        ctx.strokeRect(tx, ty, tw, 16);
        ctx.fillStyle = '#e8ecf2';
        ctx.fillText(txt, tx + 5, ty + 11.5);
      }
    }

    ctx.restore();
  }, [eq, activeBand, hoverBand]);

  const hitTestBand = (clientX: number, clientY: number): BandKey | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const w = rect.width;
    const h = rect.height;

    const freqToX = (hz: number) => ((Math.log10(hz) - MIN_LOG) / (MAX_LOG - MIN_LOG)) * w;
    const dbToY = (db: number) => h / 2 - (db / 20) * (h * 0.44);

    let closest: BandKey | null = null;
    let bestDist = 18;
    for (const b of buildBands(eq)) {
      const dist = Math.hypot(x - freqToX(b.freq), y - dbToY(b.gain));
      if (dist < bestDist) {
        bestDist = dist;
        closest = b.key;
      }
    }
    return closest;
  };

  const applyPointerToBand = (bandKey: BandKey, clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const fracX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = clientY - rect.top;

    const rawFreq = Math.pow(10, MIN_LOG + fracX * (MAX_LOG - MIN_LOG));
    const rawGain = ((rect.height / 2 - y) / (rect.height * 0.44)) * 20;
    const gain = Math.round(Math.max(-18, Math.min(18, rawGain)) * 10) / 10;

    const band = buildBands(eq).find((b) => b.key === bandKey);
    if (!band) return;
    const freq = Math.round(Math.max(band.minFreq, Math.min(band.maxFreq, rawFreq)));

    if (bandKey === 'low') onChangeBand({ lowFreq: freq, lowGain: gain, enabled: true });
    else if (bandKey === 'lowMid') onChangeBand({ lowMidFreq: freq, lowMidGain: gain, enabled: true });
    else if (bandKey === 'highMid') onChangeBand({ highMidFreq: freq, highMidGain: gain, enabled: true });
    else onChangeBand({ highFreq: freq, highGain: gain, enabled: true });
  };

  return (
    <canvas
      ref={canvasRef}
      title="Kéo trực tiếp 4 điểm màu trên đồ thị để chỉnh tần số và Gain EQ"
      onPointerDown={(e) => {
        const hit = hitTestBand(e.clientX, e.clientY);
        if (hit) {
          e.currentTarget.setPointerCapture(e.pointerId);
          setActiveBand(hit);
          applyPointerToBand(hit, e.clientX, e.clientY);
        }
      }}
      onPointerMove={(e) => {
        if (activeBand) {
          applyPointerToBand(activeBand, e.clientX, e.clientY);
        } else {
          setHoverBand(hitTestBand(e.clientX, e.clientY));
        }
      }}
      onPointerUp={(e) => {
        if (activeBand) {
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          setActiveBand(null);
        }
      }}
      onPointerLeave={() => {
        if (!activeBand) setHoverBand(null);
      }}
      style={{
        width: '100%',
        height: 104,
        display: 'block',
        borderRadius: 5,
        border: '1px solid #232a36',
        cursor: activeBand ? 'grabbing' : hoverBand ? 'grab' : 'default',
        touchAction: 'none',
      }}
    />
  );
};
