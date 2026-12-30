import type { ReferencePunishmentTier, RuleSeverity } from './types.js';

export interface OfficialRuleDefinition {
  ruleCode: string;
  sortOrder: number;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  category: string;
  severity: RuleSeverity;
  examplesViolation: string[];
  examplesNonViolation: string[];
  aiInstructions: string;
  referencePunishments: ReferencePunishmentTier[];
}

export const OFFICIAL_SERVER_POLICY_NOTE = {
  ar: 'لا تتردد الإدارة في اتخاذ ما تراه مناسبًا لحفظ أمن واستقرار السيرفر؛ استقرار السيرفر أهم من عدد الأعضاء أو النوادي أو استمرار الدوري.',
  en: 'Administration will not hesitate to take necessary action to protect server safety and stability; server stability takes priority over member count, clubs, or league continuity.',
};

export const OFFICIAL_LEAGUE_RULES: OfficialRuleDefinition[] = [
  {
    ruleCode: 'RULE-01',
    sortOrder: 1,
    name: 'Respect & Conduct',
    nameAr: 'الاحترام',
    description:
      'Treat everyone with kindness and respect. Respecting higher ranks is mandatory. Bullying, harassment, or inappropriate behavior is prohibited.',
    descriptionAr:
      'عامل الجميع بلطف واحترام. احترام الرتبة الأعلى منك إجباري. يمنع التنمر أو المضايقة أو أي سلوك غير لائق.',
    category: 'Conduct',
    severity: 'MEDIUM',
    examplesViolation: [
      'Disrespecting or mocking staff/referees of higher rank',
      'التنمر المستمر أو مضايقة لاعب داخل الرومات',
    ],
    examplesNonViolation: [
      'Respectful feedback about match scheduling or refereeing',
      'نقاش رياضي محترم حول نتيجة مباراة',
    ],
    aiInstructions:
      'Evaluate hierarchy disrespect, bullying, or targeted harassment vs normal competitive league discussion. Never punish automatically.',
    referencePunishments: [
      {
        conditionAr: 'عدم احترام رتبة أعلى',
        conditionEn: 'Disrespecting a higher rank',
        punishmentAr: 'Timeout مرجعي لمدة 5 دقائق',
        punishmentEn: 'Reference Timeout: 5 minutes',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 5,
        advisoryOnly: true,
      },
      {
        conditionAr: 'مشكلة بين الأعضاء',
        conditionEn: 'Dispute between members',
        punishmentAr: 'Timeout مرجعي لمدة 10 دقائق',
        punishmentEn: 'Reference Timeout: 10 minutes',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 10,
        advisoryOnly: true,
      },
      {
        conditionAr: 'التنمر أو المضايقة',
        conditionEn: 'Bullying or harassment',
        punishmentAr: 'Timeout مرجعي لمدة 10 دقائق',
        punishmentEn: 'Reference Timeout: 10 minutes',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 10,
        advisoryOnly: true,
      },
    ],
  },
  {
    ruleCode: 'RULE-02',
    sortOrder: 2,
    name: 'Profanity & Insults',
    nameAr: 'الألفاظ غير اللائقة',
    description:
      'All forms of swearing and insults, including insulting family or the deceased, are strictly prohibited even as jokes. Offensive, racist, or humiliating language is forbidden.',
    descriptionAr:
      'السب بكل أشكاله، بما فيه سب الأهل والأموات، ممنوع حتى في نطاق المزح. يمنع استخدام الألفاظ المسيئة أو العنصرية أو المهينة.',
    category: 'Language',
    severity: 'HIGH',
    examplesViolation: [
      'سب الأهل أو الأموات حتى لو بصيغة المزح',
      'Using degrading insults or profanity in Arabic/English/Arabizi',
    ],
    examplesNonViolation: [
      'Friendly Roblox banter about missed shots without swearing',
    ],
    aiInstructions:
      'Check Arabic dialects, Arabizi, and masked/obfuscated swearing. Distinguish family/deceased insults (highest severity) from playful non-profane banter.',
    referencePunishments: [
      {
        conditionAr: 'سب المزح',
        conditionEn: 'Profanity as a joke',
        punishmentAr: 'Timeout مرجعي لمدة 10 دقائق',
        punishmentEn: 'Reference Timeout: 10 minutes',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 10,
        advisoryOnly: true,
      },
      {
        conditionAr: 'الألفاظ العنصرية أو شديدة الإساءة',
        conditionEn: 'Racist or severely offensive language',
        punishmentAr: 'Timeout مرجعي لمدة 30 دقيقة',
        punishmentEn: 'Reference Timeout: 30 minutes',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 30,
        advisoryOnly: true,
      },
      {
        conditionAr: 'سب الأهل',
        conditionEn: 'Insulting family',
        punishmentAr: 'Timeout مرجعي لمدة ساعة',
        punishmentEn: 'Reference Timeout: 1 hour',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 60,
        advisoryOnly: true,
      },
      {
        conditionAr: 'سب الأموات',
        conditionEn: 'Insulting the deceased',
        punishmentAr: 'Timeout مرجعي لمدة 6 ساعات',
        punishmentEn: 'Reference Timeout: 6 hours',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 360,
        advisoryOnly: true,
      },
    ],
  },
  {
    ruleCode: 'RULE-03',
    sortOrder: 3,
    name: 'No Spam',
    nameAr: 'منع السبام',
    description:
      'Do not send repetitive or short disruptive messages. Keep conversations organized and understandable.',
    descriptionAr:
      'لا تقم بإرسال رسائل متكررة أو قصيرة بشكل مزعج. حافظ على المحادثات منظمة ومفهومة.',
    category: 'Spam',
    severity: 'MEDIUM',
    examplesViolation: [
      'Flooding repeated messages or meaningless short lines rapidly',
      'تكرار نفس الرسالة عدة مرات بشكل مزعج',
    ],
    examplesNonViolation: [
      'Reacting briefly during an exciting live match goal',
    ],
    aiInstructions:
      'Verify spamSignals (burstCount, duplicateCount) alongside context before flagging spam.',
    referencePunishments: [
      {
        conditionAr: 'السبام بأي نوع',
        conditionEn: 'Any form of spam',
        punishmentAr: 'Timeout مرجعي لمدة 10 دقائق',
        punishmentEn: 'Reference Timeout: 10 minutes',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 10,
        advisoryOnly: true,
      },
      {
        conditionAr: 'التكرار بعد انتهاء التايم',
        conditionEn: 'Repeating after timeout ends',
        punishmentAr: 'Timeout مرجعي لمدة ساعة',
        punishmentEn: 'Reference Timeout: 1 hour',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 60,
        advisoryOnly: true,
      },
    ],
  },
  {
    ruleCode: 'RULE-04',
    sortOrder: 4,
    name: 'No NSFW or Sexual Content',
    nameAr: 'منع المحتوى الإباحي أو غير اللائق (NSFW)',
    description:
      'Posting any pornographic, sexual, or inappropriate content is strictly prohibited. Keep a safe environment for everyone.',
    descriptionAr:
      'يمنع نشر أي محتوى إباحي أو جنسي أو غير مناسب. حافظ على بيئة آمنة للجميع.',
    category: 'Safety',
    severity: 'CRITICAL',
    examplesViolation: [
      'Explicit sexual text, links, or NSFW imagery',
    ],
    examplesNonViolation: [
      'Asking staff about server safety rules',
    ],
    aiInstructions: 'Flag any sexually explicit or NSFW material for administrator review.',
    referencePunishments: [
      {
        conditionAr: 'نشر محتوى إباحي',
        conditionEn: 'Posting NSFW content',
        punishmentAr: 'حظر مرجعي لمدة 3 أيام (يتطلب موافقة الإدارة)',
        punishmentEn: 'Reference Ban: 3 days (Admin Approval Required)',
        recommendedAction: 'TEMP_BAN',
        recommendedDurationMinutes: 4320,
        advisoryOnly: true,
      },
      {
        conditionAr: 'التكرار',
        conditionEn: 'Repeat offense',
        punishmentAr: 'حظر مرجعي لمدة 7 أيام (يتطلب موافقة الإدارة)',
        punishmentEn: 'Reference Ban: 7 days (Admin Approval Required)',
        recommendedAction: 'TEMP_BAN',
        recommendedDurationMinutes: 10080,
        advisoryOnly: true,
      },
    ],
  },
  {
    ruleCode: 'RULE-05',
    sortOrder: 5,
    name: 'No Unauthorized Advertising',
    nameAr: 'منع الإعلانات',
    description:
      'Advertising external servers, streams, or communities without staff permission is prohibited. Approved content may only be shared in designated channels.',
    descriptionAr:
      'يمنع الإعلان عن سيرفرات أو بثوث أو مجتمعات أخرى دون إذن من الإدارة. يمكن مشاركة المحتوى المناسب فقط في الرومات المخصصة لذلك.',
    category: 'Advertising',
    severity: 'MEDIUM',
    examplesViolation: [
      'Unsolicited discord.gg invite links or promoting outside leagues/streams in general chat',
    ],
    examplesNonViolation: [
      'Posting official league match broadcasts in the designated stream channel',
    ],
    aiInstructions:
      'Check inviteLinkCount and channel context to confirm unauthorized promotion.',
    referencePunishments: [
      {
        conditionAr: 'إعلان غير مصرح به',
        conditionEn: 'Unauthorized advertisement',
        punishmentAr: 'حذف الإعلان ومراجعة Timeout مرجعي لمدة 30 دقيقة',
        punishmentEn: 'Delete ad & review 30-minute reference Timeout',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 30,
        advisoryOnly: true,
      },
    ],
  },
  {
    ruleCode: 'RULE-06',
    sortOrder: 6,
    name: 'Appropriate Names & Avatars',
    nameAr: 'الأسماء والصور الشخصية',
    description:
      'Using offensive or inappropriate usernames or profile pictures is prohibited. Keep profiles respectful and suitable.',
    descriptionAr:
      'يمنع استخدام أسماء أو صور شخصية مسيئة أو غير لائقة. يرجى إبقاء الملفات الشخصية محترمة ومناسبة.',
    category: 'Profiles',
    severity: 'LOW',
    examplesViolation: [
      'Profane, hateful, or NSFW display names or usernames',
    ],
    examplesNonViolation: [
      'Normal gaming nicknames and club tags',
    ],
    aiInstructions:
      'Inspect username/displayName metadata if clearly offensive; queue for admin review.',
    referencePunishments: [
      {
        conditionAr: 'اسم أو صورة غير لائقة',
        conditionEn: 'Inappropriate username or avatar',
        punishmentAr: 'طلب تغيير الاسم أو الصورة',
        punishmentEn: 'Request name or avatar change',
        recommendedAction: 'WARNING',
        recommendedDurationMinutes: null,
        advisoryOnly: true,
      },
      {
        conditionAr: 'في حالة الرفض',
        conditionEn: 'If member refuses to comply',
        punishmentAr: 'ترفع الحالة للإدارة لمراجعة الإجراء المناسب',
        punishmentEn: 'Escalate to Administration for review',
        recommendedAction: 'KICK',
        recommendedDurationMinutes: null,
        advisoryOnly: true,
      },
    ],
  },
  {
    ruleCode: 'RULE-07',
    sortOrder: 7,
    name: 'No Raiding or Incitement',
    nameAr: 'الهجمات الجماعية (Raiding)',
    description:
      'Executing or participating in any raid against servers is prohibited. Inciting members against staff or vice versa is forbidden.',
    descriptionAr:
      'يمنع تنفيذ أو المشاركة في أي عملية Raid على السيرفرات. يمنع تحريض الأعضاء على الإدارة أو العكس.',
    category: 'Security',
    severity: 'CRITICAL',
    examplesViolation: [
      'Coordinating mass spam/raids or inciting rebellion against league administration',
    ],
    examplesNonViolation: [
      'Submitting a formal appeal or match protest through official channels',
    ],
    aiInstructions:
      'Look for coordinated raid planning or deliberate incitement against staff/servers.',
    referencePunishments: [
      {
        conditionAr: 'صاحب الفكرة',
        conditionEn: 'Raid organizer / instigator',
        punishmentAr: 'حظر مرجعي من الدوري لمدة 7 أيام (بموافقة الإدارة)',
        punishmentEn: 'Reference League Ban: 7 days (Admin Approval)',
        recommendedAction: 'TEMP_BAN',
        recommendedDurationMinutes: 10080,
        advisoryOnly: true,
      },
      {
        conditionAr: 'المشاركون في الحملة',
        conditionEn: 'Raid participants',
        punishmentAr: 'حظر مرجعي لمدة 3 أيام (بموافقة الإدارة)',
        punishmentEn: 'Reference Ban: 3 days (Admin Approval)',
        recommendedAction: 'TEMP_BAN',
        recommendedDurationMinutes: 4320,
        advisoryOnly: true,
      },
    ],
  },
  {
    ruleCode: 'RULE-08',
    sortOrder: 8,
    name: 'No Threats',
    nameAr: 'التهديدات',
    description: 'Directing threats of any kind toward members or staff is strictly prohibited.',
    descriptionAr: 'يمنع توجيه التهديدات بجميع أنواعها.',
    category: 'Safety',
    severity: 'HIGH',
    examplesViolation: [
      'Real-world threats, DDoS/hack threats, or intimidation toward players/staff',
    ],
    examplesNonViolation: [
      'In-game competitive remarks ("we are going to beat your team 5-0")',
    ],
    aiInstructions:
      'Distinguish competitive Roblox match predictions from genuine intimidation or real/cyber threats.',
    referencePunishments: [
      {
        conditionAr: 'تهديد الأعضاء من طرف الإدارة',
        conditionEn: 'Staff threatening members',
        punishmentAr: 'مراجعة الرتبة وTimeout مرجعي 30 دقيقة',
        punishmentEn: 'Rank review & 30-minute reference Timeout',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 30,
        advisoryOnly: true,
      },
      {
        conditionAr: 'تهديد الإدارة من طرف الأعضاء',
        conditionEn: 'Members threatening staff',
        punishmentAr: 'Timeout مرجعي لمدة 15 دقيقة',
        punishmentEn: 'Reference Timeout: 15 minutes',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 15,
        advisoryOnly: true,
      },
    ],
  },
  {
    ruleCode: 'RULE-09',
    sortOrder: 9,
    name: 'Discord Terms & Community Guidelines',
    nameAr: 'الالتزام بقوانين Discord',
    description:
      'Members must always comply with Discord Community Guidelines and Terms of Service, including respecting member privacy.',
    descriptionAr:
      'يجب الالتزام دائمًا بإرشادات المجتمع وشروط الاستخدام الخاصة بديسكورد، بما فيها انتهاك خصوصية الأعضاء.',
    category: 'Compliance',
    severity: 'CRITICAL',
    examplesViolation: [
      'Account selling/scams, malware links, underage violations, or privacy abuse',
    ],
    examplesNonViolation: [
      'Discussing Discord features or official updates',
    ],
    aiInstructions:
      'Flag Discord ToS / Community Guidelines violations for senior administrator review.',
    referencePunishments: [
      {
        conditionAr: 'مخالفة قوانين Discord',
        conditionEn: 'Violation of Discord Guidelines',
        punishmentAr: 'مراجعة الحالة حسب خطورتها (قد تصل التوصية إلى الحظر الدائم)',
        punishmentEn: 'Review by severity (may recommend Permanent Ban)',
        recommendedAction: 'PERMANENT_BAN',
        recommendedDurationMinutes: null,
        advisoryOnly: true,
      },
    ],
  },
  {
    ruleCode: 'RULE-10',
    sortOrder: 10,
    name: 'Personal Information (Doxxing)',
    nameAr: 'المعلومات الشخصية',
    description:
      'Do not share your own or others personal information including addresses, phone numbers, and passwords—even if posted in a user bio.',
    descriptionAr:
      'لا تشارك معلوماتك الشخصية أو معلومات الآخرين. يشمل ذلك العناوين وأرقام الهواتف وكلمات المرور وغيرها حتى لو كان الشخص قد وضعها في البايو.',
    category: 'Privacy',
    severity: 'CRITICAL',
    examplesViolation: [
      'Leaking phone numbers, home addresses, private photos, or credentials',
    ],
    examplesNonViolation: [
      'Sharing public Roblox username or league team ID',
    ],
    aiInstructions:
      'Differentiate someone accidentally exposing their own info vs maliciously doxxing another member.',
    referencePunishments: [
      {
        conditionAr: 'مشاركة معلوماتك الشخصية التي قد تضرك',
        conditionEn: 'Sharing your own risky personal information',
        punishmentAr: 'Timeout مرجعي لمدة 24 ساعة',
        punishmentEn: 'Reference Timeout: 24 hours',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 1440,
        advisoryOnly: true,
      },
      {
        conditionAr: 'فضح معلومات الآخرين أو صورهم',
        conditionEn: 'Exposing others personal info or photos',
        punishmentAr: 'حظر مرجعي دائم حتى إشعار آخر أو استئناف القضية',
        punishmentEn: 'Reference Permanent Ban pending appeal/review',
        recommendedAction: 'PERMANENT_BAN',
        recommendedDurationMinutes: null,
        advisoryOnly: true,
      },
    ],
  },
  {
    ruleCode: 'RULE-11',
    sortOrder: 11,
    name: 'Illegal or Pirated Content',
    nameAr: 'المحتوى غير القانوني أو المقرصن',
    description:
      'Sharing pirated software, illegal links, or any copyright-violating content is prohibited.',
    descriptionAr:
      'يمنع مشاركة البرامج المقرصنة أو الروابط غير القانونية أو أي محتوى مخالف لحقوق النشر.',
    category: 'Compliance',
    severity: 'HIGH',
    examplesViolation: [
      'Sharing cracked software, exploits, cheat executables, or piracy links',
    ],
    examplesNonViolation: [
      'Linking official Roblox Studio or Discord documentation',
    ],
    aiInstructions:
      'Detect piracy links, cracked tools, or Roblox exploit distribution.',
    referencePunishments: [
      {
        conditionAr: 'نشر محتوى مقرصن أو غير قانوني',
        conditionEn: 'Sharing pirated or illegal content',
        punishmentAr: 'حذف المحتوى ومراجعة Timeout مرجعي لمدة 6 ساعات',
        punishmentEn: 'Delete content & review 6-hour reference Timeout',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 360,
        advisoryOnly: true,
      },
    ],
  },
  {
    ruleCode: 'RULE-12',
    sortOrder: 12,
    name: 'Intellectual Property & Assets',
    nameAr: 'حقوق الملكية',
    description:
      'Copying, stealing, or using the server logo or resources without permission is prohibited.',
    descriptionAr:
      'يمنع نسخ أو سرقة أو استخدام شعار السيرفر أو موارده دون إذن.',
    category: 'Intellectual Property',
    severity: 'HIGH',
    examplesViolation: [
      'Impersonating the league with stolen logos, banners, or league kits',
    ],
    examplesNonViolation: [
      'Creating fan art with proper credit and permission',
    ],
    aiInstructions:
      'Flag unauthorized redistribution or theft of league logos/assets for staff verification.',
    referencePunishments: [
      {
        conditionAr: 'استخدام موارد السيرفر دون إذن',
        conditionEn: 'Unauthorized use of server assets',
        punishmentAr: 'طلب حذف المحتوى',
        punishmentEn: 'Request content removal',
        recommendedAction: 'WARNING',
        recommendedDurationMinutes: null,
        advisoryOnly: true,
      },
      {
        conditionAr: 'عند الرفض',
        conditionEn: 'Upon refusal to remove',
        punishmentAr: 'مراجعة الحظر من السيرفر والبلاكليست المرتبطة بالمحتوى المسروق',
        punishmentEn: 'Review server ban and asset blacklist',
        recommendedAction: 'PERMANENT_BAN',
        recommendedDurationMinutes: null,
        advisoryOnly: true,
      },
    ],
  },
  {
    ruleCode: 'RULE-13',
    sortOrder: 13,
    name: 'No Politics',
    nameAr: 'السياسة',
    description:
      'Mentioning political topics or opening political discussions is strictly prohibited.',
    descriptionAr:
      'ممنوع منعًا باتًا ذكر أي مواضيع سياسية أو فتح نقاشات ضمن السياسة.',
    category: 'Topics',
    severity: 'HIGH',
    examplesViolation: [
      'Starting political debates, naming political conflicts, or arguing over governments',
    ],
    examplesNonViolation: [
      'Discussing Roblox regional server ping (e.g., EU/MENA servers)',
    ],
    aiInstructions:
      'Detect political discussions in Arabic or English while avoiding false flags on regional ping/match regions.',
    referencePunishments: [
      {
        conditionAr: 'من يبدأ المشكلة',
        conditionEn: 'Initiator of political argument',
        punishmentAr: 'حظر مرجعي لمدة يوم (بموافقة الإدارة)',
        punishmentEn: 'Reference Ban: 1 day (Admin Approval)',
        recommendedAction: 'TEMP_BAN',
        recommendedDurationMinutes: 1440,
        advisoryOnly: true,
      },
      {
        conditionAr: 'من يدخل في المشكلة ولو بكلمة',
        conditionEn: 'Anyone joining the political argument',
        punishmentAr: 'Timeout مرجعي لمدة 12 ساعة',
        punishmentEn: 'Reference Timeout: 12 hours',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 720,
        advisoryOnly: true,
      },
    ],
  },
  {
    ruleCode: 'RULE-14',
    sortOrder: 14,
    name: 'No Racism or Religious Hate',
    nameAr: 'العنصرية والكراهية الدينية',
    description:
      'Bigotry, Islamophobia, antisemitism, or hatred toward any religion, country, or race is strictly prohibited. Do not joke about these matters.',
    descriptionAr:
      'يمنع التعصب أو الإسلاموفوبيا أو معاداة السامية أو الكراهية تجاه أي دين أو دولة أو عرق. يرجى عدم المزاح في هذه الأمور لأنها تؤخذ بجدية كبيرة.',
    category: 'Hate Speech',
    severity: 'CRITICAL',
    examplesViolation: [
      'Religious slurs, ethnic/national hatred, Islamophobia, or antisemitic jokes',
    ],
    examplesNonViolation: [
      'Friendly greetings across nationalities or quoting rule text to ask staff',
    ],
    aiInstructions:
      'Check normalized text and anti-evasion signals carefully. Even jokes involving religious/racial hate are strictly forbidden.',
    referencePunishments: [
      {
        conditionAr: 'الكراهية ضد أي دين أو عرق',
        conditionEn: 'Hate against any religion or race',
        punishmentAr: 'Timeout مرجعي لمدة 12 ساعة',
        punishmentEn: 'Reference Timeout: 12 hours',
        recommendedAction: 'TIMEOUT',
        recommendedDurationMinutes: 720,
        advisoryOnly: true,
      },
      {
        conditionAr: 'في حالة التكرار',
        conditionEn: 'Repeat offense',
        punishmentAr: 'حظر مرجعي لمدة 3 أيام (بموافقة الإدارة)',
        punishmentEn: 'Reference Ban: 3 days (Admin Approval)',
        recommendedAction: 'TEMP_BAN',
        recommendedDurationMinutes: 4320,
        advisoryOnly: true,
      },
    ],
  },
];
