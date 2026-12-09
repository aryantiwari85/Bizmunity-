import React from 'react';
import { m } from 'motion/react';
import { Plus, ChevronRight } from 'lucide-react';
import { Community } from '../types/bizmunity';
import { Sheet } from '../android/components/ui';
import { Avatar, Button, listItem, plural } from '../android/ds';

interface MyCommunitiesModalProps {
  isOpen: boolean;
  onClose: () => void;
  ownedCommunities: Community[];
  onSelectCommunity: (community: Community) => void;
  onCreateNewCommunity: () => void;
}

export const MyCommunitiesModal: React.FC<MyCommunitiesModalProps> = ({
  isOpen,
  onClose,
  ownedCommunities,
  onSelectCommunity,
  onCreateNewCommunity,
}) => (
  <Sheet open={isOpen} onClose={onClose} title="My communities">
    <p className="-mt-1 mb-3 text-center text-sm text-muted">Select a community to open its dashboard</p>

    <div className="-mx-2 divide-y divide-divider">
      {ownedCommunities.map((comm, i) => (
        <m.button
          key={comm.id}
          type="button"
          variants={listItem}
          initial="hidden"
          animate="show"
          custom={i}
          onClick={() => {
            onClose();
            onSelectCommunity(comm);
          }}
          className="flex min-h-[64px] w-full items-center gap-3 rounded-input px-2 py-2.5 text-left"
        >
          <Avatar src={comm.logoUrl} name={comm.name} size={44} rounded="tile" />
          <div className="min-w-0 flex-1">
            <h4 className="truncate text-sm font-semibold text-ink">{comm.name}</h4>
            <p className="truncate text-xs text-muted">
              @{comm.handle} · {plural(comm.memberCount || 1, 'member')}
            </p>
          </div>
          <ChevronRight className="h-5 w-5 shrink-0 text-subtle" />
        </m.button>
      ))}
    </div>

    <div className="mt-4 border-t border-divider pt-4">
      <Button
        variant="primary"
        size="lg"
        full
        icon={<Plus className="h-5 w-5" strokeWidth={2.4} />}
        onClick={() => {
          onClose();
          onCreateNewCommunity();
        }}
      >
        Create new community
      </Button>
    </div>
  </Sheet>
);
