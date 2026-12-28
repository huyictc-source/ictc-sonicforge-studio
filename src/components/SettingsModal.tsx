import React, { useState } from 'react';
import {
  CheckCircle2,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  GitBranch,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  APP_VERSION,
  CHANGELOG,
  checkGithubUpdates,
  generateDemoTrialKey,
  getGithubRepoUrl,
  validateIctcLicenseKey,
  type IctcSettings,
  type ReleaseUpdateInfo,
} from '../audio/ictcSystem';
import { IctcLogo } from './IctcLogo';

interface SettingsModalProps {
  open: boolean;
  initialTab?: 'ecosystem' | 'license' | 'updates';
  settings: IctcSettings;
  updateInfo: ReleaseUpdateInfo | null;
  onClose: () => void;
  onUpdateSettings: (next: IctcSettings) => void;
  onUpdateInfoChange: (info: ReleaseUpdateInfo) => void;
  onShowToast: (msg: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'ecosystem',
  settings,
  updateInfo,
  onClose,
  onUpdateSettings,
  onUpdateInfoChange,
  onShowToast,
}) => {
  const [tab, setTab] = useState<'ecosystem' | 'license' | 'updates'>(initialTab);
  const [keyInput, setKeyInput] = useState(settings.licenseKey);
  const [geminiInput, setGeminiInput] = useState(settings.geminiApiKey);
  const [repoInput, setRepoInput] = useState(settings.githubRepo);
  const [showGemini, setShowGemini] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [keyMsg, setKeyMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!open) return null;

  const isPro = settings.licensePlan === 'pro' || settings.licensePlan === 'trial';

  const handleActivateKey = (keyToTest: string) => {
    const res = validateIctcLicenseKey(keyToTest);
    setKeyMsg({ ok: res.valid, text: res.message });
    if (res.valid) {
      const next: IctcSettings = {
        ...settings,
        licenseKey: keyToTest.trim().toUpperCase(),
        licensePlan: res.plan,
        licenseHolder: res.holder,
        activatedAt: new Date().toLocaleDateString('vi-VN'),
      };
      onUpdateSettings(next);
      onShowToast(res.message);
    }
  };

  const handleDeactivateKey = () => {
    setKeyInput('');
    setKeyMsg(null);
    onUpdateSettings({
      ...settings,
      licenseKey: '',
      licensePlan: 'free',
      licenseHolder: 'Thành viên ICTC',
      activatedAt: undefined,
    });
    onShowToast('Đã hủy kích hoạt mã bản quyền trên thiết bị này.');
  };

  const handleSaveGeminiKey = () => {
    onUpdateSettings({ ...settings, geminiApiKey: geminiInput.trim() });
    onShowToast(geminiInput.trim() ? 'Đã lưu Gemini API Key cục bộ trên trình duyệt.' : 'Đã xóa Gemini API Key.');
  };

  const handleSaveRepo = () => {
    const clean = repoInput.trim() || settings.githubRepo;
    onUpdateSettings({ ...settings, githubRepo: clean });
    onShowToast('Đã lưu địa chỉ kho GitHub.');
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    const info = await checkGithubUpdates(repoInput.trim() || settings.githubRepo);
    onUpdateInfoChange(info);
    setCheckingUpdate(false);
    onShowToast(info.message);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="settings-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="settings-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <IctcLogo size={32} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                Cài đặt — ICTC SonicForge Studio
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                Hệ sinh thái ICTC • Phiên bản v{APP_VERSION}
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

        {/* Tabs */}
        <div className="settings-tabs">
          <button
            type="button"
            className={`settings-tab ${tab === 'ecosystem' ? 'active' : ''}`}
            onClick={() => setTab('ecosystem')}
          >
            <Sparkles size={13} /> Hệ sinh thái ICTC
          </button>
          <button
            type="button"
            className={`settings-tab ${tab === 'license' ? 'active' : ''}`}
            onClick={() => setTab('license')}
          >
            <Crown size={13} color={isPro ? '#f2a93b' : undefined} /> Bản quyền & Key Pro
          </button>
          <button
            type="button"
            className={`settings-tab ${tab === 'updates' ? 'active' : ''}`}
            onClick={() => setTab('updates')}
          >
            <RefreshCw size={13} /> Cập nhật GitHub
          </button>
        </div>

        {/* Body */}
        <div className="settings-body">
          {tab === 'ecosystem' && (
            <div className="settings-section">
              <div className="ictc-banner-card">
                <IctcLogo size={46} />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14, color: '#e8ecf2' }}>
                    ICTC SonicForge Pro Audio Studio
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                    Phần mềm xử lý giọng nói MC, Phát thanh viên & Sản xuất âm thanh thuộc <b>Hệ sinh thái công nghệ ICTC</b>. Vận hành 100% Web Audio 48 kHz + RNNoise AI WASM bảo mật cục bộ.
                  </div>
                </div>
              </div>

              <div className="settings-field">
                <label className="settings-label">Kho mã nguồn & Phát hành GitHub (owner/repo)</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    type="text"
                    className="studio-input"
                    value={repoInput}
                    onChange={(e) => setRepoInput(e.target.value)}
                    placeholder="huyictc-source/ictc-sonicforge-studio"
                  />
                  <button type="button" className="hw-btn" onClick={handleSaveRepo}>
                    Lưu
                  </button>
                  <a
                    href={getGithubRepoUrl(repoInput)}
                    target="_blank"
                    rel="noreferrer"
                    className="hw-btn active-cyan"
                    style={{ textDecoration: 'none' }}
                  >
                    <GitBranch size={13} /> Mở GitHub <ExternalLink size={11} />
                  </a>
                </div>
              </div>

              <div className="settings-info-grid">
                <div className="info-box">
                  <div className="info-box-k">DSP Engine</div>
                  <div className="info-box-v">Web Audio 48 kHz • 32-bit Float</div>
                </div>
                <div className="info-box">
                  <div className="info-box-k">AI Noise Model</div>
                  <div className="info-box-v">RNNoise GRU WASM (AudioWorklet)</div>
                </div>
                <div className="info-box">
                  <div className="info-box-k">Chuẩn độ lớn</div>
                  <div className="info-box-v">ITU-R BS.1770-4 (-16 LUFS)</div>
                </div>
                <div className="info-box">
                  <div className="info-box-k">Gói hiện tại</div>
                  <div className="info-box-v" style={{ color: isPro ? '#f2a93b' : '#38bdf8' }}>
                    {isPro ? settings.licenseHolder : 'ICTC Free Studio'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'license' && (
            <div className="settings-section">
              <div
                className="ictc-banner-card"
                style={{
                  borderColor: isPro ? 'rgba(242,169,59,0.55)' : undefined,
                  background: isPro
                    ? 'linear-gradient(135deg, rgba(242,169,59,0.12), rgba(14,16,22,0.8))'
                    : undefined,
                }}
              >
                <Crown size={30} color={isPro ? '#f2a93b' : '#64748b'} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                    {isPro ? `${settings.licenseHolder} — Đã kích hoạt` : 'Đang dùng bản ICTC Free'}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                    {isPro
                      ? `Mã bản quyền: ${settings.licenseKey} ${settings.activatedAt ? `• Kích hoạt: ${settings.activatedAt}` : ''}`
                      : 'Nhập mã bản quyền ICTC Pro hoặc bấm Dùng thử Pro để mở khóa đầy đủ đặc quyền Studio.'}
                  </div>
                </div>
                {isPro && (
                  <button type="button" className="hw-btn" onClick={handleDeactivateKey}>
                    Hủy Key
                  </button>
                )}
              </div>

              <div className="settings-field">
                <label className="settings-label">
                  <KeyRound size={12} /> Mã kích hoạt bản quyền ICTC Pro
                </label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    type="text"
                    className="studio-input"
                    style={{ fontFamily: 'var(--font-mono)', textTransform: 'uppercase' }}
                    placeholder="ICTC-PRO-XXXX-XXXX"
                    value={keyInput}
                    onChange={(e) => setKeyInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="hw-btn primary"
                    onClick={() => handleActivateKey(keyInput)}
                  >
                    Kích hoạt
                  </button>
                </div>
                {!isPro && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
                    <span style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                      Chưa có key? Trải nghiệm ngay bản Pro 30 ngày miễn phí:
                    </span>
                    <button
                      type="button"
                      className="hw-btn active-amber"
                      style={{ height: 26, fontSize: 11 }}
                      onClick={() => {
                        const demoKey = generateDemoTrialKey();
                        setKeyInput(demoKey);
                        handleActivateKey(demoKey);
                      }}
                    >
                      <Sparkles size={11} /> Dùng thử ICTC Pro
                    </button>
                  </div>
                )}
                {keyMsg && (
                  <div
                    style={{
                      marginTop: 6,
                      fontSize: 11.5,
                      color: keyMsg.ok ? '#34d399' : '#f87171',
                    }}
                  >
                    {keyMsg.text}
                  </div>
                )}
              </div>

              <div className="pro-benefits-box">
                <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 6, color: '#f2a93b' }}>
                  Đặc quyền ICTC Pro Studio:
                </div>
                <div className="pro-benefit-item">
                  <CheckCircle2 size={13} color="#10b981" /> AI Neural Denoise (RNNoise WASM) + AI Auto-Level -16 LUFS
                </div>
                <div className="pro-benefit-item">
                  <CheckCircle2 size={13} color="#10b981" /> AI Voice Doctor phân tích 6 dải tần & tự cân chỉnh theo chất giọng
                </div>
                <div className="pro-benefit-item">
                  <CheckCircle2 size={13} color="#10b981" /> AI Cắt khoảng lặng thông minh + Xuất WAV Stereo không giới hạn
                </div>
                <div className="pro-benefit-item">
                  <CheckCircle2 size={13} color="#10b981" /> Kết nối Gemini 2.5 Flash cho Trợ lý AI Đạo diễn Âm thanh
                </div>
              </div>

              <div className="settings-field" style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 12 }}>
                <label className="settings-label">
                  <ShieldCheck size={12} color="#38bdf8" /> Gemini API Key (Tùy chọn nâng cấp AI Đạo diễn)
                </label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    type={showGemini ? 'text' : 'password'}
                    className="studio-input"
                    placeholder="AIza... (để trống để dùng AI cục bộ miễn phí)"
                    value={geminiInput}
                    onChange={(e) => setGeminiInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="hw-btn icon-only"
                    onClick={() => setShowGemini((s) => !s)}
                    title="Hiện/ẩn key"
                  >
                    {showGemini ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                  <button type="button" className="hw-btn active-cyan" onClick={handleSaveGeminiKey}>
                    Lưu Key
                  </button>
                </div>
                <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                  Key chỉ lưu cục bộ trong trình duyệt (localStorage), không gửi đi bất kỳ máy chủ trung gian nào.
                </span>
              </div>
            </div>
          )}

          {tab === 'updates' && (
            <div className="settings-section">
              <div className="ictc-banner-card" style={{ justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    Phiên bản hiện tại: <span style={{ color: '#38bdf8' }}>v{APP_VERSION}</span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                    {updateInfo
                      ? updateInfo.message
                      : 'Nhấn Kiểm tra để đối chiếu bản phát hành mới nhất trên GitHub Releases.'}
                  </div>
                </div>
                <button
                  type="button"
                  className="hw-btn primary"
                  disabled={checkingUpdate}
                  onClick={handleCheckUpdate}
                >
                  <RefreshCw size={13} className={checkingUpdate ? 'spin' : ''} />
                  {checkingUpdate ? 'Đang kiểm tra...' : 'Kiểm tra ngay'}
                </button>
              </div>

              {updateInfo?.status === 'update-available' && (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 7,
                    background: 'rgba(16,185,129,0.1)',
                    border: '1px solid rgba(16,185,129,0.4)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ fontWeight: 700, color: '#34d399' }}>
                    Đã có bản cập nhật mới: v{updateInfo.latestVersion} ({updateInfo.releaseName})
                  </div>
                  <div style={{ fontSize: 12, whiteSpace: 'pre-line', color: 'var(--ink-primary)' }}>
                    {updateInfo.releaseNotes}
                  </div>
                  {updateInfo.releaseUrl && (
                    <a
                      href={updateInfo.releaseUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="hw-btn primary"
                      style={{ alignSelf: 'flex-start', textDecoration: 'none' }}
                    >
                      Tải bản cập nhật trên GitHub <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              )}

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={settings.autoCheckUpdates}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, autoCheckUpdates: e.target.checked })
                  }
                  style={{ accentColor: '#38bdf8' }}
                />
                <span>Tự động kiểm tra bản cập nhật mới từ GitHub khi khởi động ứng dụng</span>
              </label>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--ink-secondary)' }}>
                  Lịch sử phiên bản (Changelog)
                </div>
                {CHANGELOG.map((item) => (
                  <div key={item.version} className="changelog-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <span style={{ fontWeight: 700, color: '#f2a93b', fontFamily: 'var(--font-mono)' }}>
                        v{item.version}
                      </span>
                      <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{item.date}</span>
                    </div>
                    {item.highlights.map((h, i) => (
                      <div key={i} style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                        • {h}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
