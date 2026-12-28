import { loadRnnoise, RnnoiseWorkletNode } from '@sapphi-red/web-noise-suppressor';
import rnnoiseWorkletUrl from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url';
import rnnoiseWasmUrl from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url';
import rnnoiseSimdWasmUrl from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url';
import {
  createDistortionCurve,
  createImpulseResponse,
  dbToGain,
  encodeWav,
  gainToDb,
  semitonesToRate,
} from './dspHelpers';
import { DEFAULT_FX_PARAMS } from './presets';
import {
  DEFAULT_CHAIN_ORDER,
  type AiDenoiseStatus,
  type FxChainParams,
  type FxModuleId,
  type MeterData,
} from './types';

interface ModuleWrapper {
  input: GainNode;
  output: GainNode;
  dry: GainNode;
  wet: GainNode;
}

function createModuleWrapper(ctx: BaseAudioContext): ModuleWrapper {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  input.connect(dry);
  dry.connect(output);
  wet.connect(output);
  return { input, output, dry, wet };
}

let cachedRnnoiseBinary: ArrayBuffer | null = null;

async function getRnnoiseWasmBinary(): Promise<ArrayBuffer> {
  if (cachedRnnoiseBinary) return cachedRnnoiseBinary;
  cachedRnnoiseBinary = await loadRnnoise({
    url: rnnoiseWasmUrl,
    simdUrl: rnnoiseSimdWasmUrl,
  });
  return cachedRnnoiseBinary;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private isInitialized = false;

  // Buses
  private sourceBus!: GainNode;
  private fxChainIn!: GainNode;
  private fxChainOut!: GainNode;
  private bypassDryGain!: GainNode;
  private bypassWetGain!: GainNode;
  private vocalRiderGain!: GainNode;
  private masterGain!: GainNode;
  private safetyLimiter!: DynamicsCompressorNode;
  private monitorGain!: GainNode;

  // Analyzers & Metering
  private masterAnalyser!: AnalyserNode;
  private splitter!: ChannelSplitterNode;
  private leftAnalyser!: AnalyserNode;
  private rightAnalyser!: AnalyserNode;
  private leftTimeData!: Float32Array<ArrayBuffer>;
  private rightTimeData!: Float32Array<ArrayBuffer>;
  private gateAnalyser!: AnalyserNode;
  private gateTimeData!: Float32Array<ArrayBuffer>;

  // FX Modules (10)
  private modules!: Record<FxModuleId, ModuleWrapper>;

  // 1. AI Neural Denoise (RNNoise WASM)
  private aiDenoiseStatus: AiDenoiseStatus = 'idle';
  private aiDenoiseFallbackFilter!: BiquadFilterNode;
  private aiDenoiseWetMix!: GainNode;
  private aiDenoiseDryMix!: GainNode;

  // 2. Gate nodes
  private gateHpf!: BiquadFilterNode;
  private gateLpf!: BiquadFilterNode;
  private gateGain!: GainNode;
  private gateOpen = true;

  // 3. EQ nodes
  private eqLow!: BiquadFilterNode;
  private eqLowMid!: BiquadFilterNode;
  private eqHighMid!: BiquadFilterNode;
  private eqHigh!: BiquadFilterNode;

  // 4. De-Esser nodes (split-band)
  private deEssLowPass!: BiquadFilterNode;
  private deEssHighPass!: BiquadFilterNode;
  private deEssComp!: DynamicsCompressorNode;
  private deEssWetMix!: GainNode;
  private deEssDryMix!: GainNode;

  // 5. Compressor nodes
  private compNode!: DynamicsCompressorNode;
  private compMakeup!: GainNode;

  // 6. Vocal Exciter nodes
  private excWarmFilter!: BiquadFilterNode;
  private excWarmShaper!: WaveShaperNode;
  private excWarmGain!: GainNode;
  private excAirFilter!: BiquadFilterNode;
  private excAirShaper!: WaveShaperNode;
  private excAirGain!: GainNode;
  private excDryMix!: GainNode;
  private excWetBus!: GainNode;

  // 7. Saturation nodes
  private satShaper!: WaveShaperNode;
  private satTone!: BiquadFilterNode;
  private satWetMix!: GainNode;
  private satDryMix!: GainNode;

  // 8. Chorus nodes
  private chorusDelayL!: DelayNode;
  private chorusDelayR!: DelayNode;
  private chorusLfo!: OscillatorNode;
  private chorusDepthL!: GainNode;
  private chorusDepthR!: GainNode;
  private chorusFeedbackL!: GainNode;
  private chorusFeedbackR!: GainNode;
  private chorusWetMix!: GainNode;
  private chorusDryMix!: GainNode;

  // 9. Delay nodes
  private delayL!: DelayNode;
  private delayR!: DelayNode;
  private delayFbL!: GainNode;
  private delayFbR!: GainNode;
  private delayFilterL!: BiquadFilterNode;
  private delayFilterR!: BiquadFilterNode;
  private delayWetMix!: GainNode;
  private delayDryMix!: GainNode;
  private delayPingPong = true;

  // 10. Reverb nodes
  private reverbPreDelay!: DelayNode;
  private reverbConvolver!: ConvolverNode;
  private reverbDamp!: BiquadFilterNode;
  private reverbWetMix!: GainNode;
  private reverbDryMix!: GainNode;
  private lastReverbSig = '';

  // State
  private params: FxChainParams = structuredClone(DEFAULT_FX_PARAMS);
  private chainOrder: FxModuleId[] = [...DEFAULT_CHAIN_ORDER];
  private globalBypass = false;
  private fxIntensity = 1.0; // 0 to 1
  private aiVocalRiderEnabled = false;
  private vocalRiderCurrentDb = 0;
  private lufsWindow: number[] = [];
  private masterGainDb = 0;
  private pitchSemitones = 0;

  // File playback state
  private audioBuffer: AudioBuffer | null = null;
  private bufferSource: AudioBufferSourceNode | null = null;
  private isPlaying = false;
  private isLooping = true;
  private loopStart = 0;
  private loopEnd = 0;
  private playStartCtxTime = 0;
  private playStartOffset = 0;
  private pausedOffset = 0;
  private onPlaybackEndedCallback: (() => void) | null = null;

  // Mic & Recording state
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private isRecording = false;
  private sourceMode: 'file' | 'mic' = 'file';

  // Peak clip latch
  private clipped = false;

  public ensureInitialized(): AudioContext {
    if (this.ctx && this.isInitialized) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    }

    // 48 kHz for native RNNoise 10ms frame processing
    let ctx: AudioContext;
    try {
      ctx = new AudioContext({ sampleRate: 48000 });
    } catch {
      ctx = new AudioContext();
    }
    this.ctx = ctx;

    // Core buses
    this.sourceBus = ctx.createGain();
    this.fxChainIn = ctx.createGain();
    this.fxChainOut = ctx.createGain();
    this.bypassDryGain = ctx.createGain();
    this.bypassWetGain = ctx.createGain();
    this.vocalRiderGain = ctx.createGain();
    this.masterGain = ctx.createGain();
    this.safetyLimiter = ctx.createDynamicsCompressor();
    this.monitorGain = ctx.createGain();

    // Brickwall safety limiter (-0.8 dBTP)
    this.safetyLimiter.threshold.value = -0.8;
    this.safetyLimiter.knee.value = 0;
    this.safetyLimiter.ratio.value = 20;
    this.safetyLimiter.attack.value = 0.001;
    this.safetyLimiter.release.value = 0.05;

    // Analyzers
    this.masterAnalyser = ctx.createAnalyser();
    this.masterAnalyser.fftSize = 2048;
    this.masterAnalyser.smoothingTimeConstant = 0.82;

    this.splitter = ctx.createChannelSplitter(2);
    this.leftAnalyser = ctx.createAnalyser();
    this.leftAnalyser.fftSize = 512;
    this.rightAnalyser = ctx.createAnalyser();
    this.rightAnalyser.fftSize = 512;
    this.leftTimeData = new Float32Array(new ArrayBuffer(512 * 4));
    this.rightTimeData = new Float32Array(new ArrayBuffer(512 * 4));

    this.gateAnalyser = ctx.createAnalyser();
    this.gateAnalyser.fftSize = 512;
    this.gateTimeData = new Float32Array(new ArrayBuffer(512 * 4));

    // Build all 10 FX modules
    this.modules = {
      aiDenoise: this.buildAiDenoiseModule(ctx),
      gate: this.buildGateModule(ctx),
      eq: this.buildEqModule(ctx),
      deEsser: this.buildDeEsserModule(ctx),
      compressor: this.buildCompressorModule(ctx),
      exciter: this.buildExciterModule(ctx),
      saturation: this.buildSaturationModule(ctx),
      chorus: this.buildChorusModule(ctx),
      delay: this.buildDelayModule(ctx),
      reverb: this.buildReverbModule(ctx),
    };

    // Routing
    this.sourceBus.connect(this.fxChainIn);
    this.sourceBus.connect(this.bypassDryGain);

    this.fxChainOut.connect(this.bypassWetGain);

    this.bypassDryGain.connect(this.vocalRiderGain);
    this.bypassWetGain.connect(this.vocalRiderGain);
    this.vocalRiderGain.connect(this.masterGain);

    this.masterGain.connect(this.safetyLimiter);
    this.safetyLimiter.connect(this.masterAnalyser);
    this.safetyLimiter.connect(this.splitter);
    this.splitter.connect(this.leftAnalyser, 0);
    this.splitter.connect(this.rightAnalyser, 1);

    this.safetyLimiter.connect(this.monitorGain);
    this.monitorGain.connect(ctx.destination);

    this.recordDest = ctx.createMediaStreamDestination();
    this.safetyLimiter.connect(this.recordDest);

    this.isInitialized = true;
    this.reconnectChain();
    this.applyAllParams();
    this.updateGlobalMix();

    // Load RNNoise WASM AudioWorklet asynchronously
    void this.initRnnoiseWorklet(ctx);

    return ctx;
  }

  private buildAiDenoiseModule(ctx: AudioContext): ModuleWrapper {
    const mod = createModuleWrapper(ctx);
    this.aiDenoiseDryMix = ctx.createGain();
    this.aiDenoiseWetMix = ctx.createGain();

    // Immediate safe spectral cleanup fallback while RNNoise WASM loads
    this.aiDenoiseFallbackFilter = ctx.createBiquadFilter();
    this.aiDenoiseFallbackFilter.type = 'highpass';
    this.aiDenoiseFallbackFilter.frequency.value = 85;

    mod.input.connect(this.aiDenoiseDryMix);
    this.aiDenoiseDryMix.connect(mod.wet);

    mod.input.connect(this.aiDenoiseFallbackFilter);
    this.aiDenoiseFallbackFilter.connect(this.aiDenoiseWetMix);
    this.aiDenoiseWetMix.connect(mod.wet);
    return mod;
  }

  private async initRnnoiseWorklet(ctx: AudioContext): Promise<void> {
    if (this.aiDenoiseStatus === 'loading' || this.aiDenoiseStatus === 'ready') return;
    if (!ctx.audioWorklet) {
      this.aiDenoiseStatus = 'fallback';
      return;
    }

    this.aiDenoiseStatus = 'loading';
    try {
      const wasmBinary = await getRnnoiseWasmBinary();
      await ctx.audioWorklet.addModule(rnnoiseWorkletUrl);
      const node = new RnnoiseWorkletNode(ctx, {
        wasmBinary: wasmBinary.slice(0),
        maxChannels: 2,
      });

      const mod = this.modules.aiDenoise;
      try {
        mod.input.disconnect(this.aiDenoiseFallbackFilter);
        this.aiDenoiseFallbackFilter.disconnect(this.aiDenoiseWetMix);
      } catch {
        // ignore
      }
      mod.input.connect(node);
      node.connect(this.aiDenoiseWetMix);
      this.aiDenoiseStatus = 'ready';
    } catch {
      this.aiDenoiseStatus = 'fallback';
    }
  }

  private buildGateModule(ctx: AudioContext): ModuleWrapper {
    const mod = createModuleWrapper(ctx);
    this.gateHpf = ctx.createBiquadFilter();
    this.gateHpf.type = 'highpass';
    this.gateLpf = ctx.createBiquadFilter();
    this.gateLpf.type = 'lowpass';
    this.gateGain = ctx.createGain();

    mod.input.connect(this.gateAnalyser);
    mod.input.connect(this.gateHpf);
    this.gateHpf.connect(this.gateLpf);
    this.gateLpf.connect(this.gateGain);
    this.gateGain.connect(mod.wet);
    return mod;
  }

  private buildEqModule(ctx: AudioContext): ModuleWrapper {
    const mod = createModuleWrapper(ctx);
    this.eqLow = ctx.createBiquadFilter();
    this.eqLow.type = 'lowshelf';
    this.eqLowMid = ctx.createBiquadFilter();
    this.eqLowMid.type = 'peaking';
    this.eqHighMid = ctx.createBiquadFilter();
    this.eqHighMid.type = 'peaking';
    this.eqHigh = ctx.createBiquadFilter();
    this.eqHigh.type = 'highshelf';

    mod.input.connect(this.eqLow);
    this.eqLow.connect(this.eqLowMid);
    this.eqLowMid.connect(this.eqHighMid);
    this.eqHighMid.connect(this.eqHigh);
    this.eqHigh.connect(mod.wet);
    return mod;
  }

  private buildDeEsserModule(ctx: AudioContext): ModuleWrapper {
    const mod = createModuleWrapper(ctx);
    this.deEssLowPass = ctx.createBiquadFilter();
    this.deEssLowPass.type = 'lowpass';
    this.deEssHighPass = ctx.createBiquadFilter();
    this.deEssHighPass.type = 'highpass';

    this.deEssComp = ctx.createDynamicsCompressor();
    this.deEssComp.ratio.value = 7;
    this.deEssComp.attack.value = 0.002;
    this.deEssComp.release.value = 0.06;
    this.deEssComp.knee.value = 4;

    this.deEssDryMix = ctx.createGain();
    this.deEssWetMix = ctx.createGain();

    // Split-band recombine -> deEssWetMix
    mod.input.connect(this.deEssDryMix);
    this.deEssDryMix.connect(mod.wet);

    mod.input.connect(this.deEssLowPass);
    this.deEssLowPass.connect(this.deEssWetMix);

    mod.input.connect(this.deEssHighPass);
    this.deEssHighPass.connect(this.deEssComp);
    this.deEssComp.connect(this.deEssWetMix);

    this.deEssWetMix.connect(mod.wet);
    return mod;
  }

  private buildCompressorModule(ctx: AudioContext): ModuleWrapper {
    const mod = createModuleWrapper(ctx);
    this.compNode = ctx.createDynamicsCompressor();
    this.compMakeup = ctx.createGain();
    mod.input.connect(this.compNode);
    this.compNode.connect(this.compMakeup);
    this.compMakeup.connect(mod.wet);
    return mod;
  }

  private buildExciterModule(ctx: AudioContext): ModuleWrapper {
    const mod = createModuleWrapper(ctx);

    this.excDryMix = ctx.createGain();
    this.excWetBus = ctx.createGain();

    // Chest Warmth Path (100-220 Hz)
    this.excWarmFilter = ctx.createBiquadFilter();
    this.excWarmFilter.type = 'bandpass';
    this.excWarmFilter.Q.value = 0.9;
    this.excWarmShaper = ctx.createWaveShaper();
    this.excWarmShaper.oversample = '2x';
    this.excWarmShaper.curve = createDistortionCurve('tube', 38);
    this.excWarmGain = ctx.createGain();

    // Broadcast Air Path (> 7.5 kHz)
    this.excAirFilter = ctx.createBiquadFilter();
    this.excAirFilter.type = 'highpass';
    this.excAirFilter.frequency.value = 7500;
    this.excAirShaper = ctx.createWaveShaper();
    this.excAirShaper.oversample = '2x';
    this.excAirShaper.curve = createDistortionCurve('tape', 28);
    this.excAirGain = ctx.createGain();

    mod.input.connect(this.excDryMix);
    this.excDryMix.connect(mod.wet);

    mod.input.connect(this.excWarmFilter);
    this.excWarmFilter.connect(this.excWarmShaper);
    this.excWarmShaper.connect(this.excWarmGain);
    this.excWarmGain.connect(this.excWetBus);

    mod.input.connect(this.excAirFilter);
    this.excAirFilter.connect(this.excAirShaper);
    this.excAirShaper.connect(this.excAirGain);
    this.excAirGain.connect(this.excWetBus);

    this.excWetBus.connect(mod.wet);
    return mod;
  }

  private buildSaturationModule(ctx: AudioContext): ModuleWrapper {
    const mod = createModuleWrapper(ctx);
    this.satShaper = ctx.createWaveShaper();
    this.satShaper.oversample = '4x';
    this.satTone = ctx.createBiquadFilter();
    this.satTone.type = 'lowpass';
    this.satWetMix = ctx.createGain();
    this.satDryMix = ctx.createGain();

    mod.input.connect(this.satDryMix);
    this.satDryMix.connect(mod.wet);

    mod.input.connect(this.satShaper);
    this.satShaper.connect(this.satTone);
    this.satTone.connect(this.satWetMix);
    this.satWetMix.connect(mod.wet);
    return mod;
  }

  private buildChorusModule(ctx: AudioContext): ModuleWrapper {
    const mod = createModuleWrapper(ctx);
    const merger = ctx.createChannelMerger(2);
    this.chorusDelayL = ctx.createDelay(0.1);
    this.chorusDelayR = ctx.createDelay(0.1);
    this.chorusDelayL.delayTime.value = 0.015;
    this.chorusDelayR.delayTime.value = 0.022;

    this.chorusFeedbackL = ctx.createGain();
    this.chorusFeedbackR = ctx.createGain();

    this.chorusLfo = ctx.createOscillator();
    this.chorusLfo.type = 'sine';
    this.chorusDepthL = ctx.createGain();
    this.chorusDepthR = ctx.createGain();

    this.chorusLfo.connect(this.chorusDepthL);
    this.chorusLfo.connect(this.chorusDepthR);
    this.chorusDepthL.connect(this.chorusDelayL.delayTime);
    this.chorusDepthR.connect(this.chorusDelayR.delayTime);
    this.chorusLfo.start();

    this.chorusWetMix = ctx.createGain();
    this.chorusDryMix = ctx.createGain();

    mod.input.connect(this.chorusDryMix);
    this.chorusDryMix.connect(mod.wet);

    mod.input.connect(this.chorusDelayL);
    mod.input.connect(this.chorusDelayR);
    this.chorusDelayL.connect(this.chorusFeedbackL);
    this.chorusFeedbackL.connect(this.chorusDelayL);
    this.chorusDelayR.connect(this.chorusFeedbackR);
    this.chorusFeedbackR.connect(this.chorusDelayR);

    this.chorusDelayL.connect(merger, 0, 0);
    this.chorusDelayR.connect(merger, 0, 1);
    merger.connect(this.chorusWetMix);
    this.chorusWetMix.connect(mod.wet);
    return mod;
  }

  private buildDelayModule(ctx: AudioContext): ModuleWrapper {
    const mod = createModuleWrapper(ctx);
    const merger = ctx.createChannelMerger(2);
    this.delayL = ctx.createDelay(2.0);
    this.delayR = ctx.createDelay(2.0);
    this.delayFbL = ctx.createGain();
    this.delayFbR = ctx.createGain();
    this.delayFilterL = ctx.createBiquadFilter();
    this.delayFilterL.type = 'lowpass';
    this.delayFilterR = ctx.createBiquadFilter();
    this.delayFilterR.type = 'lowpass';
    this.delayWetMix = ctx.createGain();
    this.delayDryMix = ctx.createGain();

    mod.input.connect(this.delayDryMix);
    this.delayDryMix.connect(mod.wet);

    mod.input.connect(this.delayL);
    this.delayL.connect(this.delayFilterL);
    this.delayFilterL.connect(this.delayFbL);
    this.delayFbL.connect(this.delayR);

    this.delayR.connect(this.delayFilterR);
    this.delayFilterR.connect(this.delayFbR);
    this.delayFbR.connect(this.delayL);

    this.delayFilterL.connect(merger, 0, 0);
    this.delayFilterR.connect(merger, 0, 1);
    merger.connect(this.delayWetMix);
    this.delayWetMix.connect(mod.wet);
    return mod;
  }

  private buildReverbModule(ctx: AudioContext): ModuleWrapper {
    const mod = createModuleWrapper(ctx);
    this.reverbPreDelay = ctx.createDelay(0.25);
    this.reverbConvolver = ctx.createConvolver();
    this.reverbDamp = ctx.createBiquadFilter();
    this.reverbDamp.type = 'lowpass';
    this.reverbWetMix = ctx.createGain();
    this.reverbDryMix = ctx.createGain();

    mod.input.connect(this.reverbDryMix);
    this.reverbDryMix.connect(mod.wet);

    mod.input.connect(this.reverbPreDelay);
    this.reverbPreDelay.connect(this.reverbConvolver);
    this.reverbConvolver.connect(this.reverbDamp);
    this.reverbDamp.connect(this.reverbWetMix);
    this.reverbWetMix.connect(mod.wet);
    return mod;
  }

  private reconnectChain(): void {
    if (!this.isInitialized) return;
    this.fxChainIn.disconnect();
    for (const id of Object.keys(this.modules) as FxModuleId[]) {
      this.modules[id].output.disconnect();
    }

    let prev: AudioNode = this.fxChainIn;
    for (const id of this.chainOrder) {
      const mod = this.modules[id];
      if (!mod) continue;
      prev.connect(mod.input);
      prev = mod.output;
    }
    prev.connect(this.fxChainOut);
  }

  public setChainOrder(order: FxModuleId[]): void {
    this.chainOrder = [...order];
    this.reconnectChain();
  }

  public setParams(next: FxChainParams): void {
    this.params = structuredClone(next);
    if (this.isInitialized) {
      this.applyAllParams();
    }
  }

  public setGlobalBypass(bypass: boolean): void {
    this.globalBypass = bypass;
    this.updateGlobalMix();
  }

  public setFxIntensity(intensity: number): void {
    this.fxIntensity = Math.max(0, Math.min(1, intensity));
    this.updateGlobalMix();
  }

  public setAiVocalRider(enabled: boolean): void {
    this.aiVocalRiderEnabled = enabled;
    if (!enabled && this.ctx && this.isInitialized) {
      this.vocalRiderCurrentDb = 0;
      this.vocalRiderGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.04);
    }
  }

  private updateGlobalMix(): void {
    if (!this.ctx || !this.isInitialized) return;
    const now = this.ctx.currentTime;
    const wet = this.globalBypass ? 0 : this.fxIntensity;
    const dry = 1 - wet;
    this.bypassDryGain.gain.setTargetAtTime(dry, now, 0.015);
    this.bypassWetGain.gain.setTargetAtTime(wet, now, 0.015);
  }

  public setMasterGain(db: number): void {
    this.masterGainDb = db;
    if (!this.ctx || !this.isInitialized) return;
    this.masterGain.gain.setTargetAtTime(dbToGain(db), this.ctx.currentTime, 0.015);
  }

  public setPitchSemitones(semitones: number): void {
    this.pitchSemitones = semitones;
    if (this.bufferSource && this.ctx) {
      const rate = semitonesToRate(semitones);
      this.bufferSource.playbackRate.setTargetAtTime(rate, this.ctx.currentTime, 0.02);
    }
  }

  private applyAllParams(): void {
    if (!this.ctx || !this.isInitialized) return;
    const now = this.ctx.currentTime;
    const tc = 0.015;
    const p = this.params;

    const setBypass = (id: FxModuleId, enabled: boolean) => {
      this.modules[id].wet.gain.setTargetAtTime(enabled ? 1 : 0, now, tc);
      this.modules[id].dry.gain.setTargetAtTime(enabled ? 0 : 1, now, tc);
    };

    // 1. AI Denoise
    setBypass('aiDenoise', p.aiDenoise.enabled);
    this.aiDenoiseWetMix.gain.setTargetAtTime(p.aiDenoise.strength, now, tc);
    this.aiDenoiseDryMix.gain.setTargetAtTime(1 - p.aiDenoise.strength, now, tc);

    // 2. Gate & Filter
    setBypass('gate', p.gate.enabled);
    this.gateHpf.frequency.setTargetAtTime(p.gate.highPass, now, tc);
    this.gateLpf.frequency.setTargetAtTime(p.gate.lowPass, now, tc);

    // 3. Parametric 4-Band EQ
    setBypass('eq', p.eq.enabled);
    this.eqLow.frequency.setTargetAtTime(p.eq.lowFreq, now, tc);
    this.eqLow.gain.setTargetAtTime(p.eq.lowGain, now, tc);
    this.eqLowMid.frequency.setTargetAtTime(p.eq.lowMidFreq, now, tc);
    this.eqLowMid.gain.setTargetAtTime(p.eq.lowMidGain, now, tc);
    this.eqLowMid.Q.setTargetAtTime(p.eq.lowMidQ, now, tc);
    this.eqHighMid.frequency.setTargetAtTime(p.eq.highMidFreq, now, tc);
    this.eqHighMid.gain.setTargetAtTime(p.eq.highMidGain, now, tc);
    this.eqHighMid.Q.setTargetAtTime(p.eq.highMidQ, now, tc);
    this.eqHigh.frequency.setTargetAtTime(p.eq.highFreq, now, tc);
    this.eqHigh.gain.setTargetAtTime(p.eq.highGain, now, tc);

    // 4. De-Esser
    setBypass('deEsser', p.deEsser.enabled);
    this.deEssLowPass.frequency.setTargetAtTime(p.deEsser.frequency, now, tc);
    this.deEssHighPass.frequency.setTargetAtTime(p.deEsser.frequency, now, tc);
    this.deEssComp.threshold.setTargetAtTime(p.deEsser.threshold, now, tc);
    this.deEssWetMix.gain.setTargetAtTime(p.deEsser.amount, now, tc);
    this.deEssDryMix.gain.setTargetAtTime(1 - p.deEsser.amount, now, tc);

    // 5. Dynamics Compressor
    setBypass('compressor', p.compressor.enabled);
    this.compNode.threshold.setTargetAtTime(p.compressor.threshold, now, tc);
    this.compNode.ratio.setTargetAtTime(p.compressor.ratio, now, tc);
    this.compNode.attack.setTargetAtTime(p.compressor.attack, now, tc);
    this.compNode.release.setTargetAtTime(p.compressor.release, now, tc);
    this.compNode.knee.setTargetAtTime(p.compressor.knee, now, tc);
    this.compMakeup.gain.setTargetAtTime(dbToGain(p.compressor.makeup), now, tc);

    // 6. Vocal Exciter & Warmth
    setBypass('exciter', p.exciter.enabled);
    this.excWarmFilter.frequency.setTargetAtTime(p.exciter.warmFreq, now, tc);
    this.excWarmGain.gain.setTargetAtTime(p.exciter.warmth * 0.65, now, tc);
    this.excAirGain.gain.setTargetAtTime(p.exciter.air * 0.45, now, tc);
    this.excDryMix.gain.setTargetAtTime(1, now, tc);
    this.excWetBus.gain.setTargetAtTime(p.exciter.mix, now, tc);

    // 7. Analog Saturation
    setBypass('saturation', p.saturation.enabled);
    this.satShaper.curve = createDistortionCurve(p.saturation.mode, p.saturation.drive);
    this.satTone.frequency.setTargetAtTime(p.saturation.tone, now, tc);
    this.satWetMix.gain.setTargetAtTime(p.saturation.mix, now, tc);
    this.satDryMix.gain.setTargetAtTime(1 - p.saturation.mix, now, tc);

    // 8. Stereo Chorus
    setBypass('chorus', p.chorus.enabled);
    this.chorusLfo.frequency.setTargetAtTime(p.chorus.rate, now, tc);
    const depthSec = (p.chorus.depth / 1000) * 0.5;
    this.chorusDepthL.gain.setTargetAtTime(depthSec, now, tc);
    this.chorusDepthR.gain.setTargetAtTime(-depthSec, now, tc);
    this.chorusFeedbackL.gain.setTargetAtTime(p.chorus.feedback, now, tc);
    this.chorusFeedbackR.gain.setTargetAtTime(p.chorus.feedback, now, tc);
    this.chorusWetMix.gain.setTargetAtTime(p.chorus.mix, now, tc);
    this.chorusDryMix.gain.setTargetAtTime(1 - p.chorus.mix * 0.5, now, tc);

    // 9. Stereo Ping-Pong Delay
    setBypass('delay', p.delay.enabled);
    this.delayPingPong = p.delay.pingPong;
    const tL = p.delay.time;
    const tR = this.delayPingPong ? p.delay.time * 0.75 : p.delay.time;
    this.delayL.delayTime.setTargetAtTime(tL, now, 0.03);
    this.delayR.delayTime.setTargetAtTime(tR, now, 0.03);
    this.delayFbL.gain.setTargetAtTime(p.delay.feedback, now, tc);
    this.delayFbR.gain.setTargetAtTime(p.delay.feedback, now, tc);
    this.delayFilterL.frequency.setTargetAtTime(p.delay.highCut, now, tc);
    this.delayFilterR.frequency.setTargetAtTime(p.delay.highCut, now, tc);
    this.delayWetMix.gain.setTargetAtTime(p.delay.mix, now, tc);
    this.delayDryMix.gain.setTargetAtTime(1 - p.delay.mix * 0.4, now, tc);

    // 10. Convolution Reverb
    setBypass('reverb', p.reverb.enabled);
    this.reverbPreDelay.delayTime.setTargetAtTime(p.reverb.preDelay, now, tc);
    this.reverbDamp.frequency.setTargetAtTime(p.reverb.damping, now, tc);
    this.reverbWetMix.gain.setTargetAtTime(p.reverb.mix, now, tc);
    this.reverbDryMix.gain.setTargetAtTime(1 - p.reverb.mix * 0.45, now, tc);

    const revSig = `${p.reverb.roomType}_${p.reverb.decay.toFixed(2)}_${Math.round(p.reverb.damping / 200)}`;
    if (revSig !== this.lastReverbSig) {
      this.lastReverbSig = revSig;
      this.reverbConvolver.buffer = createImpulseResponse(
        this.ctx,
        p.reverb.roomType,
        p.reverb.decay,
        p.reverb.damping
      );
    }

    this.masterGain.gain.setTargetAtTime(dbToGain(this.masterGainDb), now, tc);
  }

  // --- File Audio Buffer Management ---

  public async decodeAudioFile(file: File): Promise<AudioBuffer> {
    const ctx = this.ensureInitialized();
    const arrayBuffer = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    this.setAudioBuffer(decoded);
    return decoded;
  }

  public setAudioBuffer(buffer: AudioBuffer): void {
    this.stop();
    this.audioBuffer = buffer;
    this.loopStart = 0;
    this.loopEnd = buffer.duration;
    this.pausedOffset = 0;
  }

  public getAudioBuffer(): AudioBuffer | null {
    return this.audioBuffer;
  }

  public setLoop(loop: boolean, start?: number, end?: number): void {
    this.isLooping = loop;
    if (start !== undefined) this.loopStart = Math.max(0, start);
    if (end !== undefined && this.audioBuffer) {
      this.loopEnd = Math.min(this.audioBuffer.duration, end);
    }
    if (this.bufferSource) {
      this.bufferSource.loop = this.isLooping;
      this.bufferSource.loopStart = this.loopStart;
      this.bufferSource.loopEnd = this.loopEnd || (this.audioBuffer?.duration ?? 0);
    }
  }

  public setOnPlaybackEnded(cb: () => void): void {
    this.onPlaybackEndedCallback = cb;
  }

  public play(fromSeconds?: number): void {
    if (!this.audioBuffer) return;
    const ctx = this.ensureInitialized();
    this.stopBufferSourceOnly();

    const offset =
      fromSeconds !== undefined
        ? Math.max(0, Math.min(fromSeconds, this.audioBuffer.duration - 0.01))
        : this.pausedOffset >= this.audioBuffer.duration - 0.02
          ? this.loopStart
          : this.pausedOffset;

    const src = ctx.createBufferSource();
    src.buffer = this.audioBuffer;
    src.playbackRate.value = semitonesToRate(this.pitchSemitones);
    src.loop = this.isLooping;
    src.loopStart = this.loopStart;
    src.loopEnd = this.loopEnd > this.loopStart + 0.05 ? this.loopEnd : this.audioBuffer.duration;

    src.connect(this.sourceBus);
    src.onended = () => {
      if (this.bufferSource === src && !this.isLooping) {
        this.isPlaying = false;
        this.pausedOffset = 0;
        this.bufferSource = null;
        this.onPlaybackEndedCallback?.();
      }
    };

    this.monitorGain.gain.setTargetAtTime(1, ctx.currentTime, 0.01);
    src.start(0, offset);

    this.bufferSource = src;
    this.playStartCtxTime = ctx.currentTime;
    this.playStartOffset = offset;
    this.isPlaying = true;
  }

  public pause(): void {
    if (!this.isPlaying) return;
    this.pausedOffset = this.getCurrentTime();
    this.stopBufferSourceOnly();
    this.isPlaying = false;
  }

  public stop(): void {
    this.stopBufferSourceOnly();
    this.isPlaying = false;
    this.pausedOffset = this.loopStart;
  }

  public seek(seconds: number): void {
    if (!this.audioBuffer) return;
    const clamped = Math.max(0, Math.min(seconds, this.audioBuffer.duration));
    this.pausedOffset = clamped;
    if (this.isPlaying) {
      this.play(clamped);
    }
  }

  private stopBufferSourceOnly(): void {
    if (this.bufferSource) {
      try {
        this.bufferSource.onended = null;
        this.bufferSource.stop();
        this.bufferSource.disconnect();
      } catch {
        // ignore
      }
      this.bufferSource = null;
    }
  }

  public getCurrentTime(): number {
    if (!this.audioBuffer) return 0;
    if (!this.isPlaying || !this.ctx) return this.pausedOffset;
    const rate = semitonesToRate(this.pitchSemitones);
    const elapsed = (this.ctx.currentTime - this.playStartCtxTime) * rate;
    let pos = this.playStartOffset + elapsed;
    const loopEnd = this.loopEnd > this.loopStart + 0.05 ? this.loopEnd : this.audioBuffer.duration;
    if (this.isLooping && loopEnd > this.loopStart) {
      if (pos >= loopEnd) {
        pos = this.loopStart + ((pos - this.loopStart) % (loopEnd - this.loopStart));
      }
    } else {
      pos = Math.min(pos, this.audioBuffer.duration);
    }
    return pos;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  // --- Live Microphone & Recording ---

  public async startMic(monitor: boolean): Promise<void> {
    const ctx = this.ensureInitialized();
    this.stop();
    this.stopMic();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    }

    this.micStream = stream;
    this.micSource = ctx.createMediaStreamSource(stream);
    this.micSource.connect(this.sourceBus);
    this.sourceMode = 'mic';
    this.setMicMonitor(monitor);
  }

  public stopMic(): void {
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // ignore
      }
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    this.sourceMode = 'file';
    if (this.ctx && this.isInitialized) {
      this.monitorGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.01);
    }
  }

  public setMicMonitor(enabled: boolean): void {
    if (this.ctx && this.isInitialized && this.sourceMode === 'mic') {
      this.monitorGain.gain.setTargetAtTime(enabled ? 1 : 0, this.ctx.currentTime, 0.015);
    }
  }

  public startRecording(): void {
    this.ensureInitialized();
    if (!this.recordDest || this.isRecording) return;
    this.recordedChunks = [];
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';
    this.mediaRecorder = new MediaRecorder(this.recordDest.stream, { mimeType });
    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.recordedChunks.push(e.data);
    };
    this.mediaRecorder.start(100);
    this.isRecording = true;
  }

  public async stopRecording(): Promise<AudioBuffer | null> {
    if (!this.mediaRecorder || !this.isRecording) return null;
    const ctx = this.ensureInitialized();
    return new Promise((resolve) => {
      const rec = this.mediaRecorder!;
      rec.onstop = async () => {
        this.isRecording = false;
        this.mediaRecorder = null;
        try {
          const blob = new Blob(this.recordedChunks, { type: rec.mimeType || 'audio/webm' });
          const arr = await blob.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arr);
          resolve(decoded);
        } catch {
          resolve(null);
        }
      };
      rec.stop();
    });
  }

  /**
   * Captures a short raw microphone sample (default 4s) for AI Voice Doctor calibration
   * without disrupting existing mic connections.
   */
  public async recordMicSample(
    durationSec = 4,
    onProgress?: (pct: number) => void
  ): Promise<AudioBuffer | null> {
    const ctx = this.ensureInitialized();
    const ownStream = !this.micStream;
    let stream = this.micStream;
    if (!stream) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
    }

    const chunks: Blob[] = [];
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';
    const rec = new MediaRecorder(stream, { mimeType });
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    return new Promise((resolve) => {
      const started = performance.now();
      const timer = window.setInterval(() => {
        const pct = Math.min(1, (performance.now() - started) / (durationSec * 1000));
        onProgress?.(pct);
      }, 60);

      rec.onstop = async () => {
        window.clearInterval(timer);
        onProgress?.(1);
        if (ownStream) {
          stream?.getTracks().forEach((t) => t.stop());
        }
        try {
          const blob = new Blob(chunks, { type: mimeType });
          const arr = await blob.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arr);
          resolve(decoded);
        } catch {
          resolve(null);
        }
      };

      rec.start(100);
      window.setTimeout(() => {
        if (rec.state !== 'inactive') rec.stop();
      }, durationSec * 1000);
    });
  }

  // --- Visualization, Real-time Noise Gate, AI Vocal Rider & LUFS ---

  public getFrequencyData(target: Uint8Array<ArrayBuffer>): void {
    if (!this.isInitialized) {
      target.fill(0);
      return;
    }
    this.masterAnalyser.getByteFrequencyData(target);
  }

  public getTimeDomainData(target: Float32Array<ArrayBuffer>): void {
    if (!this.isInitialized) {
      target.fill(0);
      return;
    }
    this.masterAnalyser.getFloatTimeDomainData(target);
  }

  public getEqFrequencyResponse(freqs: Float32Array<ArrayBuffer>): Float32Array {
    const out = new Float32Array(freqs.length);
    if (!this.isInitialized) return out;
    const mag = new Float32Array(freqs.length);
    const phase = new Float32Array(freqs.length);
    const filters = [this.eqLow, this.eqLowMid, this.eqHighMid, this.eqHigh];

    for (const filter of filters) {
      filter.getFrequencyResponse(freqs, mag, phase);
      for (let i = 0; i < freqs.length; i++) {
        out[i] += gainToDb(Math.max(0.0001, mag[i]));
      }
    }
    return out;
  }

  public resetClip(): void {
    this.clipped = false;
  }

  public sampleMetersAndUpdateGate(): MeterData {
    if (!this.isInitialized || !this.ctx) {
      return {
        leftPeakDb: -96,
        rightPeakDb: -96,
        leftRmsDb: -96,
        rightRmsDb: -96,
        lufsShortTerm: -70,
        compReductionDb: 0,
        deEsserReductionDb: 0,
        vocalRiderGainDb: 0,
        gateOpen: true,
        clipped: false,
        aiDenoiseStatus: this.aiDenoiseStatus,
      };
    }

    // 1. Update real-time Noise Gate envelope
    if (this.params.gate.enabled) {
      this.gateAnalyser.getFloatTimeDomainData(this.gateTimeData);
      let sum = 0;
      for (let i = 0; i < this.gateTimeData.length; i++) {
        const s = this.gateTimeData[i];
        sum += s * s;
      }
      const rmsDb = gainToDb(Math.sqrt(sum / this.gateTimeData.length));
      const open = rmsDb >= this.params.gate.threshold;
      this.gateOpen = open;
      const now = this.ctx.currentTime;
      this.gateGain.gain.setTargetAtTime(
        open ? 1 : 0.0005,
        now,
        open ? 0.004 : Math.max(0.015, this.params.gate.release * 0.35)
      );
    } else {
      this.gateOpen = true;
      this.gateGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.01);
    }

    // 2. Compute L/R Peak & RMS
    this.leftAnalyser.getFloatTimeDomainData(this.leftTimeData);
    this.rightAnalyser.getFloatTimeDomainData(this.rightTimeData);

    const calc = (buf: Float32Array) => {
      let peak = 0;
      let sumSq = 0;
      for (let i = 0; i < buf.length; i++) {
        const a = Math.abs(buf[i]);
        if (a > peak) peak = a;
        sumSq += a * a;
      }
      return {
        peakDb: gainToDb(peak),
        rmsDb: gainToDb(Math.sqrt(sumSq / buf.length)),
        meanSq: sumSq / buf.length,
      };
    };

    const l = calc(this.leftTimeData);
    const r = calc(this.rightTimeData);
    if (l.peakDb >= -0.3 || r.peakDb >= -0.3) {
      this.clipped = true;
    }

    // 3. Short-term LUFS sliding window (~2 seconds at 60fps = 120 frames)
    const energy = l.meanSq + r.meanSq;
    this.lufsWindow.push(energy);
    if (this.lufsWindow.length > 90) this.lufsWindow.shift();
    let avgEnergy = 0;
    for (let i = 0; i < this.lufsWindow.length; i++) avgEnergy += this.lufsWindow[i];
    avgEnergy /= Math.max(1, this.lufsWindow.length);
    const lufsShortTerm =
      avgEnergy > 1e-7 ? Math.max(-70, Math.min(0, -0.691 + 10 * Math.log10(avgEnergy))) : -70;

    // 4. AI Vocal Rider (VAD-gated smooth auto-leveling toward -16 LUFS)
    if (this.aiVocalRiderEnabled) {
      const instDb = (l.rmsDb + r.rmsDb) * 0.5;
      // Only ride gain when speech is present (> -42 dBFS) so silence/noise is never boosted
      if (instDb > -42) {
        const targetDb = -16;
        const errorDb = targetDb - instDb;
        const desired = Math.max(-6, Math.min(9, this.vocalRiderCurrentDb + errorDb * 0.04));
        this.vocalRiderCurrentDb = this.vocalRiderCurrentDb * 0.92 + desired * 0.08;
        this.vocalRiderGain.gain.setTargetAtTime(
          dbToGain(this.vocalRiderCurrentDb),
          this.ctx.currentTime,
          0.08
        );
      }
    }

    return {
      leftPeakDb: l.peakDb,
      rightPeakDb: r.peakDb,
      leftRmsDb: l.rmsDb,
      rightRmsDb: r.rmsDb,
      lufsShortTerm,
      compReductionDb: this.params.compressor.enabled ? this.compNode.reduction : 0,
      deEsserReductionDb: this.params.deEsser.enabled ? this.deEssComp.reduction : 0,
      vocalRiderGainDb: this.aiVocalRiderEnabled ? this.vocalRiderCurrentDb : 0,
      gateOpen: this.gateOpen,
      clipped: this.clipped,
      aiDenoiseStatus: this.aiDenoiseStatus,
    };
  }

  // --- Offline High-Quality WAV Rendering (Full 10-Module Parity) ---

  public async renderProcessedWav(): Promise<Blob> {
    if (!this.audioBuffer) {
      throw new Error('No audio loaded to export');
    }

    const rate = semitonesToRate(this.pitchSemitones);
    const tailSeconds =
      this.params.reverb.enabled || this.params.delay.enabled
        ? Math.min(4.0, Math.max(this.params.reverb.decay * 0.6, this.params.delay.time * 2))
        : 0.1;

    const sampleRate = this.params.aiDenoise.enabled ? 48000 : this.audioBuffer.sampleRate;
    const totalDuration = this.audioBuffer.duration / rate + tailSeconds;
    const offline = new OfflineAudioContext(2, Math.ceil(totalDuration * sampleRate), sampleRate);

    const src = offline.createBufferSource();
    src.buffer = this.audioBuffer;
    src.playbackRate.value = rate;

    const p = this.params;

    if (this.globalBypass || this.fxIntensity <= 0.01) {
      const mg = offline.createGain();
      mg.gain.value = dbToGain(this.masterGainDb);
      src.connect(mg);
      mg.connect(offline.destination);
      src.start(0);
      const rendered = await offline.startRendering();
      return encodeWav(rendered);
    }

    // Prepare RNNoise WASM inside OfflineAudioContext if enabled
    let offlineRnnoiseNode: AudioNode | null = null;
    if (p.aiDenoise.enabled && offline.audioWorklet) {
      try {
        const wasmBinary = await getRnnoiseWasmBinary();
        await offline.audioWorklet.addModule(rnnoiseWorkletUrl);
        offlineRnnoiseNode = new RnnoiseWorkletNode(offline as unknown as AudioContext, {
          wasmBinary: wasmBinary.slice(0),
          maxChannels: 2,
        });
      } catch {
        offlineRnnoiseNode = null;
      }
    }

    const buildOfflineModule = (id: FxModuleId): { inNode: AudioNode; outNode: AudioNode } => {
      const inp = offline.createGain();
      const out = offline.createGain();

      switch (id) {
        case 'aiDenoise': {
          if (!p.aiDenoise.enabled) {
            inp.connect(out);
            return { inNode: inp, outNode: out };
          }
          const dry = offline.createGain();
          dry.gain.value = 1 - p.aiDenoise.strength;
          const wet = offline.createGain();
          wet.gain.value = p.aiDenoise.strength;
          inp.connect(dry);
          dry.connect(out);
          if (offlineRnnoiseNode) {
            inp.connect(offlineRnnoiseNode);
            offlineRnnoiseNode.connect(wet);
          } else {
            const hp = offline.createBiquadFilter();
            hp.type = 'highpass';
            hp.frequency.value = 85;
            inp.connect(hp);
            hp.connect(wet);
          }
          wet.connect(out);
          return { inNode: inp, outNode: out };
        }
        case 'gate': {
          if (!p.gate.enabled) {
            inp.connect(out);
            return { inNode: inp, outNode: out };
          }
          const hpf = offline.createBiquadFilter();
          hpf.type = 'highpass';
          hpf.frequency.value = p.gate.highPass;
          const lpf = offline.createBiquadFilter();
          lpf.type = 'lowpass';
          lpf.frequency.value = p.gate.lowPass;
          inp.connect(hpf);
          hpf.connect(lpf);
          lpf.connect(out);
          return { inNode: inp, outNode: out };
        }
        case 'eq': {
          if (!p.eq.enabled) {
            inp.connect(out);
            return { inNode: inp, outNode: out };
          }
          const low = offline.createBiquadFilter();
          low.type = 'lowshelf';
          low.frequency.value = p.eq.lowFreq;
          low.gain.value = p.eq.lowGain;
          const lm = offline.createBiquadFilter();
          lm.type = 'peaking';
          lm.frequency.value = p.eq.lowMidFreq;
          lm.gain.value = p.eq.lowMidGain;
          lm.Q.value = p.eq.lowMidQ;
          const hm = offline.createBiquadFilter();
          hm.type = 'peaking';
          hm.frequency.value = p.eq.highMidFreq;
          hm.gain.value = p.eq.highMidGain;
          hm.Q.value = p.eq.highMidQ;
          const hi = offline.createBiquadFilter();
          hi.type = 'highshelf';
          hi.frequency.value = p.eq.highFreq;
          hi.gain.value = p.eq.highGain;

          inp.connect(low);
          low.connect(lm);
          lm.connect(hm);
          hm.connect(hi);
          hi.connect(out);
          return { inNode: inp, outNode: out };
        }
        case 'deEsser': {
          if (!p.deEsser.enabled) {
            inp.connect(out);
            return { inNode: inp, outNode: out };
          }
          const lp = offline.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = p.deEsser.frequency;
          const hp = offline.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.value = p.deEsser.frequency;
          const comp = offline.createDynamicsCompressor();
          comp.threshold.value = p.deEsser.threshold;
          comp.ratio.value = 7;
          comp.attack.value = 0.002;
          comp.release.value = 0.06;
          comp.knee.value = 4;
          const dry = offline.createGain();
          dry.gain.value = 1 - p.deEsser.amount;
          const wet = offline.createGain();
          wet.gain.value = p.deEsser.amount;

          inp.connect(dry);
          dry.connect(out);
          inp.connect(lp);
          lp.connect(wet);
          inp.connect(hp);
          hp.connect(comp);
          comp.connect(wet);
          wet.connect(out);
          return { inNode: inp, outNode: out };
        }
        case 'compressor': {
          if (!p.compressor.enabled) {
            inp.connect(out);
            return { inNode: inp, outNode: out };
          }
          const comp = offline.createDynamicsCompressor();
          comp.threshold.value = p.compressor.threshold;
          comp.ratio.value = p.compressor.ratio;
          comp.attack.value = p.compressor.attack;
          comp.release.value = p.compressor.release;
          comp.knee.value = p.compressor.knee;
          const makeup = offline.createGain();
          makeup.gain.value = dbToGain(p.compressor.makeup);
          inp.connect(comp);
          comp.connect(makeup);
          makeup.connect(out);
          return { inNode: inp, outNode: out };
        }
        case 'exciter': {
          if (!p.exciter.enabled) {
            inp.connect(out);
            return { inNode: inp, outNode: out };
          }
          const wf = offline.createBiquadFilter();
          wf.type = 'bandpass';
          wf.frequency.value = p.exciter.warmFreq;
          wf.Q.value = 0.9;
          const ws = offline.createWaveShaper();
          ws.curve = createDistortionCurve('tube', 38);
          const wg = offline.createGain();
          wg.gain.value = p.exciter.warmth * 0.65;

          const af = offline.createBiquadFilter();
          af.type = 'highpass';
          af.frequency.value = 7500;
          const as = offline.createWaveShaper();
          as.curve = createDistortionCurve('tape', 28);
          const ag = offline.createGain();
          ag.gain.value = p.exciter.air * 0.45;

          const wet = offline.createGain();
          wet.gain.value = p.exciter.mix;

          inp.connect(out);
          inp.connect(wf);
          wf.connect(ws);
          ws.connect(wg);
          wg.connect(wet);
          inp.connect(af);
          af.connect(as);
          as.connect(ag);
          ag.connect(wet);
          wet.connect(out);
          return { inNode: inp, outNode: out };
        }
        case 'saturation': {
          if (!p.saturation.enabled) {
            inp.connect(out);
            return { inNode: inp, outNode: out };
          }
          const shaper = offline.createWaveShaper();
          shaper.oversample = '4x';
          shaper.curve = createDistortionCurve(p.saturation.mode, p.saturation.drive);
          const tone = offline.createBiquadFilter();
          tone.type = 'lowpass';
          tone.frequency.value = p.saturation.tone;
          const wet = offline.createGain();
          wet.gain.value = p.saturation.mix;
          const dry = offline.createGain();
          dry.gain.value = 1 - p.saturation.mix;
          inp.connect(dry);
          dry.connect(out);
          inp.connect(shaper);
          shaper.connect(tone);
          tone.connect(wet);
          wet.connect(out);
          return { inNode: inp, outNode: out };
        }
        case 'chorus': {
          if (!p.chorus.enabled) {
            inp.connect(out);
            return { inNode: inp, outNode: out };
          }
          const merger = offline.createChannelMerger(2);
          const dL = offline.createDelay(0.1);
          const dR = offline.createDelay(0.1);
          dL.delayTime.value = 0.015;
          dR.delayTime.value = 0.022;
          const lfo = offline.createOscillator();
          lfo.frequency.value = p.chorus.rate;
          const depL = offline.createGain();
          const depR = offline.createGain();
          const depthSec = (p.chorus.depth / 1000) * 0.5;
          depL.gain.value = depthSec;
          depR.gain.value = -depthSec;
          lfo.connect(depL);
          lfo.connect(depR);
          depL.connect(dL.delayTime);
          depR.connect(dR.delayTime);
          lfo.start(0);

          const fbL = offline.createGain();
          const fbR = offline.createGain();
          fbL.gain.value = p.chorus.feedback;
          fbR.gain.value = p.chorus.feedback;
          const wet = offline.createGain();
          wet.gain.value = p.chorus.mix;
          const dry = offline.createGain();
          dry.gain.value = 1 - p.chorus.mix * 0.5;

          inp.connect(dry);
          dry.connect(out);
          inp.connect(dL);
          inp.connect(dR);
          dL.connect(fbL);
          fbL.connect(dL);
          dR.connect(fbR);
          fbR.connect(dR);
          dL.connect(merger, 0, 0);
          dR.connect(merger, 0, 1);
          merger.connect(wet);
          wet.connect(out);
          return { inNode: inp, outNode: out };
        }
        case 'delay': {
          if (!p.delay.enabled) {
            inp.connect(out);
            return { inNode: inp, outNode: out };
          }
          const merger = offline.createChannelMerger(2);
          const dL = offline.createDelay(2.0);
          const dR = offline.createDelay(2.0);
          dL.delayTime.value = p.delay.time;
          dR.delayTime.value = p.delay.pingPong ? p.delay.time * 0.75 : p.delay.time;
          const fL = offline.createBiquadFilter();
          fL.type = 'lowpass';
          fL.frequency.value = p.delay.highCut;
          const fR = offline.createBiquadFilter();
          fR.type = 'lowpass';
          fR.frequency.value = p.delay.highCut;
          const fbL = offline.createGain();
          const fbR = offline.createGain();
          fbL.gain.value = p.delay.feedback;
          fbR.gain.value = p.delay.feedback;
          const wet = offline.createGain();
          wet.gain.value = p.delay.mix;
          const dry = offline.createGain();
          dry.gain.value = 1 - p.delay.mix * 0.4;

          inp.connect(dry);
          dry.connect(out);
          inp.connect(dL);
          dL.connect(fL);
          fL.connect(fbL);
          fbL.connect(dR);
          dR.connect(fR);
          fR.connect(fbR);
          fbR.connect(dL);
          fL.connect(merger, 0, 0);
          fR.connect(merger, 0, 1);
          merger.connect(wet);
          wet.connect(out);
          return { inNode: inp, outNode: out };
        }
        case 'reverb': {
          if (!p.reverb.enabled) {
            inp.connect(out);
            return { inNode: inp, outNode: out };
          }
          const pre = offline.createDelay(0.25);
          pre.delayTime.value = p.reverb.preDelay;
          const conv = offline.createConvolver();
          conv.buffer = createImpulseResponse(
            offline,
            p.reverb.roomType,
            p.reverb.decay,
            p.reverb.damping
          );
          const damp = offline.createBiquadFilter();
          damp.type = 'lowpass';
          damp.frequency.value = p.reverb.damping;
          const wet = offline.createGain();
          wet.gain.value = p.reverb.mix;
          const dry = offline.createGain();
          dry.gain.value = 1 - p.reverb.mix * 0.45;
          inp.connect(dry);
          dry.connect(out);
          inp.connect(pre);
          pre.connect(conv);
          conv.connect(damp);
          damp.connect(wet);
          wet.connect(out);
          return { inNode: inp, outNode: out };
        }
      }
    };

    const dryMaster = offline.createGain();
    dryMaster.gain.value = 1 - this.fxIntensity;
    const wetMaster = offline.createGain();
    wetMaster.gain.value = this.fxIntensity;

    src.connect(dryMaster);

    let prev: AudioNode = src;
    for (const id of this.chainOrder) {
      const m = buildOfflineModule(id);
      prev.connect(m.inNode);
      prev = m.outNode;
    }
    prev.connect(wetMaster);

    const master = offline.createGain();
    master.gain.value = dbToGain(this.masterGainDb);
    const limiter = offline.createDynamicsCompressor();
    limiter.threshold.value = -0.8;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.05;

    dryMaster.connect(master);
    wetMaster.connect(master);
    master.connect(limiter);
    limiter.connect(offline.destination);

    src.start(0);
    const rendered = await offline.startRendering();
    return encodeWav(rendered);
  }
}

export const audioEngine = new AudioEngine();
