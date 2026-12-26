export interface AppVersionEntry {
  version: string;
  date: string;
  title: string;
  tag: 'major' | 'minor' | 'patch';
  current?: boolean;
  changes: string[];
}

export const APP_NAME = 'PagePulse';
export const APP_CREATOR = 'HOUT DARA';
export const APP_CONTACT_EMAIL = 'darahouthr@gmail.com';
export const APP_VERSION = 'v1.5.0';
export const APP_RELEASE_DATE = '20/12/2026';

export const APP_VERSION_HISTORY: AppVersionEntry[] = [
  {
    version: 'v1.5.0',
    date: '20/12/2026',
    title: 'កែលម្អ SLA, ឈ្មោះអ្នកផ្ញើ Chat Bot & Privacy Policy',
    tag: 'minor',
    current: true,
    changes: [
      'កែប្រែឈ្មោះអ្នកផ្ញើ Chat Bot ទៅជាឈ្មោះ Page ផ្ទាល់ និងបែងចែកស្លាក «អតិថិជន» និង «អ្នកឆ្លើយតប» ច្បាស់លាស់។',
      'ជួសជុលប្រព័ន្ធតាមដាន SLA ឱ្យប្ដូរទៅជា «មិនទាន់ឆ្លើយតប» និងរាប់ឡើងវិញពី ០ វិនាទីភ្លាមៗពេលអតិថិជន Reply ត្រឡប់មកវិញ។',
      'លុបជួរឈរ «សកម្មភាព» ចេញពីតារាង ដើម្បីមើលឃើញជួររយៈពេល & ល្បឿនឆ្លើយតបបានពេញលេញ។',
      'ប្ដូរឈ្មោះម៉ឺនុយឱ្យខ្លីស្អាត («របាយការណ៍ថ្ងៃថ្មី», «តាមដានអ្នកឆ្លើយតប», «Chat Bot», «កំណត់ត្រាមិន Reply», «ការកំណត់»)។',
      'បន្ថែមទំព័រ Privacy Policy ស្តង់ដារ (អ្នកបង្កើត: HOUT DARA) និងប្រព័ន្ធ Version History ផ្លូវការ។',
    ],
  },
  {
    version: 'v1.4.0',
    date: '19/12/2026',
    title: 'Cloudinary Signed Upload & Messenger Typing Indicator',
    tag: 'minor',
    changes: [
      'ភ្ជាប់សេវា Cloudinary Direct Signed Upload ដើម្បីផ្ទុករូបភាព សំឡេង និងវីដេអូផ្ទាល់ពីកម្មវិធីដោយមានសុវត្ថិភាព។',
      'បន្ថែមការបង្ហាញកំហុស និងស្ថានភាពជោគជ័យភ្លាមៗតាមជំហាននីមួយៗពេល Upload មេឌៀ។',
      'បន្ថែមសញ្ញាឡូត (...) ដូចមនុស្សកំពុងវាយសារផ្ទាល់លើ Messenger ក្នុងអំឡុងពេលរង់ចាំរវាងសារ Bot ទី១, ទី២, ទី៣។',
    ],
  },
  {
    version: 'v1.3.0',
    date: '17/12/2026',
    title: 'Direct Reply & Multi-Step Chat Bot Sequences',
    tag: 'minor',
    changes: [
      'បន្ថែមផ្ទាំងការសន្ទនាលម្អិត (Conversation Detail) អាចមើលសារ រូបភាព វីដេអូ និងស្ដាប់សារសំឡេង Voice បានផ្ទាល់។',
      'គាំទ្រការផ្ញើសារឆ្លើយតបផ្ទាល់ទៅកាន់ Facebook Messenger និង Comment ពីក្នុងប្រព័ន្ធ។',
      'បង្កើតប្រព័ន្ធ Chat Bot សារគំរូពហុជំហាន (រហូតដល់ ១៥ ជំហាន) ជាមួយ Emoji Picker, ថតសំឡេង, កំណត់ម៉ោងពន្យារពេល, «ផ្ញើឥឡូវ», និង «បញ្ឈប់»។',
    ],
  },
  {
    version: 'v1.2.0',
    date: '14/12/2026',
    title: 'Real-Time SLA Responder Tracker & Alerts',
    tag: 'minor',
    changes: [
      'បន្ថែមទំព័រតាមដានអ្នកឆ្លើយតបជាមួយកម្រិតល្បឿន ០–៥ នាទី (លឿន), ៥–១០ នាទី (មធ្យម), ១០–១៥ នាទី (យឺត), និង ≥១៥ នាទី (មិន Reply)។',
      'បន្ថែមនាឡិការាប់ផ្ទាល់រៀងរាល់ ១ វិនាទី និងកំណត់ត្រាមិន Reply ដោយស្វ័យប្រវត្តិ។',
      'បន្ថែមសំឡេងជូនដំណឹងពេលមានសារ Chat ថ្មីចូលពីអតិថិជន។',
    ],
  },
  {
    version: 'v1.1.0',
    date: '10/12/2026',
    title: 'Facebook Graph API, Webhooks & Auto Reports',
    tag: 'minor',
    changes: [
      'ភ្ជាប់គណនី Meta / Facebook OAuth ដើម្បីនាំចូល Page និងទាញទិន្នន័យ Comment & Chat ដោយស្វ័យប្រវត្តិ។',
      'បន្ថែមរបាយការណ៍ថ្ងៃថ្មី, សង្ខេបតាម Page នីមួយៗ, និងប្រព័ន្ធ Live Sync តាម Meta Webhooks។',
    ],
  },
  {
    version: 'v1.0.0',
    date: '05/12/2026',
    title: 'ការបង្កើតដំបូង (Initial Release)',
    tag: 'major',
    changes: [
      'បង្កើតកម្មវិធី PagePulse ដំបូងសម្រាប់គ្រប់គ្រង និងវិភាគរបាយការណ៍ Page Facebook ប្រចាំថ្ងៃ។',
      'រៀបចំប្រព័ន្ធចូលប្រើដោយគណនី Google និងរក្សាទុកទិន្នន័យឯកជនតាមគណនីនីមួយៗ (បច្ចុប្បន្នប្រើប្រាស់ Supabase Auth & PostgreSQL ជាមួយ RLS)។',
      'បន្ថែមទិដ្ឋភាពទូទៅ, របាយការណ៍ប្រចាំថ្ងៃ, ការគ្រប់គ្រង Page, និងការនាំចេញឯកសារ CSV។',
    ],
  },
];
