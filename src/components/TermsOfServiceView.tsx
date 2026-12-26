import {
  Check3D,
  Clock3D,
  Link3D,
  Reports3D,
  Shield3D,
  UserRound3D,
} from './Icons3D';
import {
  APP_CONTACT_EMAIL,
  APP_CREATOR,
  APP_NAME,
  APP_RELEASE_DATE,
  APP_VERSION,
} from '../lib/appVersion';

interface TermsOfServiceViewProps {
  onBack?: () => void;
  backLabel?: string;
  onNavigatePrivacy?: () => void;
  onNavigateDataDeletion?: () => void;
}

const TERMS_SECTIONS = [
  {
    number: '1',
    title: 'ការទទួលយកលក្ខខណ្ឌ (Acceptance of Terms)',
    content: [
      `By accessing or using ${APP_NAME} (operated by ${APP_CREATOR}), you agree to be bound by these Terms of Service and our Privacy Policy. If you do not agree to these terms, please discontinue use of the application.`,
      `ដោយការចូលប្រើប្រាស់កម្មវិធីគេហទំព័រ ${APP_NAME} អ្នកយល់ព្រមគោរពតាមលក្ខខណ្ឌប្រើប្រាស់ និងគោលការណ៍ឯកជនភាពទាំងអស់ដែលបានកំណត់ខាងក្រោម។`,
    ],
  },
  {
    number: '2',
    title: 'គណនី និងការភ្ជាប់ Facebook Page (Accounts & Meta Integration)',
    bullets: [
      'You must authenticate with a valid Google account and only connect Facebook Pages that you own or are explicitly authorized to manage (Admin / Editor role).',
      'អ្នកត្រូវប្រើគណនី Google ត្រឹមត្រូវ និងភ្ជាប់តែ Facebook Page ដែលអ្នកជាម្ចាស់ ឬមានសិទ្ធិគ្រប់គ្រងផ្លូវការប៉ុណ្ណោះ។',
      'You are responsible for safeguarding your account access, configuring accurate automation rules, and disconnecting Facebook permissions whenever you stop using the service.',
      'Access tokens obtained via Meta OAuth are kept strictly server-side (encrypted at rest for authorized background automation) and are used solely to perform the features you authorize: syncing Page reports, subscribing Webhooks (messages & feed), viewing Messenger threads, sending manual replies, and executing user-configured Auto Comment and Auto Inbox reply rules.',
    ],
  },
  {
    number: '3',
    title: 'ការប្រើប្រាស់ស្របច្បាប់ (Acceptable Use & Meta Platform Compliance)',
    bullets: [
      'You agree to comply with Meta Platform Terms, Developer Policies, Messenger Platform Policies (including the 24-hour messaging window), and Meta Community Standards at all times.',
      'You must NOT use manual or automated reply features (Auto Comment, Auto Inbox, or Chat Bot) to send spam, unsolicited bulk messages, deceptive content, harassment, or any unlawful material.',
      'You must NOT attempt to reverse engineer, bypass authentication/RLS or membership quota controls, probe other users’ data, or abuse API rate limits.',
      'ការប្រើប្រាស់ខុសគោលការណ៍ Meta ឬផ្ញើសារ Spam អាចបណ្តាលឱ្យគណនីត្រូវបានផ្អាកបណ្ដោះអាសន្ន ឬបិទសិទ្ធិប្រើប្រាស់។',
    ],
  },
  {
    number: '4',
    title: 'ភាពជាម្ចាស់ទិន្នន័យ (Data Ownership & Privacy)',
    content: [
      'You retain full ownership of your Facebook Page content, customer conversations, daily reports, automation rules, and Chat Bot templates. We do not sell, rent, or share your business or customer data with advertisers or unauthorized third parties.',
      'Data storage, authentication, and access control are powered by Supabase (PostgreSQL with Row Level Security), Meta Graph API / Webhooks, and Cloudinary for media uploads you choose to attach.',
    ],
  },
  {
    number: '5',
    title: 'សេវាកម្ម និងដែនកំណត់ Meta API (Service Availability & Rate Limits)',
    content: [
      `${APP_NAME} relies on third-party APIs (Meta Graph API, Meta Webhooks, Supabase, and Cloudinary). Availability, sync speed, and message delivery may be temporarily affected by Meta Platform rate limits, Page restrictions, or upstream maintenance.`,
      'We reserve the right to update, improve, or pause features in order to protect system stability and remain compliant with Meta Platform policies.',
    ],
  },
  {
    number: '6',
    title: 'ការបញ្ចប់សេវា និងការលុបទិន្នន័យ (Termination & Data Deletion)',
    content: [
      'You may stop using the service at any time by disconnecting Facebook inside Settings, removing the app from your Facebook Business Integrations, or requesting permanent data deletion via our Data Deletion page or support email.',
      `សម្រាប់ការស្នើសុំលុបទិន្នន័យទាំងស្រុង សូមចូលទៅទំព័រ Data Deletion ឬផ្ញើអ៊ីមែលមកកាន់ ${APP_CONTACT_EMAIL}។`,
    ],
  },
  {
    number: '7',
    title: 'ការកំណត់ការទទួលខុសត្រូវ (Limitation of Liability)',
    content: [
      `${APP_NAME} is provided "as is" and "as available" without warranties of any kind. ${APP_CREATOR} is not liable for indirect damages, loss of business, or actions taken by Meta (such as Page suspensions or policy enforcement) resulting from your Page content or account activity.`,
    ],
  },
  {
    number: '8',
    title: 'ទំនាក់ទំនង (Contact Information)',
    content: [
      `If you have questions about these Terms of Service, please contact ${APP_CREATOR} at ${APP_CONTACT_EMAIL}.`,
      `កំណែបច្ចុប្បន្ន៖ ${APP_VERSION} · ធ្វើបច្ចុប្បន្នភាពថ្ងៃទី ${APP_RELEASE_DATE}`,
    ],
  },
];

export function TermsOfServiceView({
  onBack,
  backLabel,
  onNavigatePrivacy,
  onNavigateDataDeletion,
}: TermsOfServiceViewProps) {
  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="p-2.5 rounded-2xl bg-blue-50 border border-blue-200/70 shrink-0">
              <Reports3D className="w-8 h-8" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                  Terms of Service — លក្ខខណ្ឌប្រើប្រាស់
                </h1>
              </div>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Official Terms of Service for <strong className="text-slate-900">{APP_NAME}</strong> — Facebook Page analytics, SLA response tracking, and Messenger management platform.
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

        <div className="mt-5 flex flex-wrap items-center gap-4 text-xs text-slate-500 border-t border-slate-100 pt-4">
          <span className="inline-flex items-center gap-1.5">
            <UserRound3D className="w-4 h-4" />
            <span>Operator: {APP_CREATOR}</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
            <Clock3D className="w-4 h-4" />
            <span>Updated: {APP_RELEASE_DATE}</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <Link3D className="w-4 h-4" />
            <span className="text-blue-700 font-medium">{APP_CONTACT_EMAIL}</span>
          </span>
        </div>

        {(onNavigatePrivacy || onNavigateDataDeletion) && (
          <div className="mt-4 flex flex-wrap items-center gap-4 text-xs font-medium">
            {onNavigatePrivacy && (
              <button
                type="button"
                onClick={onNavigatePrivacy}
                className="inline-flex items-center gap-1.5 text-emerald-700 hover:underline whitespace-nowrap"
              >
                <Shield3D className="w-4 h-4" />
                <span>Privacy Policy</span>
              </button>
            )}
            {onNavigateDataDeletion && (
              <button
                type="button"
                onClick={onNavigateDataDeletion}
                className="inline-flex items-center gap-1.5 text-rose-700 hover:underline whitespace-nowrap"
              >
                <span>Data Deletion Instructions</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4">
        {TERMS_SECTIONS.map((section) => (
          <section
            key={section.number}
            className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-2xs space-y-2.5"
          >
            <h2 className="flex items-center gap-2.5 text-base font-bold text-slate-900">
              <span className="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 border border-blue-200/70 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                {section.number}
              </span>
              <span>{section.title}</span>
            </h2>

            {section.content?.map((para, idx) => (
              <p key={idx} className="text-sm text-slate-700 leading-relaxed pl-9">
                {para}
              </p>
            ))}

            {section.bullets && (
              <ul className="space-y-2 pl-9">
                {section.bullets.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-sm text-slate-700 leading-relaxed">
                    <Check3D className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
