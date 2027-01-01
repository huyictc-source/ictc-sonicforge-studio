export type FxModuleId =
  | 'aiDenoise'
  | 'deReverb'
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
export type ExportFormat = 'wav' | 'mp3';

export interface AiDenoiseParams {
  enabled: boolean;
  strength: number; // 0 to 1
}

export interface DeReverbParams {
  enabled: boolean;
  amount: number; // 0 to 1 (reverb tail suppression intensity)
  sensitivity: number; // -55 to -15 dB (tail detection threshold)
  tightness: number; // 0.03 to 0.3 s (decay clamp speed)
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
  lowGain: number;
  lowFreq: number;
  lowMidGain: number;
  lowMidFreq: number;
  lowMidQ: number;
  highMidGain: number;
  highMidFreq: number;
  highMidQ: number;
  highGain: number;
  highFreq: number;
}

export interface DeEsserParams {
  enabled: boolean;
  frequency: number;
  threshold: number;
  amount: number;
}

export interface CompressorParams {
  enabled: boolean;
  threshold: number;
  ratio: number;
  attack: number;
  release: number;
  knee: number;
  makeup: number;
}

export interface ExciterParams {
  enabled: boolean;
  warmth: number;
  warmFreq: number;
  air: number;
  mix: number;
}

export interface SaturationParams {
  enabled: boolean;
  mode: SaturationMode;
  drive: number;
  tone: number;
  mix: number;
}

export interface ChorusParams {
  enabled: boolean;
  rate: number;
  depth: number;
  feedback: number;
  mix: number;
}

export interface DelayParams {
  enabled: boolean;
  time: number;
  feedback: number;
  highCut: number;
  pingPong: boolean;
  mix: number;
}

export interface ReverbParams {
  enabled: boolean;
  roomType: ReverbRoomType;
  decay: number;
  preDelay: number;
  damping: number;
  mix: number;
}

export interface FxChainParams {
  aiDenoise: AiDenoiseParams;
  deReverb: DeReverbParams;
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

export interface BgmParams {
  volume: number; // 0 to 1
  duckingEnabled: boolean;
  duckDepthDb: number; // -24 to -3 dB
  duckThresholdDb: number; // -42 to -12 dB
  duckReleaseSec: number; // 0.15 to 1.5 s
}

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
  isVirtualCable: boolean;
}

export interface StudioPreset {
  id: string;
  name: string;
  category: 'Broadcast' | 'Factory' | 'User';
  description: string;
  params: FxChainParams;
  chainOrder: FxModuleId[];
  masterGain: number;
  pitchSemitones: number;
}

export interface MeterData {
  leftPeakDb: number;
  rightPeakDb: number;
  leftRmsDb: number;
  rightRmsDb: number;
  lufsShortTerm: number;
  compReductionDb: number;
  deEsserReductionDb: number;
  deReverbReductionDb: number;
  vocalRiderGainDb: number;
  bgmDuckDb: number;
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
  broadcastScore: number;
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

export interface DesktopUpdaterStatus {
  state: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error';
  version?: string;
  percent?: number;
  message?: string;
}

export interface IctcDesktopBridge {
  isDesktop: boolean;
  platform: string;
  checkForUpdates: () => Promise<void>;
  downloadUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;
  encryptSecret?: (plainText: string) => Promise<string>;
  decryptSecret?: (stored: string) => Promise<string>;
  onUpdaterStatus: (cb: (status: DesktopUpdaterStatus) => void) => () => void;
}

declare global {
  interface Window {
    ictcDesktop?: IctcDesktopBridge;
  }
}

export const DEFAULT_BGM_PARAMS: BgmParams = {
  volume: 0.38,
  duckingEnabled: true,
  duckDepthDb: -13,
  duckThresholdDb: -32,
  duckReleaseSec: 0.45,
};

export const DEFAULT_CHAIN_ORDER: FxModuleId[] = [
  'aiDenoise',
  'deReverb',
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

export const FX_MODULE_META: Record<
  FxModuleId,
  { label: string; shortLabel: string; accent: string; group: 'broadcast' | 'creative' }
> = {
  aiDenoise: { label: 'AI Neural Denoise', shortLabel: 'AI CLEAN', accent: '#10B981', group: 'broadcast' },
  deReverb: { label: 'AI De-Reverb (Khử vang)', shortLabel: 'DE-VERB', accent: '#06B6D4', group: 'broadcast' },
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
