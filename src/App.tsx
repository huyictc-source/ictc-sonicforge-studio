import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  Download,
  FileAudio,
  FileText,
  Film,
  FolderDown,
  FolderUp,
  GitBranch,
  Layers,
  Mic,
  Pause,
  Play,
  Power,
  Repeat,
  Save,
  Settings,
  SlidersHorizontal,
  Square,
  Trash2,
} from 'lucide-react';
import { runAiDirector } from './audio/aiDirector';
import { audioEngine } from './audio/AudioEngine';
import {
  aiTrimDeadAir,
  applyFadeBuffer,
  normalizeBufferLufs,
  trimBuffer,
} from './audio/bufferEditor';
import { generateBroadcastBgm, generateDemoTrack } from './audio/dspHelpers';
import {
  APP_VERSION,
  checkGithubUpdates,
  getGithubRepoUrl,
  loadIctcSettings,
  loadSecureSecret,
  saveIctcSettings,
  saveSecureSecret,
  syncPresetsOnline,
  type IctcSettings,
  type ReleaseUpdateInfo,
} from './audio/ictcSystem';
import {
  DEFAULT_FX_PARAMS,
  FACTORY_PRESETS,
  loadUserPresets,
  saveUserPresets,
} from './audio/presets';
import {
  DEFAULT_BGM_PARAMS,
  DEFAULT_CHAIN_ORDER,
  FX_MODULE_META,
  type AiDenoiseStatus,
  type AiDirectorMessage,
  type AudioDeviceOption,
  type BgmParams,
  type BroadcastStyle,
  type DesktopUpdaterStatus,
  type ExportFormat,
  type FxChainParams,
  type FxModuleId,
  type RackFilter,
  type SourceMode,
  type StudioPreset,
  type VisualizerMode,
  type VoiceFingerprint,
} from './audio/types';
import { analyzeVoiceBuffer, prescribeBroadcastParams } from './audio/voiceDoctor';
import { BgmDuckingDeck } from './components/BgmDuckingDeck';
import { BroadcastConsole } from './components/BroadcastConsole';
import { FxRack } from './components/FxRack';
import { IctcLogo } from './components/IctcLogo';
import { SpectrumVisualizer } from './components/SpectrumVisualizer';
import { StereoMeter } from './components/StereoMeter';
import { WaveformStage } from './components/WaveformStage';

// Code-split heavy modals & drawers for fast initial load (< 380 KB main bundle)
const AiDirectorDrawer = lazy(() =>
  import('./components/AiDirectorDrawer').then((m) => ({ default: m.AiDirectorDrawer }))
);
const AutoPerfectModal = lazy(() =>
  import('./components/AutoPerfectModal').then((m) => ({ default: m.AutoPerfectModal }))
);
const BatchModal = lazy(() =>
  import('./components/BatchModal').then((m) => ({ default: m.BatchModal }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const AiTranscriptModal = lazy(() =>
  import('./components/AiTranscriptModal').then((m) => ({ default: m.AiTranscriptModal }))
);
const VideoEnhanceModal = lazy(() =>
  import('./components/VideoEnhanceModal').then((m) => ({ default: m.VideoEnhanceModal }))
);

const MAX_UNDO_RAM_BYTES = 250 * 1024 * 1024; // 250 MB safety cap against OOM on long podcasts

function estimateBufferBytes(buf: AudioBuffer): number {
  return buf.length * buf.numberOfChannels * 4;
}

function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.floor((safe % 1) * 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

const STYLE_TO_PRESET_ID: Record<BroadcastStyle, string> = {
  announcer: 'broadcast-announcer',
  mc: 'broadcast-mc',
  podcast: 'broadcast-podcast',
  audiobook: 'broadcast-audiobook',
};

export function App() {
  const [sourceMode, setSourceMode] = useState<SourceMode>('file');
  const [visualizerMode, setVisualizerMode] = useState<VisualizerMode>('spectrum');

  // Audio & Transport State + Undo/Redo History
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [undoStack, setUndoStack] = useState<AudioBuffer[]>([]);
  const [redoStack, setRedoStack] = useState<AudioBuffer[]>([]);
  const [fileName, setFileName] = useState<string>('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLooping, setIsLooping] = useState(true);
  const [loopStart, setLoopStart] = useState(0);
  const [loopEnd, setLoopEnd] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [pitchSemitones, setPitchSemitones] = useState(0);

  // Mic, Device Routing & Recording
  const [micActive, setMicActive] = useState(false);
  const [micMonitor, setMicMonitor] = useState(true);
  const [isRecording, setIsRecording] = useState(false);
  const [audioDevices, setAudioDevices] = useState<AudioDeviceOption[]>([]);
  const [selectedInputId, setSelectedInputId] = useState('default');
  const [selectedOutputId, setSelectedOutputId] = useState('default');

  // BGM Track & AI Auto-Ducking
  const [bgmName, setBgmName] = useState('');
  const [bgmLoaded, setBgmLoaded] = useState(false);
  const [bgmPlaying, setBgmPlaying] = useState(false);
  const [bgmParams, setBgmParams] = useState<BgmParams>({ ...DEFAULT_BGM_PARAMS });
  const [bgmDuckDb, setBgmDuckDb] = useState(0);

  // DSP Chain State
  const initialPreset = FACTORY_PRESETS[0];
  const [params, setParams] = useState<FxChainParams>(() => structuredClone(initialPreset.params));
  const [chainOrder, setChainOrder] = useState<FxModuleId[]>([...DEFAULT_CHAIN_ORDER]);
  const [rackFilter, setRackFilter] = useState<RackFilter>('broadcast');
  const [broadcastStyle, setBroadcastStyle] = useState<BroadcastStyle>('announcer');
  const [globalBypass, setGlobalBypass] = useState(false);
  const [fxIntensity, setFxIntensity] = useState(1.0);
  const [aiVocalRider, setAiVocalRider] = useState(true);
  const [masterGainDb, setMasterGainDb] = useState(initialPreset.masterGain);

  // Live Telemetry from Meters
  const [compReductionDb, setCompReductionDb] = useState(0);
  const [deEsserReductionDb, setDeEsserReductionDb] = useState(0);
  const [deReverbReductionDb, setDeReverbReductionDb] = useState(0);
  const [gateOpen, setGateOpen] = useState(true);
  const [aiDenoiseStatus, setAiDenoiseStatus] = useState<AiDenoiseStatus>('idle');

  // AI Voice Doctor & AI Sound Director
  const [fingerprint, setFingerprint] = useState<VoiceFingerprint | null>(null);
  const [isScanningVoice, setIsScanningVoice] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [aiMessages, setAiMessages] = useState<AiDirectorMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Xin chào! Tôi là Trợ lý AI Đạo diễn Âm thanh của ICTC SonicForge v2.1. Hãy mô tả chất giọng bạn muốn (ví dụ: "trầm ấm như phát thanh viên VTV", "khử vang phòng", "bớt chói âm S") hoặc chọn gợi ý nhanh phía trên.',
      engine: 'local',
      timestamp: 'Sẵn sàng',
    },
  ]);

  // ICTC Ecosystem Settings, Pro License, Desktop Auto-Updater & Batch Modal
  const [settings, setSettings] = useState<IctcSettings>(() => loadIctcSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'ecosystem' | 'license' | 'updates'>('ecosystem');
  const [updateInfo, setUpdateInfo] = useState<ReleaseUpdateInfo | null>(null);
  const [desktopUpdater, setDesktopUpdater] = useState<DesktopUpdaterStatus>({ state: 'idle' });
  const [batchOpen, setBatchOpen] = useState(false);
  const [autoPerfectOpen, setAutoPerfectOpen] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [videoEnhanceOpen, setVideoEnhanceOpen] = useState(false);
  const [simpleMode, setSimpleMode] = useState(false);

  // Presets & Export Format
  const [userPresets, setUserPresets] = useState<StudioPreset[]>(() => loadUserPresets());
  const [activePresetId, setActivePresetId] = useState<string>(initialPreset.id);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const presetFileRef = useRef<HTMLInputElement | null>(null);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('wav');
  const [isExporting, setIsExporting] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  const allPresets = useMemo(() => [...FACTORY_PRESETS, ...userPresets], [userPresets]);
  const isPro = settings.licensePlan === 'pro' || settings.licensePlan === 'trial';

  // Enumerate Audio Input/Output Devices
  const refreshDevices = useCallback(async () => {
    const list = await audioEngine.enumerateAudioDevices();
    setAudioDevices(list);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void audioEngine.enumerateAudioDevices().then((list) => {
      if (!cancelled) setAudioDevices(list);
    });
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return () => { cancelled = true; };
    const handler = () => {
      void audioEngine.enumerateAudioDevices().then((list) => {
        if (!cancelled) setAudioDevices(list);
      });
    };
    md.addEventListener('devicechange', handler);
    return () => {
      cancelled = true;
      md.removeEventListener('devicechange', handler);
    };
  }, []);

  // Listen to Electron Desktop Auto-Updater IPC events
  useEffect(() => {
    if (!window.ictcDesktop?.onUpdaterStatus) return;
    const unsub = window.ictcDesktop.onUpdaterStatus((st) => {
      setDesktopUpdater(st);
      if (st.state === 'available' || st.state === 'downloaded') {
        showToast(st.message || 'Đã có bản cập nhật mới!');
      }
    });
    return unsub;
  }, [showToast]);

  // Sync engine params
  useEffect(() => {
    audioEngine.setParams(params);
  }, [params]);

  useEffect(() => {
    audioEngine.setChainOrder(chainOrder);
  }, [chainOrder]);

  useEffect(() => {
    audioEngine.setGlobalBypass(globalBypass);
  }, [globalBypass]);

  useEffect(() => {
    audioEngine.setFxIntensity(fxIntensity);
  }, [fxIntensity]);

  useEffect(() => {
    audioEngine.setAiVocalRider(aiVocalRider);
  }, [aiVocalRider]);

  useEffect(() => {
    audioEngine.setMasterGain(masterGainDb);
  }, [masterGainDb]);

  useEffect(() => {
    audioEngine.setPitchSemitones(pitchSemitones);
  }, [pitchSemitones]);

  useEffect(() => {
    audioEngine.setBgmParams(bgmParams);
  }, [bgmParams]);

  useEffect(() => {
    audioEngine.setOnPlaybackEnded(() => {
      setIsPlaying(false);
      setCurrentTime(0);
    });
  }, []);

  // Auto-check GitHub Updates on startup
  useEffect(() => {
    if (!settings.autoCheckUpdates) return;
    let cancelled = false;
    void checkGithubUpdates(settings.githubRepo).then((info) => {
      if (!cancelled) setUpdateInfo(info);
    });
    return () => {
      cancelled = true;
    };
  }, [settings.autoCheckUpdates, settings.githubRepo]);

  // Poll playhead timecode while playing
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      setCurrentTime(audioEngine.getCurrentTime());
    }, 50);
    return () => window.clearInterval(id);
  }, [isPlaying]);

  // Spacebar play/pause shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' &&
        sourceMode === 'file' &&
        audioBuffer &&
        !saveModalOpen &&
        !settingsOpen &&
        !aiDrawerOpen &&
        !batchOpen &&
        !autoPerfectOpen &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        if (audioEngine.getIsPlaying()) {
          audioEngine.pause();
          setIsPlaying(false);
        } else {
          audioEngine.play();
          setIsPlaying(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sourceMode, audioBuffer, saveModalOpen, settingsOpen, aiDrawerOpen, batchOpen, autoPerfectOpen]);

  // Hydrate encrypted secrets from Electron OS safeStorage (DPAPI) on startup
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [secGemini, secLic] = await Promise.all([
        loadSecureSecret('ictc_sec_gemini_key', settings.geminiApiKey),
        loadSecureSecret('ictc_sec_license_key', settings.licenseKey),
      ]);
      if (!cancelled && (secGemini !== settings.geminiApiKey || secLic !== settings.licenseKey)) {
        setSettings((prev) => ({ ...prev, geminiApiKey: secGemini, licenseKey: secLic }));
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUpdateSettings = useCallback((next: IctcSettings) => {
    setSettings(next);
    // Encrypt sensitive keys via Electron safeStorage when on Desktop
    void saveSecureSecret('ictc_sec_gemini_key', next.geminiApiKey);
    void saveSecureSecret('ictc_sec_license_key', next.licenseKey);
    if (window.ictcDesktop?.isDesktop) {
      saveIctcSettings({ ...next, geminiApiKey: '', licenseKey: '' });
    } else {
      saveIctcSettings(next);
    }
  }, []);

  const openSettingsTab = useCallback((tab: 'ecosystem' | 'license' | 'updates') => {
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
  }, []);

  const handleSyncPresetsCloud = async () => {
    const res = await syncPresetsOnline(userPresets, settings);
    if (res.ok) {
      setUserPresets(res.presets);
      saveUserPresets(res.presets);
      handleUpdateSettings({
        ...settings,
        lastCloudSyncAt: new Date().toLocaleTimeString('vi-VN'),
      });
    }
    showToast(res.message);
  };

  // BGM Handlers
  const handleLoadBgmFile = async (file: File) => {
    try {
      const decoded = await audioEngine.decodeRawFile(file);
      audioEngine.setBgmBuffer(decoded);
      setBgmName(file.name);
      setBgmLoaded(true);
      setBgmPlaying(false);
      showToast(`Đã nạp nhạc nền: ${file.name}`);
    } catch {
      showToast('Không thể giải mã file nhạc nền này.');
    }
  };

  const handleLoadDemoBgm = async () => {
    try {
      audioEngine.ensureInitialized();
      const bgm = await generateBroadcastBgm();
      audioEngine.setBgmBuffer(bgm);
      setBgmName('ICTC_Broadcast_Bed_Studio.wav');
      setBgmLoaded(true);
      audioEngine.playBgm();
      setBgmPlaying(true);
      showToast('Đang phát nhạc nền Studio (tự động hạ nhỏ khi bạn nói)');
    } catch {
      showToast('Không thể tạo nhạc nền Studio.');
    }
  };

  const handleToggleBgmPlay = () => {
    if (!bgmLoaded) return;
    if (bgmPlaying) {
      audioEngine.stopBgm();
      setBgmPlaying(false);
    } else {
      audioEngine.playBgm();
      setBgmPlaying(true);
    }
  };

  // Device Routing Handlers
  const handleSelectInput = async (deviceId: string) => {
    setSelectedInputId(deviceId);
    if (micActive) {
      try {
        await audioEngine.startMic(micMonitor, deviceId);
        showToast('Đã chuyển Microphone đầu vào');
      } catch {
        showToast('Không thể chuyển sang Microphone đã chọn.');
      }
    }
  };

  const handleSelectOutput = async (deviceId: string) => {
    setSelectedOutputId(deviceId);
    audioEngine.ensureInitialized();
    const ok = await audioEngine.setOutputDevice(deviceId);
    const dev = audioDevices.find((d) => d.deviceId === deviceId);
    if (ok) {
      showToast(
        dev?.isVirtualCable
          ? `Đã định tuyến ra Micro ảo: ${dev.label} (chọn thiết bị này trong OBS/Zoom)`
          : `Đã chuyển đầu ra âm thanh: ${dev?.label || 'Mặc định'}`
      );
    } else {
      showToast('Trình duyệt không hỗ trợ đổi đầu ra âm thanh (dùng bản Windows Desktop .exe để hỗ trợ đầy đủ).');
    }
  };

  // Buffer Edit & RAM-Capped Undo/Redo (prevents OOM on long 60-min podcasts)
  const pushBufferEdit = useCallback(
    (nextBuf: AudioBuffer, toastMsg: string) => {
      if (audioBuffer) {
        setUndoStack((prev) => {
          const next = [...prev, audioBuffer];
          let totalBytes = next.reduce((acc, b) => acc + estimateBufferBytes(b), 0);
          while (next.length > 1 && totalBytes > MAX_UNDO_RAM_BYTES) {
            const removed = next.shift();
            if (removed) totalBytes -= estimateBufferBytes(removed);
          }
          return next.slice(-12);
        });
      }
      setRedoStack([]);
      audioEngine.setAudioBuffer(nextBuf);
      audioEngine.setLoop(isLooping, 0, nextBuf.duration);
      setAudioBuffer(nextBuf);
      setLoopStart(0);
      setLoopEnd(nextBuf.duration);
      setCurrentTime(0);
      setIsPlaying(false);
      showToast(toastMsg);
    },
    [audioBuffer, isLooping, showToast]
  );

  const handleUndo = () => {
    if (undoStack.length === 0 || !audioBuffer) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, audioBuffer]);
    audioEngine.setAudioBuffer(prev);
    audioEngine.setLoop(isLooping, 0, prev.duration);
    setAudioBuffer(prev);
    setLoopStart(0);
    setLoopEnd(prev.duration);
    setCurrentTime(0);
    setIsPlaying(false);
    showToast('Đã hoàn tác (Undo)');
  };

  const handleRedo = () => {
    if (redoStack.length === 0 || !audioBuffer) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, audioBuffer]);
    audioEngine.setAudioBuffer(next);
    audioEngine.setLoop(isLooping, 0, next.duration);
    setAudioBuffer(next);
    setLoopStart(0);
    setLoopEnd(next.duration);
    setCurrentTime(0);
    setIsPlaying(false);
    showToast('Đã làm lại (Redo)');
  };

  const handleUpdateModule = useCallback(
    <K extends FxModuleId>(id: K, patch: Partial<FxChainParams[K]>) => {
      setParams((prev) => ({
        ...prev,
        [id]: { ...prev[id], ...patch },
      }));
    },
    []
  );

  const handleResetModule = useCallback(
    (id: FxModuleId) => {
      setParams((prev) => ({
        ...prev,
        [id]: structuredClone(DEFAULT_FX_PARAMS[id]),
      }));
      showToast(`Đã đặt lại ${FX_MODULE_META[id].label}`);
    },
    [showToast]
  );

  const handleMoveModule = useCallback((id: FxModuleId, dir: -1 | 1) => {
    setChainOrder((prev) => {
      const idx = prev.indexOf(id);
      const nextIdx = idx + dir;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
      return copy;
    });
  }, []);

  // Broadcast Console Handlers
  const handleSelectBroadcastStyle = (style: BroadcastStyle) => {
    setBroadcastStyle(style);
    if (fingerprint) {
      const rx = prescribeBroadcastParams(fingerprint, style);
      setParams(rx.params);
      setChainOrder(rx.chainOrder);
      setMasterGainDb(rx.masterGain);
      setGlobalBypass(false);
      showToast(rx.summary);
    } else {
      handleSelectPreset(STYLE_TO_PRESET_ID[style]);
    }
  };

  const handleMacroChange = useCallback(
    (macro: 'clean' | 'warmth' | 'clarity' | 'punch', v: number) => {
      setParams((prev) => {
        const next = structuredClone(prev);
        if (macro === 'clean') {
          next.aiDenoise.enabled = v > 0.03;
          next.aiDenoise.strength = v;
          next.deReverb.enabled = v > 0.25;
          next.deReverb.amount = Math.min(0.85, v * 0.75);
          next.gate.enabled = v > 0.1;
          next.gate.threshold = Math.round(-68 + v * 26);
        } else if (macro === 'warmth') {
          next.eq.enabled = true;
          next.eq.lowGain = Number((-1.5 + v * 7.5).toFixed(1));
          next.exciter.enabled = v > 0.05;
          next.exciter.warmth = v;
          next.exciter.mix = Math.max(next.exciter.mix, 0.55);
        } else if (macro === 'clarity') {
          next.eq.enabled = true;
          next.eq.highMidGain = Number((-1.5 + v * 7.0).toFixed(1));
          next.exciter.enabled = v > 0.05;
          next.exciter.air = v;
          next.exciter.mix = Math.max(next.exciter.mix, 0.55);
          next.deEsser.enabled = v > 0.2;
          next.deEsser.amount = Math.min(0.95, 0.3 + v * 0.55);
        } else if (macro === 'punch') {
          next.compressor.enabled = v > 0.03;
          next.compressor.threshold = Number((-10 - v * 20).toFixed(1));
          next.compressor.ratio = Number((1.5 + v * 5.5).toFixed(1));
          next.compressor.makeup = Number((v * 8.5).toFixed(1));
        }
        return next;
      });
    },
    []
  );

  const handleRunVoiceDoctor = async () => {
    if (isScanningVoice) return;
    setIsScanningVoice(true);
    setScanProgress(0.1);
    try {
      let targetBuf: AudioBuffer | null = null;
      if (sourceMode === 'file' && audioBuffer) {
        targetBuf = audioBuffer;
        setScanProgress(0.65);
      } else {
        showToast('Hãy nói tự nhiên trong 4 giây để AI Voice Doctor đo chất giọng của bạn...');
        targetBuf = await audioEngine.recordMicSample(4, (pct) => setScanProgress(pct), selectedInputId);
      }

      if (!targetBuf) {
        showToast('Hãy nhập file giọng nói, tạo Demo hoặc kết nối Microphone để chạy AI Voice Doctor.');
        return;
      }

      const fp = analyzeVoiceBuffer(targetBuf);
      setFingerprint(fp);
      const rx = prescribeBroadcastParams(fp, broadcastStyle);
      setParams(rx.params);
      setChainOrder(rx.chainOrder);
      setMasterGainDb(rx.masterGain);
      setGlobalBypass(false);
      setAiVocalRider(true);
      showToast(rx.summary);
    } catch {
      showToast('Không thể đo giọng nói. Vui lòng kiểm tra quyền Microphone.');
    } finally {
      setIsScanningVoice(false);
      setScanProgress(0);
    }
  };

  const handleSendAiPrompt = async (prompt: string) => {
    const nowLabel = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    setAiMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: prompt, timestamp: nowLabel },
    ]);
    setAiThinking(true);
    try {
      const res = await runAiDirector(
        prompt,
        params,
        masterGainDb,
        fingerprint,
        settings.geminiApiKey
      );
      setParams(res.params);
      setMasterGainDb(res.masterGain);
      setGlobalBypass(false);
      setAiMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          engine: res.engine,
          timestamp: nowLabel,
        },
      ]);
    } finally {
      setAiThinking(false);
    }
  };

  // Waveform Quick Edits
  const handleTrimSelection = () => {
    if (!audioBuffer) return;
    const trimmed = trimBuffer(audioBuffer, loopStart, loopEnd || audioBuffer.duration);
    pushBufferEdit(trimmed, `Đã cắt đoạn âm thanh còn ${trimmed.duration.toFixed(2)}s`);
  };

  const handleApplyFade = () => {
    if (!audioBuffer) return;
    const faded = applyFadeBuffer(audioBuffer, 0.35, 0.45);
    pushBufferEdit(faded, 'Đã áp dụng Fade In / Fade Out mượt');
  };

  const handleAiTrimSilence = () => {
    if (!audioBuffer) return;
    const res = aiTrimDeadAir(audioBuffer, 0.45, 0.12);
    if (res.removedSec < 0.1) {
      showToast('AI không phát hiện khoảng im lặng dài nào cần cắt.');
      return;
    }
    pushBufferEdit(
      res.buffer,
      `AI đã cắt ${res.cuts} khoảng lặng (rút gọn ${res.removedSec.toFixed(1)}s)`
    );
  };

  const handleNormalizeLufs = (targetLufs: number) => {
    if (!audioBuffer) return;
    const norm = normalizeBufferLufs(audioBuffer, targetLufs, -1.0);
    pushBufferEdit(norm, `Đã chuẩn hóa độ lớn về ${targetLufs} LUFS (True Peak -1.0 dB)`);
  };

  // Source & File Handlers
  const handleSwitchSource = useCallback(
    (next: SourceMode) => {
      if (next === sourceMode) return;
      if (next === 'mic') {
        audioEngine.stop();
        setIsPlaying(false);
      } else {
        if (isRecording) {
          void audioEngine.stopRecording();
          setIsRecording(false);
        }
        audioEngine.stopMic();
        setMicActive(false);
      }
      setSourceMode(next);
    },
    [sourceMode, isRecording]
  );

  const handleFileSelected = useCallback(
    async (file: File) => {
      try {
        const decoded = await audioEngine.decodeAudioFile(file);
        setUndoStack([]);
        setRedoStack([]);
        setAudioBuffer(decoded);
        setFileName(file.name);
        setLoopStart(0);
        setLoopEnd(decoded.duration);
        setCurrentTime(0);
        setIsPlaying(false);
        audioEngine.setLoop(isLooping, 0, decoded.duration);
        showToast(`Đã tải: ${file.name}`);
      } catch {
        showToast('Không thể giải mã file âm thanh này. Hãy thử WAV, MP3 hoặc FLAC.');
      }
    },
    [isLooping, showToast]
  );

  const handleLoadDemo = useCallback(async () => {
    try {
      audioEngine.ensureInitialized();
      const demo = await generateDemoTrack();
      audioEngine.setAudioBuffer(demo);
      audioEngine.setLoop(true, 0, demo.duration);
      setUndoStack([]);
      setRedoStack([]);
      setAudioBuffer(demo);
      setFileName('ICTC_SonicForge_Demo_120BPM.wav');
      setIsLooping(true);
      setLoopStart(0);
      setLoopEnd(demo.duration);
      setCurrentTime(0);
      audioEngine.play(0);
      setIsPlaying(true);
      showToast('Đang phát bản Demo Studio 120 BPM');
    } catch {
      showToast('Không thể khởi tạo âm thanh Demo.');
    }
  }, [showToast]);

  const handlePlayPause = () => {
    if (!audioBuffer) {
      void handleLoadDemo();
      return;
    }
    if (isPlaying) {
      audioEngine.pause();
      setIsPlaying(false);
    } else {
      audioEngine.play();
      setIsPlaying(true);
    }
  };

  const handleStop = () => {
    audioEngine.stop();
    setIsPlaying(false);
    setCurrentTime(loopStart);
  };

  const handleToggleLoop = () => {
    const next = !isLooping;
    setIsLooping(next);
    audioEngine.setLoop(next, loopStart, loopEnd || (audioBuffer?.duration ?? 0));
  };

  const handleLoopRangeChange = (start: number, end: number) => {
    setLoopStart(start);
    setLoopEnd(end);
    setIsLooping(true);
    audioEngine.setLoop(true, start, end);
  };

  const handleSeek = (sec: number) => {
    audioEngine.seek(sec);
    setCurrentTime(sec);
  };

  // Mic Handlers
  const handleToggleMic = async () => {
    if (micActive) {
      if (isRecording) {
        await audioEngine.stopRecording();
        setIsRecording(false);
      }
      audioEngine.stopMic();
      setMicActive(false);
      showToast('Đã ngắt Microphone');
    } else {
      try {
        await audioEngine.startMic(micMonitor, selectedInputId);
        setMicActive(true);
        void refreshDevices();
        showToast('Microphone đã kết nối vào dàn AI Phát thanh viên');
      } catch {
        showToast('Không có quyền truy cập Microphone hoặc không tìm thấy thiết bị.');
      }
    }
  };

  const handleToggleMicMonitor = () => {
    const next = !micMonitor;
    setMicMonitor(next);
    audioEngine.setMicMonitor(next);
  };

  const handleToggleRecord = async () => {
    if (!micActive) return;
    if (!isRecording) {
      audioEngine.startRecording();
      setIsRecording(true);
      showToast('Đang ghi âm giọng nói qua dàn AI FX...');
    } else {
      const recorded = await audioEngine.stopRecording();
      setIsRecording(false);
      if (recorded) {
        audioEngine.stopMic();
        setMicActive(false);
        audioEngine.setAudioBuffer(recorded);
        audioEngine.setLoop(true, 0, recorded.duration);
        setUndoStack([]);
        setRedoStack([]);
        setAudioBuffer(recorded);
        setFileName(`ICTC_Voice_${new Date().toLocaleTimeString('vi-VN').replace(/:/g, '-')}.wav`);
        setLoopStart(0);
        setLoopEnd(recorded.duration);
        setCurrentTime(0);
        setSourceMode('file');
        showToast('Đã lưu bản thu vào Waveform Editor');
      } else {
        showToast('Không thu được dữ liệu âm thanh.');
      }
    }
  };

  // Preset Handlers
  const handleSelectPreset = (presetId: string) => {
    const found = allPresets.find((p) => p.id === presetId);
    if (!found) return;
    setActivePresetId(found.id);
    setParams({ ...structuredClone(DEFAULT_FX_PARAMS), ...structuredClone(found.params) });
    setChainOrder([...DEFAULT_CHAIN_ORDER]);
    setMasterGainDb(found.masterGain);
    setPitchSemitones(found.pitchSemitones);
    setGlobalBypass(false);
    showToast(`Preset: ${found.name}`);
  };

  const handleSaveNewPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPresetName.trim();
    if (!trimmed) return;
    const preset: StudioPreset = {
      id: `user-${Date.now()}`,
      name: trimmed,
      category: 'User',
      description: 'Preset cá nhân trong ICTC SonicForge',
      params: structuredClone(params),
      chainOrder: [...chainOrder],
      masterGain: masterGainDb,
      pitchSemitones,
    };
    const next = [...userPresets, preset];
    setUserPresets(next);
    saveUserPresets(next);
    setActivePresetId(preset.id);
    setNewPresetName('');
    setSaveModalOpen(false);
    showToast(`Đã lưu preset "${trimmed}"`);
  };

  const handleDeleteActivePreset = () => {
    const current = userPresets.find((p) => p.id === activePresetId);
    if (!current) return;
    const next = userPresets.filter((p) => p.id !== current.id);
    setUserPresets(next);
    saveUserPresets(next);
    setActivePresetId('broadcast-announcer');
    showToast(`Đã xóa preset "${current.name}"`);
  };

  const handleExportPresetJson = () => {
    const presetObj: StudioPreset = {
      id: `export-${Date.now()}`,
      name: allPresets.find((p) => p.id === activePresetId)?.name || 'ICTC SonicForge Preset',
      category: 'User',
      description: 'Exported from ICTC SonicForge AI Broadcast Studio',
      params,
      chainOrder,
      masterGain: masterGainDb,
      pitchSemitones,
    };
    const blob = new Blob([JSON.stringify(presetObj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${presetObj.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}.ictc-preset.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Đã xuất file Preset JSON');
  };

  const handleImportPresetJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as StudioPreset;
      if (!parsed.params || !parsed.chainOrder) throw new Error('Invalid');
      const imported: StudioPreset = {
        ...parsed,
        id: `user-${Date.now()}`,
        category: 'User',
        name: parsed.name || file.name.replace(/\.json$/i, ''),
        params: { ...structuredClone(DEFAULT_FX_PARAMS), ...parsed.params },
      };
      const next = [...userPresets, imported];
      setUserPresets(next);
      saveUserPresets(next);
      setActivePresetId(imported.id);
      setParams(structuredClone(imported.params));
      setChainOrder([...DEFAULT_CHAIN_ORDER]);
      setMasterGainDb(imported.masterGain ?? 0);
      setPitchSemitones(imported.pitchSemitones ?? 0);
      showToast(`Đã nhập preset "${imported.name}"`);
    } catch {
      showToast('File preset JSON không hợp lệ.');
    }
  };

  const handleExportAudio = async () => {
    if (!audioBuffer || isExporting) return;
    setIsExporting(true);
    showToast(
      exportFormat === 'mp3'
        ? 'Đang render & nén MP3 320 kbps qua toàn bộ 11 module AI & FX...'
        : 'Đang render WAV Stereo 48 kHz qua toàn bộ 11 module AI & FX...'
    );
    try {
      const blob = await audioEngine.renderProcessedAudio(exportFormat);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const baseName = fileName.replace(/\.[^.]+$/, '') || 'ictc_sonicforge_voice';
      a.href = url;
      a.download = `${baseName}_broadcast.${exportFormat}`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Xuất file ${exportFormat.toUpperCase()} thành công!`);
    } catch {
      showToast(`Lỗi khi xuất file ${exportFormat.toUpperCase()}.`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleMeterUpdate = useCallback(
    (t: {
      compReductionDb: number;
      deEsserReductionDb: number;
      deReverbReductionDb: number;
      vocalRiderGainDb: number;
      bgmDuckDb: number;
      gateOpen: boolean;
      aiDenoiseStatus: AiDenoiseStatus;
    }) => {
      setCompReductionDb(t.compReductionDb);
      setDeEsserReductionDb(t.deEsserReductionDb);
      setDeReverbReductionDb(t.deReverbReductionDb);
      setBgmDuckDb(t.bgmDuckDb);
      setGateOpen(t.gateOpen);
      setAiDenoiseStatus(t.aiDenoiseStatus);
    },
    []
  );

  const isUserPresetActive = userPresets.some((p) => p.id === activePresetId);
  const hasUpdateBadge =
    updateInfo?.status === 'update-available' ||
    desktopUpdater.state === 'available' ||
    desktopUpdater.state === 'downloaded';

  return (
    <div className="studio-shell">
      {/* Top Transport & ICTC Master Header */}
      <header className="transport-bar">
        <div className="brand-group">
          <IctcLogo size={34} />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="brand-title">ICTC SONICFORGE</span>
              <button
                type="button"
                className={`pro-pill ${isPro ? '' : 'free'}`}
                onClick={() => openSettingsTab('license')}
                title="Quản lý Bản quyền & Key ICTC Pro"
              >
                <Crown size={11} />
                {settings.licensePlan === 'pro'
                  ? 'PRO'
                  : settings.licensePlan === 'trial'
                    ? 'PRO TRIAL'
                    : 'FREE'}
              </button>
            </div>
            <div className="brand-subtitle">AI Broadcast & MC Voice Studio • v{APP_VERSION}</div>
          </div>

          <div className="segmented-control" style={{ marginLeft: 6 }}>
            <button
              type="button"
              className={`segmented-btn ${sourceMode === 'file' ? 'active' : ''}`}
              onClick={() => handleSwitchSource('file')}
            >
              <FileAudio size={13} /> File Studio
            </button>
            <button
              type="button"
              className={`segmented-btn ${sourceMode === 'mic' ? 'active-amber' : ''}`}
              onClick={() => handleSwitchSource('mic')}
            >
              <Mic size={13} /> Live Mic
            </button>
          </div>
        </div>

        {/* Center Transport */}
        <div className="transport-controls">
          {sourceMode === 'file' && (
            <>
              <button
                type="button"
                className={`hw-btn ${isPlaying ? 'active-cyan' : 'primary'}`}
                onClick={handlePlayPause}
                title="Phát / Tạm dừng (Space)"
              >
                {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                {isPlaying ? 'Tạm dừng' : 'Phát'}
              </button>
              <button
                type="button"
                className="hw-btn icon-only"
                onClick={handleStop}
                disabled={!audioBuffer}
                title="Dừng hẳn"
              >
                <Square size={13} />
              </button>
              <button
                type="button"
                className={`hw-btn icon-only ${isLooping ? 'active-amber' : ''}`}
                onClick={handleToggleLoop}
                title="Bật/tắt lặp lại (Loop)"
              >
                <Repeat size={14} />
              </button>
              <div className="lcd-readout" aria-label="Timecode">
                {formatTimecode(currentTime)}{' '}
                <span className="dim">/ {formatTimecode(audioBuffer?.duration ?? 0)}</span>
              </div>
            </>
          )}

          <button
            type="button"
            className={`hw-btn ${globalBypass ? 'active-amber' : ''}`}
            onClick={() => setGlobalBypass((b) => !b)}
            title="So sánh A/B: Bỏ qua toàn bộ hiệu ứng để nghe giọng gốc"
          >
            <Power size={13} />
            {globalBypass ? 'A/B: GỐC' : 'A/B: FX ON'}
          </button>
        </div>

        {/* Right: Presets, WAV/MP3 Export, Batch, GitHub & Settings */}
        <div className="transport-controls" style={{ flexWrap: 'wrap' }}>
          <select
            className="studio-select"
            aria-label="Chọn Preset hiệu ứng"
            value={activePresetId}
            onChange={(e) => handleSelectPreset(e.target.value)}
          >
            <optgroup label="MC & Phát thanh viên (Broadcast)">
              {FACTORY_PRESETS.filter((p) => p.category === 'Broadcast').map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Studio Sáng tạo">
              {FACTORY_PRESETS.filter((p) => p.category === 'Factory').map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
            {userPresets.length > 0 && (
              <optgroup label="Preset của bạn">
                {userPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    ★ {p.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          <button
            type="button"
            className="hw-btn icon-only"
            title="Lưu Preset mới"
            onClick={() => setSaveModalOpen(true)}
          >
            <Save size={14} />
          </button>

          {isUserPresetActive && (
            <button
              type="button"
              className="hw-btn icon-only"
              title="Xóa Preset đang chọn"
              onClick={handleDeleteActivePreset}
            >
              <Trash2 size={14} color="#ef4444" />
            </button>
          )}

          <button
            type="button"
            className="hw-btn icon-only"
            title="Xuất Preset (.json)"
            onClick={handleExportPresetJson}
          >
            <FolderDown size={14} />
          </button>

          <input
            ref={presetFileRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportPresetJson(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="hw-btn icon-only"
            title="Nhập Preset (.json)"
            onClick={() => presetFileRef.current?.click()}
          >
            <FolderUp size={14} />
          </button>

          <button
            type="button"
            className={`hw-btn ${simpleMode ? 'active-amber' : ''}`}
            onClick={() => setSimpleMode((s) => !s)}
            title="Chuyển nhanh giữa Chế độ Nhanh (MC 1 chạm) và Chế độ Phòng thu Pro DAW"
          >
            <SlidersHorizontal size={13} />
            {simpleMode ? 'Simple MC' : 'Pro DAW'}
          </button>

          <button
            type="button"
            className="hw-btn"
            onClick={() => setVideoEnhanceOpen(true)}
            title="Tách & làm sạch giọng từ file Video (MP4 / MOV / WEBM)"
          >
            <Film size={13} color="#f2a93b" /> Video MP4
          </button>

          <button
            type="button"
            className="hw-btn"
            disabled={!audioBuffer}
            onClick={() => setTranscriptOpen(true)}
            title="AI phân tách kịch bản, cắt từ thừa (ừm/à) & xuất phụ đề .SRT"
          >
            <FileText size={13} color="#38bdf8" /> Kịch bản / SRT
          </button>

          <button
            type="button"
            className="hw-btn"
            onClick={() => setBatchOpen(true)}
            title="Xử lý hàng loạt nhiều file thu âm cùng lúc (WAV/MP3)"
          >
            <Layers size={13} color="#38bdf8" /> Hàng loạt
          </button>

          <select
            className="studio-select"
            style={{ width: 72, padding: '0 6px', fontFamily: 'var(--font-mono)', fontSize: 11.5 }}
            aria-label="Định dạng xuất"
            value={exportFormat}
            onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
          >
            <option value="wav">WAV</option>
            <option value="mp3">MP3</option>
          </select>

          <button
            type="button"
            className="hw-btn primary"
            disabled={!audioBuffer || isExporting}
            onClick={handleExportAudio}
            title="Render và tải xuống file WAV/MP3 đã áp dụng toàn bộ AI & FX"
          >
            <Download size={14} />
            {isExporting ? 'Đang xuất...' : `Xuất ${exportFormat.toUpperCase()}`}
          </button>

          <a
            href={getGithubRepoUrl(settings.githubRepo)}
            target="_blank"
            rel="noreferrer"
            className="hw-btn icon-only"
            title="Mở kho mã nguồn trên GitHub"
            style={{ textDecoration: 'none' }}
          >
            <GitBranch size={15} />
          </a>

          <button
            type="button"
            className={`hw-btn icon-only ${hasUpdateBadge ? 'active-emerald' : ''}`}
            title="Cài đặt ICTC, Quản lý Key Pro & Cập nhật phiên bản"
            onClick={() => openSettingsTab('ecosystem')}
            style={{ position: 'relative' }}
          >
            <Settings size={15} />
            {hasUpdateBadge && (
              <span
                style={{
                  position: 'absolute',
                  top: 4,
                  right: 4,
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  background: '#10b981',
                }}
              />
            )}
          </button>
        </div>
      </header>

      {/* Upper Stage: Waveform / Mic + FFT Spectrum / Scope + Stereo LUFS Meter */}
      <section className="upper-stage">
        <WaveformStage
          sourceMode={sourceMode}
          audioBuffer={audioBuffer}
          fileName={fileName}
          isPlaying={isPlaying}
          isLooping={isLooping}
          loopStart={loopStart}
          loopEnd={loopEnd}
          pitchSemitones={pitchSemitones}
          micActive={micActive}
          micMonitor={micMonitor}
          isRecording={isRecording}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onFileSelected={handleFileSelected}
          onLoadDemo={handleLoadDemo}
          onSeek={handleSeek}
          onLoopRangeChange={handleLoopRangeChange}
          onPitchChange={setPitchSemitones}
          onToggleMic={handleToggleMic}
          onToggleMicMonitor={handleToggleMicMonitor}
          onToggleRecord={handleToggleRecord}
          onTrimSelection={handleTrimSelection}
          onApplyFade={handleApplyFade}
          onAiTrimSilence={handleAiTrimSilence}
          onOpenAutoPerfect={() => setAutoPerfectOpen(true)}
          onNormalizeLufs={handleNormalizeLufs}
          onUndo={handleUndo}
          onRedo={handleRedo}
        />

        <SpectrumVisualizer mode={visualizerMode} onModeChange={setVisualizerMode} />

        <StereoMeter
          masterGainDb={masterGainDb}
          aiVocalRider={aiVocalRider}
          onMasterGainChange={setMasterGainDb}
          onMeterUpdate={handleMeterUpdate}
        />
      </section>

      {/* BGM Track + AI Auto-Ducking & Input/Output Virtual Mic Routing */}
      <BgmDuckingDeck
        bgmName={bgmName}
        bgmLoaded={bgmLoaded}
        bgmPlaying={bgmPlaying}
        bgmParams={bgmParams}
        bgmDuckDb={bgmDuckDb}
        devices={audioDevices}
        selectedInputId={selectedInputId}
        selectedOutputId={selectedOutputId}
        onLoadBgmFile={handleLoadBgmFile}
        onLoadDemoBgm={handleLoadDemoBgm}
        onToggleBgmPlay={handleToggleBgmPlay}
        onBgmParamsChange={(patch) => setBgmParams((prev) => ({ ...prev, ...patch }))}
        onRefreshDevices={() => void refreshDevices()}
        onSelectInput={(id) => void handleSelectInput(id)}
        onSelectOutput={(id) => void handleSelectOutput(id)}
      />

      {/* AI Broadcast Macro Strip & AI Voice Doctor */}
      <BroadcastConsole
        broadcastStyle={broadcastStyle}
        params={params}
        fxIntensity={fxIntensity}
        aiVocalRider={aiVocalRider}
        fingerprint={fingerprint}
        isScanningVoice={isScanningVoice}
        scanProgress={scanProgress}
        onSelectStyle={handleSelectBroadcastStyle}
        onRunVoiceDoctor={handleRunVoiceDoctor}
        onFxIntensityChange={setFxIntensity}
        onToggleAiVocalRider={() => setAiVocalRider((v) => !v)}
        onMacroChange={handleMacroChange}
        onOpenAiDirector={() => setAiDrawerOpen(true)}
      />

      {/* Signal Chain Routing Strip & Pro FX Rack (hidden in Simple MC Mode for focus) */}
      {!simpleMode && (
        <>
          <nav className="signal-chain-bar" aria-label="Chuỗi xử lý tín hiệu">
            <div className="segmented-control" style={{ marginRight: 8, flexShrink: 0 }}>
              <button
                type="button"
                className={`segmented-btn ${rackFilter === 'broadcast' ? 'active-amber' : ''}`}
                style={{ padding: '3px 8px', fontSize: 11 }}
                onClick={() => setRackFilter('broadcast')}
              >
                Giọng nói (7)
              </button>
              <button
                type="button"
                className={`segmented-btn ${rackFilter === 'all' ? 'active' : ''}`}
                style={{ padding: '3px 8px', fontSize: 11 }}
                onClick={() => setRackFilter('all')}
              >
                Tất cả (11)
              </button>
              <button
                type="button"
                className={`segmented-btn ${rackFilter === 'creative' ? 'active' : ''}`}
                style={{ padding: '3px 8px', fontSize: 11 }}
                onClick={() => setRackFilter('creative')}
              >
                Sáng tạo (4)
              </button>
            </div>

            <span className="chain-label">CHAIN</span>
            {chainOrder.map((id, index) => {
              const meta = FX_MODULE_META[id];
              const enabled = params[id].enabled && !globalBypass;
              return (
                <React.Fragment key={id}>
                  {index > 0 && <span className="chain-arrow">→</span>}
                  <div className={`chain-node ${enabled ? 'enabled' : ''}`}>
                    <button
                      type="button"
                      className="reorder-btn"
                      disabled={index === 0}
                      title="Di chuyển lên trước"
                      onClick={() => handleMoveModule(id, -1)}
                    >
                      <ChevronLeft size={12} />
                    </button>
                    <span
                      className="led"
                      style={enabled ? { background: meta.accent, boxShadow: `0 0 6px ${meta.accent}` } : undefined}
                      onClick={() => handleUpdateModule(id, { enabled: !params[id].enabled })}
                      title={`Bật/tắt ${meta.label}`}
                    />
                    <span
                      style={{ cursor: 'pointer' }}
                      onClick={() => handleUpdateModule(id, { enabled: !params[id].enabled })}
                    >
                      {meta.shortLabel}
                    </span>
                    <button
                      type="button"
                      className="reorder-btn"
                      disabled={index === chainOrder.length - 1}
                      title="Di chuyển ra sau"
                      onClick={() => handleMoveModule(id, 1)}
                    >
                      <ChevronRight size={12} />
                    </button>
                  </div>
                </React.Fragment>
              );
            })}
          </nav>

          {/* Pro FX Rack (11 Modules) */}
          <FxRack
            params={params}
            chainOrder={chainOrder}
            rackFilter={rackFilter}
            compReductionDb={compReductionDb}
            deEsserReductionDb={deEsserReductionDb}
            deReverbReductionDb={deReverbReductionDb}
            gateOpen={gateOpen}
            aiDenoiseStatus={aiDenoiseStatus}
            onUpdateModule={handleUpdateModule}
            onResetModule={handleResetModule}
          />
        </>
      )}

      {/* ICTC Ecosystem Footer */}
      <footer className="ictc-footer">
        <span>
          <b>Hệ sinh thái ICTC</b> • ICTC SonicForge AI Broadcast & Pro Audio Studio v{APP_VERSION}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button
            type="button"
            style={{ border: 'none', background: 'transparent', color: '#38bdf8', fontSize: 11 }}
            onClick={() => openSettingsTab('updates')}
          >
            {hasUpdateBadge ? 'Có bản cập nhật mới!' : 'Kiểm tra cập nhật'}
          </button>
          <button
            type="button"
            style={{ border: 'none', background: 'transparent', color: '#f2a93b', fontSize: 11 }}
            onClick={() => openSettingsTab('license')}
          >
            Quản lý Key Pro
          </button>
          <a
            href={getGithubRepoUrl(settings.githubRepo)}
            target="_blank"
            rel="noreferrer"
            style={{ color: 'var(--ink-secondary)', textDecoration: 'none' }}
          >
            GitHub
          </a>
        </div>
      </footer>

      {/* Code-Split Lazy Modals & Drawers */}
      <Suspense fallback={null}>
        {aiDrawerOpen && (
          <AiDirectorDrawer
            open={aiDrawerOpen}
            messages={aiMessages}
            isThinking={aiThinking}
            hasGeminiKey={Boolean(settings.geminiApiKey.trim())}
            onClose={() => setAiDrawerOpen(false)}
            onSendPrompt={handleSendAiPrompt}
            onOpenSettingsKey={() => {
              setAiDrawerOpen(false);
              openSettingsTab('license');
            }}
          />
        )}

        {autoPerfectOpen && (
          <AutoPerfectModal
            open={autoPerfectOpen}
            audioBuffer={audioBuffer}
            fileName={fileName}
            defaultStyle={broadcastStyle}
            onClose={() => setAutoPerfectOpen(false)}
            onApplyBuffer={(buf, summary) => pushBufferEdit(buf, summary)}
          />
        )}

        {videoEnhanceOpen && (
          <VideoEnhanceModal
            open={videoEnhanceOpen}
            defaultStyle={broadcastStyle}
            onClose={() => setVideoEnhanceOpen(false)}
            onLoadAudioIntoEditor={(buf, name) => {
              setFileName(name);
              setSourceMode('file');
              pushBufferEdit(buf, `Đã đưa âm thanh sạch từ video (${name}) vào Editor`);
            }}
            onShowToast={showToast}
          />
        )}

        {transcriptOpen && (
          <AiTranscriptModal
            open={transcriptOpen}
            audioBuffer={audioBuffer}
            fileName={fileName}
            geminiApiKey={settings.geminiApiKey}
            onClose={() => setTranscriptOpen(false)}
            onApplyCutBuffer={(buf, msg) => pushBufferEdit(buf, msg)}
            onShowToast={showToast}
          />
        )}

        {batchOpen && (
          <BatchModal
            open={batchOpen}
            onClose={() => setBatchOpen(false)}
            onShowToast={showToast}
          />
        )}

        {settingsOpen && (
          <SettingsModal
            open={settingsOpen}
            initialTab={settingsInitialTab}
            settings={settings}
            updateInfo={updateInfo}
            desktopUpdater={desktopUpdater}
            onClose={() => setSettingsOpen(false)}
            onUpdateSettings={handleUpdateSettings}
            onUpdateInfoChange={setUpdateInfo}
            onSyncPresetsCloud={handleSyncPresetsCloud}
            onShowToast={showToast}
          />
        )}
      </Suspense>

      {/* Save Preset Modal */}
      {saveModalOpen && (
        <div className="modal-backdrop" onClick={() => setSaveModalOpen(false)}>
          <form
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveNewPreset}
          >
            <div style={{ fontSize: 15, fontWeight: 600 }}>Lưu Preset Studio mới</div>
            <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
              Lưu toàn bộ thông số 11 module FX, thứ tự Signal Chain, Pitch và Master Gain vào trình duyệt.
            </div>
            <input
              type="text"
              className="studio-input"
              placeholder="Ví dụ: Giọng MC Sự kiện Ấm, Podcast Tối..."
              value={newPresetName}
              onChange={(e) => setNewPresetName(e.target.value)}
              autoFocus
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button type="button" className="hw-btn" onClick={() => setSaveModalOpen(false)}>
                Hủy
              </button>
              <button type="submit" className="hw-btn primary" disabled={!newPresetName.trim()}>
                <Save size={13} /> Lưu Preset
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Toast Notification */}
      {toast && <div className="studio-toast">{toast}</div>}
    </div>
  );
}

export default App;
