import React from 'react';

interface IctcLogoProps {
  size?: number;
}

export const IctcLogo: React.FC<IctcLogoProps> = ({ size = 34 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    style={{ flexShrink: 0, display: 'block' }}
  >
    <defs>
      <linearGradient id="ictc-hex-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#172438" />
        <stop offset="100%" stopColor="#0b1019" />
      </linearGradient>
      <linearGradient id="ictc-hex-ring" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#38bdf8" />
        <stop offset="55%" stopColor="#0ea5e9" />
        <stop offset="100%" stopColor="#f2a93b" />
      </linearGradient>
      <linearGradient id="ictc-hex-wave" x1="16" y1="32" x2="48" y2="32" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#38bdf8" />
        <stop offset="50%" stopColor="#f8fafc" />
        <stop offset="100%" stopColor="#f2a93b" />
      </linearGradient>
    </defs>
    <polygon
      points="32,3 57,17.5 57,46.5 32,61 7,46.5 7,17.5"
      fill="url(#ictc-hex-bg)"
      stroke="url(#ictc-hex-ring)"
      strokeWidth="3"
    />
    <polygon
      points="32,10 51,21 51,43 32,54 13,43 13,21"
      fill="none"
      stroke="rgba(56,189,248,0.22)"
      strokeWidth="1"
    />
    <rect x="18" y="27" width="3.5" height="10" rx="1.75" fill="#38bdf8" />
    <rect x="24" y="21" width="3.5" height="22" rx="1.75" fill="#7dd3fc" />
    <rect x="30.25" y="15" width="3.5" height="34" rx="1.75" fill="url(#ictc-hex-wave)" />
    <rect x="36.5" y="21" width="3.5" height="22" rx="1.75" fill="#fbbf24" />
    <rect x="42.5" y="27" width="3.5" height="10" rx="1.75" fill="#f2a93b" />
  </svg>
);
