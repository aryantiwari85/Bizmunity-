import React, { useState, useEffect, useRef } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { CommunityTypeSelector } from '../components/CommunityTypeSelector';
import { Toggle } from '../components/ui';
import { Button, IconButton, Input, ProgressBar, EASE } from '../ds';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Lightbulb,
  Sparkles,
  Users,
  Building2,
  Store,
  Gift,
  Coins,
  Shield,
  ShieldCheck,
  User,
  Ban,
  MessageSquare,
  Plus,
  Trash2,
  Rocket,
  QrCode,
  MapPin,
  Globe,
  Phone,
  Layers,
  Info,
  X,
  Flame,
  Award,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { createCommunity, checkCommunityHandleAvailable } from '../../firebase/firestoreService';
import { BizmunityLogo } from '../../components/BizmunityLogo';
import { compressImage } from '../../utils/imageCompressor';
import { CheckInMilestone, Community, CommunityType } from '../../types/bizmunity';
import { Select } from '../ds/FormControls';

interface CreateCommunityScreenProps {
  onSuccess: (communityId?: string) => void;
  onGoBack: () => void;
}

const CATEGORIES = [
  'Food & Beverages',
  'Tech & Startups',
  'Creators & Media',
  'Retail & E-commerce',
  'Local Business',
  'Health & Fitness',
  'Finance & Crypto',
  'Music & Entertainment',
  'Education & Learning',
  'Gaming & Esports',
];

const PRESET_LOGOS = [
  {
    name: 'Coffee Cup',
    url: 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=300&h=300&fit=crop',
  },
  {
    name: 'Modern Tech',
    url: 'https://images.unsplash.com/photo-1519389950473-47ba0277781c?w=300&h=300&fit=crop',
  },
  {
    name: 'Fitness Gym',
    url: 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=300&h=300&fit=crop',
  },
  {
    name: 'Boutique Store',
    url: 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=300&h=300&fit=crop',
  },
  {
    name: 'Art & Studio',
    url: 'https://images.unsplash.com/photo-1513542789411-b6a5d4f31634?w=300&h=300&fit=crop',
  },
];

const PRESET_BANNERS = [
  {
    name: 'Café Ambient',
    url: 'https://images.unsplash.com/photo-1554118811-1e0d58224f24?w=1200&h=675&fit=crop',
  },
  {
    name: 'Tech Space',
    url: 'https://images.unsplash.com/photo-1497366216548-37526070297c?w=1200&h=675&fit=crop',
  },
  {
    name: 'Lounge Bar',
    url: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=1200&h=675&fit=crop',
  },
  {
    name: 'Store Front',
    url: 'https://images.unsplash.com/photo-1472851294608-062f824d29cc?w=1200&h=675&fit=crop',
  },
  {
    name: 'Neon Glow',
    url: 'https://images.unsplash.com/photo-1511512578047-dfb367046420?w=1200&h=675&fit=crop',
  },
];

const DEFAULT_RULES = [
  { id: '1', icon: 'user', text: 'Be respectful to everyone' },
  { id: '2', icon: 'ban', text: 'No spam or irrelevant content' },
  { id: '3', icon: 'shield', text: 'Keep it business and community related' },
  { id: '4', icon: 'chat', text: 'Feel free to share reviews and suggestions' },
];

export const CreateCommunityScreen: React.FC<CreateCommunityScreenProps> = ({
  onSuccess,
  onGoBack,
}) => {
  // Navigation Flow State
  // 0: Welcome Screen
  // 1: Step 1 - Basic Information
  // 2: Step 2 - Visual Branding
  // 3: Step 3 - About Your Community
  // 4: Step 4 - Check-In Rewards
  // 5: Review & Launch
  // 6: Success Screen
  const [currentStep, setCurrentStep] = useState<number>(0);

  // Form Fields - Preserved across Back / Next
  const [name, setName] = useState('Brew Lab');
  const [handle, setHandle] = useState('brew_lab');
  const [category, setCategory] = useState(CATEGORIES[0]);
  // v3 privacy
  const [privacy, setPrivacy] = useState<{ type: CommunityType; isHidden: boolean; requireApproval: boolean }>({
    type: 'public',
    isHidden: false,
    requireApproval: false,
  });

  // Handle Availability State
  const [handleStatus, setHandleStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('available');
  const [handleCheckedValue, setHandleCheckedValue] = useState('');

  // Branding Fields
  const [logo, setLogo] = useState(PRESET_LOGOS[0].url);
  const [cover, setCover] = useState(PRESET_BANNERS[0].url);

  // Step 3: About & Guidelines
  const [desc, setDesc] = useState(
    'A cozy café community for coffee lovers. Share your experiences, discover new flavors, get exclusive offers and be part of our growing Brew Lab family.'
  );
  const [rulesList, setRulesList] = useState<{ id: string; icon: string; text: string }[]>(DEFAULT_RULES);
  const [newRuleText, setNewRuleText] = useState('');
  const [showAddRuleInput, setShowAddRuleInput] = useState(false);
  const [location, setLocation] = useState('');
  const [website, setWebsite] = useState('');
  const [phone, setPhone] = useState('');

  // Step 4: Loyalty & Check-in Rewards
  const [enableCheckIn, setEnableCheckIn] = useState(true);
  const [pointsPerCheckIn, setPointsPerCheckIn] = useState(10);
  const [streakProtection, setStreakProtection] = useState(false);
  const [milestones, setMilestones] = useState<CheckInMilestone[]>([
    { day: 7, reward: 'Free Coffee' },
    { day: 14, reward: '50 Bonus Points', bonusPoints: 50 },
    { day: 30, reward: '20% Discount' },
    { day: 45, reward: 'Free Dessert' },
  ]);

  // Milestone Add Modal / Inline
  const [showAddMilestone, setShowAddMilestone] = useState(false);
  const [addDay, setAddDay] = useState(60);
  const [addReward, setAddReward] = useState('');
  const [addBonus, setAddBonus] = useState(0);

  // General App State
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showTutorial, setShowTutorial] = useState(true);
  const [createdCommunity, setCreatedCommunity] = useState<Community | null>(null);

  // Hidden File Inputs
  const logoInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  // Real-time debounced handle availability check
  useEffect(() => {
    const clean = handle.trim().replace(/^@/, '').toLowerCase();
    if (!clean || clean.length < 2) {
      setHandleStatus('idle');
      return;
    }

    if (clean === handleCheckedValue) return;

    setHandleStatus('checking');
    const timer = setTimeout(async () => {
      try {
        const isAvail = await checkCommunityHandleAvailable(clean);
        setHandleStatus(isAvail ? 'available' : 'taken');
        setHandleCheckedValue(clean);
      } catch (e) {
        setHandleStatus('available');
      }
    }, 450);

    return () => clearTimeout(timer);
  }, [handle, handleCheckedValue]);

  // Handle Logo Upload
  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImage(file, 400, 400, 0.9);
      setLogo(compressed);
    } catch (err) {
      console.error(err);
    }
  };

  // Handle Banner Upload
  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImage(file, 1200, 675, 0.85);
      setCover(compressed);
    } catch (err) {
      console.error(err);
    }
  };

  // Step 1 validation
  const validateStep1 = () => {
    if (!name.trim()) {
      setErrorMsg('Please enter a community name.');
      return false;
    }
    if (!handle.trim()) {
      setErrorMsg('Please enter a username handle.');
      return false;
    }
    if (handleStatus === 'taken') {
      setErrorMsg('This username handle is already taken. Please choose another.');
      return false;
    }
    setErrorMsg('');
    return true;
  };

  // Step 3 Rule addition
  const handleAddRule = () => {
    if (!newRuleText.trim()) return;
    setRulesList([
      ...rulesList,
      {
        id: Date.now().toString(),
        icon: 'shield',
        text: newRuleText.trim(),
      },
    ]);
    setNewRuleText('');
    setShowAddRuleInput(false);
  };

  const handleRemoveRule = (id: string) => {
    setRulesList(rulesList.filter((r) => r.id !== id));
  };

  // Step 4 Milestone addition
  const handleSaveNewMilestone = () => {
    if (!addReward.trim() || addDay <= 0) return;
    const updated = [
      ...milestones.filter((m) => m.day !== addDay),
      {
        day: Number(addDay),
        reward: addReward.trim(),
        bonusPoints: Number(addBonus) || undefined,
      },
    ].sort((a, b) => a.day - b.day);

    setMilestones(updated);
    setAddReward('');
    setAddBonus(0);
    setAddDay(Number(addDay) + 15);
    setShowAddMilestone(false);
  };

  const handleRemoveMilestone = (day: number) => {
    setMilestones(milestones.filter((m) => m.day !== day));
  };

  // Submit Community to Firebase
  const handleLaunchCommunity = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const cleanHandle = handle.trim().replace(/^@/, '').toLowerCase();
      const compiledRules = rulesList.map((r) => `• ${r.text}`).join('\n');

      const comm = await createCommunity(
        name.trim(),
        cleanHandle,
        desc.trim(),
        category,
        logo || `https://api.dicebear.com/7.x/identicon/svg?seed=${cleanHandle}`,
        cover || PRESET_BANNERS[0].url,
        compiledRules,
        {
          enabled: enableCheckIn,
          pointsPerCheckIn: Number(pointsPerCheckIn) || 10,
          streakProtection,
          milestones,
        },
        {
          location: location.trim() || undefined,
          website: website.trim() || undefined,
          phone: phone.trim() || undefined,
          maxDailyCheckIns: 1,
        },
        privacy
      );

      setCreatedCommunity(comm);
      setCurrentStep(6); // Navigate to Success Screen
    } catch (err: any) {
      console.error('Failed to create community:', err);
      setErrorMsg(err.message || 'Failed to create community. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Reset to create another
  const handleResetForAnother = () => {
    setName('');
    setHandle('');
    setDesc('');
    setCategory(CATEGORIES[0]);
    setLogo(PRESET_LOGOS[0].url);
    setCover(PRESET_BANNERS[0].url);
    setMilestones([
      { day: 7, reward: 'Free Welcome Gift' },
      { day: 14, reward: '50 Bonus Points', bonusPoints: 50 },
      { day: 30, reward: '15% Off Discount' },
    ]);
    setCreatedCommunity(null);
    setCurrentStep(0);
  };

  // Navigation handlers
  const handleNext = () => {
    if (currentStep === 1) {
      if (!validateStep1()) return;
    }
    setErrorMsg('');
    setCurrentStep((prev) => prev + 1);
  };

  const handleBack = () => {
    setErrorMsg('');
    if (currentStep === 0) {
      onGoBack();
    } else {
      setCurrentStep((prev) => prev - 1);
    }
  };

  // Render Rule Icon helper
  const renderRuleIcon = (iconType: string) => {
    const cls = 'h-4 w-4 shrink-0';
    switch (iconType) {
      case 'user':
        return <User className={cls} />;
      case 'ban':
        return <Ban className={cls} />;
      case 'shield':
        return <ShieldCheck className={cls} />;
      case 'chat':
        return <MessageSquare className={cls} />;
      default:
        return <Shield className={cls} />;
    }
  };

  // Step slide direction (forward slides in from the right, back from the left)
  const lastStep = useRef(currentStep);
  const dirRef = useRef(1);
  if (lastStep.current !== currentStep) {
    dirRef.current = currentStep > lastStep.current ? 1 : -1;
    lastStep.current = currentStep;
  }
  const dir = dirRef.current;
  // each step starts at the top (the scroll position is not carried between steps)
  const stepScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    stepScrollRef.current?.scrollTo({ top: 0 });
  }, [currentStep]);

  const cleanHandleText = handle.replace(/^@/, '');
  const fieldLabel = 'mb-1.5 block text-sm font-medium text-ink';
  const hint = 'mt-1.5 px-1 text-xs text-muted';
  const sectionCard = 'rounded-card bg-surface p-4';
  const iconTile = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-accent [&>svg]:h-5 [&>svg]:w-5';

  // Community card preview (Review + Success)
  const PreviewCard = ({ members }: { members: number }) => (
    <div className="overflow-hidden rounded-card border border-divider bg-white shadow-float">
      <div className="relative aspect-[16/7] w-full overflow-hidden bg-surface">
        <img src={cover} alt="Banner" className="h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/30 to-transparent" />
      </div>
      <div className="relative px-4 pb-4 text-center">
        <div className="mx-auto -mt-10 h-20 w-20 overflow-hidden rounded-full border-4 border-white bg-surface shadow-[0_4px_14px_rgb(11_27_63/0.15)]">
          <img src={logo} alt="Logo" className="h-full w-full object-cover" />
        </div>
        <h3 className="mt-2 truncate text-lg font-bold text-ink">{name || 'Your community'}</h3>
        <p className="truncate text-sm font-semibold text-navy">@{cleanHandleText}</p>
        <span className="mt-2 inline-block rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">{category}</span>
        <div className="mt-4 grid grid-cols-3 divide-x divide-divider rounded-2xl bg-surface py-2.5">
          {[
            [members, members === 1 ? 'Member' : 'Members'],
            [0, 'Posts'],
            [0, 'Check-ins'],
          ].map(([v, l]) => (
            <div key={String(l)}>
              <p className="text-base font-bold text-ink">{v}</p>
              <p className="text-[11px] text-muted">{l}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  // =========================================================================
  // SCREEN 0: WELCOME
  // =========================================================================
  if (currentStep === 0) {
    const cards = [
      { icon: <Layers />, title: 'Get Your Own Space', text: 'Share updates, offers, events and more.' },
      { icon: <Users />, title: 'Grow Your Community', text: 'Attract members and build loyalty.' },
      { icon: <Flame />, title: 'Earn Customer Loyalty', text: 'Enable check-ins and reward your members.' },
    ];
    return (
      <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink">
        <div className="flex shrink-0 items-center px-4 pb-2 pt-3">
          <IconButton label="Back" onClick={onGoBack}>
            <ArrowLeft className="h-5 w-5" />
          </IconButton>
        </div>
        <div className="flex-1 overflow-y-auto px-6 pb-4">
          <m.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4, ease: EASE }} className="mt-2 flex justify-center">
            <BizmunityLogo size="lg" tone="light" />
          </m.div>
          <m.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE, delay: 0.08 }} className="mt-6 text-center">
            <h1 className="text-display font-bold leading-tight text-ink">Create Your Community</h1>
            <p className="mx-auto mt-2 max-w-[300px] text-sm leading-relaxed text-muted">
              Build your business, brand or interest community and start connecting with people.
            </p>
          </m.div>
          <div className="mt-8 space-y-3">
            {cards.map((c, i) => (
              <m.div
                key={c.title}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.34, ease: EASE, delay: 0.16 + i * 0.06 }}
                className="flex items-center gap-4 rounded-card bg-surface p-4"
              >
                <span className={iconTile}>{c.icon}</span>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold text-ink">{c.title}</h3>
                  <p className="text-sm text-muted">{c.text}</p>
                </div>
              </m.div>
            ))}
          </div>
        </div>
        <div className="shrink-0 px-6 pb-safe pt-3">
          <Button full size="lg" arrow onClick={() => setCurrentStep(1)} className="mb-4">
            Let's Get Started
          </Button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // SCREEN 6: SUCCESS
  // =========================================================================
  if (currentStep === 6) {
    return (
      <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink">
        <div className="flex-1 overflow-y-auto px-6 pb-4 pt-10">
          <div className="relative mx-auto flex h-24 w-24 items-center justify-center">
            {/* soft burst (transform/opacity only) */}
            {[0, 1, 2, 3, 4, 5].map((k) => (
              <m.span
                key={k}
                aria-hidden
                className={`absolute h-2.5 w-2.5 rounded-full ${k % 2 ? 'bg-accent' : 'bg-navy'}`}
                initial={{ opacity: 0, x: 0, y: 0, scale: 0.4 }}
                animate={{
                  opacity: [0, 1, 0],
                  x: Math.cos((k / 6) * Math.PI * 2) * 64,
                  y: Math.sin((k / 6) * Math.PI * 2) * 64,
                  scale: 1,
                }}
                transition={{ duration: 0.9, ease: EASE, delay: 0.25 }}
              />
            ))}
            <m.div
              initial={{ scale: 0.3, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 460, damping: 16, delay: 0.05 }}
              className="flex h-24 w-24 items-center justify-center rounded-full bg-success text-white shadow-[0_12px_30px_rgb(22_163_74/0.3)]"
            >
              <Check className="h-12 w-12" strokeWidth={3} />
            </m.div>
          </div>
          <m.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE, delay: 0.2 }} className="mt-6 text-center">
            <h1 className="text-display font-bold leading-tight text-ink">Your Community is Live!</h1>
            <p className="mx-auto mt-2 max-w-[320px] text-sm leading-relaxed text-muted">
              <strong className="font-semibold text-ink">{name}</strong> has been created successfully. You can now start posting, invite members and grow your community.
            </p>
          </m.div>
          <m.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE, delay: 0.3 }} className="mt-6">
            {PreviewCard({ members: 1 })}
          </m.div>
        </div>
        <div className="shrink-0 space-y-2 px-6 pb-safe pt-3">
          <Button full size="lg" arrow onClick={() => onSuccess(createdCommunity?.id)}>
            Go to Community
          </Button>
          <Button full variant="ghost" onClick={handleResetForAnother} className="mb-3">
            Create Another Community
          </Button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STEPS 1 to 5 (WIZARD)
  // =========================================================================
  const STEP_TITLES = ['', 'Basic info', 'Branding', 'About', 'Check-in rewards', 'Review'];
  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink">
      {/* Hidden File Inputs for Logo and Banner */}
      <input ref={logoInputRef} type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
      <input ref={bannerInputRef} type="file" accept="image/*" onChange={handleBannerUpload} className="hidden" />

      {/* Header */}
      <header className="shrink-0 bg-white px-4 pb-3 pt-3">
        <div className="flex items-center gap-3">
          <IconButton label="Back" onClick={handleBack} disabled={loading}>
            <ArrowLeft className="h-5 w-5" />
          </IconButton>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-title font-bold text-ink">Create Community</h2>
            <p className="truncate text-xs text-muted">
              {currentStep <= 4 ? `Step ${currentStep} of 4 · ${STEP_TITLES[currentStep]}` : 'Review & launch'}
            </p>
          </div>
        </div>
        <ProgressBar pct={Math.min(currentStep, 5) * 20} delay={0} className="mt-3 h-1.5 bg-surface" />
      </header>

      {/* Step content */}
      <div ref={stepScrollRef} className="flex-1 overflow-y-auto overflow-x-hidden px-4 pb-6 pt-2">
        <AnimatePresence initial={false}>
          {errorMsg && (
            <m.div
              key="err"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-input bg-[#fdecec] px-4 py-3 text-sm font-medium text-error"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </m.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait" initial={false} custom={dir}>
          <m.div
            key={currentStep}
            custom={dir}
            initial={{ opacity: 0, x: dir * 48 }}
            animate={{ opacity: 1, x: 0, transition: { duration: 0.26, ease: EASE } }}
            exit={{ opacity: 0, x: dir * -36, transition: { duration: 0.16, ease: EASE } }}
          >
            {/* STEP 1: BASIC INFORMATION */}
            {currentStep === 1 && (
              <div className="space-y-5">
                <div>
                  <h1 className="text-display font-bold leading-tight text-ink">Basic Information</h1>
                  <p className="mt-1 text-sm text-muted">Give your community a name and choose the right category.</p>
                </div>

                <div>
                  <Input
                    label="Community Name *"
                    id="community-name"
                    icon={<User />}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (!handle || handle === handleCheckedValue) {
                        setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'));
                      }
                    }}
                    placeholder="e.g. Brew Lab"
                    error={errorMsg && !name.trim() ? true : undefined}
                  />
                  <p className={hint}>Choose a simple name people can easily remember.</p>
                </div>

                <div>
                  <Input
                    label="Username (Handle) *"
                    id="community-handle"
                    icon={<span className="text-base font-semibold leading-none">@</span>}
                    value={handle}
                    onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                    placeholder="brew_lab"
                    error={handleStatus === 'taken' ? true : undefined}
                    trailing={
                      <AnimatePresence mode="wait" initial={false}>
                        <m.span
                          key={handleStatus}
                          initial={{ opacity: 0, scale: 0.6 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.6 }}
                          transition={{ duration: 0.15 }}
                          className="flex shrink-0"
                        >
                          {handleStatus === 'checking' && <RefreshCw className="h-5 w-5 animate-spin text-subtle" />}
                          {handleStatus === 'available' && <CheckCircle2 className="h-5 w-5 text-success" />}
                          {handleStatus === 'taken' && <AlertCircle className="h-5 w-5 text-error" />}
                        </m.span>
                      </AnimatePresence>
                    }
                  />
                  <p className={`${hint} ${handleStatus === 'available' ? '!text-success font-medium' : handleStatus === 'taken' ? '!text-error font-medium' : ''}`}>
                    {handleStatus === 'available' && 'This handle is available!'}
                    {handleStatus === 'taken' && 'Handle already taken, please try another.'}
                    {handleStatus === 'checking' && 'Checking availability...'}
                    {handleStatus === 'idle' && 'Letters, numbers, and underscores allowed.'}
                  </p>
                </div>

                <div>
                  <label htmlFor="community-category" className={fieldLabel}>
                    Category *
                  </label>
                  <div className="ds-field group relative flex h-14 items-center gap-3 rounded-input bg-surface px-4">
                    <Store className="h-5 w-5 shrink-0 text-subtle transition-colors group-focus-within:text-accent" />
                    <Select id="community-category" bare value={category} onChange={setCategory} sheetTitle="Category" options={CATEGORIES.map((c) => ({ value: c, label: c }))} />
                  </div>
                </div>

                {/* v3: Public / Private (invite-only) */}
                <CommunityTypeSelector type={privacy.type} isHidden={privacy.isHidden} requireApproval={privacy.requireApproval} onChange={setPrivacy} />

                <div className="flex items-start gap-3 rounded-card bg-accent-soft p-4">
                  <Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
                  <p className="text-sm text-ink">Choose a clear name and category so people can easily find your community.</p>
                </div>

                <AnimatePresence initial={false}>
                  {showTutorial && (
                    <m.div key="tip" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }} className="flex items-center justify-between gap-3 rounded-full bg-navy py-1.5 pl-4 pr-1.5 text-white">
                      <span className="flex min-w-0 items-center gap-2 text-xs font-medium">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" />
                        <span className="min-w-0">Tip: This will be your public community address.</span>
                      </span>
                      <button type="button" onClick={() => setShowTutorial(false)} className="h-9 shrink-0 rounded-full bg-white/15 px-3 text-xs font-semibold">
                        Skip tips
                      </button>
                    </m.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* STEP 2: VISUAL BRANDING */}
            {currentStep === 2 && (
              <div className="space-y-6">
                <div>
                  <h1 className="text-display font-bold leading-tight text-ink">Add Visual Identity</h1>
                  <p className="mt-1 text-sm text-muted">Upload a logo and cover banner to make your community look professional.</p>
                </div>

                <section>
                  <p className={fieldLabel}>Community Logo</p>
                  <div className="flex items-center gap-4">
                    <button type="button" onClick={() => logoInputRef.current?.click()} className="relative h-24 w-24 shrink-0" aria-label="Upload logo">
                      <m.img key={logo} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25, ease: EASE }} src={logo} alt="Logo" className="h-24 w-24 rounded-full border border-divider object-cover" />
                      <span className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center rounded-full border-[3px] border-white bg-navy text-white">
                        <Camera className="h-4 w-4" />
                      </span>
                    </button>
                    <div className="min-w-0">
                      <Button variant="secondary" size="sm" onClick={() => logoInputRef.current?.click()} icon={<Camera className="h-4 w-4" />}>
                        Upload Logo
                      </Button>
                      <p className="mt-1.5 text-xs text-muted">Square image recommended</p>
                    </div>
                  </div>
                  <p className="mb-2 mt-4 text-xs font-medium text-muted">Or choose a preset style</p>
                  <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 pt-1">
                    {PRESET_LOGOS.map((p) => {
                      const on = logo === p.url;
                      return (
                        <button key={p.name} type="button" onClick={() => setLogo(p.url)} className="flex w-[68px] shrink-0 flex-col items-center gap-1.5" aria-pressed={on}>
                          <span className={`relative block h-14 w-14 overflow-hidden rounded-full ring-offset-2 transition-shadow ${on ? 'ring-2 ring-accent' : 'ring-1 ring-divider'}`}>
                            <img src={p.url} alt={p.name} className="h-full w-full object-cover" />
                          </span>
                          <span className={`w-full truncate text-center text-[11px] ${on ? 'font-semibold text-ink' : 'text-muted'}`}>{p.name}</span>
                        </button>
                      );
                    })}
                    <span className="w-2 shrink-0" aria-hidden />
                  </div>
                </section>

                <section>
                  <p className={fieldLabel}>Cover Banner</p>
                  <button type="button" onClick={() => bannerInputRef.current?.click()} className="press-soft relative block aspect-video w-full overflow-hidden rounded-card bg-surface" aria-label="Upload banner">
                    <m.img key={cover} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }} src={cover} alt="Cover Banner" className="h-full w-full object-cover" />
                    <span className="absolute bottom-3 right-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-ink shadow-float">
                      <Camera className="h-5 w-5" />
                    </span>
                  </button>
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <Button variant="secondary" size="sm" onClick={() => bannerInputRef.current?.click()} icon={<Camera className="h-4 w-4" />}>
                      Upload Banner
                    </Button>
                    <p className="text-xs text-muted">16:9 ratio recommended</p>
                  </div>
                  <p className="mb-2 mt-4 text-xs font-medium text-muted">Or select a banner theme</p>
                  <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 pt-1">
                    {PRESET_BANNERS.map((p) => {
                      const on = cover === p.url;
                      return (
                        <button key={p.name} type="button" onClick={() => setCover(p.url)} className="flex w-[116px] shrink-0 flex-col gap-1.5" aria-pressed={on}>
                          <span className={`block aspect-video w-full overflow-hidden rounded-2xl ring-offset-2 transition-shadow ${on ? 'ring-2 ring-accent' : 'ring-1 ring-divider'}`}>
                            <img src={p.url} alt={p.name} className="h-full w-full object-cover" />
                          </span>
                          <span className={`truncate text-[11px] ${on ? 'font-semibold text-ink' : 'text-muted'}`}>{p.name}</span>
                        </button>
                      );
                    })}
                    <span className="w-2 shrink-0" aria-hidden />
                  </div>
                </section>
              </div>
            )}

            {/* STEP 3: ABOUT */}
            {currentStep === 3 && (
              <div className="space-y-6">
                <div>
                  <h1 className="text-display font-bold leading-tight text-ink">About Your Community</h1>
                  <p className="mt-1 text-sm text-muted">Tell people what your community is about and set a few simple guidelines.</p>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label htmlFor="community-desc" className="text-sm font-medium text-ink">
                      Description
                    </label>
                    <span className="text-xs text-subtle">{desc.length}/500</span>
                  </div>
                  <div className="ds-field relative rounded-input bg-surface px-4 py-3">
                    <textarea
                      id="community-desc"
                      rows={4}
                      maxLength={500}
                      value={desc}
                      onChange={(e) => setDesc(e.target.value)}
                      placeholder="A cozy café community for coffee lovers. Share your experiences, discover new flavors, get exclusive offers and be part of our growing Brew Lab family."
                      className="w-full resize-none bg-transparent text-base leading-relaxed text-ink placeholder:text-subtle focus:outline-none"
                    />
                  </div>
                </div>

                <section>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-sm font-medium text-ink">Community Guidelines (Rules)</p>
                    <span className="text-xs text-muted">{rulesList.length} rules</span>
                  </div>
                  <div className="divide-y divide-divider overflow-hidden rounded-card bg-surface">
                    <AnimatePresence initial={false}>
                      {rulesList.map((rule) => (
                        <m.div
                          key={rule.id}
                          initial={{ opacity: 0, x: -12 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: 24, transition: { duration: 0.18 } }}
                          className="flex items-center gap-3 py-1 pl-4 pr-1"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-accent">{renderRuleIcon(rule.icon)}</span>
                          <span className="min-w-0 flex-1 text-sm text-ink">{rule.text}</span>
                          <button type="button" onClick={() => handleRemoveRule(rule.id)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-subtle" aria-label={`Remove rule: ${rule.text}`}>
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </m.div>
                      ))}
                    </AnimatePresence>
                  </div>
                  <AnimatePresence mode="wait" initial={false}>
                    {showAddRuleInput ? (
                      <m.div key="add" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-3 space-y-2">
                        <Input autoFocus value={newRuleText} onChange={(e) => setNewRuleText(e.target.value)} placeholder="Enter new community guideline..." aria-label="New rule" />
                        <div className="flex gap-2">
                          <Button variant="secondary" className="flex-1" onClick={() => setShowAddRuleInput(false)}>
                            Cancel
                          </Button>
                          <Button className="flex-1" onClick={handleAddRule} disabled={!newRuleText.trim()}>
                            Add
                          </Button>
                        </div>
                      </m.div>
                    ) : (
                      <m.div key="btn" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <Button variant="outline" full className="mt-3" onClick={() => setShowAddRuleInput(true)} icon={<Plus className="h-4 w-4" />}>
                          Add Rule
                        </Button>
                      </m.div>
                    )}
                  </AnimatePresence>
                </section>

                <section className="space-y-3">
                  <p className="text-sm font-medium text-ink">
                    Additional Details <span className="font-normal text-muted">(optional)</span>
                  </p>
                  <Input icon={<MapPin />} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Location / Address" aria-label="Location" />
                  <Input icon={<Globe />} type="url" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="Website (e.g. https://brewlab.com)" aria-label="Website" />
                  <Input icon={<Phone />} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Contact number" aria-label="Contact number" />
                </section>
              </div>
            )}

            {/* STEP 4: CHECK-IN REWARDS */}
            {currentStep === 4 && (
              <div className="space-y-5">
                <div>
                  <h1 className="text-display font-bold leading-tight text-ink">Check-In Rewards</h1>
                  <p className="mt-1 text-sm text-muted">Optional. Turn on daily check-ins to reward your customers and keep them coming back.</p>
                </div>

                <div className="rounded-card bg-navy p-4 text-white">
                  <p className="text-xs font-semibold uppercase tracking-wide text-white/60">How daily check-in loyalty works</p>
                  <div className="mt-3 grid grid-cols-4 gap-1 text-center">
                    {[
                      { icon: <Store />, label: 'Visit store' },
                      { icon: <QrCode />, label: 'Scan QR' },
                      { icon: <Coins />, label: 'Earn points' },
                      { icon: <Gift />, label: 'Unlock rewards' },
                    ].map((s, i) => (
                      <m.div key={s.label} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 + i * 0.06, duration: 0.3, ease: EASE }} className="flex flex-col items-center gap-1.5">
                        <span className={`flex h-10 w-10 items-center justify-center rounded-full [&>svg]:h-[18px] [&>svg]:w-[18px] ${i === 3 ? 'bg-accent text-white' : 'bg-white/10 text-white'}`}>{s.icon}</span>
                        <span className="text-[11px] leading-tight text-white/80">{s.label}</span>
                      </m.div>
                    ))}
                  </div>
                </div>

                <div className={`${sectionCard} flex items-center gap-3`}>
                  <span className={iconTile}>
                    <Coins />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[15px] font-semibold text-ink">Enable Check-In Rewards</h3>
                    <p className="text-xs text-muted">Customers scan your check-in QR to earn points and build streaks.</p>
                  </div>
                  <Toggle checked={enableCheckIn} onChange={setEnableCheckIn} label="Enable Check-In Rewards" />
                </div>

                <AnimatePresence initial={false}>
                  {enableCheckIn && (
                    <m.div key="checkin" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6, transition: { duration: 0.15 } }} className="space-y-5">
                      <div className={`${sectionCard} flex items-center gap-3`}>
                        <span className={iconTile}>
                          <Award />
                        </span>
                        <label htmlFor="points-per" className="min-w-0 flex-1 text-[15px] font-semibold text-ink">
                          Points per check-in
                        </label>
                        <div className="ds-field relative flex h-12 w-28 shrink-0 items-center gap-1 rounded-input bg-white px-3">
                          <input
                            id="points-per"
                            type="number"
                            min="1"
                            max="500"
                            value={pointsPerCheckIn}
                            onChange={(e) => setPointsPerCheckIn(Number(e.target.value))}
                            className="w-full min-w-0 bg-transparent text-right text-base font-bold text-ink focus:outline-none"
                          />
                          <span className="text-xs font-semibold text-muted">pts</span>
                        </div>
                      </div>

                      <div className={`${sectionCard} flex items-center gap-3`}>
                        <span className={iconTile}>
                          <Shield />
                        </span>
                        <div className="min-w-0 flex-1">
                          <h4 className="text-[15px] font-semibold text-ink">Streak Protection</h4>
                          <p className="text-xs text-muted">Allow 1 day miss without breaking streak.</p>
                        </div>
                        <Toggle checked={streakProtection} onChange={setStreakProtection} label="Streak Protection" />
                      </div>

                      <section>
                        <div className="mb-2 flex items-end justify-between gap-3">
                          <div>
                            <h3 className="text-base font-bold text-ink">Milestone Rewards</h3>
                            <p className="text-xs text-muted">Add rewards for special streak days.</p>
                          </div>
                          <span className="shrink-0 rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-ink">{milestones.length} milestones</span>
                        </div>
                        <div className="divide-y divide-divider overflow-hidden rounded-card border border-divider">
                          <AnimatePresence initial={false}>
                            {milestones.map((ms) => (
                              <m.div
                                key={ms.day}
                                initial={{ opacity: 0, x: -12 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: 24, transition: { duration: 0.18 } }}
                                className="flex items-center gap-3 bg-white py-1 pl-3 pr-1"
                              >
                                <span className="flex h-11 w-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-accent-soft text-accent">
                                  <span className="text-[10px] font-semibold leading-none">DAY</span>
                                  <span className="text-base font-bold leading-tight">{ms.day}</span>
                                </span>
                                <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">
                                  {ms.reward} {ms.bonusPoints ? <span className="text-muted">(+{ms.bonusPoints} pts)</span> : null}
                                </span>
                                <button type="button" onClick={() => handleRemoveMilestone(ms.day)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-subtle" aria-label={`Remove day ${ms.day} milestone`}>
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </m.div>
                            ))}
                          </AnimatePresence>
                        </div>

                        <AnimatePresence mode="wait" initial={false}>
                          {showAddMilestone ? (
                            <m.div key="form" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-3 space-y-3 rounded-card bg-surface p-4">
                              <h4 className="text-sm font-semibold text-ink">Add new streak milestone</h4>
                              <div className="grid grid-cols-[88px_1fr] gap-2">
                                <Input label="Day" type="number" min="1" value={addDay} onChange={(e) => setAddDay(Number(e.target.value))} containerClassName="[&_.ds-field]:bg-white" />
                                <Input label="Reward title" value={addReward} onChange={(e) => setAddReward(e.target.value)} placeholder="e.g. Free Dessert" containerClassName="[&_.ds-field]:bg-white" />
                              </div>
                              <div className="flex gap-2">
                                <Button variant="outline" className="flex-1" onClick={() => setShowAddMilestone(false)}>
                                  Cancel
                                </Button>
                                <Button className="flex-1" onClick={handleSaveNewMilestone} disabled={!addReward.trim() || addDay <= 0}>
                                  Save Milestone
                                </Button>
                              </div>
                            </m.div>
                          ) : (
                            <m.div key="btn" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                              <Button variant="outline" full className="mt-3" onClick={() => setShowAddMilestone(true)} icon={<Plus className="h-4 w-4" />}>
                                Add Milestone
                              </Button>
                            </m.div>
                          )}
                        </AnimatePresence>
                      </section>
                    </m.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* STEP 5: REVIEW & LAUNCH */}
            {currentStep === 5 && (
              <div className="space-y-5">
                <div>
                  <h1 className="text-display font-bold leading-tight text-ink">Review & Launch</h1>
                  <p className="mt-1 text-sm text-muted">Almost ready! Please review your community details before launching.</p>
                </div>
                {PreviewCard({ members: 0 })}
                {desc && <p className="text-sm leading-relaxed text-ink">{desc}</p>}
                <div className="flex items-center gap-3 rounded-card bg-surface p-4">
                  <span className={iconTile}>
                    <Sparkles />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-ink">Check-In Reward</p>
                    <p className="text-sm text-muted">
                      {enableCheckIn ? `${pointsPerCheckIn} points per check-in • ${milestones.length} milestone rewards` : 'Check-in rewards disabled'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-card bg-surface p-4">
                  <span className={iconTile}>
                    <ShieldCheck />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-ink">{rulesList.length} community rules</p>
                    <p className="truncate text-sm capitalize text-muted">{privacy.type} community</p>
                  </div>
                </div>
              </div>
            )}
          </m.div>
        </AnimatePresence>
      </div>

      {/* Bottom action bar */}
      <div className="flex shrink-0 gap-2 border-t border-divider bg-white px-4 pb-safe pt-3">
        <div className="flex w-full gap-2 pb-3">
          <Button variant="secondary" size="lg" onClick={handleBack} disabled={loading} icon={<ArrowLeft className="h-4 w-4" />} className="shrink-0">
            Back
          </Button>
          {currentStep < 5 ? (
            <Button size="lg" arrow className="flex-1" onClick={handleNext}>
              Next
            </Button>
          ) : (
            <Button
              size="lg"
              variant="accent"
              className="flex-1"
              haptics
              onClick={() => {
                void handleLaunchCommunity();
              }}
              loading={loading}
              disabled={loading}
              icon={<Rocket className="h-4 w-4" />}
            >
              Launch Community
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};
