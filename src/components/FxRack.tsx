import React from 'react';
import { RotateCcw, Sparkles } from 'lucide-react';
import { DEFAULT_FX_PARAMS } from '../audio/presets';
import {
  FX_MODULE_META,
  type AiDenoiseStatus,
  type FxChainParams,
  type FxModuleId,
  type RackFilter,
  type ReverbRoomType,
  type SaturationMode,
} from '../audio/types';
import { EqCurveCanvas } from './EqCurveCanvas';
import { RotaryKnob } from './RotaryKnob';

interface FxRackProps {
  params: FxChainParams;
  chainOrder: FxModuleId[];
  rackFilter: RackFilter;
  compReductionDb: number;
  deEsserReductionDb: number;
  deReverbReductionDb: number;
  gateOpen: boolean;
  aiDenoiseStatus: AiDenoiseStatus;
  onUpdateModule: <K extends FxModuleId>(id: K, patch: Partial<FxChainParams[K]>) => void;
  onResetModule: (id: FxModuleId) => void;
}

const fmtHz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`);
const fmtDb = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`;
const fmtPct = (v: number) => `${Math.round(v * 100)}%`;
const fmtMs = (v: number) => `${Math.round(v * 1000)} ms`;

export const FxRack: React.FC<FxRackProps> = ({
  params,
  chainOrder,
  rackFilter,
  compReductionDb,
  deEsserReductionDb,
  deReverbReductionDb,
  gateOpen,
  aiDenoiseStatus,
  onUpdateModule,
  onResetModule,
}) => {
  const visibleModules = chainOrder.filter((id) => {
    if (rackFilter === 'all') return true;
    return FX_MODULE_META[id].group === rackFilter;
  });

  const renderModule = (id: FxModuleId) => {
    const meta = FX_MODULE_META[id];
    const enabled = params[id].enabled;
    const isWide = id === 'eq';

    return (
      <section
        key={id}
        className={`fx-module ${enabled ? 'active' : 'bypassed'} ${isWide ? 'wide' : ''}`}
      >
        <div className="fx-module-header">
          <button
            type="button"
            className="fx-power-btn"
            onClick={() => onUpdateModule(id, { enabled: !enabled })}
          >
            <span
              className="power-led"
              style={
                enabled
                  ? { background: meta.accent, boxShadow: `0 0 8px ${meta.accent}` }
                  : undefined
              }
            />
            <span>{meta.label}</span>
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {id === 'aiDenoise' && (
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 9.5,
                  padding: '1px 6px',
                  borderRadius: 3,
                  background:
                    aiDenoiseStatus === 'ready'
                      ? 'rgba(16,185,129,0.18)'
                      : 'rgba(56,189,248,0.14)',
                  color: aiDenoiseStatus === 'ready' ? '#10b981' : '#38bdf8',
                }}
              >
                {aiDenoiseStatus === 'ready'
                  ? 'RNNOISE AI'
                  : aiDenoiseStatus === 'loading'
                    ? 'LOADING AI'
                    : aiDenoiseStatus === 'fallback'
                      ? 'DSP CLEAN'
                      : 'AI READY'}
              </span>
            )}
            {id === 'gate' && enabled && (
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10,
                  padding: '1px 6px',
                  borderRadius: 3,
                  background: gateOpen ? 'rgba(34,197,94,0.16)' : 'rgba(239,68,68,0.16)',
                  color: gateOpen ? '#22c55e' : '#ef4444',
                }}
              >
                {gateOpen ? 'OPEN' : 'GATED'}
              </span>
            )}
            {id === 'deReverb' && enabled && (
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: '#06b6d4' }}>
                TAIL {deReverbReductionDb.toFixed(1)} dB
              </span>
            )}
            {id === 'deEsser' && enabled && (
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: '#f43f5e' }}>
                SIB {deEsserReductionDb.toFixed(1)} dB
              </span>
            )}
            {id === 'compressor' && enabled && (
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: '#f2a93b' }}>
                GR {compReductionDb.toFixed(1)} dB
              </span>
            )}
            <button
              type="button"
              className="hw-btn icon-only"
              style={{ width: 24, height: 24 }}
              title={`Đặt lại ${meta.label}`}
              onClick={() => onResetModule(id)}
            >
              <RotateCcw size={12} />
            </button>
          </div>
        </div>

        <div className="fx-module-body">
          {id === 'aiDenoise' && (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 8px',
                  borderRadius: 5,
                  background: 'rgba(16,185,129,0.08)',
                  border: '1px solid rgba(16,185,129,0.22)',
                  fontSize: 11,
                  color: '#a7f3d0',
                }}
              >
                <Sparkles size={13} color="#10b981" />
                <span>Mạng nơ-ron RNNoise lọc tiếng quạt, máy lạnh, gõ phím thời gian thực</span>
              </div>
              <div className="knob-row">
                <RotaryKnob
                  label="AI Strength"
                  value={params.aiDenoise.strength}
                  min={0}
                  max={1}
                  defaultValue={DEFAULT_FX_PARAMS.aiDenoise.strength}
                  step={0.01}
                  size={54}
                  accent={meta.accent}
                  formatValue={fmtPct}
                  onChange={(strength) => onUpdateModule('aiDenoise', { strength })}
                />
              </div>
            </>
          )}

          {id === 'deReverb' && (
            <div className="knob-row">
              <RotaryKnob
                label="Khử vang"
                value={params.deReverb.amount}
                min={0}
                max={1}
                defaultValue={DEFAULT_FX_PARAMS.deReverb.amount}
                step={0.01}
                accent={meta.accent}
                formatValue={fmtPct}
                onChange={(amount) => onUpdateModule('deReverb', { amount })}
              />
              <RotaryKnob
                label="Độ nhạy"
                value={params.deReverb.sensitivity}
                min={-55}
                max={-15}
                defaultValue={DEFAULT_FX_PARAMS.deReverb.sensitivity}
                step={0.5}
                accent={meta.accent}
                formatValue={(v) => `${v.toFixed(0)} dB`}
                onChange={(sensitivity) => onUpdateModule('deReverb', { sensitivity })}
              />
              <RotaryKnob
                label="Tốc độ cắt"
                value={params.deReverb.tightness}
                min={0.03}
                max={0.3}
                defaultValue={DEFAULT_FX_PARAMS.deReverb.tightness}
                step={0.01}
                accent={meta.accent}
                formatValue={fmtMs}
                onChange={(tightness) => onUpdateModule('deReverb', { tightness })}
              />
            </div>
          )}

          {id === 'gate' && (
            <div className="knob-row">
              <RotaryKnob
                label="Threshold"
                value={params.gate.threshold}
                min={-80}
                max={-10}
                defaultValue={DEFAULT_FX_PARAMS.gate.threshold}
                step={0.5}
                accent={meta.accent}
                formatValue={(v) => `${v.toFixed(0)} dB`}
                onChange={(threshold) => onUpdateModule('gate', { threshold })}
              />
              <RotaryKnob
                label="High-Pass"
                value={params.gate.highPass}
                min={20}
                max={500}
                defaultValue={DEFAULT_FX_PARAMS.gate.highPass}
                log
                accent={meta.accent}
                formatValue={fmtHz}
                onChange={(highPass) => onUpdateModule('gate', { highPass })}
              />
              <RotaryKnob
                label="Low-Pass"
                value={params.gate.lowPass}
                min={2000}
                max={20000}
                defaultValue={DEFAULT_FX_PARAMS.gate.lowPass}
                log
                accent={meta.accent}
                formatValue={fmtHz}
                onChange={(lowPass) => onUpdateModule('gate', { lowPass })}
              />
              <RotaryKnob
                label="Release"
                value={params.gate.release}
                min={0.02}
                max={0.5}
                defaultValue={DEFAULT_FX_PARAMS.gate.release}
                step={0.01}
                accent={meta.accent}
                formatValue={fmtMs}
                onChange={(release) => onUpdateModule('gate', { release })}
              />
            </div>
          )}

          {id === 'eq' && (
            <>
              <EqCurveCanvas eq={params.eq} onChangeBand={(patch) => onUpdateModule('eq', patch)} />
              <div className="knob-row">
                <RotaryKnob
                  label="Low Gain"
                  value={params.eq.lowGain}
                  min={-18}
                  max={18}
                  defaultValue={0}
                  step={0.1}
                  bipolar
                  accent="#f2a93b"
                  formatValue={fmtDb}
                  onChange={(lowGain) => onUpdateModule('eq', { lowGain })}
                />
                <RotaryKnob
                  label="Low Freq"
                  value={params.eq.lowFreq}
                  min={40}
                  max={300}
                  defaultValue={120}
                  log
                  accent="#f2a93b"
                  formatValue={fmtHz}
                  onChange={(lowFreq) => onUpdateModule('eq', { lowFreq })}
                />
                <RotaryKnob
                  label="Low-Mid"
                  value={params.eq.lowMidGain}
                  min={-18}
                  max={18}
                  defaultValue={0}
                  step={0.1}
                  bipolar
                  accent="#38bdf8"
                  formatValue={fmtDb}
                  onChange={(lowMidGain) => onUpdateModule('eq', { lowMidGain })}
                />
                <RotaryKnob
                  label="LM Freq"
                  value={params.eq.lowMidFreq}
                  min={200}
                  max={1500}
                  defaultValue={380}
                  log
                  accent="#38bdf8"
                  formatValue={fmtHz}
                  onChange={(lowMidFreq) => onUpdateModule('eq', { lowMidFreq })}
                />
                <RotaryKnob
                  label="High-Mid"
                  value={params.eq.highMidGain}
                  min={-18}
                  max={18}
                  defaultValue={0}
                  step={0.1}
                  bipolar
                  accent="#2dd4bf"
                  formatValue={fmtDb}
                  onChange={(highMidGain) => onUpdateModule('eq', { highMidGain })}
                />
                <RotaryKnob
                  label="HM Freq"
                  value={params.eq.highMidFreq}
                  min={1200}
                  max={6000}
                  defaultValue={3000}
                  log
                  accent="#2dd4bf"
                  formatValue={fmtHz}
                  onChange={(highMidFreq) => onUpdateModule('eq', { highMidFreq })}
                />
                <RotaryKnob
                  label="High Gain"
                  value={params.eq.highGain}
                  min={-18}
                  max={18}
                  defaultValue={0}
                  step={0.1}
                  bipolar
                  accent="#a78bfa"
                  formatValue={fmtDb}
                  onChange={(highGain) => onUpdateModule('eq', { highGain })}
                />
                <RotaryKnob
                  label="High Freq"
                  value={params.eq.highFreq}
                  min={4000}
                  max={16000}
                  defaultValue={10000}
                  log
                  accent="#a78bfa"
                  formatValue={fmtHz}
                  onChange={(highFreq) => onUpdateModule('eq', { highFreq })}
                />
              </div>
            </>
          )}

          {id === 'deEsser' && (
            <>
              <div
                style={{
                  height: 6,
                  background: '#0b0e13',
                  borderRadius: 4,
                  border: '1px solid #222935',
                  overflow: 'hidden',
                  display: 'flex',
                  justifyContent: 'flex-end',
                }}
                title="Sibilance Reduction Meter"
              >
                <div
                  style={{
                    width: `${Math.min(100, Math.abs(deEsserReductionDb) * 7)}%`,
                    background: 'linear-gradient(90deg, #f43f5e, #fb7185)',
                    transition: 'width 50ms linear',
                  }}
                />
              </div>
              <div className="knob-row">
                <RotaryKnob
                  label="Freq (S/X)"
                  value={params.deEsser.frequency}
                  min={4500}
                  max={9500}
                  defaultValue={DEFAULT_FX_PARAMS.deEsser.frequency}
                  log
                  accent={meta.accent}
                  formatValue={fmtHz}
                  onChange={(frequency) => onUpdateModule('deEsser', { frequency })}
                />
                <RotaryKnob
                  label="Threshold"
                  value={params.deEsser.threshold}
                  min={-45}
                  max={-10}
                  defaultValue={DEFAULT_FX_PARAMS.deEsser.threshold}
                  step={0.5}
                  accent={meta.accent}
                  formatValue={(v) => `${v.toFixed(0)} dB`}
                  onChange={(threshold) => onUpdateModule('deEsser', { threshold })}
                />
                <RotaryKnob
                  label="Amount"
                  value={params.deEsser.amount}
                  min={0}
                  max={1}
                  defaultValue={DEFAULT_FX_PARAMS.deEsser.amount}
                  step={0.01}
                  accent={meta.accent}
                  formatValue={fmtPct}
                  onChange={(amount) => onUpdateModule('deEsser', { amount })}
                />
              </div>
            </>
          )}

          {id === 'compressor' && (
            <>
              <div
                style={{
                  height: 6,
                  background: '#0b0e13',
                  borderRadius: 4,
                  border: '1px solid #222935',
                  overflow: 'hidden',
                  display: 'flex',
                  justifyContent: 'flex-end',
                }}
                title="Gain Reduction Meter"
              >
                <div
                  style={{
                    width: `${Math.min(100, Math.abs(compReductionDb) * 5)}%`,
                    background: 'linear-gradient(90deg, #ef4444, #f2a93b)',
                    transition: 'width 50ms linear',
                  }}
                />
              </div>
              <div className="knob-row">
                <RotaryKnob
                  label="Threshold"
                  value={params.compressor.threshold}
                  min={-60}
                  max={0}
                  defaultValue={DEFAULT_FX_PARAMS.compressor.threshold}
                  step={0.5}
                  accent={meta.accent}
                  formatValue={(v) => `${v.toFixed(1)} dB`}
                  onChange={(threshold) => onUpdateModule('compressor', { threshold })}
                />
                <RotaryKnob
                  label="Ratio"
                  value={params.compressor.ratio}
                  min={1}
                  max={20}
                  defaultValue={DEFAULT_FX_PARAMS.compressor.ratio}
                  step={0.1}
                  accent={meta.accent}
                  formatValue={(v) => `${v.toFixed(1)}:1`}
                  onChange={(ratio) => onUpdateModule('compressor', { ratio })}
                />
                <RotaryKnob
                  label="Attack"
                  value={params.compressor.attack}
                  min={0.001}
                  max={0.2}
                  defaultValue={DEFAULT_FX_PARAMS.compressor.attack}
                  log
                  accent={meta.accent}
                  formatValue={fmtMs}
                  onChange={(attack) => onUpdateModule('compressor', { attack })}
                />
                <RotaryKnob
                  label="Release"
                  value={params.compressor.release}
                  min={0.02}
                  max={1.0}
                  defaultValue={DEFAULT_FX_PARAMS.compressor.release}
                  log
                  accent={meta.accent}
                  formatValue={fmtMs}
                  onChange={(release) => onUpdateModule('compressor', { release })}
                />
                <RotaryKnob
                  label="Makeup"
                  value={params.compressor.makeup}
                  min={0}
                  max={24}
                  defaultValue={DEFAULT_FX_PARAMS.compressor.makeup}
                  step={0.2}
                  accent={meta.accent}
                  formatValue={fmtDb}
                  onChange={(makeup) => onUpdateModule('compressor', { makeup })}
                />
              </div>
            </>
          )}

          {id === 'exciter' && (
            <div className="knob-row">
              <RotaryKnob
                label="Độ ấm (Chest)"
                value={params.exciter.warmth}
                min={0}
                max={1}
                defaultValue={DEFAULT_FX_PARAMS.exciter.warmth}
                step={0.01}
                accent="#f2a93b"
                formatValue={fmtPct}
                onChange={(warmth) => onUpdateModule('exciter', { warmth })}
              />
              <RotaryKnob
                label="Warm Freq"
                value={params.exciter.warmFreq}
                min={90}
                max={240}
                defaultValue={DEFAULT_FX_PARAMS.exciter.warmFreq}
                log
                accent="#f2a93b"
                formatValue={fmtHz}
                onChange={(warmFreq) => onUpdateModule('exciter', { warmFreq })}
              />
              <RotaryKnob
                label="Độ sáng (Air)"
                value={params.exciter.air}
                min={0}
                max={1}
                defaultValue={DEFAULT_FX_PARAMS.exciter.air}
                step={0.01}
                accent="#38bdf8"
                formatValue={fmtPct}
                onChange={(air) => onUpdateModule('exciter', { air })}
              />
              <RotaryKnob
                label="Mix"
                value={params.exciter.mix}
                min={0}
                max={1}
                defaultValue={DEFAULT_FX_PARAMS.exciter.mix}
                step={0.01}
                accent={meta.accent}
                formatValue={fmtPct}
                onChange={(mix) => onUpdateModule('exciter', { mix })}
              />
            </div>
          )}

          {id === 'saturation' && (
            <>
              <div className="pill-toggle-group">
                {(['tape', 'tube', 'fuzz', 'bitcrush'] as SaturationMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`pill-toggle ${params.saturation.mode === m ? 'active' : ''}`}
                    onClick={() => onUpdateModule('saturation', { mode: m })}
                  >
                    {m === 'tape' ? 'Tape' : m === 'tube' ? 'Tube' : m === 'fuzz' ? 'Fuzz' : 'Bitcrush'}
                  </button>
                ))}
              </div>
              <div className="knob-row">
                <RotaryKnob
                  label="Drive"
                  value={params.saturation.drive}
                  min={0}
                  max={100}
                  defaultValue={DEFAULT_FX_PARAMS.saturation.drive}
                  step={1}
                  accent={meta.accent}
                  formatValue={(v) => `${Math.round(v)}%`}
                  onChange={(drive) => onUpdateModule('saturation', { drive })}
                />
                <RotaryKnob
                  label="Tone"
                  value={params.saturation.tone}
                  min={1000}
                  max={18000}
                  defaultValue={DEFAULT_FX_PARAMS.saturation.tone}
                  log
                  accent={meta.accent}
                  formatValue={fmtHz}
                  onChange={(tone) => onUpdateModule('saturation', { tone })}
                />
                <RotaryKnob
                  label="Wet / Dry"
                  value={params.saturation.mix}
                  min={0}
                  max={1}
                  defaultValue={DEFAULT_FX_PARAMS.saturation.mix}
                  step={0.01}
                  accent={meta.accent}
                  formatValue={fmtPct}
                  onChange={(mix) => onUpdateModule('saturation', { mix })}
                />
              </div>
            </>
          )}

          {id === 'chorus' && (
            <div className="knob-row">
              <RotaryKnob
                label="Rate"
                value={params.chorus.rate}
                min={0.1}
                max={8}
                defaultValue={DEFAULT_FX_PARAMS.chorus.rate}
                step={0.05}
                accent={meta.accent}
                formatValue={(v) => `${v.toFixed(2)} Hz`}
                onChange={(rate) => onUpdateModule('chorus', { rate })}
              />
              <RotaryKnob
                label="Depth"
                value={params.chorus.depth}
                min={0}
                max={20}
                defaultValue={DEFAULT_FX_PARAMS.chorus.depth}
                step={0.2}
                accent={meta.accent}
                formatValue={(v) => `${v.toFixed(1)} ms`}
                onChange={(depth) => onUpdateModule('chorus', { depth })}
              />
              <RotaryKnob
                label="Feedback"
                value={params.chorus.feedback}
                min={0}
                max={0.75}
                defaultValue={DEFAULT_FX_PARAMS.chorus.feedback}
                step={0.01}
                accent={meta.accent}
                formatValue={fmtPct}
                onChange={(feedback) => onUpdateModule('chorus', { feedback })}
              />
              <RotaryKnob
                label="Mix"
                value={params.chorus.mix}
                min={0}
                max={1}
                defaultValue={DEFAULT_FX_PARAMS.chorus.mix}
                step={0.01}
                accent={meta.accent}
                formatValue={fmtPct}
                onChange={(mix) => onUpdateModule('chorus', { mix })}
              />
            </div>
          )}

          {id === 'delay' && (
            <>
              <div className="pill-toggle-group">
                <button
                  type="button"
                  className={`pill-toggle ${params.delay.pingPong ? 'active' : ''}`}
                  onClick={() => onUpdateModule('delay', { pingPong: true })}
                >
                  Ping-Pong Stereo
                </button>
                <button
                  type="button"
                  className={`pill-toggle ${!params.delay.pingPong ? 'active' : ''}`}
                  onClick={() => onUpdateModule('delay', { pingPong: false })}
                >
                  Dual Mono
                </button>
              </div>
              <div className="knob-row">
                <RotaryKnob
                  label="Time"
                  value={params.delay.time}
                  min={0.02}
                  max={1.2}
                  defaultValue={DEFAULT_FX_PARAMS.delay.time}
                  step={0.01}
                  accent={meta.accent}
                  formatValue={fmtMs}
                  onChange={(time) => onUpdateModule('delay', { time })}
                />
                <RotaryKnob
                  label="Feedback"
                  value={params.delay.feedback}
                  min={0}
                  max={0.85}
                  defaultValue={DEFAULT_FX_PARAMS.delay.feedback}
                  step={0.01}
                  accent={meta.accent}
                  formatValue={fmtPct}
                  onChange={(feedback) => onUpdateModule('delay', { feedback })}
                />
                <RotaryKnob
                  label="High-Cut"
                  value={params.delay.highCut}
                  min={800}
                  max={16000}
                  defaultValue={DEFAULT_FX_PARAMS.delay.highCut}
                  log
                  accent={meta.accent}
                  formatValue={fmtHz}
                  onChange={(highCut) => onUpdateModule('delay', { highCut })}
                />
                <RotaryKnob
                  label="Mix"
                  value={params.delay.mix}
                  min={0}
                  max={1}
                  defaultValue={DEFAULT_FX_PARAMS.delay.mix}
                  step={0.01}
                  accent={meta.accent}
                  formatValue={fmtPct}
                  onChange={(mix) => onUpdateModule('delay', { mix })}
                />
              </div>
            </>
          )}

          {id === 'reverb' && (
            <>
              <div className="pill-toggle-group">
                {(['studio', 'hall', 'plate', 'cave'] as ReverbRoomType[]).map((rt) => (
                  <button
                    key={rt}
                    type="button"
                    className={`pill-toggle ${params.reverb.roomType === rt ? 'active' : ''}`}
                    onClick={() => onUpdateModule('reverb', { roomType: rt })}
                  >
                    {rt === 'studio' ? 'Studio' : rt === 'hall' ? 'Hall' : rt === 'plate' ? 'Plate' : 'Cave'}
                  </button>
                ))}
              </div>
              <div className="knob-row">
                <RotaryKnob
                  label="Decay"
                  value={params.reverb.decay}
                  min={0.3}
                  max={6.0}
                  defaultValue={DEFAULT_FX_PARAMS.reverb.decay}
                  step={0.05}
                  accent={meta.accent}
                  formatValue={(v) => `${v.toFixed(2)} s`}
                  onChange={(decay) => onUpdateModule('reverb', { decay })}
                />
                <RotaryKnob
                  label="Pre-Delay"
                  value={params.reverb.preDelay}
                  min={0}
                  max={0.12}
                  defaultValue={DEFAULT_FX_PARAMS.reverb.preDelay}
                  step={0.002}
                  accent={meta.accent}
                  formatValue={fmtMs}
                  onChange={(preDelay) => onUpdateModule('reverb', { preDelay })}
                />
                <RotaryKnob
                  label="Damping"
                  value={params.reverb.damping}
                  min={1000}
                  max={16000}
                  defaultValue={DEFAULT_FX_PARAMS.reverb.damping}
                  log
                  accent={meta.accent}
                  formatValue={fmtHz}
                  onChange={(damping) => onUpdateModule('reverb', { damping })}
                />
                <RotaryKnob
                  label="Mix"
                  value={params.reverb.mix}
                  min={0}
                  max={1}
                  defaultValue={DEFAULT_FX_PARAMS.reverb.mix}
                  step={0.01}
                  accent={meta.accent}
                  formatValue={fmtPct}
                  onChange={(mix) => onUpdateModule('reverb', { mix })}
                />
              </div>
            </>
          )}
        </div>
      </section>
    );
  };

  return <main className="fx-rack-container">{visibleModules.map(renderModule)}</main>;
};
