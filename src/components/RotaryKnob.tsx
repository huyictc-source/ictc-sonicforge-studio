import React, { useCallback, useRef } from 'react';

interface RotaryKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  step?: number;
  log?: boolean;
  bipolar?: boolean;
  size?: number;
  accent?: string;
  formatValue?: (v: number) => string;
  onChange: (v: number) => void;
}

function toNormalized(value: number, min: number, max: number, log?: boolean): number {
  const clamped = Math.max(min, Math.min(max, value));
  if (log && min > 0) {
    return (Math.log(clamped) - Math.log(min)) / (Math.log(max) - Math.log(min));
  }
  return (clamped - min) / (max - min);
}

function fromNormalized(norm: number, min: number, max: number, log?: boolean, step?: number): number {
  const n = Math.max(0, Math.min(1, norm));
  let val = log && min > 0 ? Math.exp(Math.log(min) + n * (Math.log(max) - Math.log(min))) : min + n * (max - min);
  if (step && step > 0) {
    val = Math.round(val / step) * step;
  }
  return Math.max(min, Math.min(max, val));
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = Math.abs(endAngle - startAngle) > 180 ? 1 : 0;
  const sweep = endAngle >= startAngle ? 0 : 1;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} ${sweep} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export const RotaryKnob: React.FC<RotaryKnobProps> = ({
  label,
  value,
  min,
  max,
  defaultValue,
  step,
  log = false,
  bipolar = false,
  size = 48,
  accent = '#38bdf8',
  formatValue,
  onChange,
}) => {
  const dragRef = useRef<{ startY: number; startNorm: number } | null>(null);
  const norm = toNormalized(value, min, max, log);

  // Sweep from -135 deg to +135 deg
  const minAngle = -135;
  const maxAngle = 135;
  const currentAngle = minAngle + norm * (maxAngle - minAngle);

  const cx = size / 2;
  const cy = size / 2;
  const trackR = size * 0.41;
  const capR = size * 0.31;

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = { startY: e.clientY, startNorm: norm };
    },
    [norm]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragRef.current) return;
      const sensitivity = e.shiftKey ? 450 : 150;
      const dy = dragRef.current.startY - e.clientY;
      const nextNorm = Math.max(0, Math.min(1, dragRef.current.startNorm + dy / sensitivity));
      onChange(fromNormalized(nextNorm, min, max, log, step));
    },
    [min, max, log, step, onChange]
  );

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      dragRef.current = null;
    }
  }, []);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.03 : -0.03;
      const fine = e.shiftKey ? delta * 0.25 : delta;
      const nextNorm = Math.max(0, Math.min(1, norm + fine));
      onChange(fromNormalized(nextNorm, min, max, log, step));
    },
    [norm, min, max, log, step, onChange]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const delta = e.shiftKey ? 0.01 : 0.05;
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
        e.preventDefault();
        onChange(fromNormalized(norm + delta, min, max, log, step));
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
        e.preventDefault();
        onChange(fromNormalized(norm - delta, min, max, log, step));
      } else if (e.key === 'Home') {
        e.preventDefault();
        onChange(defaultValue);
      }
    },
    [norm, min, max, log, step, defaultValue, onChange]
  );

  const activeStart = bipolar ? 0 : minAngle;
  const activeEnd = currentAngle;
  const hasArc = Math.abs(activeEnd - activeStart) > 1.5;

  const indicatorOuter = polarToCartesian(cx, cy, capR - 3, currentAngle);
  const indicatorInner = polarToCartesian(cx, cy, capR * 0.35, currentAngle);

  const displayVal = formatValue ? formatValue(value) : value.toFixed(1);

  return (
    <div className="knob-wrap">
      <div
        className="knob-control"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(3))}
        title={`${label}: ${displayVal} (Kéo lên/xuống, giữ Shift chỉnh tinh, nhấp đúp đặt lại)`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        onDoubleClick={() => onChange(defaultValue)}
        onKeyDown={handleKeyDown}
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          {/* Track background */}
          <path
            d={describeArc(cx, cy, trackR, minAngle, maxAngle)}
            fill="none"
            stroke="#242b37"
            strokeWidth={3}
            strokeLinecap="round"
          />

          {/* Active arc */}
          {hasArc && (
            <path
              d={describeArc(
                cx,
                cy,
                trackR,
                Math.min(activeStart, activeEnd),
                Math.max(activeStart, activeEnd)
              )}
              fill="none"
              stroke={accent}
              strokeWidth={3}
              strokeLinecap="round"
            />
          )}

          {/* Hardware aluminum cap */}
          <defs>
            <linearGradient id={`cap-${label.replace(/\s+/g, '')}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#323a48" />
              <stop offset="100%" stopColor="#171b23" />
            </linearGradient>
          </defs>
          <circle
            cx={cx}
            cy={cy}
            r={capR}
            fill={`url(#cap-${label.replace(/\s+/g, '')})`}
            stroke="#3f4a5c"
            strokeWidth={1}
          />
          <circle cx={cx} cy={cy} r={capR - 2} fill="none" stroke="rgba(0,0,0,0.45)" strokeWidth={1} />

          {/* Pointer tick */}
          <line
            x1={indicatorInner.x}
            y1={indicatorInner.y}
            x2={indicatorOuter.x}
            y2={indicatorOuter.y}
            stroke={accent}
            strokeWidth={2.2}
            strokeLinecap="round"
          />
        </svg>
      </div>
      <span className="knob-label">{label}</span>
      <span className="knob-value">{displayVal}</span>
    </div>
  );
};
