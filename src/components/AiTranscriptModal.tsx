import React, { useState } from 'react';
import {
  CheckSquare,
  Download,
  FileText,
  Scissors,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import {
  exportSegmentsToSrt,
  removeSegmentsFromBuffer,
  transcribeWithGemini,
  type TranscriptSegment,
} from '../audio/transcriptEngine';

interface AiTranscriptModalProps {
  open: boolean;
  audioBuffer: AudioBuffer | null;
  fileName: string;
  geminiApiKey: string;
  onClose: () => void;
  onApplyCutBuffer: (buffer: AudioBuffer, msg: string) => void;
  onShowToast: (msg: string) => void;
}

export const AiTranscriptModal: React.FC<AiTranscriptModalProps> = ({
  open,
  audioBuffer,
  fileName,
  geminiApiKey,
  onClose,
  onApplyCutBuffer,
  onShowToast,
}) => {
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [engineUsed, setEngineUsed] = useState<'gemini' | 'local' | null>(null);
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const handleAnalyze = async () => {
    if (!audioBuffer || loading) return;
    setLoading(true);
    try {
      const res = await transcribeWithGemini(audioBuffer, geminiApiKey);
      setSegments(res.segments);
      setEngineUsed(res.engine);
      onShowToast(
        res.engine === 'gemini'
          ? `Gemini AI đã chuyển giọng thành ${res.segments.length} đoạn kịch bản!`
          : `AI cục bộ đã phân tách ${res.segments.length} đoạn lời thoại & khoảng ngập ngừng.`
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSelectAllFillers = () => {
    setSegments((prev) => prev.map((s) => (s.isFiller ? { ...s, selectedForCut: true } : s)));
  };

  const handleToggleCut = (id: string) => {
    setSegments((prev) =>
      prev.map((s) => (s.id === id ? { ...s, selectedForCut: !s.selectedForCut } : s))
    );
  };

  const handleEditText = (id: string, text: string) => {
    setSegments((prev) => prev.map((s) => (s.id === id ? { ...s, text } : s)));
  };

  const handleApplyCuts = () => {
    if (!audioBuffer) return;
    const cuts = segments
      .filter((s) => s.selectedForCut)
      .map((s) => [s.startSec, s.endSec] as [number, number]);
    if (cuts.length === 0) {
      onShowToast('Hãy đánh dấu ít nhất 1 đoạn từ thừa/ngập ngừng để cắt.');
      return;
    }
    const nextBuf = removeSegmentsFromBuffer(audioBuffer, cuts);
    onApplyCutBuffer(nextBuf, `Đã cắt ${cuts.length} đoạn từ thừa/khoảng lặng theo kịch bản!`);
    onClose();
  };

  const handleExportSrt = () => {
    const srt = exportSegmentsToSrt(segments);
    if (!srt) return;
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(fileName || 'ictc_subtitles').replace(/\.[^.]+$/, '')}.srt`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast('Đã xuất file phụ đề .SRT (dùng cho YouTube / CapCut / Premiere)!');
  };

  const fillerCount = segments.filter((s) => s.isFiller).length;
  const cutCount = segments.filter((s) => s.selectedForCut).length;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="settings-modal" style={{ maxWidth: 660 }} onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <FileText size={18} color="#38bdf8" />
            <div>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                AI Kịch bản, Cắt Từ Thừa ("ừm, à") & Xuất Phụ Đề .SRT
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                {geminiApiKey.trim()
                  ? 'Chế độ Pro: Gemini 2.5 Flash chuyển giọng tiếng Việt chuẩn từng câu'
                  : 'Chế độ Cục bộ (0ms): Phân tách đoạn nói & ngập ngừng (nhập Gemini Key để chép lời tự động)'}
              </div>
            </div>
          </div>
          <button type="button" className="hw-btn icon-only" style={{ width: 28, height: 28 }} onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="settings-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!audioBuffer ? (
            <div style={{ textAlign: 'center', padding: 24, color: 'var(--ink-secondary)' }}>
              Vui lòng tải file ghi âm hoặc thu giọng trước khi phân tích kịch bản.
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="hw-btn primary"
                  disabled={loading}
                  onClick={() => void handleAnalyze()}
                >
                  <Sparkles size={13} />
                  {loading ? 'AI đang phân tích lời thoại...' : 'Phân tích kịch bản & Từ thừa'}
                </button>

                {segments.length > 0 && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="hw-btn active-amber"
                      disabled={fillerCount === 0}
                      onClick={handleSelectAllFillers}
                    >
                      Chọn cắt tất cả từ thừa ({fillerCount})
                    </button>
                    <button type="button" className="hw-btn active-cyan" onClick={handleExportSrt}>
                      <Download size={12} /> Xuất .SRT
                    </button>
                  </div>
                )}
              </div>

              <div
                style={{
                  minHeight: 180,
                  maxHeight: 300,
                  overflowY: 'auto',
                  background: '#0b0e13',
                  border: '1px solid var(--border-hairline)',
                  borderRadius: 6,
                  padding: 8,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                {segments.length === 0 ? (
                  <div style={{ padding: 28, textAlign: 'center', color: 'var(--ink-muted)', fontSize: 12 }}>
                    Nhấn "Phân tích kịch bản & Từ thừa" để quét toàn bộ file âm thanh.
                  </div>
                ) : (
                  segments.map((seg) => (
                    <div
                      key={seg.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '6px 8px',
                        borderRadius: 5,
                        background: seg.selectedForCut
                          ? 'rgba(239,68,68,0.12)'
                          : seg.isFiller
                            ? 'rgba(242,169,59,0.09)'
                            : '#151a23',
                        border: `1px solid ${seg.selectedForCut ? 'rgba(239,68,68,0.45)' : 'var(--border-hairline)'}`,
                      }}
                    >
                      <button
                        type="button"
                        className="hw-btn icon-only"
                        style={{ width: 24, height: 24 }}
                        title="Đánh dấu cắt bỏ đoạn này"
                        onClick={() => handleToggleCut(seg.id)}
                      >
                        {seg.selectedForCut ? <CheckSquare size={13} color="#ef4444" /> : <Square size={13} />}
                      </button>
                      <span
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: 10.5,
                          color: '#38bdf8',
                          minWidth: 88,
                        }}
                      >
                        {seg.startSec.toFixed(1)}s–{seg.endSec.toFixed(1)}s
                      </span>
                      <input
                        type="text"
                        className="studio-input"
                        style={{
                          height: 26,
                          fontSize: 12,
                          textDecoration: seg.selectedForCut ? 'line-through' : 'none',
                          opacity: seg.selectedForCut ? 0.6 : 1,
                        }}
                        value={seg.text}
                        onChange={(e) => handleEditText(seg.id, e.target.value)}
                      />
                      {seg.isFiller && (
                        <span
                          style={{
                            fontSize: 9.5,
                            fontFamily: 'var(--font-mono)',
                            padding: '2px 5px',
                            borderRadius: 3,
                            background: 'rgba(242,169,59,0.2)',
                            color: '#fbbf24',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          TỪ THỪA
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                  {engineUsed ? `Engine: ${engineUsed === 'gemini' ? 'Gemini 2.5 Flash' : 'Local VAD Analyzer'}` : ''}
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="hw-btn" onClick={onClose}>
                    Đóng
                  </button>
                  <button
                    type="button"
                    className="hw-btn primary"
                    disabled={cutCount === 0}
                    onClick={handleApplyCuts}
                  >
                    <Scissors size={13} /> Cắt {cutCount} đoạn & Áp dụng vào Editor
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
