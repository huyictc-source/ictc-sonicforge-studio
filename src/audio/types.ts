export type FxModuleId =
  | 'aiDenoise'
  | 'gate'
  | 'eq'
  | 'deEsser'
  | 'compressor'
  | 'exciter'
  | 'saturation'
  | 'chorus'
  | 'delay'
  | 'reverb';

export type SaturationMode = 'tape' | 'tube' | 'fuzz' | 'bitcrush';
export type ReverbRoomType = 'studio' | 'hall' | 'plate' | 'cave';
export type SourceMode = 'file' | 'mic';
export type VisualizerMode = 'spectrum' | 'oscilloscope';
export type BroadcastStyle = 'announcer' | 'mc' | 'podcast' | 'audiobook';
export type RackFilter = 'broadcast' | 'all' | 'creative';
export type AiDenoiseStatus = 'idle' | 'loading' | 'ready' | 'fallback';

export interface AiDenoiseParams {
  enabled: boolean;
  strength: number; // 0 to 1 (wet/dry blend of RNNoise neural denoiser)
}

export interface GateParams {
  enabled: boolean;
  threshold: number; // -80 to -10 dB
  highPass: number; // 20 to 500 Hz
  lowPass: number; // 2000 to 20000 Hz
  release: number; // 0.02 to 0.5 s
}

export interface EqParams {
  enabled: boolean;
  lowGain: number; // -18 to +18 dB
  lowFreq: number; // 40 to 300 Hz
  lowMidGain: number; // -18 to +18 dB
  lowMidFreq: number; // 200 to 1500 Hz
  lowMidQ: number; // 0.5 to 6
  highMidGain: number; // -18 to +18 dB
  highMidFreq: number; // 1200 to 6000 Hz
  highMidQ: number; // 0.5 to 6
  highGain: number; // -18 to +18 dB
  highFreq: number; // 4000 to 16000 Hz
}

export interface DeEsserParams {
  enabled: boolean;
  frequency: number; // 4500 to 9500 Hz
  threshold: number; // -45 to -10 dB
  amount: number; // 0 to 1
}

export interface CompressorParams {
  enabled: boolean;
  threshold: number; // -60 to 0 dB
  ratio: number; // 1 to 20
  attack: number; // 0.001 to 0.2 s
  release: number; // 0.02 to 1.0 s
  knee: number; // 0 to 40 dB
  makeup: number; // 0 to 24 dB
}

export interface ExciterParams {
  enabled: boolean;
  warmth: number; // 0 to 1 (chest warmth 100-220 Hz)
  warmFreq: number; // 90 to 240 Hz
  air: number; // 0 to 1 (broadcast air > 7.5 kHz)
  mix: number; // 0 to 1
}

export interface SaturationParams {
  enabled: boolean;
  mode: SaturationMode;
  drive: number; // 0 to 100
  tone: number; // 1000 to 18000 Hz
  mix: number; // 0 to 1
}

export interface ChorusParams {
  enabled: boolean;
  rate: number; // 0.1 to 8 Hz
  depth: number; // 0 to 20 ms
  feedback: number; // 0 to 0.75
  mix: number; // 0 to 1
}

export interface DelayParams {
  enabled: boolean;
  time: number; // 0.02 to 1.2 s
  feedback: number; // 0 to 0.85
  highCut: number; // 800 to 16000 Hz
  pingPong: boolean;
  mix: number; // 0 to 1
}

export interface ReverbParams {
  enabled: boolean;
  roomType: ReverbRoomType;
  decay: number; // 0.3 to 6.0 s
  preDelay: number; // 0 to 0.12 s
  damping: number; // 1000 to 16000 Hz
  mix: number; // 0 to 1
}

export interface FxChainParams {
  aiDenoise: AiDenoiseParams;
  gate: GateParams;
  eq: EqParams;
  deEsser: DeEsserParams;
  compressor: CompressorParams;
  exciter: ExciterParams;
  saturation: SaturationParams;
  chorus: ChorusParams;
  delay: DelayParams;
  reverb: ReverbParams;
}

export interface StudioPreset {
  id: string;
  name: string;
  category: 'Broadcast' | 'Factory' | 'User';
  description: string;
  params: FxChainParams;
  chainOrder: FxModuleId[];
  masterGain: number; // -24 to +12 dB
  pitchSemitones: number; // -12 to +12
}

export interface MeterData {
  leftPeakDb: number;
  rightPeakDb: number;
  leftRmsDb: number;
  rightRmsDb: number;
  lufsShortTerm: number;
  compReductionDb: number;
  deEsserReductionDb: number;
  vocalRiderGainDb: number;
  gateOpen: boolean;
  clipped: boolean;
  aiDenoiseStatus: AiDenoiseStatus;
}

export interface VoiceFingerprint {
  fundamentalHz: number;
  registerLabel: 'Nam Trầm' | 'Nam Trung' | 'Nữ Trầm' | 'Nữ Sáng';
  integratedLufs: number;
  truePeakDb: number;
  noiseFloorDb: number;
  crestFactorDb: number;
  sibilancePeakHz: number;
  bands: {
    sub: number;
    warmth: number;
    mud: number;
    presence: number;
    sibilance: number;
    air: number;
  };
  broadcastScore: number; // 0 to 100
  diagnostics: string[];
  coachingTips: string[];
}

export interface AiDirectorMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  engine?: 'local' | 'gemini';
  timestamp: string;
}

export const DEFAULT_CHAIN_ORDER: FxModuleId[] = [
  'aiDenoise',
  'gate',
  'eq',
  'deEsser',
  'compressor',
  'exciter',
  'saturation',
  'chorus',
  'delay',
  'reverb',
];

export const BROADCAST_MODULES: FxModuleId[] = [
  'aiDenoise',
  'gate',
  'eq',
  'deEsser',
  'compressor',
  'exciter',
];

export const CREATIVE_MODULES: FxModuleId[] = [
  'saturation',
  'chorus',
  'delay',
  'reverb',
];

export const FX_MODULE_META: Record<
  FxModuleId,
  { label: string; shortLabel: string; accent: string; group: 'broadcast' | 'creative' }
> = {
  aiDenoise: { label: 'AI Neural Denoise', shortLabel: 'AI CLEAN', accent: '#10B981', group: 'broadcast' },
  gate: { label: 'Noise Gate & Filter', shortLabel: 'GATE', accent: '#38BDF8', group: 'broadcast' },
  eq: { label: 'Parametric 4-Band EQ', shortLabel: 'EQ-4', accent: '#38BDF8', group: 'broadcast' },
  deEsser: { label: 'Broadcast De-Esser', shortLabel: 'DE-ESS', accent: '#F43F5E', group: 'broadcast' },
  compressor: { label: 'Dynamics Compressor', shortLabel: 'COMP', accent: '#F2A93B', group: 'broadcast' },
  exciter: { label: 'Vocal Warmth & Air', shortLabel: 'EXCITER', accent: '#FBBF24', group: 'broadcast' },
  saturation: { label: 'Analog Saturation', shortLabel: 'DRIVE', accent: '#F97316', group: 'creative' },
  chorus: { label: 'Stereo Chorus', shortLabel: 'CHORUS', accent: '#A78BFA', group: 'creative' },
  delay: { label: 'Ping-Pong Delay', shortLabel: 'DELAY', accent: '#2DD4BF', group: 'creative' },
  reverb: { label: 'Convolution Reverb', shortLabel: 'REVERB', accent: '#60A5FA', group: 'creative' },
};
