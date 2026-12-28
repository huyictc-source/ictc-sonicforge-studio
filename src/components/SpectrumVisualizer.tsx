import React, { useEffect, useRef } from 'react';
import { Activity, BarChart3 } from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import type { VisualizerMode } from '../audio/types';

interface SpectrumVisualizerProps {
  mode: VisualizerMode;
  onModeChange: (mode: VisualizerMode) => void;
}

const FREQ_LABELS = [
  { hz: 50, label: '50' },
  { hz: 100, label: '100' },
  { hz: 250, label: '250' },
  { hz: 500, label: '500' },
  { hz: 1000, label: '1k' },
  { hz: 2500, label: '2.5k' },
  { hz: 5000, label: '5k' },
  { hz: 10000, label: '10k' },
  { hz: 16000, label: '16k' },
];

export const SpectrumVisualizer: React.FC<SpectrumVisualizerProps> = ({ mode, onModeChange }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const freqData = new Uint8Array(new ArrayBuffer(1024));
    const timeData = new Float32Array(new ArrayBuffer(2048 * 4));
    const peakHold = new Float32Array(128);
    let rafId = 0;

    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const targetW = Math.max(100, Math.floor(rect.width * dpr));
        const targetH = Math.max(80, Math.floor(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          const w = rect.width;
          const h = rect.height;

          ctx.fillStyle = '#0b0e13';
          ctx.fillRect(0, 0, w, h);

          // Horizontal dB gridlines
          ctx.strokeStyle = 'rgba(255,255,255,0.05)';
          ctx.lineWidth = 1;
          for (let i = 1; i <= 4; i++) {
            const y = (h / 5) * i;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }

          if (modeRef.current === 'spectrum') {
            audioEngine.getFrequencyData(freqData);
            const minLog = Math.log10(25);
            const maxLog = Math.log10(20000);
            const nyquist = 22050;

            // Vertical log-frequency grid & labels
            ctx.font = '10px "JetBrains Mono", monospace';
            ctx.fillStyle = '#525d70';
            for (const f of FREQ_LABELS) {
              const x = ((Math.log10(f.hz) - minLog) / (maxLog - minLog)) * w;
              ctx.beginPath();
              ctx.moveTo(x, 0);
              ctx.lineTo(x, h - 16);
              ctx.stroke();
              const labelX = Math.min(x + 3, w - 24);
              ctx.fillText(f.label, labelX, h - 5);
            }

            // Smooth log-spaced spectrum polygon
            const numPoints = 128;
            const plotH = h - 18;
            const grad = ctx.createLinearGradient(0, 0, 0, plotH);
            grad.addColorStop(0, 'rgba(242, 169, 59, 0.55)');
            grad.addColorStop(0.45, 'rgba(56, 189, 248, 0.38)');
            grad.addColorStop(1, 'rgba(56, 189, 248, 0.03)');

            ctx.beginPath();
            ctx.moveTo(0, plotH);

            const points: { x: number; y: number }[] = [];
            for (let i = 0; i < numPoints; i++) {
              const frac = i / (numPoints - 1);
              const hz = Math.pow(10, minLog + frac * (maxLog - minLog));
              const bin = Math.min(freqData.length - 1, Math.floor((hz / nyquist) * freqData.length));
              const val = freqData[bin] / 255;
              const x = frac * w;
              const y = plotH - val * (plotH - 6);
              points.push({ x, y });
              ctx.lineTo(x, y);

              // Peak hold decay
              peakHold[i] = Math.max(val, peakHold[i] - 0.008);
            }

            ctx.lineTo(w, plotH);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();

            // Primary trace stroke
            ctx.beginPath();
            points.forEach((pt, idx) => {
              if (idx === 0) ctx.moveTo(pt.x, pt.y);
              else ctx.lineTo(pt.x, pt.y);
            });
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 1.6;
            ctx.stroke();

            // Peak hold hairline
            ctx.beginPath();
            for (let i = 0; i < numPoints; i++) {
              const x = (i / (numPoints - 1)) * w;
              const y = plotH - peakHold[i] * (plotH - 6);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = 'rgba(242, 169, 59, 0.55)';
            ctx.lineWidth = 1;
            ctx.stroke();
          } else {
            // Oscilloscope mode with zero-crossing trigger for stable waveform
            audioEngine.getTimeDomainData(timeData);
            let trigger = 0;
            for (let i = 1; i < timeData.length / 2; i++) {
              if (timeData[i - 1] < 0 && timeData[i] >= 0) {
                trigger = i;
                break;
              }
            }

            // Center line
            ctx.strokeStyle = 'rgba(255,255,255,0.1)';
            ctx.beginPath();
            ctx.moveTo(0, h / 2);
            ctx.lineTo(w, h / 2);
            ctx.stroke();

            ctx.beginPath();
            const samplesToDraw = 512;
            for (let i = 0; i < samplesToDraw; i++) {
              const s = timeData[trigger + i] ?? 0;
              const x = (i / (samplesToDraw - 1)) * w;
              const y = h / 2 - s * (h * 0.44);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 1.8;
            ctx.stroke();
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="stage-panel analyzer-panel">
      <div className="panel-header">
        <span className="panel-header-title">
          {mode === 'spectrum' ? <BarChart3 size={14} color="#38bdf8" /> : <Activity size={14} color="#38bdf8" />}
          {mode === 'spectrum' ? 'FFT Spectrum Analyzer' : 'Real-Time Oscilloscope'}
        </span>
        <div className="segmented-control">
          <button
            type="button"
            className={`segmented-btn ${mode === 'spectrum' ? 'active' : ''}`}
            onClick={() => onModeChange('spectrum')}
            style={{ padding: '3px 8px', fontSize: 11 }}
          >
            Spectrum
          </button>
          <button
            type="button"
            className={`segmented-btn ${mode === 'oscilloscope' ? 'active' : ''}`}
            onClick={() => onModeChange('oscilloscope')}
            style={{ padding: '3px 8px', fontSize: 11 }}
          >
            Scope
          </button>
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 165, position: 'relative' }}>
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: '100%', display: 'block' }}
        />
      </div>
    </div>
  );
};
