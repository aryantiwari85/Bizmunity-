import React from 'react';

/** Caption text with #hashtags in orange, @mentions in navy and links in orange (never default blue). */
export const RichText: React.FC<{ text?: string; className?: string; onTag?: (tag: string) => void }> = React.memo(({ text = '', className = '', onTag }) => {
  const parts = text.split(/(#[\p{L}\p{N}_]+|@[a-z0-9._]+|https?:\/\/[^\s]+)/giu);
  return (
    <p className={`whitespace-pre-wrap break-words ${className}`}>
      {parts.map((p, i) => {
        if (!p) return null;
        if (p.startsWith('#'))
          return (
            <span key={i} className="font-medium text-accent" onClick={onTag ? (e) => { e.stopPropagation(); onTag(p); } : undefined}>
              {p}
            </span>
          );
        if (p.startsWith('@'))
          return (
            <span key={i} className="font-semibold text-navy">
              {p}
            </span>
          );
        if (/^https?:\/\//i.test(p))
          return (
            <a key={i} href={p} target="_blank" rel="noreferrer" className="font-medium text-accent underline-offset-2" onClick={(e) => e.stopPropagation()}>
              {p.replace(/^https?:\/\//, '')}
            </a>
          );
        return <React.Fragment key={i}>{p}</React.Fragment>;
      })}
    </p>
  );
});
RichText.displayName = 'RichText';
