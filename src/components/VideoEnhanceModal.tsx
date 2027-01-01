import React, { useRef, useState } from 'react';
import { CheckCircle2, Download, Film, Sparkles, Upload, X } from 'lucide-react';
import {
  runAutoPerfectMastering,
  type AutoPerfectReport,
  type AutoPerfectStageProgress,
} from '../audio/autoPerfectEngine';
import { encodeMp3, encodeWav } from '../audio/dspHelpers';
import type { BroadcastStyle } from '../audio/types';

interface VideoEnhanceModalProps {
  open: boolean;
  defaultStyle: BroadcastStyle;
  onClose: () => void;
  onLoadAudioIntoEditor: (buffer: AudioBuffer, name: string) => void;
  onShowToast: (msg: string) => void;
}

export const VideoEnhanceModal: React.FC<VideoEnhanceModalProps> = ({
  open,
  defaultStyle,
  onClose,
  onLoadAudioIntoEditor,
  onShowToast,
}) => {
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string>('');
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState<AutoPerfectStageProgress | null>(null);
  const [report, setReport] = useState<AutoPerfectReport | null>(null);
  const [style, setStyle] = useState<BroadcastStyle>(defaultStyle);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleSelectVideo = (file: File) => {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoFile(file);
    setVideoUrl(URL.createObjectURL(file));
    setReport(null);
    setProgress(null);
  };

  const handleEnhanceVideoVoice = async () => {
    if (!videoFile || processing) return;
    setProcessing(true);
    try {
      const ctx = new AudioContext({ sampleRate: 48000 });
      const arr = await videoFile.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      void ctx.close();

      const res = await runAutoPerfectMastering(
        decoded,
        {
          style,
          targetLufs: -14, // YouTube / TikTok standard for video
          spectralDenoise: true,
          deClickAndDePop: true,
          trimDeadAir: false, // Keep exact video-audio sync!
          strength: 0.85,
        },
        (p) => setProgress(p)
      );
      setReport(res);
      onShowToast('Đã tách & làm sạch giọng Video chuẩn -14 LUFS!');
    } catch {
      onShowToast('Không thể giải mã rãnh âm thanh từ video này. Hãy thử MP4 (AAC) hoặc WEBM.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDownloadAudio = async (fmt: 'wav' | 'mp3') => {
    if (!report || !videoFile) return;
    const blob = fmt === 'mp3' ? await encodeMp3(report.buffer, 320) : encodeWav(report.buffer);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${videoFile.name.replace(/\.[^.]+$/, '')}_StudioVoice.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast(`Đã xuất rãnh âm thanh sạch (${fmt.toUpperCase()}) đồng bộ khung hình với video!`);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="settings-modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Film size={18} color="#f2a93b" />
            <div>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                Video Voice Enhancer (MP4 / MOV / WEBM)
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                Tách giọng từ Video → Auto Hoàn Hảo 7 tầng (-14 LUFS YouTube/TikTok) → Giữ nguyên đồng bộ khung hình
              </div>
            </div>
          </div>
          <button type="button" className="hw-btn icon-only" style={{ width: 28, height: 28 }} onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="settings-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input
            ref={fileRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleSelectVideo(f);
              e.target.value = '';
            }}
          />

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="hw-btn active-cyan" onClick={() => fileRef.current?.click()}>
              <Upload size={13} /> Chọn file Video (MP4 / MOV / WEBM)
            </button>

            <select
              className="studio-select"
              value={style}
              onChange={(e) => setStyle(e.target.value as BroadcastStyle)}
            >
              <option value="announcer">Phát thanh viên VTV</option>
              <option value="mc">MC Sự kiện Uy lực</option>
              <option value="podcast">Podcast Ấm áp</option>
              <option value="audiobook">Thuyết minh Tự nhiên</option>
            </select>
          </div>

          {videoUrl && (
            <video
              src={videoUrl}
              controls
              style={{
                width: '100%',
                maxHeight: 210,
                borderRadius: 6,
                background: '#000',
                border: '1px solid var(--border-hairline)',
              }}
            />
          )}

          {processing && progress && (
            <div className="pro-benefits-box" style={{ borderColor: 'rgba(56,189,248,0.45)' }}>
              <div style={{ fontSize: 12, color: '#38bdf8' }}>
                Tầng {progress.stageIndex}/7: {progress.label} ({progress.percent}%)
              </div>
              <div style={{ height: 6, background: '#0b0e13', borderRadius: 4, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${progress.percent}%`,
                    height: '100%',
                    background: 'linear-gradient(90deg, #38bdf8, #f2a93b)',
                  }}
                />
              </div>
            </div>
          )}

          {report && !processing && (
            <div className="voice-doctor-card" style={{ borderColor: 'rgba(16,185,129,0.5)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#34d399', fontWeight: 700, fontSize: 12.5 }}>
                <CheckCircle2 size={14} /> Đã làm sạch giọng Video ({report.beforeLufs} → {report.afterLufs} LUFS • Điểm {report.beforeScore} → {report.afterScore}/100)
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                <button
                  type="button"
                  className="hw-btn primary"
                  onClick={() => {
                    onLoadAudioIntoEditor(
                      report.buffer,
                      `${(videoFile?.name || 'Video').replace(/\.[^.]+$/, '')}_Enhanced.wav`
                    );
                    onClose();
                  }}
                >
                  Đưa vào Editor tinh chỉnh thêm
                </button>
                <button type="button" className="hw-btn active-cyan" onClick={() => void handleDownloadAudio('wav')}>
                  <Download size={12} /> Tải WAV đồng bộ
                </button>
                <button type="button" className="hw-btn active-amber" onClick={() => void handleDownloadAudio('mp3')}>
                  <Download size={12} /> Tải MP3 320kbps
                </button>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="hw-btn" onClick={onClose}>
              Đóng
            </button>
            <button
              type="button"
              className="hw-btn primary"
              disabled={!videoFile || processing}
              onClick={() => void handleEnhanceVideoVoice()}
            >
              <Sparkles size={13} /> {processing ? 'Đang tách & xử lý AI...' : 'Tách & Làm sạch giọng Video'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
