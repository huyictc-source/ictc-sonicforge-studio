import React, { useState } from 'react';
import { Bot, Send, Settings, Sparkles, X } from 'lucide-react';
import type { AiDirectorMessage } from '../audio/types';

interface AiDirectorDrawerProps {
  open: boolean;
  messages: AiDirectorMessage[];
  isThinking: boolean;
  hasGeminiKey: boolean;
  onClose: () => void;
  onSendPrompt: (prompt: string) => void;
  onOpenSettingsKey: () => void;
}

const QUICK_PROMPTS = [
  'Chỉnh giọng trầm ấm, uy lực như phát thanh viên VTV',
  'MC sự kiện to rõ, nổi bật, khử ồn quạt mạnh',
  'Giọng hơi nghẹt mũi và vang phòng, làm trong trẻo hơn',
  'Bớt chói âm S/X, làm mềm giọng để đọc Podcast',
  'Đưa toàn bộ về giọng gốc sạch',
];

export const AiDirectorDrawer: React.FC<AiDirectorDrawerProps> = ({
  open,
  messages,
  isThinking,
  hasGeminiKey,
  onClose,
  onSendPrompt,
  onOpenSettingsKey,
}) => {
  const [input, setInput] = useState('');

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isThinking) return;
    onSendPrompt(trimmed);
    setInput('');
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="ai-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="ai-drawer-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Bot size={18} color="#38bdf8" />
            <div>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>ICTC AI Đạo diễn Âm thanh</div>
              <div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                {hasGeminiKey ? 'Chế độ: Gemini 2.5 Flash + Local DSP' : 'Chế độ: AI Ngữ nghĩa Cục bộ (0ms)'}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="hw-btn icon-only"
              style={{ width: 28, height: 28 }}
              onClick={onOpenSettingsKey}
              title="Cấu hình Gemini API Key"
            >
              <Settings size={13} />
            </button>
            <button
              type="button"
              className="hw-btn icon-only"
              style={{ width: 28, height: 28 }}
              onClick={onClose}
              title="Đóng"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        <div className="ai-quick-chips">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              className="ai-chip"
              disabled={isThinking}
              onClick={() => onSendPrompt(q)}
            >
              <Sparkles size={11} color="#f2a93b" /> {q}
            </button>
          ))}
        </div>

        <div className="ai-messages">
          {messages.map((m) => (
            <div key={m.id} className={`ai-msg ${m.role}`}>
              <div style={{ whiteSpace: 'pre-line', fontSize: 12.5 }}>{m.text}</div>
              <div className="ai-msg-meta">
                {m.engine === 'gemini' ? 'Gemini AI' : m.role === 'assistant' ? 'ICTC Local AI' : 'Bạn'} • {m.timestamp}
              </div>
            </div>
          ))}
          {isThinking && (
            <div className="ai-msg assistant" style={{ opacity: 0.7 }}>
              AI đang tính toán thông số DSP phù hợp cho giọng của bạn...
            </div>
          )}
        </div>

        <form className="ai-input-bar" onSubmit={handleSubmit}>
          <input
            type="text"
            className="studio-input"
            placeholder="Mô tả chất giọng bạn muốn (vd: ấm hơn, bớt chói S)..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            autoFocus
          />
          <button
            type="submit"
            className="hw-btn primary"
            disabled={!input.trim() || isThinking}
          >
            <Send size={13} />
          </button>
        </form>
      </aside>
    </div>
  );
};
