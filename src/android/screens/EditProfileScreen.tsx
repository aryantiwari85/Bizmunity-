import React, { useState } from 'react';
import { Camera, Loader2, AtSign, User, Phone } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { updateUserProfile } from '../../firebase/authService';
import { compressImage } from '../../utils/imageCompressor';
import { ErrorBanner } from '../components/ui';
import { Avatar, Button, Input, ScreenHeader } from '../ds';

interface EditProfileScreenProps {
  onSuccess: () => void;
  onGoBack: () => void;
}

export const EditProfileScreen: React.FC<EditProfileScreenProps> = ({ onSuccess, onGoBack }) => {
  const { currentUser, userProfile } = useAuth();
  const [name, setName] = useState(userProfile?.name || '');
  const [bio, setBio] = useState(userProfile?.bio || '');
  const [phone, setPhone] = useState(userProfile?.phone || '');
  const [avatar, setAvatar] = useState(userProfile?.avatar || '');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImage(file, 350, 350, 0.85);
      setAvatar(compressed);
    } catch (err) {
      console.error(err);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;

    setLoading(true);
    setErrorMsg('');
    try {
      await updateUserProfile(currentUser.uid, {
        name,
        bio,
        phone,
        avatar,
      });
      onSuccess();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update profile.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink">
      <ScreenHeader
        title="Edit profile"
        onBack={onGoBack}
        right={
          <button
            type="button"
            onClick={handleSave}
            disabled={loading}
            className="flex h-11 min-w-[64px] items-center justify-center rounded-full px-3 text-sm font-semibold text-accent disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
          </button>
        }
      />

      <form onSubmit={handleSave} className="flex-1 space-y-5 overflow-y-auto px-4 pt-2" style={{ paddingBottom: 'calc(32px + var(--sab, 0px))' }}>
        <ErrorBanner message={errorMsg || null} onClose={() => setErrorMsg('')} />

        {/* Avatar Picker */}
        <div className="flex flex-col items-center justify-center pt-2">
          <label className="relative cursor-pointer" aria-label="Change avatar">
            <Avatar src={avatar} name={name || 'U'} size={96} />
            <span className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center rounded-full bg-navy text-white ring-4 ring-white">
              <Camera className="h-4 w-4" />
            </span>
            <input type="file" accept="image/*" onChange={handleAvatarChange} className="hidden" />
          </label>
          <span className="mt-3 text-xs text-muted">Tap to change photo</span>
        </div>

        <div>
          <Input label="Username (permanent)" icon={<AtSign />} type="text" disabled value={userProfile?.username || 'member'} className="text-muted" />
        </div>

        <Input label="Full name" icon={<User />} type="text" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />

        <div>
          <label htmlFor="edit-bio" className="mb-1.5 block text-sm font-medium text-ink">
            Bio / headline
          </label>
          <div className="ds-field relative rounded-input bg-surface">
            <textarea
              id="edit-bio"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tell fellow founders what you do..."
              className="block w-full resize-none bg-transparent px-4 py-3.5 text-base text-ink placeholder:text-subtle focus:outline-none"
            />
          </div>
        </div>

        <Input label="Phone" icon={<Phone />} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 9876543210" autoComplete="tel" />

        <Button type="submit" variant="primary" size="lg" full arrow loading={loading} disabled={loading}>
          Save changes
        </Button>
      </form>
    </div>
  );
};
