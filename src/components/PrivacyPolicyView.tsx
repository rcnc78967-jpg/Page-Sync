import type { CSSProperties } from 'react';
import {
  Check3D,
  Clock3D,
  Database3D,
  Link3D,
  Shield3D,
  UserCheck3D,
  UserRound3D,
} from './Icons3D';
import {
  APP_CONTACT_EMAIL,
  APP_CREATOR,
  APP_NAME,
  APP_RELEASE_DATE,
  APP_VERSION,
  APP_VERSION_HISTORY,
} from '../lib/appVersion';

interface PrivacyPolicyViewProps {
  onBack?: () => void;
  backLabel?: string;
  onNavigateTerms?: () => void;
  onNavigateDataDeletion?: () => void;
}

const POLICY_SECTIONS = [
  {
    number: '1',
    title: 'សេចក្តីផ្តើម និងគោលបំណង (Overview & Purpose)',
    content: [
      `${APP_NAME} គឺជាកម្មវិធីគេហទំព័រ (Web Application) ដែលត្រូវបានរចនា និងអភិវឌ្ឍឡើងដោយ ${APP_CREATOR} ដើម្បីជួយម្ចាស់អាជីវកម្ម និងក្រុមការងារគ្រប់គ្រង Page Facebook តាមដានរបាយការណ៍ប្រចាំថ្ងៃ ល្បឿនឆ្លើយតបអតិថិជន (SLA) និងគ្រប់គ្រងការឆ្លើយតបរហ័ស (Chat Bot) ឱ្យមានប្រសិទ្ធភាព។`,
      'គោលការណ៍ឯកជនភាពនេះពន្យល់យ៉ាងច្បាស់អំពីប្រភេទទិន្នន័យដែលប្រព័ន្ធប្រមូល របៀបប្រើប្រាស់ វិធានការការពារសុវត្ថិភាព និងសិទ្ធិរបស់អ្នកប្រើប្រាស់ស្របតាមស្តង់ដារកម្មវិធីគេហទំព័រ និងគោលការណ៍ Meta Platform។',
    ],
  },
  {
    number: '2',
    title: 'ទិន្នន័យដែលប្រព័ន្ធប្រមូល (Information We Collect)',
    bullets: [
      'ព័ត៌មានគណនីចូលប្រើ (Google Account): ឈ្មោះ អ៊ីមែល រូបភាពប្រវត្តិរូប និងលេខសម្គាល់គណនី (UID) តាមរយៈ Supabase Authentication (Google OAuth) ដើម្បីផ្ទៀងផ្ទាត់អត្តសញ្ញាណ និងបែងចែកទិន្នន័យឯកជន។',
      'ទិន្នន័យ Page Facebook (Meta Graph API): ឈ្មោះ Page លេខសម្គាល់ Page (Page ID) សារ Messenger Chat, ពេលវេលាផ្ញើសារ និងឈ្មោះអ្នកឆ្លើយតប ចំពោះតែ Page ដែលអ្នកបានភ្ជាប់ និងអនុញ្ញាតប៉ុណ្ណោះ។',
      'ទិន្នន័យរបាយការណ៍ និងការកំណត់: របាយការណ៍ប្រចាំថ្ងៃ គោលដៅ Chat កំណត់ត្រាមិន Reply និងសារគំរូ Chat Bot ដែលអ្នកបានបង្កើតផ្ទាល់។',
      'ឯកសារមេឌៀ Chat Bot (Cloudinary): រូបភាព វីដេអូ និងសារសំឡេងដែលអ្នកជ្រើសរើស Upload ដើម្បីផ្ញើទៅកាន់អតិថិជនតាមរយៈ Page របស់អ្នក។',
    ],
  },
  {
    number: '3',
    title: 'របៀបប្រើប្រាស់ទិន្នន័យ (How We Use Your Information)',
    bullets: [
      'បង្ហាញផ្ទាំងទិដ្ឋភាពទូទៅ របាយការណ៍ថ្ងៃថ្មី និងស្ថិតិឆ្លើយតប (Reply លឿន / មធ្យម / យឺត / មិន Reply) ជូនតែម្ចាស់គណនី។',
      'ផ្ញើសារឆ្លើយតប ឬសារគំរូ Chat Bot ទៅកាន់អតិថិជននៅលើ Page Facebook តាមការបញ្ជាផ្ទាល់របស់អ្នក។',
      'ផ្ដល់សំឡេងជូនដំណឹង និងការធ្វើបច្ចុប្បន្នភាពទិន្នន័យភ្លាមៗ (Live Sync) តាមរយៈ Meta Webhooks។',
      'កម្មវិធីមិនលក់ មិនជួល និងមិនចែករំលែកទិន្នន័យផ្ទាល់ខ្លួន ឬទិន្នន័យអតិថិជនរបស់អ្នកទៅកាន់ភាគីផ្សាយពាណិជ្ជកម្មឡើយ។',
    ],
  },
  {
    number: '4',
    title: 'សេវាភាគីទី៣ (Third-Party Services)',
    bullets: [
      'Supabase (Google Authentication, PostgreSQL & Realtime): សម្រាប់ផ្ទៀងផ្ទាត់ការចូលប្រើ និងរក្សាទុកទិន្នន័យដោយមានច្បាប់សុវត្ថិភាព Row Level Security (RLS) បែងចែកតាមគណនីនីមួយៗ។',
      'Meta / Facebook Platform (OAuth, Graph API & Webhooks): សម្រាប់ភ្ជាប់ Page ទាញយកទិន្នន័យសន្ទនា និងផ្ញើសារឆ្លើយតបផ្លូវការ។',
      'Cloudinary: សម្រាប់ផ្ទុក និងចែកចាយឯកសារមេឌៀ (រូបភាព វីដេអូ សំឡេង) ដោយប្រើប្រព័ន្ធ Signed Upload ដែលមានសុវត្ថិភាព។',
    ],
  },
  {
    number: '5',
    title: 'សុវត្ថិភាព និងការរក្សាទុកទិន្នន័យ (Security & Data Retention)',
    content: [
      'រាល់ការបញ្ជូនទិន្នន័យទាំងអស់ត្រូវបានការពារតាមរយៈការអ៊ិនគ្រីប HTTPS/TLS។ កូនសោសម្ងាត់ (API Secrets និង Access Tokens) ត្រូវបានរក្សាទុកតែនៅផ្នែក Server ប៉ុណ្ណោះ ហើយមិនត្រូវបានបង្ហាញលើ Browser របស់អ្នកប្រើប្រាស់ទេ។',
      'ទិន្នន័យរបស់គណនីនីមួយៗត្រូវបានការពារដាច់ដោយឡែកពីគ្នាតាមច្បាប់ PostgreSQL Row Level Security (RLS) ដូច្នេះមានតែម្ចាស់គណនីដែលបានចូលប្រើត្រឹមត្រូវប៉ុណ្ណោះដែលអាចមើល ឬកែប្រែទិន្នន័យរបស់ខ្លួនបាន។',
    ],
  },
  {
    number: '6',
    title: 'សិទ្ធិអ្នកប្រើប្រាស់ និងការលុបទិន្នន័យ (User Rights & Data Deletion)',
    bullets: [
      'អ្នកអាចផ្ដាច់ការភ្ជាប់គណនី Facebook បានគ្រប់ពេលនៅក្នុងទំព័រ «ការកំណត់» ឬដកសិទ្ធិកម្មវិធីផ្ទាល់ពីការកំណត់ Business Integrations របស់ Facebook។',
      'អ្នកអាចលុប Page, របាយការណ៍ប្រចាំថ្ងៃ, កំណត់ត្រាសន្ទនា, ឬសារគំរូ Chat Bot ណាមួយបានគ្រប់ពេលដោយផ្ទាល់ពីក្នុងកម្មវិធី។',
      `ប្រសិនបើអ្នកចង់ស្នើសុំលុបទិន្នន័យគណនីទាំងអស់ជាអចិន្ត្រៃយ៍ សូមទាក់ទងមកកាន់អ្នកបង្កើត ${APP_CREATOR} តាមរយៈអ៊ីមែល ${APP_CONTACT_EMAIL}។`,
    ],
  },
  {
    number: '7',
    title: 'ការធ្វើបច្ចុប្បន្នភាពគោលការណ៍ (Policy Updates)',
    content: [
      `គោលការណ៍ឯកជនភាពនេះអាចត្រូវបានកែសម្រួលបន្ថែមនៅពេលកម្មវិធីមានមុខងារថ្មីៗ ឬដើម្បីអនុលោមតាមបទប្បញ្ញត្តិថ្មីរបស់ Meta និង Google។ រាល់ការកែប្រែសំខាន់ៗនឹងត្រូវបានកត់ត្រាទុកក្នុងតារាងប្រវត្តិ Version ខាងក្រោម (កំណែបច្ចុប្បន្ន៖ ${APP_VERSION} · ${APP_RELEASE_DATE})។`,
    ],
  },
];

export function PrivacyPolicyView({
  onBack,
  backLabel,
  onNavigateTerms,
  onNavigateDataDeletion,
}: PrivacyPolicyViewProps) {
  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header / Creator Card */}
      <div
        className="animate-card-in bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-2xs"
        style={{ '--stagger': 0 } as CSSProperties}
      >
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200/70 shrink-0">
              <Shield3D className="w-8 h-8" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
                  Privacy Policy — គោលការណ៍ឯកជនភាព
                </h2>
                <span className="px-2.5 py-0.5 text-xs font-mono font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-md">
                  {APP_VERSION}
                </span>
              </div>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                គោលការណ៍សុវត្ថិភាព ការការពារទិន្នន័យផ្ទាល់ខ្លួន និងកំណត់ត្រាកំណែអាប់ដេតស្តង់ដារសម្រាប់កម្មវិធីគេហទំព័រ{' '}
                <strong className="text-slate-900">{APP_NAME}</strong>។
              </p>
            </div>
          </div>

          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="btn-animated self-start px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
            >
              {backLabel || '← ត្រឡប់ក្រោយ'}
            </button>
          )}
        </div>

        <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-4 py-3 flex items-center gap-3">
            <UserRound3D className="w-6 h-6 shrink-0" />
            <div className="min-w-0">
              <div className="text-slate-500">អ្នកបង្កើតកម្មវិធី (Creator)</div>
              <div className="font-bold text-slate-900 text-sm truncate">{APP_CREATOR}</div>
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-4 py-3 flex items-center gap-3">
            <Clock3D className="w-6 h-6 shrink-0" />
            <div className="min-w-0">
              <div className="text-slate-500">កំណែ & ធ្វើបច្ចុប្បន្នភាពចុងក្រោយ</div>
              <div className="font-mono font-bold text-slate-900 text-sm">
                {APP_VERSION} · {APP_RELEASE_DATE}
              </div>
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-4 py-3 flex items-center gap-3">
            <Link3D className="w-6 h-6 shrink-0" />
            <div className="min-w-0">
              <div className="text-slate-500">ទំនាក់ទំនង (Support / Deletion)</div>
              <div className="font-medium text-blue-700 text-xs sm:text-sm truncate">
                {APP_CONTACT_EMAIL}
              </div>
            </div>
          </div>
        </div>

        {(onNavigateTerms || onNavigateDataDeletion) && (
          <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-4 text-xs font-medium">
            {onNavigateTerms && (
              <button
                type="button"
                onClick={onNavigateTerms}
                className="text-blue-700 hover:underline whitespace-nowrap"
              >
                Terms of Service (លក្ខខណ្ឌប្រើប្រាស់)
              </button>
            )}
            {onNavigateDataDeletion && (
              <button
                type="button"
                onClick={onNavigateDataDeletion}
                className="text-rose-700 hover:underline whitespace-nowrap"
              >
                Data Deletion Instructions (គោលការណ៍លុបទិន្នន័យ)
              </button>
            )}
          </div>
        )}
      </div>

      {/* Policy Sections */}
      <div className="grid grid-cols-1 gap-4">
        {POLICY_SECTIONS.map((section, idx) => (
          <section
            key={section.number}
            className="animate-card-in bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-2xs space-y-2.5"
            style={{ '--stagger': Math.min(idx + 1, 6) } as CSSProperties}
          >
            <h3 className="flex items-center gap-2.5 text-base font-bold text-slate-900">
              <span className="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 border border-blue-200/70 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                {section.number}
              </span>
              <span>{section.title}</span>
            </h3>

            {section.content?.map((para, pIdx) => (
              <p key={pIdx} className="text-sm text-slate-700 leading-relaxed pl-9">
                {para}
              </p>
            ))}

            {section.bullets && (
              <ul className="space-y-2 pl-9">
                {section.bullets.map((item, bIdx) => (
                  <li key={bIdx} className="flex items-start gap-2 text-sm text-slate-700 leading-relaxed">
                    <Check3D className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      {/* Creator & Ownership Statement */}
      <div className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          <UserCheck3D className="w-6 h-6 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="text-sm font-bold">
              រក្សាសិទ្ធិ និងអភិវឌ្ឍន៍ដោយ៖ {APP_CREATOR}
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              © 2026 {APP_NAME} — បង្កើតឡើងដោយ {APP_CREATOR}។ សម្រាប់សំណួរអំពីគោលការណ៍ឯកជនភាព ឬការស្នើសុំលុបទិន្នន័យ សូមទាក់ទងមកកាន់{' '}
              <span className="text-blue-300 font-medium">{APP_CONTACT_EMAIL}</span>។
            </p>
          </div>
        </div>
        <div className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-mono text-slate-200 whitespace-nowrap self-start sm:self-center">
          Version {APP_VERSION}
        </div>
      </div>

      {/* Version History / Changelog */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Database3D className="w-5 h-5 shrink-0" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                ប្រវត្តិកំណែកម្មវិធី (Version History & Updates)
              </h3>
              <p className="text-xs text-slate-500">
                ស្តង់ដារ Semantic Versioning (Major.Minor.Patch) ចាប់ពីបង្កើតដំបូងរហូតដល់បច្ចុប្បន្ន
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 font-mono text-xs font-semibold">
            បច្ចុប្បន្ន: {APP_VERSION}
          </span>
        </div>

        <div className="divide-y divide-slate-100">
          {APP_VERSION_HISTORY.map((entry) => (
            <div key={entry.version} className="p-5 sm:px-6 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-md font-mono text-xs font-bold border ${
                      entry.current
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {entry.version}
                  </span>
                  <span className="text-sm font-bold text-slate-900">{entry.title}</span>
                  {entry.current && (
                    <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                      កំណែចុងក្រោយ
                    </span>
                  )}
                </div>
                <span className="font-mono text-xs text-slate-500">{entry.date}</span>
              </div>
              <ul className="space-y-1 pl-2">
                {entry.changes.map((change, idx) => (
                  <li key={idx} className="text-xs sm:text-sm text-slate-600 flex items-start gap-2">
                    <span className="text-blue-500 mt-1 shrink-0">•</span>
                    <span>{change}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
