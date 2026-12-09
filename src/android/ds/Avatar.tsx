import React, { useState } from 'react';

export interface AvatarProps {
  src?: string | null;
  name?: string;
  size?: number;
  /** orange story ring (unseen) / grey ring (seen) */
  ring?: 'unseen' | 'seen' | null;
  online?: boolean;
  className?: string;
  rounded?: 'full' | 'tile';
}
const initials = (name = '') =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || '?';

/** Circular avatar with optional story ring and online dot; falls back to initials on navy. */
export const Avatar: React.FC<AvatarProps> = React.memo(({ src, name, size = 40, ring = null, online, className = '', rounded = 'full' }) => {
  const [broken, setBroken] = useState(false);
  const r = rounded === 'full' ? 'rounded-full' : 'rounded-[30%]';
  const inner = (
    <span className={`relative block overflow-hidden ${r} bg-navy`} style={{ width: size, height: size }}>
      {src && !broken ? (
        <img src={src} alt={name || ''} loading="lazy" decoding="async" onError={() => setBroken(true)} className="h-full w-full object-cover" />
      ) : (
        <span className="flex h-full w-full items-center justify-center font-semibold text-white" style={{ fontSize: Math.max(10, size * 0.36) }}>
          {initials(name)}
        </span>
      )}
    </span>
  );
  return (
    <span className={`relative inline-block shrink-0 ${className}`} style={{ width: size + (ring ? 6 : 0), height: size + (ring ? 6 : 0) }}>
      {ring ? (
        <span className={`flex h-full w-full items-center justify-center ${r} p-[2px] ${ring === 'unseen' ? 'bg-accent' : 'bg-divider'}`}>
          <span className={`block ${r} bg-white p-[1.5px]`}>{inner}</span>
        </span>
      ) : (
        inner
      )}
      {online && (
        <span className="absolute bottom-0 right-0 rounded-full bg-success ring-2 ring-white" style={{ width: Math.max(9, size * 0.26), height: Math.max(9, size * 0.26) }} aria-label="online" />
      )}
    </span>
  );
});
Avatar.displayName = 'Avatar';

/** Small overlapping avatar stack. */
export const AvatarStack: React.FC<{ people: { src?: string; name?: string }[]; size?: number; max?: number }> = ({ people, size = 22, max = 3 }) => (
  <span className="flex items-center">
    {people.slice(0, max).map((p, i) => (
      <span key={i} className="rounded-full ring-2 ring-white" style={{ marginLeft: i ? -size * 0.35 : 0 }}>
        <Avatar src={p.src} name={p.name} size={size} />
      </span>
    ))}
  </span>
);
