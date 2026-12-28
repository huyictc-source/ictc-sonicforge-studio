import React, { useRef, useState } from 'react';
import { CheckCircle2, Download, FolderOpen, Layers, Play, Trash2, X } from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import type { ExportFormat } from '../audio/types';

interface BatchItem {
  id: string;
  file: File;
  status: 'queued' | 'processing' | 'done' | 'error';
  outputBlob?: Blob;
  outputName?: string;
}

interface BatchModalProps {
  open: boolean;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

export const BatchModal: React.FC<BatchModalProps> = ({ open, onClose, onShowToast }) => {
  const [items, setItems] = useState<BatchItem[]>([]);
  const [format, setFormat] = useState<ExportFormat>('mp3');
  const [trimSilence, setTrimSilence] = useState(true);
  const [normalizeLufs, setNormalizeLufs] = useState(true);
  const [running, setRunning] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleAddFiles = (fileList: FileList | null) => {
    if (!fileList) return;
    const added: BatchItem[] = Array.from(fileList).map((file, idx) => ({
      id: `${Date.now()}-${idx}-${file.name}`,
      file,
      status: 'queued',
    }));
    setItems((prev) => [...prev, ...added]);
  };

  const handleRunBatch = async () => {
    if (running || items.length === 0) return;
    setRunning(true);
    let successCount = 0;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.status === 'done') {
        successCount++;
        continue;
      }

      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, status: 'processing' } : x))
      );

      try {
        const decoded = await audioEngine.decodeRawFile(item.file);
        const blob = await audioEngine.renderBufferToFormat(decoded, format, {
          trimSilence,
          normalizeTargetLufs: normalizeLufs ? -16 : null,
          includeBgm: false,
        });
        const base = item.file.name.replace(/\.[^.]+$/, '');
        const ext = format === 'mp3' ? 'mp3' : 'wav';
        const outputName = `${base}_ICTC_Pro.${ext}`;

        setItems((prev) =>
          prev.map((x) =>
            x.id === item.id ? { ...x, status: 'done', outputBlob: blob, outputName } : x
          )
        );
        successCount++;
      } catch {
        setItems((prev) =>
          prev.map((x) => (x.id === item.id ? { ...x, status: 'error' } : x))
        );
      }
    }

    setRunning(false);
    onShowToast(`Đã xử lý hàng loạt xong ${successCount}/${items.length} file (${format.toUpperCase()})!`);
  };

  const downloadItem = (item: BatchItem) => {
    if (!item.outputBlob || !item.outputName) return;
    const url = URL.createObjectURL(item.outputBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = item.outputName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadAll = () => {
    items.filter((i) => i.status === 'done' && i.outputBlob).forEach((item, idx) => {
      window.setTimeout(() => downloadItem(item), idx * 220);
    });
  };

  const doneCount = items.filter((i) => i.status === 'done').length;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Layers size={18} color="#38bdf8" />
            <div>
              <div style={{ fontWeight: 700, fontSize: 14 }}>Xử lý âm thanh hàng loạt (Batch AI Mastering)</div>
              <div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                Áp dụng toàn bộ chuỗi 11 module AI & FX hiện tại cho nhiều file thu âm cùng lúc
              </div>
            </div>
          </div>
          <button
            type="button"
            className="hw-btn icon-only"
            style={{ width: 28, height: 28 }}
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </div>

        <div className="settings-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                ref={fileRef}
                type="file"
                accept="audio/*"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  handleAddFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="hw-btn active-cyan"
                disabled={running}
                onClick={() => fileRef.current?.click()}
              >
                <FolderOpen size={13} /> Chọn nhiều file âm thanh
              </button>

              <div className="segmented-control">
                <button
                  type="button"
                  className={`segmented-btn ${format === 'mp3' ? 'active-amber' : ''}`}
                  style={{ padding: '4px 9px', fontSize: 11 }}
                  onClick={() => setFormat('mp3')}
                >
                  MP3 320kbps
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${format === 'wav' ? 'active' : ''}`}
                  style={{ padding: '4px 9px', fontSize: 11 }}
                  onClick={() => setFormat('wav')}
                >
                  WAV 48kHz
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={trimSilence}
                  onChange={(e) => setTrimSilence(e.target.checked)}
                  style={{ accentColor: '#38bdf8' }}
                />
                AI Cắt khoảng lặng
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={normalizeLufs}
                  onChange={(e) => setNormalizeLufs(e.target.checked)}
                  style={{ accentColor: '#f2a93b' }}
                />
                Chuẩn -16 LUFS
              </label>
            </div>
          </div>

          {/* File Queue */}
          <div
            style={{
              minHeight: 150,
              maxHeight: 260,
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
            {items.length === 0 ? (
              <div
                style={{
                  flex: 1,
                  display: 'grid',
                  placeItems: 'center',
                  color: 'var(--ink-muted)',
                  fontSize: 12,
                  padding: 24,
                }}
              >
                Chưa có file nào trong hàng đợi. Nhấn "Chọn nhiều file âm thanh" để bắt đầu.
              </div>
            ) : (
              items.map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '6px 9px',
                    borderRadius: 5,
                    background: '#151a23',
                    border: '1px solid var(--border-hairline)',
                    fontSize: 12,
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.file.name}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: 10.5,
                        color:
                          item.status === 'done'
                            ? '#34d399'
                            : item.status === 'processing'
                              ? '#38bdf8'
                              : item.status === 'error'
                                ? '#f87171'
                                : 'var(--ink-muted)',
                      }}
                    >
                      {item.status === 'queued'
                        ? 'Chờ xử lý'
                        : item.status === 'processing'
                          ? 'Đang render...'
                          : item.status === 'done'
                            ? 'Hoàn tất'
                            : 'Lỗi đọc file'}
                    </span>
                    {item.status === 'done' && (
                      <button
                        type="button"
                        className="hw-btn active-emerald"
                        style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                        onClick={() => downloadItem(item)}
                      >
                        <Download size={11} /> Tải
                      </button>
                    )}
                    {!running && (
                      <button
                        type="button"
                        className="hw-btn icon-only"
                        style={{ width: 24, height: 24 }}
                        onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
              {doneCount > 0 ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#34d399' }}>
                  <CheckCircle2 size={13} /> Đã hoàn tất {doneCount}/{items.length} file
                </span>
              ) : (
                `Tổng cộng: ${items.length} file trong hàng đợi`
              )}
            </span>

            <div style={{ display: 'flex', gap: 8 }}>
              {doneCount > 1 && (
                <button type="button" className="hw-btn active-emerald" onClick={handleDownloadAll}>
                  <Download size={13} /> Tải tất cả ({doneCount})
                </button>
              )}
              <button
                type="button"
                className="hw-btn primary"
                disabled={running || items.length === 0}
                onClick={handleRunBatch}
              >
                <Play size={13} /> {running ? 'Đang xử lý...' : 'Bắt đầu xử lý hàng loạt'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
