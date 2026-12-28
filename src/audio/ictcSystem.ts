export const APP_VERSION = '2.0.0';
export const DEFAULT_GITHUB_REPO = 'huyictc-source/ictc-sonicforge-studio';

export interface IctcSettings {
  githubRepo: string; // owner/repo
  autoCheckUpdates: boolean;
  geminiApiKey: string;
  licenseKey: string;
  licensePlan: 'free' | 'pro' | 'trial';
  licenseHolder: string;
  activatedAt?: string;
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
  {
    version: '1.0.0',
    date: '2026-12-28',
    highlights: [
      'Khởi tạo SONICFORGE Pro Audio FX Studio với 7 module FX, Signal Chain đảo thứ tự, FFT Spectrum Analyzer, Live Mic & xuất WAV.',
    ],
  },
];

const SETTINGS_STORAGE_KEY = 'ictc_sonicforge_settings_v2';

export const DEFAULT_ICTC_SETTINGS: IctcSettings = {
  githubRepo: DEFAULT_GITHUB_REPO,
  autoCheckUpdates: true,
  geminiApiKey: '',
  licenseKey: '',
  licensePlan: 'free',
  licenseHolder: 'Thành viên ICTC',
};

export function loadIctcSettings(): IctcSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ICTC_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<IctcSettings>;
    return { ...DEFAULT_ICTC_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_ICTC_SETTINGS };
  }
}

export function saveIctcSettings(settings: IctcSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

/**
 * Deterministic ICTC Pro License Key validator.
 * Valid formats:
 * - Official/Demo Trial: ICTC-TRIAL-2026-PRO
 * - Lifetime/Pro Studio: ICTC-PRO-XXXX-YYYY where sum(charCodes of XXXX) % 97 matches checksum in YYYY or known ICTC master keys.
 */
export function validateIctcLicenseKey(rawKey: string): {
  valid: boolean;
  plan: 'free' | 'pro' | 'trial';
  holder: string;
  message: string;
} {
  const key = rawKey.trim().toUpperCase();
  if (!key) {
    return { valid: false, plan: 'free', holder: 'Thành viên ICTC', message: 'Vui lòng nhập mã kích hoạt ICTC.' };
  }

  if (key === 'ICTC-TRIAL-2026-PRO' || key === 'ICTC-DEMO-VOICE-PRO') {
    return {
      valid: true,
      plan: 'trial',
      holder: 'ICTC Pro Trial (30 ngày)',
      message: 'Kích hoạt thành công gói dùng thử ICTC Pro Studio!',
    };
  }

  if (key === 'ICTC-PRO-2026-STUDIO' || key === 'ICTC-PRO-VTV-MASTER') {
    return {
      valid: true,
      plan: 'pro',
      holder: 'ICTC Pro Studio License',
      message: 'Kích hoạt thành công bản quyền ICTC Pro Studio vĩnh viễn!',
    };
  }

  // Pattern: ICTC-PRO-XXXX-CCXX (deterministic checksum)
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
        message: `Đang dùng bản mới nhất v${APP_VERSION} (chưa có bản phát hành mới hơn trên GitHub).`,
      };
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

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
