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
    title: 'Overview & Purpose — សេចក្តីផ្តើម និងគោលបំណង',
    content: [
      `${APP_NAME} is a web application developed and operated by ${APP_CREATOR} to help Facebook Page owners and business teams track daily Page reports, monitor customer response times (SLA), manage Messenger Live Chat, and run user-configured Auto Comment and Auto Inbox reply workflows.`,
      `${APP_NAME} គឺជាកម្មវិធីគេហទំព័រ (Web Application) ដែលត្រូវបានរចនា និងអភិវឌ្ឍឡើងដោយ ${APP_CREATOR} ដើម្បីជួយម្ចាស់អាជីវកម្ម និងក្រុមការងារគ្រប់គ្រង Page Facebook តាមដានរបាយការណ៍ប្រចាំថ្ងៃ ល្បឿនឆ្លើយតបអតិថិជន (SLA) និងគ្រប់គ្រងការឆ្លើយតបរហ័ស (Live Chat, Chat Bot, Auto Comment និង Auto Inbox) ឱ្យមានប្រសិទ្ធភាព។`,
      'This Privacy Policy clearly explains what information we collect, which Meta permissions we request, how data is protected, and how users can disconnect or permanently delete their data in compliance with Meta Platform Policies.',
    ],
  },
  {
    number: '2',
    title: 'Information We Collect — ទិន្នន័យដែលប្រព័ន្ធប្រមូល',
    bullets: [
      'Account Information (Google OAuth via Supabase Auth): Your name, email address, profile photo, and unique account ID (UID) to authenticate sign-in and isolate each user’s workspace. (ឈ្មោះ អ៊ីមែល រូបភាព និង UID តាមរយៈ Supabase Auth ដើម្បីផ្ទៀងផ្ទាត់អត្តសញ្ញាណ និងបែងចែកទិន្នន័យឯកជន។)',
      'Facebook Page & Messenger Data (Meta Graph API & Webhooks): Only for Pages you explicitly connect and authorize — Page name, Page ID, Business Portfolio Page list (if selected), Messenger conversations, message timestamps, sender/responder labels, and public post comments/commenter IDs/names needed to execute Auto Comment & Auto Inbox rules. (ទិន្នន័យ Page, សារ Messenger, Comment និងឈ្មោះអ្នកឆ្លើយតប ចំពោះតែ Page ដែលអ្នកបានភ្ជាប់ និងអនុញ្ញាតប៉ុណ្ណោះ។)',
      'Reports, Automation Rules & Quotas: Daily reports, SLA targets, missed-reply logs, Chat Bot templates, Auto Comment / Auto Inbox keyword rules, execution queue status, membership plan tier, and monthly automated reply counts. (របាយការណ៍, វិធាន Auto Comment / Auto Inbox, សារគំរូ Chat Bot, និងស្ថិតិ Quota ប្រចាំខែ។)',
      'Chat Bot Media Files (Cloudinary): Images, videos, and voice recordings you choose to upload for sending replies through your connected Facebook Page. (រូបភាព វីដេអូ និងសារសំឡេងដែលអ្នក Upload ដើម្បីផ្ញើទៅកាន់អតិថិជន។)',
    ],
  },
  {
    number: '3',
    title: 'Meta / Facebook Permissions We Use — សិទ្ធិ Meta API ដែលប្រើប្រាស់',
    bullets: [
      'pages_show_list: Retrieve the list of Facebook Pages you manage so you can choose which Pages to connect. (ទាញបញ្ជី Page Facebook ដែលអ្នកគ្រប់គ្រង ដើម្បីជ្រើសរើសភ្ជាប់ចូលប្រព័ន្ធ។)',
      'pages_read_engagement: Read Page post details, comments, and engagement metrics required for reporting and Auto Comment detection. (អានព័ត៌មាន Post, Comment និងស្ថិតិ Engagement សម្រាប់របាយការណ៍ និង Auto Comment។)',
      'pages_read_user_content: Read user-generated content posted on your connected Pages, specifically customer comments on Page posts and Page feed items, to display incoming comments in the Auto Comment commenter list and match user-configured keywords for automated replies. (អានមាតិកាដែលអតិថិជន Comment លើ Post និង Feed របស់ Page ដើម្បីបង្ហាញក្នុងបញ្ជីអ្នកចូល Comment និងផ្គូផ្គងពាក្យគន្លឹះ Auto Comment។)',
      'pages_manage_metadata: Automatically subscribe your connected Pages to Meta Webhooks (messages, messaging_postbacks, message_echoes, and feed) for real-time updates. (ភ្ជាប់ Page ទៅ Meta Webhooks ដោយស្វ័យប្រវត្តិ ដើម្បីទទួលសារ និង Comment ភ្លាមៗ។)',
      'pages_manage_engagement: Send public comment replies and Private Replies (Comment-to-Inbox) strictly according to Auto Comment rules you enable. (ផ្ញើសារ Reply ក្រោម Comment និង Private Reply ចូល Inbox តាមច្បាប់ Auto Comment ដែលអ្នកបានបើក។)',
      'pages_messaging: Receive and send Facebook Messenger messages, Live Chat replies, typing indicators, and keyword-triggered Auto Inbox replies within Meta’s messaging policies. (ទទួល និងផ្ញើសារ Messenger, Live Chat, និង Auto Inbox តាមច្បាប់ ២៤ ម៉ោងរបស់ Meta។)',
      'business_management (optional, only when connecting Business Portfolio Pages): Display Pages owned or managed through your Meta Business Portfolio. (បង្ហាញបញ្ជី Page ក្នុង Meta Business Portfolio នៅពេលអ្នកជ្រើសរើសភ្ជាប់។)',
    ],
  },
  {
    number: '4',
    title: 'How We Use Your Information — របៀបប្រើប្រាស់ទិន្នន័យ',
    bullets: [
      'Display daily Page overview, response-time SLA metrics (Fast / Medium / Slow / Missed), and Live Chat conversations exclusively to the authorized Page owner/account.',
      'Send manual replies, multi-step Chat Bot messages, Auto Comment public/private replies, and keyword-triggered Auto Inbox replies strictly based on rules configured by the Page owner.',
      'Deliver real-time notifications and background queue processing via Meta Webhooks without unnecessary polling.',
      'Enforce workspace membership plan limits (connected Page count and monthly automated message usage counters).',
      'We do NOT sell, rent, or share personal data or your customers’ Messenger/comment data with advertisers or unauthorized third parties. (កម្មវិធីមិនលក់ មិនជួល និងមិនចែករំលែកទិន្នន័យផ្ទាល់ខ្លួន ឬទិន្នន័យអតិថិជនទៅឱ្យភាគីផ្សាយពាណិជ្ជកម្មឡើយ។)',
    ],
  },
  {
    number: '5',
    title: 'Third-Party Services — សេវាភាគីទី៣',
    bullets: [
      'Supabase (Google Authentication, PostgreSQL & Realtime): Authentication, database storage, and strict per-user isolation using Row Level Security (RLS).',
      'Meta / Facebook Platform (OAuth, Graph API & Webhooks): Official integration for connecting Pages, receiving real-time Messenger/feed events, and sending authorized replies.',
      'Cloudinary: Secure signed-upload storage and delivery for Chat Bot media attachments (images, audio, video).',
    ],
  },
  {
    number: '6',
    title: 'Security & Data Retention — សុវត្ថិភាព និងការរក្សាទុកទិន្នន័យ',
    content: [
      'All network traffic is encrypted via HTTPS/TLS. API secrets and OAuth credentials are kept strictly server-side and never exposed to browsers. For 24/7 background Auto Comment and Auto Inbox execution, Page Access Tokens are encrypted at rest (AES-256-GCM) inside a server-only table inaccessible to client accounts.',
      'Each user’s workspace records are isolated via PostgreSQL Row Level Security (RLS), ensuring only the authenticated account owner can view or manage their Pages, rules, reports, and conversations.',
      'We retain Page interaction and queue data only while your account remains active and connected, or until you delete the records or submit a Data Deletion request.',
    ],
  },
  {
    number: '7',
    title: 'User Rights & Data Deletion — សិទ្ធិអ្នកប្រើប្រាស់ និងការលុបទិន្នន័យ',
    bullets: [
      'You may disconnect Facebook at any time inside Settings (“ផ្ដាច់ Facebook”) or remove the app directly from your Facebook Business Integrations settings (verified via our Deauthorize Callback at /api/facebook/deauthorize).',
      'When you remove the app from Facebook, Meta triggers our automated Data Deletion Callback (/api/facebook/data-deletion) to erase matching interaction, SLA alert, and pending reply-queue records and provide a confirmation code.',
      'You may delete any Page, daily report, conversation log, automation rule, commenter list, or Chat Bot template directly inside the app at any time.',
      `To request complete permanent erasure of your account and all stored data, please contact ${APP_CREATOR} at ${APP_CONTACT_EMAIL} or visit our Data Deletion Instructions page.`,
    ],
  },
  {
    number: '8',
    title: 'Policy Updates — ការធ្វើបច្ចុប្បន្នភាពគោលការណ៍',
    content: [
      `This Privacy Policy may be updated as new features are released or to remain compliant with Meta and Google platform requirements. Significant updates are recorded in the Version History below (Current version: ${APP_VERSION} · ${APP_RELEASE_DATE}).`,
      `គោលការណ៍ឯកជនភាពនេះអាចត្រូវបានកែសម្រួលបន្ថែមនៅពេលកម្មវិធីមានមុខងារថ្មីៗ ឬដើម្បីអនុលោមតាមបទប្បញ្ញត្តិថ្មីរបស់ Meta និង Google (កំណែបច្ចុប្បន្ន៖ ${APP_VERSION} · ${APP_RELEASE_DATE})។`,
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
