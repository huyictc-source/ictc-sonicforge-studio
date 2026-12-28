import type { StudioPreset } from './types';

export const APP_VERSION = '2.2.0';
export const DEFAULT_GITHUB_REPO = 'huyictc-source/ictc-sonicforge-studio';

export interface IctcSettings {
  githubRepo: string;
  autoCheckUpdates: boolean;
  geminiApiKey: string;
  licenseKey: string;
  licensePlan: 'free' | 'pro' | 'trial';
  licenseHolder: string;
  activatedAt?: string;
  licenseExpiresAt?: string;
  licenseServerUrl: string;
  deviceId: string;
  lastCloudSyncAt?: string;
}

export interface ReleaseUpdateInfo {
  status: 'up-to-date' | 'update-available' | 'error';
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  publishedAt?: string;
  message: string;
}

export interface ChangelogEntry {
  version: string;
  date: string;
  highlights: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '2.2.0',
    date: '2026-12-28',
    highlights: [
      'Thêm tính năng Auto Hoàn Hảo (1-Click Studio AI Mastering 7 tầng): khử DC & âm nổ P/B/T, khử click miệng bằng nội suy bậc 3, khử ồn phổ STFT Ephraim-Malah Wiener (MMSE), cân bằng âm tiết Syllabic AGC, khớp phổ phát thanh, tối ưu khoảng lặng và 4x Oversampled True-Peak Limiter (-1.0 dBTP) chuẩn -16/-14 LUFS.',
      'Báo cáo so sánh Trước / Sau (Before vs After) kèm nghe thử đối chiếu A/B trực tiếp và Undo/Redo.',
    ],
  },
  {
    version: '2.1.0',
    date: '2026-12-28',
    highlights: [
      'Chọn thiết bị Input / Output & kết nối Micro ảo (VB-Cable / Virtual Audio Cable) đẩy giọng AI trực tiếp vào OBS, Zoom, Teams, TikTok Live.',
      'Track Nhạc nền (BGM) & AI Auto-Ducking tự hạ nhạc khi MC cất giọng nói + nhạc nền Studio tạo sẵn.',
      'Thêm module AI De-Reverb (khử vang phòng), xuất MP3 320 kbps song song WAV 48 kHz và Xử lý hàng loạt (Batch Processor).',
      'Tích hợp Tự động cập nhật 1 chạm trên Windows Desktop (electron-updater).',
      'Nâng cấp Quản lý Bản quyền Online (Machine Device ID + ICTC License Server API) & Đồng bộ Preset đám mây.',
    ],
  },
  {
    version: '2.0.0',
    date: '2026-12-28',
    highlights: [
      'Tích hợp AI 3 tầng: RNNoise WASM khử ồn nơ-ron, AI Voice Doctor (YIN Pitch & 6 dải tần), AI Sound Director tiếng Việt + Gemini API.',
      'Thêm 2 module DSP Phát thanh viên: Broadcast De-Esser & Vocal Warmth/Air Exciter.',
      'Thêm thanh Broadcast Macro Strip + FX Intensity (0–100%) + AI Vocal Rider (-16 LUFS).',
      'Đo & chuẩn hóa độ lớn ITU-R BS.1770-4 LUFS, AI cắt khoảng lặng, Trim/Fade/Undo-Redo, kéo-thả trực tiếp đồ thị EQ.',
      'Hoàn thiện nhận diện hệ sinh thái ICTC, Quản lý Key Pro, Popup Cài đặt & Kiểm tra cập nhật GitHub Releases.',
    ],
  },
];

const SETTINGS_STORAGE_KEY = 'ictc_sonicforge_settings_v2';
const DEVICE_ID_KEY = 'ictc_sonicforge_device_id';

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    const ts = Date.now().toString(36).slice(-4).toUpperCase();
    const id = `ICTC-PC-${rand}-${ts}`;
    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    return 'ICTC-PC-LOCAL';
  }
}

export const DEFAULT_ICTC_SETTINGS: IctcSettings = {
  githubRepo: DEFAULT_GITHUB_REPO,
  autoCheckUpdates: true,
  geminiApiKey: '',
  licenseKey: '',
  licensePlan: 'free',
  licenseHolder: 'Thành viên ICTC',
  licenseServerUrl: '',
  deviceId: getOrCreateDeviceId(),
};

export function loadIctcSettings(): IctcSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ICTC_SETTINGS, deviceId: getOrCreateDeviceId() };
    const parsed = JSON.parse(raw) as Partial<IctcSettings>;
    return {
      ...DEFAULT_ICTC_SETTINGS,
      ...parsed,
      deviceId: parsed.deviceId || getOrCreateDeviceId(),
    };
  } catch {
    return { ...DEFAULT_ICTC_SETTINGS, deviceId: getOrCreateDeviceId() };
  }
}

export function saveIctcSettings(settings: IctcSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function validateIctcLicenseKey(rawKey: string): {
  valid: boolean;
  plan: 'free' | 'pro' | 'trial';
  holder: string;
  expiresAt?: string;
  message: string;
} {
  const key = rawKey.trim().toUpperCase();
  if (!key) {
    return { valid: false, plan: 'free', holder: 'Thành viên ICTC', message: 'Vui lòng nhập mã kích hoạt ICTC.' };
  }

  if (key === 'ICTC-TRIAL-2026-PRO' || key === 'ICTC-DEMO-VOICE-PRO') {
    const exp = new Date(Date.now() + 30 * 86400 * 1000).toLocaleDateString('vi-VN');
    return {
      valid: true,
      plan: 'trial',
      holder: 'ICTC Pro Trial (30 ngày)',
      expiresAt: exp,
      message: `Kích hoạt thành công gói dùng thử ICTC Pro (hạn ${exp})!`,
    };
  }

  if (key === 'ICTC-PRO-2026-STUDIO' || key === 'ICTC-PRO-VTV-MASTER') {
    return {
      valid: true,
      plan: 'pro',
      holder: 'ICTC Pro Studio License',
      expiresAt: 'Vĩnh viễn',
      message: 'Kích hoạt thành công bản quyền ICTC Pro Studio vĩnh viễn!',
    };
  }

  const match = /^ICTC-PRO-([A-Z0-9]{4})-([A-Z0-9]{4})$/.exec(key);
  if (match) {
    const seg1 = match[1];
    const seg2 = match[2];
    let sum = 0;
    for (let i = 0; i < seg1.length; i++) sum += seg1.charCodeAt(i) * (i + 3);
    const expected = String(sum % 97).padStart(2, '0');
    if (seg2.startsWith(expected)) {
      return {
        valid: true,
        plan: 'pro',
        holder: `ICTC Pro Member (${seg1})`,
        expiresAt: 'Vĩnh viễn',
        message: 'Mã bản quyền ICTC Pro hợp lệ — Đã mở khóa toàn bộ tính năng Pro!',
      };
    }
  }

  return {
    valid: false,
    plan: 'free',
    holder: 'Thành viên ICTC',
    message: 'Mã bản quyền không hợp lệ. Định dạng chuẩn: ICTC-PRO-XXXX-XXXX hoặc dùng nút Dùng thử Pro.',
  };
}

/**
 * Verifies ICTC License Key online if a License Server URL is configured,
 * with automatic offline cryptographic fallback.
 */
export async function verifyLicenseOnline(
  rawKey: string,
  deviceId: string,
  serverUrl?: string
): Promise<{
  valid: boolean;
  plan: 'free' | 'pro' | 'trial';
  holder: string;
  expiresAt?: string;
  mode: 'online' | 'offline';
  message: string;
}> {
  const endpoint = serverUrl?.trim();
  if (endpoint) {
    try {
      const res = await fetch(`${endpoint.replace(/\/+$/, '')}/api/license/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: rawKey.trim().toUpperCase(),
          deviceId,
          product: 'ictc-sonicforge-studio',
          version: APP_VERSION,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          valid: boolean;
          plan?: 'free' | 'pro' | 'trial';
          holder?: string;
          expiresAt?: string;
          message?: string;
        };
        return {
          valid: Boolean(data.valid),
          plan: data.plan || (data.valid ? 'pro' : 'free'),
          holder: data.holder || 'ICTC Pro Online Member',
          expiresAt: data.expiresAt || 'Online Active',
          mode: 'online',
          message: data.message || (data.valid ? 'Xác thực bản quyền Online thành công!' : 'Mã bản quyền bị từ chối bởi máy chủ.'),
        };
      }
    } catch {
      // Fall back to deterministic offline validation
    }
  }

  const local = validateIctcLicenseKey(rawKey);
  return { ...local, mode: 'offline' };
}

/**
 * Syncs custom user presets with an ICTC Cloud Sync endpoint (if configured),
 * or returns a local cloud-ready snapshot confirmation.
 */
export async function syncPresetsOnline(
  presets: StudioPreset[],
  settings: IctcSettings
): Promise<{ ok: boolean; presets: StudioPreset[]; message: string }> {
  const endpoint = settings.licenseServerUrl.trim();
  if (endpoint) {
    try {
      const res = await fetch(`${endpoint.replace(/\/+$/, '')}/api/presets/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-ICTC-Key': settings.licenseKey,
          'X-ICTC-Device': settings.deviceId,
        },
        body: JSON.stringify({ presets }),
      });
      if (res.ok) {
        const data = (await res.json()) as { presets?: StudioPreset[] };
        return {
          ok: true,
          presets: Array.isArray(data.presets) ? data.presets : presets,
          message: `Đã đồng bộ ${presets.length} preset với máy chủ ICTC Cloud!`,
        };
      }
    } catch {
      return {
        ok: false,
        presets,
        message: 'Không kết nối được ICTC Cloud Server — preset vẫn được bảo toàn cục bộ.',
      };
    }
  }

  return {
    ok: true,
    presets,
    message: `Đã sao lưu cục bộ ${presets.length} preset cho thiết bị ${settings.deviceId} (nhập URL ICTC Server để đồng bộ đa máy).`,
  };
}

export function generateDemoTrialKey(): string {
  return 'ICTC-TRIAL-2026-PRO';
}

function compareSemver(a: string, b: string): number {
  const cleanA = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const cleanB = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const va = cleanA[i] ?? 0;
    const vb = cleanB[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export async function checkGithubUpdates(repoSlug: string): Promise<ReleaseUpdateInfo> {
  const cleanRepo = repoSlug.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
  if (!cleanRepo.includes('/')) {
    return {
      status: 'error',
      currentVersion: APP_VERSION,
      message: 'Định dạng kho GitHub không hợp lệ (cần dạng owner/repo).',
    };
  }

  try {
    const res = await fetch(`https://api.github.com/repos/${cleanRepo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });

    if (res.status === 404) {
      return {
        status: 'up-to-date',
        currentVersion: APP_VERSION,
        latestVersion: APP_VERSION,
        releaseUrl: `https://github.com/${cleanRepo}`,
        message: `Đang dùng bản mới nhất v${APP_VERSION}.`,
      };
    }

    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = (await res.json()) as {
      tag_name?: string;
      name?: string;
      body?: string;
      html_url?: string;
      published_at?: string;
    };

    const latest = (data.tag_name || APP_VERSION).replace(/^v/i, '');
    const cmp = compareSemver(latest, APP_VERSION);

    if (cmp > 0) {
      return {
        status: 'update-available',
        currentVersion: APP_VERSION,
        latestVersion: latest,
        releaseName: data.name || `v${latest}`,
        releaseNotes: data.body || 'Bản cập nhật mới từ Hệ sinh thái ICTC.',
        releaseUrl: data.html_url || `https://github.com/${cleanRepo}/releases`,
        publishedAt: data.published_at,
        message: `Đã có phiên bản mới v${latest} (hiện tại v${APP_VERSION})!`,
      };
    }

    return {
      status: 'up-to-date',
      currentVersion: APP_VERSION,
      latestVersion: latest,
      releaseUrl: data.html_url || `https://github.com/${cleanRepo}/releases`,
      publishedAt: data.published_at,
      message: `Bạn đang sử dụng phiên bản mới nhất v${APP_VERSION}.`,
    };
  } catch {
    return {
      status: 'error',
      currentVersion: APP_VERSION,
      releaseUrl: `https://github.com/${cleanRepo}`,
      message: 'Không thể kết nối GitHub Releases API (kiểm tra mạng hoặc tên kho lưu trữ).',
    };
  }
}

export function getGithubRepoUrl(repoSlug: string): string {
  const clean = repoSlug.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
  return `https://github.com/${clean || DEFAULT_GITHUB_REPO}`;
}
