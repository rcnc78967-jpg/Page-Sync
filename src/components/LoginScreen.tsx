import { useEffect, useState, type CSSProperties } from 'react';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { Bot3D, Chat3D, Check3D, Google3D, Shield3D } from './Icons3D';
import { PricingView } from './PricingView';
import { useAuth } from '../contexts/AuthContext';
import { APP_CREATOR, APP_NAME, APP_VERSION } from '../lib/appVersion';
import {
  subscribeDeveloperConfig,
  type DeveloperContactConfig,
} from '../lib/licenseService';

interface LoginScreenProps {
  onOpenPrivacy?: () => void;
}

export function LoginScreen({ onOpenPrivacy }: LoginScreenProps) {
  const { signInWithGoogle, signingIn, authError } = useAuth();
  const [developerConfig, setDeveloperConfig] = useState<DeveloperContactConfig | null>(null);

  useEffect(() => {
    const unsub = subscribeDeveloperConfig(
      (cfg) => setDeveloperConfig(cfg),
      () => {
        // Silently ignore if public read is restricted before sign-in
      },
    );
    return () => unsub();
  }, []);

  const scrollToSection = (id: string) => {
    if (typeof document === 'undefined') return;
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="pp-pricing-stage min-h-screen relative overflow-x-hidden text-slate-100">
      {/* Shared animated ambient backdrop across Login + Pricing + Form Cart */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="pp-pricing-grid-overlay absolute inset-0" />
        <div className="pp-aurora-orb-a absolute -top-32 left-1/5 w-[32rem] h-[32rem] rounded-full bg-teal-500/20 blur-3xl" />
        <div className="pp-aurora-orb-b absolute top-1/3 -right-24 w-[28rem] h-[28rem] rounded-full bg-sky-500/16 blur-3xl" />
        <div className="pp-aurora-orb-c absolute bottom-0 left-12 w-[30rem] h-[30rem] rounded-full bg-indigo-500/20 blur-3xl" />
      </div>

      {/* Clean 3-zone top bar */}
      <header className="sticky top-0 z-40 border-b border-slate-800/70 bg-[#060b16]/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            {APP_NAME}
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300">
            <button
              type="button"
              onClick={() => scrollToSection('top')}
              className="hover:text-teal-300 transition-colors whitespace-nowrap shrink-0"
            >
              ទំព័រដើម
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('pricing-section')}
              className="hover:text-teal-300 transition-colors whitespace-nowrap shrink-0"
            >
              ទិញកញ្ចប់
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('pp-form-cart')}
              className="hover:text-teal-300 transition-colors whitespace-nowrap shrink-0"
            >
              កន្ត្រកទំនិញ
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              disabled={signingIn}
              className="pp-btn-shine pp-glow-btn px-4 py-2 rounded-xl text-xs sm:text-sm font-bold text-slate-950 inline-flex items-center gap-2 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Google3D className="w-4 h-4 shrink-0" />
              <span>{signingIn ? 'កំពុងភ្ជាប់...' : 'ចូលប្រើដោយ Google'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Hero + Google Sign-In Section */}
      <section id="top" className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-8 sm:pt-14 sm:pb-10">
        <div
          className="pp-plan-card max-w-5xl mx-auto pp-cart-surface rounded-2xl border border-teal-400/25 overflow-hidden grid grid-cols-1 md:grid-cols-12"
          style={{ '--stagger': 0 } as CSSProperties}
        >
          {/* Left: Product value & features */}
          <div className="md:col-span-7 p-7 sm:p-10 flex flex-col justify-between border-b md:border-b-0 md:border-r border-slate-800/80">
            <div>
              <div className="inline-flex items-center gap-3">
                <img
                  src="/assets/aistudio/Facebook_Page_Analytics_Report1_feec98c9.png"
                  alt="PagePulse Logo"
                  referrerPolicy="no-referrer"
                  className="icon-3d-float w-12 h-12 rounded-xl object-cover shrink-0 shadow-lg ring-1 ring-teal-400/30"
                />
                <div>
                  <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap block leading-tight">
                    {APP_NAME}
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">
                    {APP_VERSION} · by {APP_CREATOR}
                  </span>
                </div>
              </div>

              <h1 className="mt-7 text-2xl sm:text-3xl lg:text-4xl font-bold leading-snug tracking-tight text-white [text-wrap:balance]">
                គ្រប់គ្រងរបាយការណ៍ Page Facebook ប្រចាំថ្ងៃ
              </h1>
              <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed">
                ប្រមូលផ្ដុំ និងតាមដានលទ្ធផល Live Chat, Chat Bot, Auto Comment និងល្បឿនឆ្លើយតបរបស់គ្រប់ Page អាជីវកម្មអ្នកឱ្យមានរបៀបរៀបរយ។
              </p>
            </div>

            <ul className="mt-7 space-y-3 text-sm text-slate-200 border-t border-slate-800/80 pt-5">
              <li
                className="animate-row-in flex items-center gap-2.5"
                style={{ '--stagger': 1 } as CSSProperties}
              >
                <Chat3D className="w-5 h-5 shrink-0" />
                <span>កត់ត្រាចំនួនអ្នកចូល Chat ប្រចាំថ្ងៃ និងតាមដានអ្នកឆ្លើយតប</span>
              </li>
              <li
                className="animate-row-in flex items-center gap-2.5"
                style={{ '--stagger': 2 } as CSSProperties}
              >
                <Bot3D className="w-5 h-5 shrink-0" />
                <span>ឆ្លើយតប Live Chat, Auto Comment, Auto Inbox និង Chat Bot</span>
              </li>
              <li
                className="animate-row-in flex items-center gap-2.5"
                style={{ '--stagger': 3 } as CSSProperties}
              >
                <Check3D className="w-5 h-5 shrink-0" />
                <span>មើលរបាយការណ៍ប្រចាំថ្ងៃ និងសំឡេងជូនដំណឹង Chat ថ្មីស្វ័យប្រវត្តិ</span>
              </li>
            </ul>
          </div>

          {/* Right: Sign in action */}
          <div className="md:col-span-5 p-7 sm:p-10 flex flex-col justify-center">
            <h2 className="text-lg font-bold text-white">
              ចូលប្រើប្រាស់ប្រព័ន្ធ
            </h2>
            <p className="text-sm text-slate-300 mt-1.5 leading-relaxed">
              ភ្ជាប់ជាមួយគណនី Google ដើម្បីចាប់ផ្ដើមសាកល្បងឥតគិតថ្លៃ 7 ថ្ងៃ ឬជ្រើសរើសកញ្ចប់សេវាកម្មខាងក្រោម។
            </p>

            {authError && (
              <div className="pp-cart-item-in mt-4 p-3 bg-rose-500/15 border border-rose-500/40 rounded-xl text-xs text-rose-200">
                {authError}
              </div>
            )}

            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              disabled={signingIn}
              className="pp-btn-shine pp-glow-btn group/google mt-6 w-full inline-flex items-center justify-center gap-3 px-4 py-3 text-sm font-bold text-slate-950 rounded-xl disabled:opacity-60 whitespace-nowrap"
            >
              <Google3D className="w-5 h-5 shrink-0" />
              <span>{signingIn ? 'កំពុងភ្ជាប់គណនី...' : 'ចូលប្រើដោយគណនី Google'}</span>
              <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-200 group-hover/google:translate-x-1" />
            </button>

            <button
              type="button"
              onClick={() => scrollToSection('pricing-section')}
              className="pp-btn-shine pp-outline-btn group/price mt-3 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-xl whitespace-nowrap"
            >
              <span>មើលកញ្ចប់សេវាកម្ម & កន្ត្រក</span>
              <ArrowDown className="w-4 h-4 shrink-0 transition-transform duration-200 group-hover/price:translate-y-0.5" />
            </button>

            <p className="mt-5 text-xs text-slate-400 leading-relaxed">
              ទិន្នន័យរបស់អ្នកត្រូវបានការពារជាឯកជនសម្រាប់តែគណនីរបស់អ្នកប៉ុណ្ណោះ។
            </p>

            <div className="mt-5 pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <div className="flex flex-wrap items-center gap-3">
                {onOpenPrivacy ? (
                  <button
                    type="button"
                    onClick={onOpenPrivacy}
                    className="inline-flex items-center gap-1 font-medium text-teal-300 hover:text-teal-200 hover:underline whitespace-nowrap"
                  >
                    <Shield3D className="w-3.5 h-3.5 shrink-0" />
                    <span>Privacy</span>
                  </button>
                ) : (
                  <a
                    href="/privacy"
                    className="inline-flex items-center gap-1 font-medium text-teal-300 hover:text-teal-200 hover:underline whitespace-nowrap"
                  >
                    <Shield3D className="w-3.5 h-3.5 shrink-0" />
                    <span>Privacy</span>
                  </a>
                )}
                <a
                  href="/terms"
                  className="font-medium text-sky-300 hover:text-sky-200 hover:underline whitespace-nowrap"
                >
                  Terms
                </a>
                <a
                  href="/data-deletion"
                  className="font-medium text-rose-300 hover:text-rose-200 hover:underline whitespace-nowrap"
                >
                  Data Deletion
                </a>
              </div>
              <span className="font-mono text-[11px] text-slate-500">
                {APP_VERSION}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Public Pricing & Interactive Form Cart */}
      <PricingView
        userEmail=""
        userDisplayName=""
        license={null}
        isMasterDeveloper={false}
        developerConfig={developerConfig}
        embedded
        onSignInGoogle={() => void signInWithGoogle()}
        signingInGoogle={signingIn}
      />

      {/* Clean quiet footer */}
      <footer className="relative z-10 border-t border-slate-800/70 py-6 px-4 sm:px-6 lg:px-8 text-center text-xs text-slate-500">
        {APP_NAME} {APP_VERSION} · © {new Date().getFullYear()} {APP_CREATOR}
      </footer>
    </div>
  );
}
