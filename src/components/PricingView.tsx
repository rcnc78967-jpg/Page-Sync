import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowRight,
  BarChart3,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Flag,
  Infinity as InfinityIcon,
  Layers,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  MessageSquareText,
  Minus,
  Phone,
  Plus,
  Send,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Trash2,
  User,
  X,
  Zap,
} from 'lucide-react';
import { Google3D } from './Icons3D';
import { APP_CONTACT_EMAIL, APP_NAME } from '../lib/appVersion';
import {
  PLAN_PRESETS,
  type DeveloperContactConfig,
  type PlanTier,
  type UserLicense,
} from '../lib/licenseService';
import {
  RETURN_TO_PRICING_STORAGE_KEY,
  submitPackageOrder,
  type PackageOrder,
} from '../lib/ordersService';

type BillingCycleId = '1m' | '3m' | '6m' | '12m';
type PackageId = 'trial' | 'starter' | 'pro' | 'business' | 'agency';
type AddonId = 'extra_pages' | 'extra_messages' | 'setup_service';

interface BillingCycleConfig {
  id: BillingCycleId;
  label: string;
  paidMonths: number;
  bonusMonths: number;
  discountPct: number;
  promoBadge?: string;
}

interface PackageFeature {
  id: string;
  label: string;
  icon: 'chat' | 'bot' | 'comment' | 'inbox' | 'sla' | 'report' | 'cache' | 'export' | 'support';
  included: boolean;
  valueLabel?: string;
}

interface PricingPackage {
  id: PackageId;
  linkedTier: PlanTier;
  name: string;
  audience: string;
  monthlyPriceUsd: number;
  pagesLabel: string;
  messagesLabel: string;
  popular?: boolean;
  isFree?: boolean;
  features: PackageFeature[];
  extraCount: number;
}

interface PricingAddon {
  id: AddonId;
  name: string;
  description: string;
  priceUsd: number;
  billing: 'monthly' | 'once';
  icon: 'pages' | 'messages' | 'setup';
}

interface PersistedCartState {
  cycle: BillingCycleId;
  selectedPackageId: PackageId | null;
  addons: Record<AddonId, number>;
  contactName: string;
  contactEmail?: string;
  contactHandle: string;
  note: string;
}

interface PricingViewProps {
  userEmail: string;
  userDisplayName: string;
  license: UserLicense | null;
  isMasterDeveloper: boolean;
  developerConfig: DeveloperContactConfig | null;
  onBackToSettings?: () => void;
  embedded?: boolean;
  onSignInGoogle?: () => void;
  signingInGoogle?: boolean;
}

const CART_STORAGE_KEY = 'pagepulse_pricing_cart_v1';
const USD_TO_KHR = 4100;

const BILLING_CYCLES: BillingCycleConfig[] = [
  { id: '1m', label: '1 ខែ', paidMonths: 1, bonusMonths: 0, discountPct: 0 },
  {
    id: '3m',
    label: '3 ខែ',
    paidMonths: 3,
    bonusMonths: 1,
    discountPct: 0,
    promoBadge: '+1 Free',
  },
  {
    id: '6m',
    label: '6 ខែ',
    paidMonths: 6,
    bonusMonths: 0,
    discountPct: 10,
    promoBadge: '-10%',
  },
  {
    id: '12m',
    label: '12 ខែ',
    paidMonths: 12,
    bonusMonths: 3,
    discountPct: 0,
    promoBadge: '+3 Free',
  },
];

const PRICING_PACKAGES: PricingPackage[] = [
  {
    id: 'trial',
    linkedTier: 'trial',
    name: 'សាកល្បងឥតគិតថ្លៃ',
    audience: 'សាកល្បងមុខងារមូលដ្ឋាន 7 ថ្ងៃ',
    monthlyPriceUsd: 0,
    pagesLabel: String(PLAN_PRESETS.trial.maxPages),
    messagesLabel: '500',
    isFree: true,
    extraCount: 5,
    features: [
      { id: 'chat', label: 'Live Chat Real-time', icon: 'chat', included: true, valueLabel: '∞' },
      { id: 'sla', label: 'តាមដានអ្នកឆ្លើយតប', icon: 'sla', included: true, valueLabel: '∞' },
      { id: 'report', label: 'របាយការណ៍ប្រចាំថ្ងៃ', icon: 'report', included: true, valueLabel: '∞' },
      { id: 'bot', label: 'Chat Bot ច្រើនជំហាន', icon: 'bot', included: true, valueLabel: '500' },
      { id: 'comment', label: 'Auto Comment 24/7', icon: 'comment', included: false },
      { id: 'inbox', label: 'Auto Inbox Keyword', icon: 'inbox', included: false },
      { id: 'support', label: 'ជំនួយអាទិភាព Telegram', icon: 'support', included: false },
    ],
  },
  {
    id: 'starter',
    linkedTier: 'starter',
    name: 'កញ្ចប់ចាប់ផ្ដើម',
    audience: 'សម្រាប់ហាងទើបចាប់ផ្ដើម',
    monthlyPriceUsd: 10,
    pagesLabel: String(PLAN_PRESETS.starter.maxPages),
    messagesLabel: '2K',
    extraCount: 12,
    features: [
      { id: 'chat', label: 'Live Chat Real-time', icon: 'chat', included: true, valueLabel: '∞' },
      { id: 'bot', label: 'Chat Bot ច្រើនជំហាន', icon: 'bot', included: true, valueLabel: '2K' },
      { id: 'comment', label: 'Auto Comment 24/7', icon: 'comment', included: true, valueLabel: '∞' },
      { id: 'inbox', label: 'Auto Inbox Keyword', icon: 'inbox', included: true, valueLabel: '∞' },
      { id: 'sla', label: 'តាមដានអ្នកឆ្លើយតប', icon: 'sla', included: true, valueLabel: '∞' },
      { id: 'report', label: 'របាយការណ៍ប្រចាំថ្ងៃ', icon: 'report', included: true, valueLabel: '∞' },
      { id: 'support', label: 'ជំនួយអាទិភាព Telegram', icon: 'support', included: false },
    ],
  },
  {
    id: 'pro',
    linkedTier: 'pro',
    name: 'កញ្ចប់រីកចម្រើន',
    audience: 'ពេញនិយមសម្រាប់អាជីវកម្មលក់អនឡាញ',
    monthlyPriceUsd: 15,
    pagesLabel: String(PLAN_PRESETS.pro.maxPages),
    messagesLabel: '10K',
    popular: true,
    extraCount: 16,
    features: [
      { id: 'chat', label: 'Live Chat Real-time', icon: 'chat', included: true, valueLabel: '∞' },
      { id: 'bot', label: 'Chat Bot ច្រើនជំហាន', icon: 'bot', included: true, valueLabel: '10K' },
      { id: 'comment', label: 'Auto Comment 24/7', icon: 'comment', included: true, valueLabel: '∞' },
      { id: 'inbox', label: 'Auto Inbox Keyword', icon: 'inbox', included: true, valueLabel: '∞' },
      { id: 'sla', label: 'តាមដានអ្នកឆ្លើយតប', icon: 'sla', included: true, valueLabel: '∞' },
      { id: 'report', label: 'របាយការណ៍ & សង្ខេប', icon: 'report', included: true, valueLabel: '∞' },
      { id: 'support', label: 'ជំនួយអាទិភាព Telegram', icon: 'support', included: true, valueLabel: 'VIP' },
    ],
  },
  {
    id: 'business',
    linkedTier: 'business',
    name: 'កញ្ចប់អាជីវកម្ម',
    audience: 'សម្រាប់ក្រុមការងារ និងហាងច្រើនសាខា',
    monthlyPriceUsd: 25,
    pagesLabel: String(PLAN_PRESETS.business.maxPages),
    messagesLabel: '50K',
    extraCount: 18,
    features: [
      { id: 'chat', label: 'Live Chat Real-time', icon: 'chat', included: true, valueLabel: '∞' },
      { id: 'bot', label: 'Chat Bot ច្រើនជំហាន', icon: 'bot', included: true, valueLabel: '50K' },
      { id: 'comment', label: 'Auto Comment 24/7', icon: 'comment', included: true, valueLabel: '∞' },
      { id: 'inbox', label: 'Auto Inbox Keyword', icon: 'inbox', included: true, valueLabel: '∞' },
      { id: 'sla', label: 'តាមដានអ្នកឆ្លើយតប', icon: 'sla', included: true, valueLabel: '∞' },
      { id: 'report', label: 'របាយការណ៍ & Export', icon: 'report', included: true, valueLabel: '∞' },
      { id: 'support', label: 'ជំនួយអាទិភាព Telegram', icon: 'support', included: true, valueLabel: '24/7' },
    ],
  },
  {
    id: 'agency',
    linkedTier: 'developer',
    name: 'កញ្ចប់ឈានមុខ',
    audience: 'សម្រាប់ Agency និងទំហំធំពិសេស',
    monthlyPriceUsd: 45,
    pagesLabel: '50+',
    messagesLabel: '∞',
    extraCount: 20,
    features: [
      { id: 'chat', label: 'Live Chat Real-time', icon: 'chat', included: true, valueLabel: '∞' },
      { id: 'bot', label: 'Chat Bot ច្រើនជំហាន', icon: 'bot', included: true, valueLabel: '∞' },
      { id: 'comment', label: 'Auto Comment 24/7', icon: 'comment', included: true, valueLabel: '∞' },
      { id: 'inbox', label: 'Auto Inbox Keyword', icon: 'inbox', included: true, valueLabel: '∞' },
      { id: 'sla', label: 'តាមដានអ្នកឆ្លើយតប', icon: 'sla', included: true, valueLabel: '∞' },
      { id: 'cache', label: 'Rate Limit Shield', icon: 'cache', included: true, valueLabel: 'Max' },
      { id: 'support', label: 'ក្រុមបច្ចេកទេសផ្ទាល់', icon: 'support', included: true, valueLabel: '1:1' },
    ],
  },
];

const EXTRA_DETAILS_BY_PACKAGE: Record<PackageId, string[]> = {
  trial: [
    'សំឡេងជូនដំណឹង Chat ថ្មី (ខ្មែរ / អង់គ្លេស / កូរ៉េ)',
    'Cache ការពារ Meta API Rate Limit',
    'PWA ដំឡើងលើទូរស័ព្ទ & កុំព្យូទ័រ',
  ],
  starter: [
    'សំឡេងជូនដំណឹង Chat ថ្មី (ខ្មែរ / អង់គ្លេស / កូរ៉េ)',
    'Cache ការពារ Meta API Rate Limit',
    'កំណត់ត្រាមិន Reply (≥ 15 នាទី)',
    'PWA ដំឡើងលើទូរស័ព្ទ & កុំព្យូទ័រ',
  ],
  pro: [
    'សំឡេងជូនដំណឹង Chat ថ្មី (ខ្មែរ / អង់គ្លេស / កូរ៉េ)',
    'Cache ការពារ Meta API Rate Limit',
    'កំណត់ត្រាមិន Reply (≥ 15 នាទី)',
    'Multi-Page Chat Bot ចែករំលែករួម',
    'PWA ដំឡើងលើទូរស័ព្ទ & កុំព្យូទ័រ',
  ],
  business: [
    'សំឡេងជូនដំណឹង Chat ថ្មី (ខ្មែរ / អង់គ្លេស / កូរ៉េ)',
    'Cache & Priority Rate Limit Protection',
    'កំណត់ត្រាមិន Reply & របាយការណ៍សង្ខេប Page',
    'Multi-Page Chat Bot ចែករំលែករួម',
    'PWA ដំឡើងលើទូរស័ព្ទ & កុំព្យូទ័រ',
  ],
  agency: [
    'កំណត់ Quota Pages & សារតាមតម្រូវការពិសេស',
    'សំឡេងជូនដំណឹង Chat ថ្មី (ខ្មែរ / អង់គ្លេស / កូរ៉េ)',
    'Priority Rate Limit Shield & Dedicated Support',
    'ជំនួយតភ្ជាប់ Webhook & ដំឡើង Chat Bot',
    'PWA ដំឡើងលើទូរស័ព្ទ & កុំព្យូទ័រ',
  ],
};

const PRICING_ADDONS: PricingAddon[] = [
  {
    id: 'extra_pages',
    name: 'បន្ថែម Facebook Pages (+5 Pages)',
    description: 'ពង្រីកចំនួន Page ដែលភ្ជាប់បន្ថែមពីកញ្ចប់គោល',
    priceUsd: 5,
    billing: 'monthly',
    icon: 'pages',
  },
  {
    id: 'extra_messages',
    name: 'បន្ថែម Quota សារ (+10,000 សារ/ខែ)',
    description: 'សម្រាប់ Auto Comment & Auto Inbox ច្រើន',
    priceUsd: 5,
    billing: 'monthly',
    icon: 'messages',
  },
  {
    id: 'setup_service',
    name: 'ជំនួយដំឡើង & កំណត់ Bot (១ ដង)',
    description: 'រៀបចំ Keyword, Auto Comment និង Chat Bot ឱ្យរួចរាល់',
    priceUsd: 15,
    billing: 'once',
    icon: 'setup',
  },
];

function loadSavedCart(defaultName: string): PersistedCartState {
  const fallback: PersistedCartState = {
    cycle: '1m',
    selectedPackageId: 'pro',
    addons: {
      extra_pages: 0,
      extra_messages: 0,
      setup_service: 0,
    },
    contactName: defaultName,
    contactEmail: '',
    contactHandle: '',
    note: '',
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedCartState>;
    const validCycle = BILLING_CYCLES.some((c) => c.id === parsed.cycle)
      ? (parsed.cycle as BillingCycleId)
      : '1m';
    const validPkg =
      parsed.selectedPackageId === null ||
      PRICING_PACKAGES.some((p) => p.id === parsed.selectedPackageId)
        ? (parsed.selectedPackageId as PackageId | null)
        : 'pro';
    return {
      cycle: validCycle,
      selectedPackageId: validPkg,
      addons: {
        extra_pages: Math.max(0, Math.min(20, Number(parsed.addons?.extra_pages ?? 0) || 0)),
        extra_messages: Math.max(0, Math.min(20, Number(parsed.addons?.extra_messages ?? 0) || 0)),
        setup_service: Math.max(0, Math.min(5, Number(parsed.addons?.setup_service ?? 0) || 0)),
      },
      contactName: typeof parsed.contactName === 'string' && parsed.contactName.trim()
        ? parsed.contactName
        : defaultName,
      contactEmail: typeof parsed.contactEmail === 'string' ? parsed.contactEmail : '',
      contactHandle: typeof parsed.contactHandle === 'string' ? parsed.contactHandle : '',
      note: typeof parsed.note === 'string' ? parsed.note : '',
    };
  } catch {
    return fallback;
  }
}

function formatUsd(amount: number): string {
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`;
}

function formatKhr(usd: number): string {
  const khr = Math.round((usd * USD_TO_KHR) / 100) * 100;
  return `${khr.toLocaleString()} ៛`;
}

function FeatureIcon({ kind, included }: { kind: PackageFeature['icon']; included: boolean }) {
  const colorMap: Record<PackageFeature['icon'], string> = {
    chat: 'bg-sky-500/20 text-sky-300',
    bot: 'bg-violet-500/20 text-violet-300',
    comment: 'bg-teal-500/20 text-teal-300',
    inbox: 'bg-amber-500/20 text-amber-300',
    sla: 'bg-rose-500/20 text-rose-300',
    report: 'bg-emerald-500/20 text-emerald-300',
    cache: 'bg-cyan-500/20 text-cyan-300',
    export: 'bg-indigo-500/20 text-indigo-300',
    support: 'bg-fuchsia-500/20 text-fuchsia-300',
  };
  const cls = included ? colorMap[kind] : 'bg-slate-800/80 text-slate-500';
  return (
    <span
      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 group-hover/row:scale-110 ${cls}`}
    >
      {kind === 'chat' && <MessageSquareText className="w-3.5 h-3.5" />}
      {kind === 'bot' && <Bot className="w-3.5 h-3.5" />}
      {kind === 'comment' && <MessageCircle className="w-3.5 h-3.5" />}
      {kind === 'inbox' && <Zap className="w-3.5 h-3.5" />}
      {kind === 'sla' && <Clock className="w-3.5 h-3.5" />}
      {kind === 'report' && <BarChart3 className="w-3.5 h-3.5" />}
      {kind === 'cache' && <ShieldCheck className="w-3.5 h-3.5" />}
      {kind === 'export' && <Layers className="w-3.5 h-3.5" />}
      {kind === 'support' && <Sparkles className="w-3.5 h-3.5" />}
    </span>
  );
}

export function PricingView({
  userEmail,
  userDisplayName,
  license,
  isMasterDeveloper,
  developerConfig,
  onBackToSettings,
  embedded = false,
  onSignInGoogle,
  signingInGoogle = false,
}: PricingViewProps) {
  const isGuest = !userEmail.trim();
  const [cart, setCart] = useState<PersistedCartState>(() => loadSavedCart(userDisplayName));
  const [expandedCards, setExpandedCards] = useState<Record<PackageId, boolean>>({
    trial: false,
    starter: false,
    pro: false,
    business: false,
    agency: false,
  });
  const [exitingKeys, setExitingKeys] = useState<Record<string, boolean>>({});
  const [cartBumpKey, setCartBumpKey] = useState(0);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [submittedOrder, setSubmittedOrder] = useState<PackageOrder | null>(null);
  const [submittedSummaryText, setSubmittedSummaryText] = useState<string>('');
  const [copiedOrderCode, setCopiedOrderCode] = useState(false);
  const [showAuthGateModal, setShowAuthGateModal] = useState(false);
  const cartSectionRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!showAuthGateModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowAuthGateModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showAuthGateModal]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage errors
    }
  }, [cart]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 2600);
  };

  const activeCycle =
    BILLING_CYCLES.find((c) => c.id === cart.cycle) ?? BILLING_CYCLES[0];
  const activeCycleIndex = BILLING_CYCLES.findIndex((c) => c.id === activeCycle.id);

  const selectedPackage = useMemo(
    () => PRICING_PACKAGES.find((p) => p.id === cart.selectedPackageId) ?? null,
    [cart.selectedPackageId],
  );

  const pricing = useMemo(() => {
    const pkgBase = selectedPackage
      ? selectedPackage.monthlyPriceUsd * activeCycle.paidMonths
      : 0;
    const pkgDiscount =
      selectedPackage && activeCycle.discountPct > 0
        ? Number(((pkgBase * activeCycle.discountPct) / 100).toFixed(2))
        : 0;
    const pkgFinal = Math.max(0, pkgBase - pkgDiscount);

    const monthlyAddonsSubtotal = PRICING_ADDONS.filter((a) => a.billing === 'monthly').reduce(
      (sum, a) => sum + a.priceUsd * (cart.addons[a.id] ?? 0) * activeCycle.paidMonths,
      0,
    );
    const onceAddonsSubtotal = PRICING_ADDONS.filter((a) => a.billing === 'once').reduce(
      (sum, a) => sum + a.priceUsd * (cart.addons[a.id] ?? 0),
      0,
    );
    const subtotalBeforeDiscount = pkgBase + monthlyAddonsSubtotal + onceAddonsSubtotal;
    const totalUsd = Number((pkgFinal + monthlyAddonsSubtotal + onceAddonsSubtotal).toFixed(2));
    const totalMonthsGranted =
      selectedPackage && !selectedPackage.isFree
        ? activeCycle.paidMonths + activeCycle.bonusMonths
        : selectedPackage?.isFree
          ? 0
          : 0;

    return {
      pkgBase,
      pkgDiscount,
      pkgFinal,
      monthlyAddonsSubtotal,
      onceAddonsSubtotal,
      subtotalBeforeDiscount,
      totalUsd,
      totalMonthsGranted,
    };
  }, [selectedPackage, activeCycle, cart.addons]);

  const activeAddonEntries = useMemo(
    () =>
      PRICING_ADDONS.filter((a) => (cart.addons[a.id] ?? 0) > 0).map((addon) => ({
        addon,
        qty: cart.addons[addon.id] ?? 0,
      })),
    [cart.addons],
  );

  const totalCartItems = (selectedPackage ? 1 : 0) + activeAddonEntries.length;

  const bumpCart = () => setCartBumpKey((k) => k + 1);

  const handleSelectPackage = (pkg: PricingPackage) => {
    setFormError(null);
    setCart((prev) => ({ ...prev, selectedPackageId: pkg.id }));
    bumpCart();
    showToast(`បានដាក់ «${pkg.name}» ចូលកន្ត្រក`);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      cartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleCycleChange = (cycleId: BillingCycleId) => {
    setCart((prev) => ({ ...prev, cycle: cycleId }));
    bumpCart();
  };

  const handleAdjustAddon = (addonId: AddonId, delta: number) => {
    const limit = addonId === 'setup_service' ? 5 : 20;
    const currentQty = cart.addons[addonId] ?? 0;
    const nextQty = Math.max(0, Math.min(limit, currentQty + delta));
    if (nextQty === currentQty) return;
    if (nextQty === 0) {
      setExitingKeys((prev) => ({ ...prev, [addonId]: true }));
      window.setTimeout(() => {
        setCart((prev) => ({
          ...prev,
          addons: { ...prev.addons, [addonId]: 0 },
        }));
        setExitingKeys((prev) => {
          const copy = { ...prev };
          delete copy[addonId];
          return copy;
        });
        bumpCart();
      }, 210);
      return;
    }
    setCart((prev) => ({
      ...prev,
      addons: { ...prev.addons, [addonId]: nextQty },
    }));
    bumpCart();
  };

  const handleRemovePackage = () => {
    setExitingKeys((prev) => ({ ...prev, main_pkg: true }));
    window.setTimeout(() => {
      setCart((prev) => ({ ...prev, selectedPackageId: null }));
      setExitingKeys((prev) => {
        const copy = { ...prev };
        delete copy.main_pkg;
        return copy;
      });
      bumpCart();
    }, 210);
  };

  const handleClearCart = () => {
    if (totalCartItems === 0) return;
    const nextExit: Record<string, boolean> = {};
    if (selectedPackage) nextExit.main_pkg = true;
    for (const entry of activeAddonEntries) nextExit[entry.addon.id] = true;
    setExitingKeys(nextExit);
    window.setTimeout(() => {
      setCart((prev) => ({
        ...prev,
        selectedPackageId: null,
        addons: {
          extra_pages: 0,
          extra_messages: 0,
          setup_service: 0,
        },
      }));
      setExitingKeys({});
      setFormError(null);
      bumpCart();
      showToast('បានសម្អាតកន្ត្រកទំនិញ');
    }, 210);
  };

  const orderSummaryText = useMemo(() => {
    const lines: string[] = [
      `ការបញ្ជាទិញកញ្ចប់ ${APP_NAME}`,
      `────────────────`,
    ];
    if (selectedPackage) {
      const cycleLine = selectedPackage.isFree
        ? 'សាកល្បង 7 ថ្ងៃ'
        : `${activeCycle.label}${activeCycle.bonusMonths > 0 ? ` (+${activeCycle.bonusMonths} ខែឥតគិតថ្លៃ = ${pricing.totalMonthsGranted} ខែ)` : activeCycle.discountPct > 0 ? ` (បញ្ចុះ ${activeCycle.discountPct}%)` : ''}`;
      lines.push(`កញ្ចប់: ${selectedPackage.name} (${cycleLine}) — ${formatUsd(pricing.pkgFinal)}`);
      lines.push(`ទំហំ: ${selectedPackage.pagesLabel} Pages · ${selectedPackage.messagesLabel} សារ/ខែ`);
    }
    for (const { addon, qty } of activeAddonEntries) {
      const lineTotal =
        addon.billing === 'monthly'
          ? addon.priceUsd * qty * activeCycle.paidMonths
          : addon.priceUsd * qty;
      lines.push(
        `បន្ថែម: ${addon.name} ×${qty}${addon.billing === 'monthly' ? ` (${activeCycle.paidMonths} ខែ)` : ''} — ${formatUsd(lineTotal)}`,
      );
    }
    if (pricing.pkgDiscount > 0) {
      lines.push(`បញ្ចុះតម្លៃ: -${formatUsd(pricing.pkgDiscount)}`);
    }
    lines.push(`សរុបទឹកប្រាក់: ${formatUsd(pricing.totalUsd)} (ប្រហែល ${formatKhr(pricing.totalUsd)})`);
    lines.push(`────────────────`);
    const effectiveEmail = (userEmail || cart.contactEmail || '').trim();
    lines.push(`ឈ្មោះ: ${cart.contactName.trim() || userDisplayName || '—'}`);
    lines.push(`Gmail គណនី: ${effectiveEmail || '—'}`);
    lines.push(`ទំនាក់ទំនង: ${cart.contactHandle.trim() || '—'}`);
    if (cart.note.trim()) lines.push(`ចំណាំ: ${cart.note.trim()}`);
    return lines.join('\n');
  }, [
    selectedPackage,
    activeCycle,
    pricing,
    activeAddonEntries,
    cart.contactName,
    cart.contactEmail,
    cart.contactHandle,
    cart.note,
    userDisplayName,
    userEmail,
  ]);

  const telegramBaseUrl = developerConfig?.telegramUrl?.trim() ?? '';
  const telegramHandle = developerConfig?.telegramHandle?.trim() ?? '';
  const orderHref = useMemo(() => {
    if (telegramBaseUrl) {
      const sep = telegramBaseUrl.includes('?') ? '&' : '?';
      return `${telegramBaseUrl}${sep}text=${encodeURIComponent(orderSummaryText)}`;
    }
    return `mailto:${APP_CONTACT_EMAIL}?subject=${encodeURIComponent(
      `បញ្ជាទិញ ${APP_NAME} - ${selectedPackage?.name || 'Custom'}`,
    )}&body=${encodeURIComponent(orderSummaryText)}`;
  }, [telegramBaseUrl, orderSummaryText, selectedPackage]);

  const copySummaryToClipboard = async (): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(orderSummaryText);
      setCopiedSummary(true);
      showToast('បានចម្លងវិក្កយបត្ររួចរាល់!');
      window.setTimeout(() => setCopiedSummary(false), 2000);
      return true;
    } catch {
      return false;
    }
  };

  const openGoogleSignInGate = () => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
      window.localStorage.setItem(RETURN_TO_PRICING_STORAGE_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
    setFormError('សូមភ្ជាប់គណនី Google ជាមុនសិន ទើបអាចដាក់ស្នើទិញកញ្ចប់បាន។');
    setShowAuthGateModal(true);
  };

  const handleProceedToGoogleSignIn = () => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
      window.localStorage.setItem(RETURN_TO_PRICING_STORAGE_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
    if (onSignInGoogle) {
      onSignInGoogle();
    } else {
      setShowAuthGateModal(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleCheckoutLinkClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (totalCartItems === 0) {
      e.preventDefault();
      setFormError('សូមជ្រើសរើសកញ្ចប់ ឬមុខងារបន្ថែមយ៉ាងតិច ១ ជាមុនសិន។');
      return;
    }
    if (isGuest) {
      e.preventDefault();
      openGoogleSignInGate();
      return;
    }
    if (!cart.contactName.trim() || !cart.contactHandle.trim()) {
      e.preventDefault();
      setFormError('សូមបំពេញឈ្មោះទំនាក់ទំនង និងលេខទូរស័ព្ទ ឬ Telegram Username របស់អ្នក។');
      return;
    }
    setFormError(null);
    void copySummaryToClipboard();
    if (!submittedOrder && !submittingOrder) {
      void submitCurrentOrder({ silent: false, skipClipboard: true });
    }
  };

  const submitCurrentOrder = async (opts?: { silent?: boolean; skipClipboard?: boolean }) => {
    if (totalCartItems === 0) {
      setFormError('សូមជ្រើសរើសកញ្ចប់ ឬមុខងារបន្ថែមយ៉ាងតិច ១ ជាមុនសិន។');
      return;
    }
    if (isGuest) {
      openGoogleSignInGate();
      return;
    }
    const cleanName = cart.contactName.trim();
    const cleanContact = cart.contactHandle.trim();
    const effectiveEmail = userEmail.trim().toLowerCase();
    if (cleanName.length < 2) {
      setFormError('សូមបញ្ចូលឈ្មោះទំនាក់ទំនងឱ្យបានត្រឹមត្រូវ។');
      return;
    }
    if (cleanContact.length < 3) {
      setFormError('សូមបំពេញលេខទូរស័ព្ទ ឬ Telegram Username របស់អ្នក។');
      return;
    }
    setFormError(null);
    setSubmittingOrder(true);
    try {
      const res = await submitPackageOrder({
        customerName: cleanName,
        customerEmail: effectiveEmail,
        customerContact: cleanContact,
        note: cart.note.trim(),
        packageId: selectedPackage?.id ?? null,
        billingCycle: activeCycle.id,
        addons: cart.addons,
      });
      if (!res.ok || !res.order) {
        if (res.requireAuth) {
          openGoogleSignInGate();
          return;
        }
        if (!opts?.silent) {
          setFormError(res.error || 'មិនអាចផ្ញើការបញ្ជាទិញបានទេ។');
        }
        return;
      }
      const snapshotSummary = orderSummaryText;
      setSubmittedOrder(res.order);
      setSubmittedSummaryText(snapshotSummary);

      // Clear all cart items & form inputs immediately after successful submission
      setCart((prev) => ({
        ...prev,
        selectedPackageId: null,
        addons: {
          extra_pages: 0,
          extra_messages: 0,
          setup_service: 0,
        },
        contactName: '',
        contactEmail: '',
        contactHandle: '',
        note: '',
      }));
      setExitingKeys({});
      setFormError(null);
      bumpCart();
      try {
        window.localStorage.removeItem(CART_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }

      if (!opts?.silent) {
        showToast(`បានផ្ញើសំណើ ${res.order.orderCode} ទៅ Key Developer រួចរាល់!`);
        if (!opts?.skipClipboard) {
          try {
            await navigator.clipboard.writeText(
              `លេខកូដបញ្ជាទិញ: ${res.order.orderCode}\n${snapshotSummary}`,
            );
          } catch {
            // Ignore clipboard denial
          }
        }
      }
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleCopyOrderCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedOrderCode(true);
      showToast(`បានចម្លងលេខកូដ ${code}`);
      window.setTimeout(() => setCopiedOrderCode(false), 1800);
    } catch {
      // Ignore clipboard denial
    }
  };

  const submittedTelegramHref = useMemo(() => {
    if (!submittedOrder) return orderHref;
    const summary = submittedSummaryText || orderSummaryText;
    const msg = `លេខកូដបញ្ជាទិញ: ${submittedOrder.orderCode}\n${summary}`;
    if (telegramBaseUrl) {
      const sep = telegramBaseUrl.includes('?') ? '&' : '?';
      return `${telegramBaseUrl}${sep}text=${encodeURIComponent(msg)}`;
    }
    return `mailto:${APP_CONTACT_EMAIL}?subject=${encodeURIComponent(
      `បញ្ជាទិញ ${APP_NAME} ${submittedOrder.orderCode}`,
    )}&body=${encodeURIComponent(msg)}`;
  }, [submittedOrder, submittedSummaryText, orderHref, orderSummaryText, telegramBaseUrl]);

  const currentTier: PlanTier = isMasterDeveloper
    ? 'developer'
    : license?.planTier ?? 'trial';

  const getEffectiveMonthlyDisplay = (pkg: PricingPackage): string => {
    if (pkg.isFree) return '$0';
    const rawTotal = pkg.monthlyPriceUsd * activeCycle.paidMonths;
    const discountedTotal =
      activeCycle.discountPct > 0
        ? rawTotal * (1 - activeCycle.discountPct / 100)
        : rawTotal;
    const totalMonths = activeCycle.paidMonths + activeCycle.bonusMonths;
    const effective = discountedTotal / totalMonths;
    return Number.isInteger(effective) ? `$${effective}` : `$${effective.toFixed(1)}`;
  };

  return (
    <div
      id="pricing-section"
      className={
        embedded
          ? 'relative text-slate-100'
          : 'pp-pricing-stage relative rounded-2xl overflow-hidden border border-slate-800/80 text-slate-100 shadow-2xl'
      }
    >
      {/* Animated ambient aurora backdrop */}
      {!embedded && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          <div className="pp-pricing-grid-overlay absolute inset-0" />
          <div className="pp-aurora-orb-a absolute -top-28 left-1/4 w-[28rem] h-[28rem] rounded-full bg-teal-500/20 blur-3xl" />
          <div className="pp-aurora-orb-b absolute top-1/3 -right-24 w-[26rem] h-[26rem] rounded-full bg-sky-500/16 blur-3xl" />
          <div className="pp-aurora-orb-c absolute -bottom-24 left-10 w-[26rem] h-[26rem] rounded-full bg-indigo-500/20 blur-3xl" />
        </div>
      )}

      <div
        className={
          embedded
            ? 'relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16'
            : 'relative z-10 px-4 sm:px-6 lg:px-8 py-8 sm:py-10 lg:py-12'
        }
      >
        {/* Top contextual row */}
        <div className="flex items-center justify-between gap-3 mb-6">
          <div className="text-xs text-slate-300 flex items-center gap-2 min-w-0">
            <span className="truncate">{APP_NAME}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-teal-300 whitespace-nowrap">ទិញកញ្ចប់សេវាកម្ម</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onBackToSettings && (
              <button
                type="button"
                onClick={onBackToSettings}
                className="pp-btn-shine px-3 py-1.5 rounded-lg text-xs font-medium text-slate-200 bg-slate-900/70 border border-slate-700/80 hover:border-teal-400/50 hover:text-white whitespace-nowrap"
              >
                ការកំណត់
              </button>
            )}
            {isGuest && onSignInGoogle && (
              <button
                type="button"
                onClick={onSignInGoogle}
                className="pp-btn-shine pp-outline-btn px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap hidden sm:inline-flex"
              >
                ចូលប្រើដោយ Google
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                cartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }
              className="pp-btn-shine inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-950 pp-glow-btn whitespace-nowrap"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>កន្ត្រក</span>
              <span
                key={cartBumpKey}
                className="pp-cart-bump inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-md bg-slate-950/20 text-[11px] font-bold font-mono tabular-nums"
              >
                {totalCartItems}
              </span>
            </button>
          </div>
        </div>

        {/* Hero Heading & Animated Billing Cycle Switcher */}
        <header className="text-center max-w-2xl mx-auto mb-9 sm:mb-11">
          <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-white [text-wrap:balance]">
            តម្លៃ និងច្បាស់លាស់
          </h1>
          <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed">
            ចាប់ផ្ដើមដោយសាកល្បងឥតគិតថ្លៃ 7 ថ្ងៃ — ដំឡើងកញ្ចប់ពេលអាជីវកម្មរីកចម្រើន
          </p>

          <div className="mt-7 inline-flex relative p-1 rounded-full bg-slate-900/90 border border-slate-700/80 shadow-xl">
            {/* Sliding active pill thumb */}
            <div
              aria-hidden="true"
              className="absolute top-1 bottom-1 left-1 rounded-full pp-glow-btn transition-transform duration-300 ease-out"
              style={{
                width: 'calc((100% - 8px) / 4)',
                transform: `translate3d(${activeCycleIndex * 100}%, 0, 0)`,
              }}
            />
            {BILLING_CYCLES.map((cycle) => {
              const isSelected = cycle.id === activeCycle.id;
              return (
                <button
                  key={cycle.id}
                  type="button"
                  onClick={() => handleCycleChange(cycle.id)}
                  className={`relative z-10 w-[74px] sm:w-[86px] py-2 rounded-full text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isSelected ? 'text-slate-950' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {cycle.promoBadge && (
                    <span
                      className={`absolute -top-3 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full text-[9px] font-bold tracking-tight leading-none whitespace-nowrap shadow-md transition-transform duration-200 ${
                        isSelected
                          ? 'bg-orange-500 text-white scale-105'
                          : 'bg-amber-500 text-slate-950'
                      }`}
                    >
                      {cycle.promoBadge}
                    </span>
                  )}
                  <span>{cycle.label}</span>
                </button>
              );
            })}
          </div>
        </header>

        {/* 5-Column Pricing Cards Grid (inspired by reference screenshot) */}
        <section
          aria-label="កញ្ចប់សេវាកម្ម"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4 lg:gap-4 items-stretch"
        >
          {PRICING_PACKAGES.map((pkg, idx) => {
            const isInCart = cart.selectedPackageId === pkg.id;
            const isCurrentPlan = !isMasterDeveloper && currentTier === pkg.linkedTier;
            const isExpanded = expandedCards[pkg.id];
            const extraList = EXTRA_DETAILS_BY_PACKAGE[pkg.id];
            const displayPrice = getEffectiveMonthlyDisplay(pkg);
            const totalForCycle = pkg.monthlyPriceUsd * activeCycle.paidMonths;
            const finalForCycle =
              activeCycle.discountPct > 0
                ? totalForCycle * (1 - activeCycle.discountPct / 100)
                : totalForCycle;

            return (
              <article
                key={pkg.id}
                style={{ '--stagger': idx } as CSSProperties}
                className={`pp-plan-card relative flex flex-col rounded-2xl p-4 sm:p-5 border ${
                  pkg.popular
                    ? 'pp-plan-featured border-teal-400/75'
                    : isInCart
                      ? 'bg-slate-900/90 border-teal-400/60 shadow-lg shadow-teal-950/50'
                      : 'bg-slate-900/65 border-slate-800/90'
                }`}
              >
                {pkg.popular && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 text-white text-[11px] font-bold shadow-lg shadow-orange-950/50 whitespace-nowrap flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    <span>ពេញនិយមបំផុត</span>
                  </div>
                )}

                <div className="flex items-start justify-between gap-2 min-h-[28px]">
                  <h2 className="text-sm sm:text-base font-bold text-white leading-snug">
                    {pkg.name}
                  </h2>
                  {isCurrentPlan && (
                    <span className="text-[10px] font-semibold text-teal-300 whitespace-nowrap shrink-0">
                      កញ្ចប់បច្ចុប្បន្ន
                    </span>
                  )}
                </div>

                {/* Price Display with pop animation on cycle change */}
                <div className="mt-3 mb-4 min-h-[62px]">
                  <div
                    key={`${pkg.id}-${activeCycle.id}`}
                    className="pp-price-pop flex items-baseline gap-1.5"
                  >
                    <span className="text-3xl sm:text-[34px] font-extrabold text-white tracking-tight font-mono tabular-nums">
                      {displayPrice}
                    </span>
                    <span className="text-xs text-slate-400 whitespace-nowrap">
                      {pkg.isFree ? '/ 7 ថ្ងៃ' : '/ ខែ'}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums min-h-[16px]">
                    {pkg.isFree
                      ? pkg.audience
                      : activeCycle.id === '1m'
                        ? `បង់ ${formatUsd(pkg.monthlyPriceUsd)} ក្នុង 1 ខែ`
                        : `សរុប ${formatUsd(finalForCycle)} · ប្រើបាន ${activeCycle.paidMonths + activeCycle.bonusMonths} ខែ`}
                  </p>
                </div>

                {/* 3 Quota Highlight Tiles (exact visual motif from reference screenshot) */}
                <div className="grid grid-cols-3 gap-2 mb-4">
                  <div className="rounded-xl bg-gradient-to-b from-indigo-500/20 to-indigo-950/35 border border-indigo-400/25 p-2.5 text-center transition-transform duration-200 hover:-translate-y-0.5">
                    <div className="w-7 h-7 mx-auto rounded-lg bg-indigo-500/30 text-indigo-200 flex items-center justify-center mb-1.5">
                      <Flag className="w-3.5 h-3.5" />
                    </div>
                    <div className="text-lg font-bold text-white font-mono tabular-nums leading-none">
                      {pkg.pagesLabel}
                    </div>
                    <div className="mt-1 text-[10px] text-slate-300 leading-tight">
                      ផេក Facebook
                    </div>
                  </div>
                  <div className="rounded-xl bg-gradient-to-b from-blue-500/20 to-blue-950/35 border border-blue-400/25 p-2.5 text-center transition-transform duration-200 hover:-translate-y-0.5">
                    <div className="w-7 h-7 mx-auto rounded-lg bg-blue-500/30 text-blue-200 flex items-center justify-center mb-1.5">
                      <MessageSquareText className="w-3.5 h-3.5" />
                    </div>
                    <div className="text-lg font-bold text-white font-mono tabular-nums leading-none">
                      {pkg.messagesLabel}
                    </div>
                    <div className="mt-1 text-[10px] text-slate-300 leading-tight">
                      សារ/ខែ
                    </div>
                  </div>
                  <div className="rounded-xl bg-gradient-to-b from-cyan-500/22 to-teal-950/35 border border-teal-400/28 p-2.5 text-center transition-transform duration-200 hover:-translate-y-0.5">
                    <div className="w-7 h-7 mx-auto rounded-lg bg-cyan-500/30 text-cyan-200 flex items-center justify-center mb-1.5">
                      <Clock className="w-3.5 h-3.5" />
                    </div>
                    <div className="text-lg font-bold text-white font-mono tabular-nums leading-none">
                      {pkg.isFree ? '7d' : `${activeCycle.paidMonths + activeCycle.bonusMonths}m`}
                    </div>
                    <div className="mt-1 text-[10px] text-slate-300 leading-tight">
                      {pkg.isFree ? 'សាកល្បង' : 'សុពលភាព'}
                    </div>
                  </div>
                </div>

                {/* Features Heading */}
                <div className="flex items-center gap-2 text-[11px] font-medium text-slate-400 mb-3">
                  <span className="whitespace-nowrap">មុខងារសំខាន់</span>
                  <span className="h-px flex-1 bg-slate-800" aria-hidden="true" />
                </div>

                {/* Features Matrix */}
                <ul className="space-y-2.5 flex-1">
                  {pkg.features.map((feat) => (
                    <li
                      key={feat.id}
                      className={`group/row flex items-center justify-between gap-2 text-xs ${
                        feat.included ? 'text-slate-100' : 'text-slate-500'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FeatureIcon kind={feat.icon} included={feat.included} />
                        <span className="truncate">{feat.label}</span>
                      </div>
                      {feat.included ? (
                        <span className="text-[11px] font-bold text-teal-300 font-mono tabular-nums shrink-0 flex items-center">
                          {feat.valueLabel === '∞' ? (
                            <InfinityIcon className="w-3.5 h-3.5" />
                          ) : (
                            feat.valueLabel
                          )}
                        </span>
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      )}
                    </li>
                  ))}
                </ul>

                {/* Expandable Extra Details */}
                <div className="mt-4 pt-3 border-t border-slate-800/80">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedCards((prev) => ({ ...prev, [pkg.id]: !prev[pkg.id] }))
                    }
                    className="w-full inline-flex items-center justify-center gap-1 text-[11px] font-semibold text-teal-300 hover:text-teal-200 transition-colors py-1"
                  >
                    <span>
                      {isExpanded ? 'បង្រួមវិញ' : `មើលលម្អិតទាំងអស់ (+${extraList.length})`}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-200 ${
                        isExpanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isExpanded && (
                    <ul className="pp-cart-item-in mt-2 space-y-1.5 text-[11px] text-slate-300 pb-1">
                      {extraList.map((line) => (
                        <li key={line} className="flex items-start gap-1.5">
                          <Check className="w-3 h-3 text-teal-400 mt-0.5 shrink-0" />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Primary CTA Button */}
                <button
                  type="button"
                  onClick={() => handleSelectPackage(pkg)}
                  className={`pp-btn-shine group/btn mt-3 w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap ${
                    pkg.popular || isInCart
                      ? 'pp-glow-btn text-slate-950'
                      : 'pp-outline-btn'
                  }`}
                >
                  {isInCart ? (
                    <>
                      <Check className="w-4 h-4 shrink-0" />
                      <span>បានជ្រើសរើស</span>
                    </>
                  ) : (
                    <>
                      <span>{pkg.popular ? 'ជ្រើសកញ្ចប់នេះ' : 'ជ្រើសរើសកញ្ចប់'}</span>
                      <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-200 group-hover/btn:translate-x-1" />
                    </>
                  )}
                </button>
              </article>
            );
          })}
        </section>

        {/* Bottom Split: Optional Add-ons + Animated Form Cart */}
        <section
          ref={cartSectionRef}
          id="pp-form-cart"
          className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
        >
          {/* Left Column: Add-ons & Trust Guarantees */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            <div className="pp-cart-surface rounded-2xl p-5 sm:p-6 border border-slate-800/80 flex-1 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-white">
                    មុខងារបន្ថែម (Add-ons)
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    ចុចបន្ថែមចូលកន្ត្រកបានភ្លាមៗតាមតម្រូវការអាជីវកម្ម
                  </p>
                </div>
                <Plus className="w-5 h-5 text-teal-400 shrink-0" />
              </div>

              <div className="space-y-3 flex-1">
                {PRICING_ADDONS.map((addon, idx) => {
                  const qty = cart.addons[addon.id] ?? 0;
                  return (
                    <div
                      key={addon.id}
                      style={{ '--stagger': idx } as CSSProperties}
                      className={`pp-addon-card pp-cart-item-in rounded-xl p-3.5 border flex items-center justify-between gap-3 ${
                        qty > 0
                          ? 'bg-teal-500/12 border-teal-400/50 shadow-md shadow-teal-950/35'
                          : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            qty > 0
                              ? 'bg-teal-400/25 text-teal-200'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {addon.icon === 'pages' && <Flag className="w-4 h-4" />}
                          {addon.icon === 'messages' && <MessageSquareText className="w-4 h-4" />}
                          {addon.icon === 'setup' && <Zap className="w-4 h-4" />}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-semibold text-white truncate">
                            {addon.name}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                            {addon.description}
                          </div>
                          <div className="text-xs font-bold text-teal-300 mt-1 font-mono tabular-nums">
                            +{formatUsd(addon.priceUsd)}
                            <span className="text-slate-400 font-normal">
                              {addon.billing === 'monthly' ? ' / ខែ' : ' (ម្ដង)'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {qty === 0 ? (
                        <button
                          type="button"
                          onClick={() => handleAdjustAddon(addon.id, 1)}
                          className="pp-btn-shine pp-outline-btn px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>បន្ថែម</span>
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 rounded-lg bg-slate-950/70 border border-teal-400/40 p-1 shrink-0">
                          <button
                            type="button"
                            aria-label={`ដក ${addon.name}`}
                            onClick={() => handleAdjustAddon(addon.id, -1)}
                            className="pp-qty-btn w-7 h-7 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 flex items-center justify-center"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span
                            key={`${addon.id}-${qty}`}
                            className="pp-price-pop min-w-5 text-center text-xs font-bold text-white font-mono tabular-nums"
                          >
                            {qty}
                          </span>
                          <button
                            type="button"
                            aria-label={`បន្ថែម ${addon.name}`}
                            onClick={() => handleAdjustAddon(addon.id, 1)}
                            className="pp-qty-btn w-7 h-7 rounded-md bg-teal-400 hover:bg-teal-300 text-slate-950 flex items-center justify-center"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-5 pt-4 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px] text-slate-300">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-teal-400 shrink-0" />
                  <span>ដំណើរការភ្លាមក្រោយបញ្ជាក់</span>
                </div>
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>អាចប្ដូរឬដំឡើងកញ្ចប់បានគ្រប់ពេល</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Interactive Form Cart & Checkout */}
          <div className="lg:col-span-7 pp-cart-surface rounded-2xl p-5 sm:p-6 border border-teal-400/25 flex flex-col">
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-teal-400/18 border border-teal-400/35 text-teal-300 flex items-center justify-center shrink-0">
                  <ShoppingCart className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-bold text-white truncate">
                    កន្ត្រក & ទម្រង់បញ្ជាទិញ
                  </h2>
                  <p className="text-xs text-slate-400">
                    ពិនិត្យតម្លៃសរុប និងផ្ញើទៅ Developer តាម Telegram
                  </p>
                </div>
              </div>
              {totalCartItems > 0 && (
                <button
                  type="button"
                  onClick={handleClearCart}
                  className="pp-btn-shine inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-rose-300 bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/20 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>សម្អាត</span>
                </button>
              )}
            </div>

            {/* Animated Cart Items */}
            <div className="mt-4 space-y-2.5 min-h-[96px]">
              {totalCartItems === 0 ? (
                <div className="pp-cart-item-in rounded-xl border border-dashed border-slate-700/80 bg-slate-900/40 p-6 text-center">
                  <ShoppingCart className="w-7 h-7 text-slate-500 mx-auto mb-2" />
                  <p className="text-xs sm:text-sm text-slate-300 font-medium">
                    កន្ត្រកទំនិញរបស់អ្នកនៅទទេ
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    សូមជ្រើសរើសកញ្ចប់សេវាកម្មខាងលើ ឬបន្ថែម Add-ons
                  </p>
                </div>
              ) : (
                <>
                  {selectedPackage && (
                    <div
                      key={`pkg-${selectedPackage.id}-${activeCycle.id}`}
                      className={`pp-cart-item-glow rounded-xl p-3.5 border border-teal-400/35 bg-teal-500/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                        exitingKeys.main_pkg ? 'pp-cart-item-exit' : 'pp-cart-item-in'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-white">
                            {selectedPackage.name}
                          </span>
                          <span className="text-[11px] text-teal-300">
                            · {selectedPackage.isFree ? '7 ថ្ងៃ' : activeCycle.label}
                            {!selectedPackage.isFree && activeCycle.bonusMonths > 0
                              ? ` (+${activeCycle.bonusMonths} Free)`
                              : !selectedPackage.isFree && activeCycle.discountPct > 0
                                ? ` (-${activeCycle.discountPct}%)`
                                : ''}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-300 mt-1 font-mono tabular-nums">
                          {selectedPackage.pagesLabel} Pages · {selectedPackage.messagesLabel} សារ/ខែ
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          {pricing.pkgDiscount > 0 && (
                            <div className="text-[10px] text-slate-400 line-through font-mono tabular-nums">
                              {formatUsd(pricing.pkgBase)}
                            </div>
                          )}
                          <div className="text-sm font-extrabold text-teal-200 font-mono tabular-nums">
                            {formatUsd(pricing.pkgFinal)}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label="ដកកញ្ចប់ចេញ"
                          onClick={handleRemovePackage}
                          className="pp-qty-btn w-8 h-8 rounded-lg bg-slate-900/70 border border-slate-700 hover:border-rose-400/60 hover:text-rose-300 text-slate-400 flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {activeAddonEntries.map(({ addon, qty }, idx) => {
                    const lineTotal =
                      addon.billing === 'monthly'
                        ? addon.priceUsd * qty * activeCycle.paidMonths
                        : addon.priceUsd * qty;
                    return (
                      <div
                        key={addon.id}
                        style={{ '--stagger': idx + 1 } as CSSProperties}
                        className={`pp-cart-item-glow rounded-xl p-3 border border-slate-700/80 bg-slate-900/65 flex items-center justify-between gap-3 ${
                          exitingKeys[addon.id] ? 'pp-cart-item-exit' : 'pp-cart-item-in'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-semibold text-white truncate">
                            {addon.name}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                            {qty} × {formatUsd(addon.priceUsd)}
                            {addon.billing === 'monthly' ? ` × ${activeCycle.paidMonths} ខែ` : ' (ម្ដង)'}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-950/70 border border-slate-700/80 p-0.5">
                            <button
                              type="button"
                              aria-label={`ដក ${addon.name}`}
                              onClick={() => handleAdjustAddon(addon.id, -1)}
                              className="pp-qty-btn w-6 h-6 rounded-md hover:bg-slate-800 text-slate-200 flex items-center justify-center"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="min-w-5 text-center text-xs font-bold text-white font-mono tabular-nums">
                              {qty}
                            </span>
                            <button
                              type="button"
                              aria-label={`បន្ថែម ${addon.name}`}
                              onClick={() => handleAdjustAddon(addon.id, 1)}
                              className="pp-qty-btn w-6 h-6 rounded-md hover:bg-slate-800 text-teal-300 flex items-center justify-center"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                          <span className="min-w-[44px] text-right text-xs font-bold text-white font-mono tabular-nums">
                            {formatUsd(lineTotal)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>

            {/* Checkout Contact Form */}
            <div className="mt-5 pt-4 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 flex items-center gap-1.5 mb-1.5">
                  <User className="w-3.5 h-3.5 text-teal-400" />
                  <span>ឈ្មោះទំនាក់ទំនង</span>
                </span>
                <input
                  type="text"
                  value={cart.contactName}
                  onChange={(e) => {
                    setFormError(null);
                    setCart((prev) => ({ ...prev, contactName: e.target.value }));
                  }}
                  placeholder="ឧ. សុខ ដារ៉ា"
                  className="pp-input-glow w-full px-3.5 py-2.5 rounded-xl bg-slate-950/75 border border-slate-700/80 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 flex items-center gap-1.5 mb-1.5">
                  <Phone className="w-3.5 h-3.5 text-teal-400" />
                  <span>លេខទូរស័ព្ទ ឬ Telegram</span>
                </span>
                <input
                  type="text"
                  value={cart.contactHandle}
                  onChange={(e) => {
                    setFormError(null);
                    setCart((prev) => ({ ...prev, contactHandle: e.target.value }));
                  }}
                  placeholder="ឧ. @username ឬ 012 345 678"
                  className="pp-input-glow w-full px-3.5 py-2.5 rounded-xl bg-slate-950/75 border border-slate-700/80 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 flex items-center gap-1.5 mb-1.5">
                  <Mail className="w-3.5 h-3.5 text-sky-400" />
                  <span>Gmail គណនី {APP_NAME}</span>
                </span>
                <div className="relative flex items-center">
                  <input
                    type="email"
                    value={isGuest ? '' : userEmail}
                    readOnly
                    placeholder={isGuest ? 'សូមភ្ជាប់គណនី Google ជាមុនសិន' : undefined}
                    onClick={isGuest ? openGoogleSignInGate : undefined}
                    className={`pp-input-glow w-full px-3.5 py-2.5 rounded-xl text-sm focus:outline-none ${
                      isGuest
                        ? 'pr-24 bg-slate-950/60 border border-amber-400/40 text-slate-300 placeholder:text-amber-200/80 cursor-pointer'
                        : 'bg-slate-950/45 border border-slate-800 text-slate-300 cursor-not-allowed'
                    }`}
                  />
                  {isGuest && (
                    <button
                      type="button"
                      onClick={openGoogleSignInGate}
                      className="pp-btn-shine absolute right-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/45 text-amber-200 inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Google3D className="w-3.5 h-3.5 shrink-0" />
                      <span>ភ្ជាប់</span>
                    </button>
                  )}
                </div>
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 flex items-center gap-1.5 mb-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-sky-400" />
                  <span>ចំណាំបន្ថែម (ស្រេចចិត្ត)</span>
                </span>
                <input
                  type="text"
                  value={cart.note}
                  onChange={(e) => setCart((prev) => ({ ...prev, note: e.target.value }))}
                  placeholder="ឧ. ឈ្មោះ Page ឬសំណើពិសេស"
                  className="pp-input-glow w-full px-3.5 py-2.5 rounded-xl bg-slate-950/75 border border-slate-700/80 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                />
              </label>
            </div>

            {formError && (
              <div className="pp-cart-item-in mt-3 rounded-xl px-3.5 py-2.5 bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
                {formError}
              </div>
            )}

            {/* Totals & Action Buttons */}
            <div className="mt-5 pt-4 border-t border-slate-800/80 space-y-2 text-xs sm:text-sm">
              <div className="flex items-center justify-between text-slate-400">
                <span>តម្លៃសរុបមុនបញ្ចុះតម្លៃ</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {formatUsd(pricing.subtotalBeforeDiscount)}
                </span>
              </div>
              {pricing.pkgDiscount > 0 && (
                <div className="flex items-center justify-between text-emerald-300">
                  <span>បញ្ចុះតម្លៃ ({activeCycle.discountPct}%)</span>
                  <span className="font-mono tabular-nums">
                    -{formatUsd(pricing.pkgDiscount)}
                  </span>
                </div>
              )}
              {selectedPackage && !selectedPackage.isFree && activeCycle.bonusMonths > 0 && (
                <div className="flex items-center justify-between text-amber-300">
                  <span>ប្រូម៉ូសិនថែមជូន</span>
                  <span className="font-semibold">
                    +{activeCycle.bonusMonths} ខែឥតគិតថ្លៃ
                  </span>
                </div>
              )}
              <div className="flex items-baseline justify-between pt-2 border-t border-slate-800/70">
                <span className="text-sm font-bold text-white">សរុបត្រូវទូទាត់</span>
                <div
                  key={`${pricing.totalUsd}-${activeCycle.id}`}
                  className="pp-price-pop text-right"
                >
                  <div className="text-2xl font-extrabold text-teal-300 font-mono tabular-nums">
                    {formatUsd(pricing.totalUsd)}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    ប្រហែល {formatKhr(pricing.totalUsd)}
                  </div>
                </div>
              </div>
            </div>

            {submittedOrder ? (
              <div className="pp-cart-item-in mt-5 rounded-2xl p-4 sm:p-5 bg-emerald-500/12 border border-emerald-400/45 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-emerald-200">
                      បានផ្ញើសំណើទិញកញ្ចប់ទៅ Key Developer រួចរាល់!
                    </div>
                    <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                      Developer នឹងពិនិត្យ និងបើកកញ្ចប់ជូនអ្នកយ៉ាងរហ័ស។ សូមរក្សាលេខកូដខាងក្រោម ឬផ្ញើបន្តតាម Telegram៖
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950/75 border border-emerald-400/30 px-3.5 py-2.5">
                  <div>
                    <div className="text-[10px] text-slate-400">លេខកូដបញ្ជាទិញ</div>
                    <div className="text-base font-extrabold text-teal-300 font-mono tracking-wider tabular-nums">
                      {submittedOrder.orderCode}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-white font-mono tabular-nums">
                      {formatUsd(submittedOrder.totalUsd)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyOrderCode(submittedOrder.orderCode)}
                      className="pp-btn-shine pp-outline-btn px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      {copiedOrderCode ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedOrderCode ? 'បានចម្លង' : 'ចម្លងកូដ'}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <a
                    href={submittedTelegramHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="pp-btn-shine group/send pp-glow-btn py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold text-slate-950 inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <Send className="w-4 h-4 transition-transform duration-200 group-hover/send:translate-x-0.5 group-hover/send:-translate-y-0.5" />
                    <span>
                      {telegramBaseUrl
                        ? `ផ្ញើកូដតាម Telegram${telegramHandle ? ` (${telegramHandle})` : ''}`
                        : 'ផ្ញើកូដទៅ Developer'}
                    </span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setSubmittedOrder(null)}
                    className="pp-btn-shine pp-outline-btn py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <span>បញ្ជាទិញបន្ថែម / កែប្រែ</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-5 space-y-2.5">
                {isGuest && (
                  <div className="pp-cart-item-in rounded-xl px-3.5 py-2.5 bg-amber-500/10 border border-amber-400/35 flex items-center gap-2.5 text-xs text-amber-100">
                    <Lock className="w-4 h-4 text-amber-300 shrink-0" />
                    <span className="leading-relaxed">
                      សូមភ្ជាប់គណនី Google ជាមុនសិន ទើបអាចដាក់ស្នើទិញកញ្ចប់បាន (កន្ត្រករបស់អ្នកត្រូវបានរក្សាទុកដោយស្វ័យប្រវត្តិ)។
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void submitCurrentOrder()}
                  disabled={totalCartItems === 0 || submittingOrder}
                  className="pp-btn-shine group/submit pp-glow-btn w-full py-3.5 px-4 rounded-xl text-sm font-bold text-slate-950 inline-flex items-center justify-center gap-2 disabled:opacity-45 disabled:pointer-events-none whitespace-nowrap"
                >
                  {submittingOrder ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>កំពុងដាក់ស្នើបញ្ជាទិញ...</span>
                    </>
                  ) : isGuest ? (
                    <>
                      <Google3D className="w-4 h-4 shrink-0" />
                      <span>ភ្ជាប់ Google ដើម្បីដាក់ស្នើទិញកញ្ចប់</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 transition-transform duration-200 group-hover/submit:scale-110" />
                      <span>ដាក់ស្នើទិញកញ្ចប់ (ផ្ញើទៅ Key Developer)</span>
                    </>
                  )}
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void copySummaryToClipboard()}
                    disabled={totalCartItems === 0}
                    className="pp-btn-shine pp-outline-btn py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-45 disabled:pointer-events-none whitespace-nowrap"
                  >
                    {copiedSummary ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-300" />
                        <span className="text-emerald-200">បានចម្លងវិក្កយបត្រ!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>ចម្លងវិក្កយបត្រ</span>
                      </>
                    )}
                  </button>

                  <a
                    href={orderHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handleCheckoutLinkClick}
                    className={`pp-btn-shine group/send pp-outline-btn py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap ${
                      totalCartItems === 0 ? 'opacity-50 pointer-events-none' : ''
                    }`}
                  >
                    <Send className="w-4 h-4 transition-transform duration-200 group-hover/send:translate-x-0.5 group-hover/send:-translate-y-0.5" />
                    <span>
                      {telegramBaseUrl
                        ? `ផ្ញើតាម Telegram${telegramHandle ? ` (${telegramHandle})` : ''}`
                        : 'ផ្ញើអ៊ីមែល'}
                    </span>
                  </a>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Google Sign-In Required Modal (blocks guest checkout) */}
        {showAuthGateModal && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pp-auth-gate-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md"
            onClick={() => {
              if (!signingInGoogle) setShowAuthGateModal(false);
            }}
          >
            <div
              className="pp-cart-item-in pp-cart-surface relative w-full max-w-md rounded-2xl border border-teal-400/35 p-6 sm:p-7 shadow-2xl space-y-5"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setShowAuthGateModal(false)}
                disabled={signingInGoogle}
                aria-label="បិទ"
                className="absolute top-4 right-4 w-8 h-8 rounded-lg bg-slate-900/70 hover:bg-slate-800 border border-slate-700/80 text-slate-400 hover:text-white flex items-center justify-center transition-colors disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-start gap-3.5 pr-6">
                <div className="w-12 h-12 rounded-2xl bg-amber-400/15 border border-amber-400/40 flex items-center justify-center shrink-0">
                  <Lock className="w-6 h-6 text-amber-300" />
                </div>
                <div>
                  <h3
                    id="pp-auth-gate-title"
                    className="text-lg font-bold text-white leading-snug"
                  >
                    សូមភ្ជាប់គណនី Google ជាមុនសិន
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-300 mt-1.5 leading-relaxed">
                    មិនអនុញ្ញាតឱ្យដាក់ស្នើទិញកញ្ចប់ដោយមិនទាន់បានចូលប្រើគណនី Google ទេ។ សូមភ្ជាប់គណនី Google របស់អ្នកដើម្បីឱ្យ Developer បើកកញ្ចប់ជូនបានត្រឹមត្រូវ។
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-slate-950/70 border border-teal-400/25 px-4 py-3 text-xs text-slate-200 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-teal-300 shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  កញ្ចប់ និងទិន្នន័យក្នុងកន្ត្រក ({totalCartItems} មុខ) ត្រូវបានរក្សាទុកដោយស្វ័យប្រវត្តិ — បន្ទាប់ពីចូល Google រួច ប្រព័ន្ធនឹងនាំអ្នកត្រឡប់មកទំព័រកន្ត្រកវិញភ្លាមៗ។
                </span>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleProceedToGoogleSignIn}
                  disabled={signingInGoogle}
                  className="pp-btn-shine pp-glow-btn group/glogin w-full py-3 px-4 rounded-xl text-sm font-bold text-slate-950 inline-flex items-center justify-center gap-2.5 disabled:opacity-60 whitespace-nowrap"
                >
                  {signingInGoogle ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>កំពុងភ្ជាប់គណនី Google...</span>
                    </>
                  ) : (
                    <>
                      <Google3D className="w-5 h-5 shrink-0" />
                      <span>ភ្ជាប់គណនី Google ឥឡូវនេះ</span>
                      <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-200 group-hover/glogin:translate-x-1" />
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowAuthGateModal(false)}
                  disabled={signingInGoogle}
                  className="pp-btn-shine pp-outline-btn w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold disabled:opacity-50"
                >
                  បោះបង់
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Subtle toast confirmation */}
        {toastMessage && (
          <div
            role="status"
            aria-live="polite"
            className="pp-cart-item-in fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-950/95 border border-teal-400/50 text-xs sm:text-sm font-medium text-teal-200 shadow-2xl flex items-center gap-2"
          >
            <Check className="w-4 h-4 text-teal-400 shrink-0" />
            <span>{toastMessage}</span>
          </div>
        )}
      </div>
    </div>
  );
}
