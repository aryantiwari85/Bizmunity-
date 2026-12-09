/**
 * v3.5.0 tiny navigation bus for the sub-community screens, so the community page, the
 * communities list and notifications can open them without threading props through AndroidApp.
 */
export type SubTab = 'chat' | 'announcements' | 'offers' | 'members' | 'settings';
export type SubNav =
  | { view: 'page'; subId: string; parentId: string; tab?: SubTab }
  | { view: 'create'; parentId: string }
  | { view: 'invite'; subId: string; parentId: string; fromCreate?: boolean }
  | { view: 'code'; code: string };

const EVT = 'bz:sub-nav';

export function openSub(nav: SubNav) {
  window.dispatchEvent(new CustomEvent<SubNav>(EVT, { detail: nav }));
}

export function onSubNav(cb: (nav: SubNav) => void): () => void {
  const h = (e: Event) => cb((e as CustomEvent<SubNav>).detail);
  window.addEventListener(EVT, h);
  return () => window.removeEventListener(EVT, h);
}

/** ?subinvite=CODE on the web, bizmunity://subinvite/CODE or https://…?subinvite=CODE on Android */
export function parseSubInvite(url: string): string | null {
  const m = url.match(/[?&]subinvite=([A-Za-z0-9]{8})/) || url.match(/subinvite\/([A-Za-z0-9]{8})/i);
  return m ? m[1].toUpperCase() : null;
}
