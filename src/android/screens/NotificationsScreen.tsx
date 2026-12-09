import { CommunityLogo } from '../components/CommunityAvatar';
import React from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { Avatar, Button, EmptyState, ScreenHeader, StaggerItem, timeAgo } from '../ds';
import { NotificationItem } from '../../types/bizmunity';
import { markAllNotificationsAsRead, markNotificationAsRead } from '../../firebase/firestoreService';
import { SubNotificationActions, isSubNotification, openSubNotification } from './subcommunities/SubNotificationActions';

interface NotificationsScreenProps {
  notifications: NotificationItem[];
  onGoBack: () => void;
}

export const NotificationsScreen: React.FC<NotificationsScreenProps> = ({
  notifications,
  onGoBack,
}) => {
  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink" data-testid="notifications-screen">
      <ScreenHeader
        title="Notifications"
        subtitle={unreadCount > 0 ? `${unreadCount} new` : undefined}
        onBack={onGoBack}
        right={
          unreadCount > 0 ? (
            <Button variant="ghost" size="sm" icon={<CheckCheck className="h-4 w-4" />} onClick={() => markAllNotificationsAsRead(notifications)} className="!px-3 text-accent">
              Mark read
            </Button>
          ) : undefined
        }
      />

      <div className="flex-1 overflow-y-auto pb-safe">
        {notifications.length === 0 ? (
          <EmptyState icon={<Bell />} title="All caught up!" text="When people like your posts or join your circles, you'll see alerts here." />
        ) : (
          <div className="px-2">
            {notifications.map((item, i) => (
              <StaggerItem key={item.id} index={i}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    markNotificationAsRead(item.id);
                    // v3.5.0: sub-community notifications open that sub-community
                    if (isSubNotification(item)) openSubNotification(item as any);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') markNotificationAsRead(item.id);
                  }}
                  className={`press-soft relative flex items-start gap-3 rounded-2xl px-3 py-3 transition-colors duration-200 ${item.read ? 'bg-white' : 'bg-accent-soft/60'}`}
                >
                  {item.data?.communityId && ['community_update', 'offer', 'announcement', 'reward'].includes(item.type) ? (
                    <CommunityLogo communityId={item.data.communityId} hint={item.data.communityLogoUrl} name={item.data.communityName || item.actorName} size={44} />
                  ) : (
                    <Avatar src={item.actorAvatar} name={item.actorName} size={44} />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className={`text-[15px] leading-snug ${item.read ? 'font-medium text-ink' : 'font-semibold text-ink'}`}>{item.title}</p>
                    <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted">{item.message}</p>
                    <span className="mt-1 block text-xs text-subtle">{timeAgo(item.createdAt)}</span>
                    {isSubNotification(item) && <SubNotificationActions n={item as any} />}
                  </div>
                  {!item.read && <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-accent" aria-label="Unread" />}
                </div>
              </StaggerItem>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
