import React, { useState } from 'react';
import {
  CheckCircle2,
  CloudUpload,
  Crown,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  GitBranch,
  KeyRound,
  RefreshCw,
  Server,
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
  verifyLicenseOnline,
  type IctcSettings,
  type ReleaseUpdateInfo,
} from '../audio/ictcSystem';
import type { DesktopUpdaterStatus } from '../audio/types';
import { IctcLogo } from './IctcLogo';

interface SettingsModalProps {
  open: boolean;
  initialTab?: 'ecosystem' | 'license' | 'updates';
  settings: IctcSettings;
  updateInfo: ReleaseUpdateInfo | null;
  desktopUpdater: DesktopUpdaterStatus;
  onClose: () => void;
  onUpdateSettings: (next: IctcSettings) => void;
  onUpdateInfoChange: (info: ReleaseUpdateInfo) => void;
  onSyncPresetsCloud: () => Promise<void>;
  onShowToast: (msg: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'ecosystem',
  settings,
  updateInfo,
  desktopUpdater,
  onClose,
  onUpdateSettings,
  onUpdateInfoChange,
  onSyncPresetsCloud,
  onShowToast,
}) => {
  const [tab, setTab] = useState<'ecosystem' | 'license' | 'updates'>(initialTab);
  const [keyInput, setKeyInput] = useState(settings.licenseKey);
  const [geminiInput, setGeminiInput] = useState(settings.geminiApiKey);
  const [repoInput, setRepoInput] = useState(settings.githubRepo);
  const [serverInput, setServerInput] = useState(settings.licenseServerUrl);
  const [showGemini, setShowGemini] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [verifyingKey, setVerifyingKey] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [keyMsg, setKeyMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!open) return null;

  const isPro = settings.licensePlan === 'pro' || settings.licensePlan === 'trial';
  const isDesktop = Boolean(window.ictcDesktop?.isDesktop);

  const handleActivateKey = async (keyToTest: string) => {
    setVerifyingKey(true);
    const res = await verifyLicenseOnline(keyToTest, settings.deviceId, serverInput);
    setVerifyingKey(false);
    setKeyMsg({ ok: res.valid, text: `${res.message} (${res.mode === 'online' ? 'Online' : 'Offline'})` });
    if (res.valid) {
      const next: IctcSettings = {
        ...settings,
        licenseKey: keyToTest.trim().toUpperCase(),
        licensePlan: res.plan,
        licenseHolder: res.holder,
        licenseExpiresAt: res.expiresAt,
        licenseServerUrl: serverInput.trim(),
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
      licenseExpiresAt: undefined,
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

  const handleSaveServer = () => {
    onUpdateSettings({ ...settings, licenseServerUrl: serverInput.trim() });
    onShowToast('Đã lưu URL Máy chủ ICTC License & Cloud Sync.');
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    if (isDesktop && window.ictcDesktop) {
      await window.ictcDesktop.checkForUpdates();
    }
    const info = await checkGithubUpdates(repoInput.trim() || settings.githubRepo);
    onUpdateInfoChange(info);
    setCheckingUpdate(false);
    onShowToast(info.message);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <IctcLogo size={32} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                Cài đặt — ICTC SonicForge Studio
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                Hệ sinh thái ICTC • Phiên bản v{APP_VERSION} {isDesktop ? '(Windows Desktop)' : '(Web App)'}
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
            <Crown size={13} color={isPro ? '#f2a93b' : undefined} /> Bản quyền & Cloud Key
          </button>
          <button
            type="button"
            className={`settings-tab ${tab === 'updates' ? 'active' : ''}`}
            onClick={() => setTab('updates')}
          >
            <RefreshCw size={13} /> Cập nhật {isDesktop ? '1 chạm' : 'GitHub'}
          </button>
        </div>

        <div className="settings-body">
          {tab === 'ecosystem' && (
            <div className="settings-section">
              <div className="ictc-banner-card">
                <IctcLogo size={46} />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14, color: '#e8ecf2' }}>
                    ICTC SonicForge Pro Audio Studio v{APP_VERSION}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                    Phần mềm xử lý giọng nói MC, Phát thanh viên & Sản xuất âm thanh thuộc <b>Hệ sinh thái công nghệ ICTC</b>. Vận hành Web Audio 48 kHz + RNNoise AI WASM + Micro ảo OBS/Zoom.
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
                  <div className="info-box-v">Web Audio 48 kHz • 11 Module</div>
                </div>
                <div className="info-box">
                  <div className="info-box-k">AI Engine</div>
                  <div className="info-box-v">RNNoise WASM + De-Reverb + YIN</div>
                </div>
                <div className="info-box">
                  <div className="info-box-k">Mã thiết bị (Device ID)</div>
                  <div className="info-box-v">{settings.deviceId}</div>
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
                      ? `Key: ${settings.licenseKey} • Hạn: ${settings.licenseExpiresAt || 'Vĩnh viễn'} • Thiết bị: ${settings.deviceId}`
                      : `Mã thiết bị: ${settings.deviceId} — Nhập mã ICTC Pro hoặc dùng thử 30 ngày.`}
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
                    disabled={verifyingKey}
                    onClick={() => void handleActivateKey(keyInput)}
                  >
                    {verifyingKey ? 'Đang kiểm...' : 'Kích hoạt'}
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
                        void handleActivateKey(demoKey);
                      }}
                    >
                      <Sparkles size={11} /> Dùng thử ICTC Pro
                    </button>
                  </div>
                )}
                {keyMsg && (
                  <div style={{ marginTop: 6, fontSize: 11.5, color: keyMsg.ok ? '#34d399' : '#f87171' }}>
                    {keyMsg.text}
                  </div>
                )}
              </div>

              {/* Online License Server & Cloud Preset Sync */}
              <div className="settings-field" style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 12 }}>
                <label className="settings-label">
                  <Server size={12} color="#10b981" /> Máy chủ Bản quyền Online & Đồng bộ Preset ICTC (Tùy chọn)
                </label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    type="text"
                    className="studio-input"
                    placeholder="https://license.ictc.io.vn (để trống để chạy chế độ cục bộ)"
                    value={serverInput}
                    onChange={(e) => setServerInput(e.target.value)}
                  />
                  <button type="button" className="hw-btn" onClick={handleSaveServer}>
                    Lưu URL
                  </button>
                  <button
                    type="button"
                    className="hw-btn active-emerald"
                    disabled={syncingCloud}
                    onClick={async () => {
                      setSyncingCloud(true);
                      await onSyncPresetsCloud();
                      setSyncingCloud(false);
                    }}
                  >
                    <CloudUpload size={13} /> {syncingCloud ? 'Đang đồng bộ...' : 'Đồng bộ Preset'}
                  </button>
                </div>
                {settings.lastCloudSyncAt && (
                  <span style={{ fontSize: 11, color: '#34d399' }}>
                    <CheckCircle2 size={11} style={{ verticalAlign: 'middle' }} /> Đồng bộ gần nhất: {settings.lastCloudSyncAt}
                  </span>
                )}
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
                    {isDesktop && desktopUpdater.message
                      ? desktopUpdater.message
                      : updateInfo
                        ? updateInfo.message
                        : 'Nhấn Kiểm tra để đối chiếu bản phát hành mới nhất trên GitHub Releases.'}
                  </div>
                </div>
                <button
                  type="button"
                  className="hw-btn primary"
                  disabled={checkingUpdate || desktopUpdater.state === 'downloading'}
                  onClick={handleCheckUpdate}
                >
                  <RefreshCw size={13} className={checkingUpdate ? 'spin' : ''} />
                  {checkingUpdate ? 'Đang kiểm tra...' : 'Kiểm tra ngay'}
                </button>
              </div>

              {/* Desktop 1-Click Auto-Updater Controls */}
              {isDesktop && desktopUpdater.state === 'available' && (
                <div className="pro-benefits-box" style={{ borderColor: 'rgba(16,185,129,0.5)' }}>
                  <div style={{ fontWeight: 700, color: '#34d399', fontSize: 12.5 }}>
                    Đã sẵn sàng tải bản cập nhật v{desktopUpdater.version}
                  </div>
                  <button
                    type="button"
                    className="hw-btn primary"
                    style={{ alignSelf: 'flex-start', marginTop: 4 }}
                    onClick={() => void window.ictcDesktop?.downloadUpdate()}
                  >
                    <Download size={13} /> Tải về ngay (1 chạm)
                  </button>
                </div>
              )}

              {isDesktop && desktopUpdater.state === 'downloading' && (
                <div className="pro-benefits-box">
                  <div style={{ fontSize: 12, color: '#38bdf8' }}>
                    Đang tải bản cập nhật... {desktopUpdater.percent ?? 0}%
                  </div>
                  <div style={{ height: 6, background: '#0b0e13', borderRadius: 4, overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${desktopUpdater.percent ?? 0}%`,
                        height: '100%',
                        background: '#38bdf8',
                        transition: 'width 150ms linear',
                      }}
                    />
                  </div>
                </div>
              )}

              {isDesktop && desktopUpdater.state === 'downloaded' && (
                <div className="pro-benefits-box" style={{ borderColor: '#10b981' }}>
                  <div style={{ fontWeight: 700, color: '#34d399', fontSize: 12.5 }}>
                    Đã tải xong bản v{desktopUpdater.version}!
                  </div>
                  <button
                    type="button"
                    className="hw-btn primary"
                    style={{ alignSelf: 'flex-start', marginTop: 4 }}
                    onClick={() => void window.ictcDesktop?.installUpdate()}
                  >
                    Khởi động lại & Cài đặt ngay
                  </button>
                </div>
              )}

              {/* Web fallback release banner */}
              {!isDesktop && updateInfo?.status === 'update-available' && (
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
                  onChange={(e) => onUpdateSettings({ ...settings, autoCheckUpdates: e.target.checked })}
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
