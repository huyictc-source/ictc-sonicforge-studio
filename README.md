# 🎙️ ICTC SonicForge — AI Broadcast & Pro Audio FX Studio

[![Version](https://img.shields.io/badge/version-2.1.0-38bdf8.svg)](https://github.com/huyictc-source/ictc-sonicforge-studio/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%20PC%20%7C%20Web-f2a93b.svg)](#)
[![Engine](https://img.shields.io/badge/DSP-Web%20Audio%2048kHz%20%2B%20RNNoise%20WASM-10b981.svg)](#)
[![Ecosystem](https://img.shields.io/badge/Ecosystem-ICTC-0ea5e9.svg)](#)

> **ICTC SonicForge Studio** là phần mềm xử lý giọng nói và hiệu ứng âm thanh chuyên nghiệp thuộc **Hệ sinh thái ICTC**, được thiết kế chuyên biệt giúp giọng nói trở nên **ấm, dày, to rõ, sạch tạp âm chuẩn MC chuyên nghiệp & Phát thanh viên (Broadcast)** — kết hợp **AI 3 tầng** chạy cục bộ siêu mượt trên cả trình duyệt lẫn phần mềm cài đặt Windows PC.

---

## ✨ Tính năng nổi bật

### 🧠 Kiến trúc AI 3 tầng chuyên sâu
- **AI Neural Denoise (RNNoise WASM / AudioWorklet)**: Lọc tiếng quạt, máy lạnh, gõ phím, nhiễu phòng bằng mạng nơ-ron hồi quy GRU ở 48 kHz (khung 10 ms) theo thời gian thực và khi xuất WAV.
- **AI Voice Doctor (Đo & Tự cân chỉnh 1 chạm)**: Phân tích file thu hoặc đo nhanh **4 giây giọng nói từ Microphone** bằng thuật toán dò cao độ YIN & 6 dải tần → nhận diện chất giọng (*Nam Trầm / Nam Trung / Nữ Trầm / Nữ Sáng*), đo LUFS, ồn nền, đỉnh chói âm S/X, chấm **Điểm Phát sóng (0–100)** và tự động kê đơn toàn bộ dàn FX.
- **AI Auto-Level (Vocal Rider)** & **AI Cắt khoảng lặng thông minh**: Tự giữ độ lớn giọng đều quanh chuẩn **-16 LUFS** và tự cắt các khoảng im lặng dài (>0.45s) với crossfade 15 ms + Undo/Redo.
- **AI Đạo diễn Âm thanh**: Điều khiển dàn hiệu ứng bằng tiếng Việt tự nhiên (chạy cục bộ 0 ms không cần key, hoặc tùy chọn nâng cấp kết nối **Gemini 2.5 Flash** bằng API Key cá nhân).

### 🎛️ Dàn DSP Phát thanh viên & Phòng thu (10 Module)
1. **AI Neural Denoise** • 2. **Noise Gate & Filter** • 3. **Parametric 4-Band EQ** (kéo-thả trực tiếp 4 nút trên đồ thị kiểu FabFilter) • 4. **Broadcast De-Esser** (cắt rít âm S/X có đồng hồ GR) • 5. **Dynamics Compressor** • 6. **Vocal Warmth & Air Exciter** • 7. **Analog Saturation** (`Tape`, `Tube`, `Fuzz`, `Bitcrush`) • 8. **Stereo Chorus** • 9. **Ping-Pong Delay** • 10. **Convolution Reverb** (`Studio`, `Hall`, `Plate`, `Cave`).
- Thanh **Broadcast Macro Strip** (4 phong cách *Phát thanh viên VTV / MC Sự kiện / Podcast Ấm / Thuyết minh*, 4 thanh kéo *Độ sạch AI / Độ ấm / Độ rõ / Độ uy lực* và **Cường độ FX 0–100%**).
- **Signal Chain** cho phép đảo thứ tự bất kỳ module nào theo thời gian thực + nút so sánh **A/B Bypass**.
- **FFT Spectrum Analyzer 60fps**, **Real-Time Oscilloscope**, **Stereo LED Meter** & đồng hồ **LUFS chuẩn ITU-R BS.1770-4**.
- **Waveform Quick Editor**: Kéo thả MP3/WAV/FLAC, `Trim`, `Fade In/Out`, `Normalize -16 LUFS`, `Undo/Redo`, và xuất **WAV 16-bit Stereo 48 kHz**.

### 🏛️ Hệ sinh thái ICTC
- **Popup Cài đặt ICTC**: Quản lý bản quyền & mã kích hoạt **ICTC Pro**, quản lý **Gemini API Key** lưu cục bộ, cấu hình & kiểm tra cập nhật phiên bản trực tiếp qua **GitHub Releases API**.
- **Đóng gói phần mềm Windows PC (`.exe`)**: Trình cài đặt NSIS chuyên nghiệp (có shortcut Desktop & Start Menu) và bản Portable chạy ngay.

---

## 💻 Tải bản cài đặt Windows PC

Tải trực tiếp bộ cài đặt `.exe` mới nhất tại trang **[GitHub Releases](https://github.com/huyictc-source/ictc-sonicforge-studio/releases)**:
- `ICTC-SonicForge-Setup-2.1.0.exe` — Bộ cài đặt chuẩn Windows (khuyên dùng, hỗ trợ tự động cập nhật 1 chạm)
- `ICTC-SonicForge-Portable-2.1.0.exe` — Bản chạy ngay không cần cài đặt

---

## 🚀 Hướng dẫn phát triển & Đóng gói từ mã nguồn

### Yêu cầu hệ thống
- [Node.js](https://nodejs.org/) v20+

### Cài đặt & chạy bản Web (Dev)
```bash
git clone https://github.com/huyictc-source/ictc-sonicforge-studio.git
cd ictc-sonicforge-studio
npm install
npm run dev
```

### Đóng gói phần mềm Windows PC (`.exe`)
```bash
npm run dist:win
```
File cài đặt sẽ được xuất ra thư mục `release/`.

---

## 🛠 Công nghệ sử dụng
- **Frontend**: React 19, TypeScript, Vite 8, Lucide Icons
- **Audio DSP & AI**: Web Audio API (48 kHz), `OfflineAudioContext`, `@sapphi-red/web-noise-suppressor` (RNNoise WASM AudioWorklet), YIN Pitch Detection, ITU-R BS.1770-4 LUFS
- **Desktop Packaging**: Electron + `electron-builder` (NSIS & Portable)

---

© 2026 **ICTC Ecosystem** — Developed by `huyictc-source`.
