import React, { useLayoutEffect, useRef, useState } from 'react';

/**
 * v3.5.0 Fix 4: caption text with tappable links. Phone numbers open the dialer (tel:), emails the mail
 * app (mailto:), links the browser; #hashtags and @mentions in orange. Line breaks and emojis kept.
 */
export type CaptionToken = { kind: 'text' | 'url' | 'email' | 'phone' | 'tag' | 'mention'; text: string; href?: string };

const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"']+[^\s<>"'.,;:!?)\]]/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
// +91 98765 43210 · 098765-43210 · 9876543210 · (0542) 234 5678 · +1 (415) 555-0100 — 8 to 13 digits
const PHONE_RE = /(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,5}\)[\s-]?)?\d[\d\s-]{6,14}\d/;
const TAG_RE = /#[\p{L}\p{N}_]+/u;
const MENTION_RE = /@[A-Za-z0-9._]+[A-Za-z0-9_]/;
const ALL = new RegExp(`(${URL_RE.source})|(${EMAIL_RE.source})|(${PHONE_RE.source})|(${TAG_RE.source})|(${MENTION_RE.source})`, 'gu');

export function tokenizeCaption(text: string): CaptionToken[] {
  const out: CaptionToken[] = [];
  let last = 0;
  for (const m of text.matchAll(ALL)) {
    const s = m[0];
    const at = m.index || 0;
    const before = at > 0 ? text[at - 1] : '';
    let tok: CaptionToken | null = null;
    if (m[1]) tok = { kind: 'url', text: s, href: /^https?:\/\//i.test(s) ? s : `https://${s}` };
    else if (m[2]) tok = { kind: 'email', text: s, href: `mailto:${s}` };
    else if (m[3]) {
      const digits = s.replace(/\D/g, '');
      // not part of a longer word/number, and a real phone length
      const strong = /^[+(]/.test(s.trim());
      if (digits.length >= (strong ? 8 : 10) && digits.length <= 13 && !/[\p{L}\p{N}]/u.test(before)) tok = { kind: 'phone', text: s, href: `tel:${s.trim().startsWith('+') ? '+' : ''}${digits}` };
    } else if (m[4]) {
      if (!/[\p{L}\p{N}&]/u.test(before)) tok = { kind: 'tag', text: s };
    } else if (m[5]) {
      if (!/[\p{L}\p{N}.]/u.test(before)) tok = { kind: 'mention', text: s };
    }
    if (!tok) continue;
    if (at > last) out.push({ kind: 'text', text: text.slice(last, at) });
    out.push(tok);
    last = at + s.length;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}

const openExternal = (href: string) => {
  try {
    if (/^https?:/i.test(href)) window.open(href, '_blank', 'noopener');
    else window.location.href = href; // tel: / mailto: → Android dialer / mail app via the WebView
  } catch {
    /* ignore */
  }
};

export const LinkifiedText: React.FC<{ text: string; className?: string; linkClass?: string; onTag?: (t: string) => void; onMention?: (u: string) => void }> = React.memo(
  ({ text, className = '', linkClass = 'text-accent', onTag, onMention }) => {
    const toks = tokenizeCaption(text || '');
    return (
      <span className={`whitespace-pre-wrap break-words ${className}`}>
        {toks.map((t, i) => {
          if (t.kind === 'text') return <React.Fragment key={i}>{t.text}</React.Fragment>;
          if (t.kind === 'tag' || t.kind === 'mention')
            return (
              <span
                key={i}
                data-caption-kind={t.kind}
                className={`font-semibold ${linkClass}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (t.kind === 'tag') onTag?.(t.text);
                  else onMention?.(t.text.slice(1));
                }}
              >
                {t.text}
              </span>
            );
          return (
            <a
              key={i}
              href={t.href}
              data-caption-kind={t.kind}
              target={t.kind === 'url' ? '_blank' : undefined}
              rel="noreferrer"
              className={`font-semibold underline decoration-1 underline-offset-2 ${linkClass}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                openExternal(t.href!);
              }}
            >
              {t.kind === 'url' ? t.text.replace(/^https?:\/\//i, '') : t.text}
            </a>
          );
        })}
      </span>
    );
  }
);
LinkifiedText.displayName = 'LinkifiedText';

/**
 * The caption block that sits above a post's media: ~15.5px body text, up to 4 lines, then "more"
 * (expands inline) / "less". `tone="dark"` = white text for the full-screen viewer.
 */
export const CaptionBlock: React.FC<{ text: string; tone?: 'light' | 'dark'; lines?: number; className?: string; onTag?: (t: string) => void; onExpandChange?: (open: boolean) => void; testId?: string }> = ({
  text,
  tone = 'light',
  lines = 4,
  className = '',
  onTag,
  onExpandChange,
  testId = 'post-caption',
}) => {
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const check = () => setOverflows(el.scrollHeight - el.clientHeight > 2);
    check();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(check) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [text, open, lines]);
  if (!text) return null;
  const color = tone === 'dark' ? 'text-white' : 'text-ink';
  const link = tone === 'dark' ? 'text-[#FFB066]' : 'text-accent';
  const toggle = (v: boolean) => (e: React.MouseEvent) => {
    e.stopPropagation();
    setOpen(v);
    onExpandChange?.(v);
  };
  return (
    <div className={className} data-testid={testId} data-expanded={open ? '1' : '0'}>
      <div
        ref={ref}
        className={`text-[15.5px] leading-[1.5] ${color}`}
        style={open ? undefined : { display: '-webkit-box', WebkitLineClamp: lines, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
      >
        <LinkifiedText text={text} linkClass={link} onTag={onTag} />
      </div>
      {!open && overflows && (
        <button type="button" onClick={toggle(true)} className={`mt-0.5 text-[14px] font-semibold ${tone === 'dark' ? 'text-white/80' : 'text-muted'}`} data-testid={`${testId}-more`}>
          more
        </button>
      )}
      {open && (
        <button type="button" onClick={toggle(false)} className={`mt-1 text-[14px] font-semibold ${tone === 'dark' ? 'text-white/80' : 'text-muted'}`} data-testid={`${testId}-less`}>
          less
        </button>
      )}
    </div>
  );
};
