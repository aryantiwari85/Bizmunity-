import React, { useState } from 'react';
import { usePostLogo } from '../community/communityLogo';

const initials = (name = '') =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || '?';

/**
 * v3.5.0 Fix 1: a post's author avatar = its community's logo (live from the community document).
 * Shimmer while the logo is loading; the initials placeholder only when the community really has no logo.
 * Posts outside a community fall back to the author's own avatar.
 */
export const PostAuthorAvatar: React.FC<{
  post: { communityId?: string; communityLogoUrl?: string; communityName?: string; authorAvatar?: string; authorName?: string };
  size?: number;
  className?: string;
  ringClassName?: string;
}> = React.memo(({ post, size = 40, className = '', ringClassName = '' }) => {
  const { url, loading, brief } = usePostLogo(post);
  const name = brief?.name || post.communityName || post.authorName || '';
  const src = post.communityId ? url : post.authorAvatar || '';
  return <LogoCircle src={src} loading={loading} name={name} size={size} className={className} ringClassName={ringClassName} />;
});
PostAuthorAvatar.displayName = 'PostAuthorAvatar';

/** Community logo by id (comments, share sheet, notifications). */
export const CommunityLogo: React.FC<{ communityId?: string; hint?: string; name?: string; size?: number; className?: string; rounded?: 'full' | 'tile' }> = React.memo(
  ({ communityId, hint, name = '', size = 36, className = '', rounded = 'full' }) => {
    const { url, loading, brief } = usePostLogo({ communityId, communityLogoUrl: hint });
    return <LogoCircle src={url} loading={loading} name={brief?.name || name} size={size} className={className} rounded={rounded} />;
  }
);
CommunityLogo.displayName = 'CommunityLogo';

export const LogoCircle: React.FC<{ src: string; loading: boolean; name: string; size: number; className?: string; ringClassName?: string; rounded?: 'full' | 'tile' }> = ({
  src,
  loading,
  name,
  size,
  className = '',
  ringClassName = '',
  rounded = 'full',
}) => {
  const [broken, setBroken] = useState<string | null>(null);
  const r = rounded === 'full' ? 'rounded-full' : 'rounded-[30%]';
  const show = src && broken !== src;
  return (
    <span className={`relative inline-block shrink-0 overflow-hidden ${r} ${ringClassName} ${className}`} style={{ width: size, height: size }} data-testid="post-avatar" data-logo-state={loading ? 'loading' : show ? 'logo' : 'placeholder'}>
      {loading ? (
        <span className="bz-skeleton absolute inset-0 block" />
      ) : show ? (
        <img src={src} alt={name} decoding="async" draggable={false} onError={() => setBroken(src)} className="h-full w-full bg-white object-cover" />
      ) : (
        <span className="flex h-full w-full items-center justify-center bg-navy font-semibold text-white" style={{ fontSize: Math.max(10, size * 0.36) }}>
          {initials(name)}
        </span>
      )}
    </span>
  );
};
