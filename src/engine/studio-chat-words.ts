import { APPROVAL_GONE } from '../board/studio.js';
import type { ChatLanguage } from './studio-chat-prompts.js';

/** APPROVAL_GONE in Arabic (US-61): what the chat answers a message asking to approve, reopen or lock a screen. */
const APPROVAL_GONE_AR = 'لم يعد الاعتماد جزءًا من الاستوديو. اختر خيار الشاشة بزر «Use this one».';

/**
 * The AI Designer's own words in a chat reply (US-52, US-57), in the language of the message: what it did, what it
 * left, and why. Part of the Studio chat (studio-chat.ts); the steps of the work have theirs in studio-chat-progress.ts.
 */

export const CHAT_WORDS: Record<
  ChatLanguage,
  {
    changed: (list: string) => string;
    stopped: (list: string) => string;
    stoppedNothing: string;
    systemChanged: (v: number) => string;
    partly: (why: string) => string;
    renamed: (from: string, to: string) => string;
    duplicated: (copy: string, screens: number, from: string) => string;
    deleteHere: string;
    named: (sketch: string, screen: string) => string;
    screenNamed: (screen: string) => string;
    drewVariants: (n: number, screen: string | null, list: string, using: string | null) => string;
    stoppedVariants: (list: string) => string;
    fullScreens: (screens: string[]) => string;
    fewerRoom: (screen: string, drew: number, asked: number) => string;
    offTokens: (variant: string, system: string, values: string) => string;
    plainStyles: string;
    needsDesignSystem: (sketch: string) => string;
    picked: (screen: string, variant: string) => string;
    noVariant: (screen: string, variant: string) => string;
    noScreen: (screen: string) => string;
    approvalGone: string;
    notSaved: (screens: string[]) => string;
    deletedWhileDrawn: (screen: string) => string;
  }
> = {
  English: {
    drewVariants: (n, screen, list, using) =>
      screen
        ? `Done. ${n === 1 ? `1 variant of ${screen} is drawn` : `${n} variants of ${screen} are drawn`}: ${list}. Variant ${using ?? 'A'} is in use; pick another with "Use this one".`
        : `Done. ${n} variants are drawn: ${list}. ${using ? `Each screen uses its variant ${using}` : 'Each screen uses its best variant'}; pick another with "Use this one".`,
    stoppedVariants: (list) => `Stopped. The finished variants are kept: ${list}. Nothing half drawn was saved.`,
    fullScreens: (s) =>
      `${s.length === 1 ? `${s[0]} already has 3 variants (A, B and C), so I drew no new one for it` : `${s.slice(0, -1).join(', ')} and ${s[s.length - 1]} already have 3 variants each (A, B and C), so I drew no new one for them`}. I can replace one: pick it with "Use this one", then tell me what to change.`,
    fewerRoom: (screen, drew, asked) => `${screen} had room for only ${drew === 1 ? '1 more variant' : `${drew} more variants`}, so I drew ${drew}, not ${asked}: a screen shows up to 3 variants (A, B and C).`,
    offTokens: (variant, system, values) => `${variant} uses what "${system}" does not have: ${values}.`,
    plainStyles: 'Drawn in plain styles: the sketch has no design system.',
    needsDesignSystem: (sketch) => `"${sketch}" has no design system selected, so I drew nothing. Select one, then ask again, so the variants use its colors, fonts and sizes. Or skip to draw them in plain styles this once.`,
    picked: (screen, variant) => `Done. ${screen} now uses variant ${variant}. The other variants stay.`,
    noVariant: (screen, variant) => `${screen} has no variant ${variant}. Nothing changed.`,
    noScreen: (screen) => `The sketch has no screen "${screen}". Nothing changed.`,
    approvalGone: APPROVAL_GONE,
    named: (sketch, screen) => `I named the sketch "${sketch}" and its first screen "${screen}". You can rename both later.`,
    screenNamed: (screen) => `I named the new screen "${screen}". You can rename it later.`,
    renamed: (from, to) => `Done. "${from}" is now called "${to}".`,
    duplicated: (copy, n, from) => `Done. I made "${copy}" with ${n === 1 ? '1 screen' : `${n} screens`}, each with all its variants and the same drawing in use, and no conversation. "${from}" is unchanged.`,
    deleteHere: "To delete a sketch, use Delete in its ⋯ menu on the Sketches page: it asks first and says how many screens go with it.",
    notSaved: (s) => `Not saved: ${s.length === 1 ? `${s[0]} was` : `${s.slice(0, -1).join(', ')} and ${s[s.length - 1]} were`} changed elsewhere while I drew. The drawings are kept here on this computer. "Save them anyway" saves them as a new version on top; the other version stays in the history.`,
    deletedWhileDrawn: (s) => `"${s}" was deleted while I drew it, so its drawing was not saved.`,
    changed: (list) => `Done. New versions: ${list}.`,
    stopped: (list) => `Stopped. The finished screens are kept as a new version: ${list}.`,
    stoppedNothing: 'Stopped before anything was finished. Nothing changed.',
    systemChanged: (v) => `Done. The design system is now version ${v}.`,
    partly: (why) => `The rest did not get done: ${why}`,
  },
  Arabic: {
    drewVariants: (n, screen, list, using) =>
      screen
        ? `تم. رسمت ${n} من نسخ "${screen}": ${list}. النسخة ${using ?? 'A'} هي المستخدمة؛ اختر غيرها بزر «Use this one».`
        : `تم. رسمت ${n} من النسخ: ${list}. ${using ? `كل شاشة تستخدم نسختها ${using}` : 'كل شاشة تستخدم أفضل نسخها'}؛ اختر غيرها بزر «Use this one».`,
    stoppedVariants: (list) => `توقفت. النسخ التي انتهت محفوظة: ${list}. لم يُحفظ شيء نصف مرسوم.`,
    fullScreens: (s) =>
      `في ${s.map((x) => `"${x}"`).join(' و')} ثلاث نسخ (A وB وC) بالفعل، فلم أرسم نسخة جديدة. يمكنني استبدال واحدة منها: اخترها بزر «Use this one»، ثم أخبرني بما تريد تغييره.`,
    fewerRoom: (screen, drew, asked) => `في "${screen}" مكان لعدد ${drew} فقط من النسخ الجديدة، فرسمت ${drew} بدل ${asked}: تعرض الشاشة ثلاث نسخ على الأكثر (A وB وC).`,
    offTokens: (variant, system, values) => `النسخة ${variant} تستخدم ما ليس في "${system}": ${values}.`,
    plainStyles: 'رسمتها بأنماط بسيطة: لا نظام تصميم لهذا المخطط.',
    needsDesignSystem: (sketch) => `لم يُختر نظام تصميم للمخطط "${sketch}"، فلم أرسم شيئًا. اختر نظامًا ثم اطلب مرة أخرى لتستخدم النسخ ألوانه وخطوطه وأحجامه، أو تخطَّ لأرسمها بأنماط بسيطة هذه المرة.`,
    picked: (screen, variant) => `تم. صارت "${screen}" تستخدم النسخة ${variant}. باقي النسخ محفوظة.`,
    noVariant: (screen, variant) => `لا توجد في "${screen}" نسخة ${variant}. لم يتغير شيء.`,
    noScreen: (screen) => `لا توجد في المخطط شاشة "${screen}". لم يتغير شيء.`,
    approvalGone: APPROVAL_GONE_AR,
    named: (sketch, screen) => `سمّيت المخطط "${sketch}" وشاشته الأولى "${screen}". يمكنك تغيير الاسمين لاحقًا.`,
    screenNamed: (screen) => `سمّيت الشاشة الجديدة "${screen}". يمكنك تغيير اسمها لاحقًا.`,
    renamed: (from, to) => `تم. صار اسم المخطط "${to}" بدل "${from}".`,
    duplicated: (copy, n, from) => `تم. أنشأت "${copy}" وفيه ${n} من الشاشات، كل منها بكل بدائلها وبنفس الرسم المستخدم، وبلا محادثة. لم يتغير "${from}".`,
    deleteHere: 'لحذف مخطط، استخدم «حذف» من قائمة ⋯ في بطاقته في صفحة المخططات: يسألك أولًا ويذكر عدد الشاشات التي ستُحذف معه.',
    notSaved: (s) => `لم تُحفظ: تغيّرت ${s.map((x) => `"${x}"`).join(' و')} في مكان آخر أثناء الرسم. الرسوم محفوظة هنا على هذا الجهاز. زر «Save them anyway» يحفظها نسخة جديدة فوقها، وتبقى النسخة الأخرى في السجل.`,
    deletedWhileDrawn: (s) => `حُذفت الشاشة "${s}" أثناء رسمها، فلم يُحفظ رسمها.`,
    changed: (list) => `تم. النسخ الجديدة: ${list}.`,
    stopped: (list) => `توقفت. الشاشات التي انتهت محفوظة في نسخة جديدة: ${list}.`,
    stoppedNothing: 'توقفت قبل أن ينتهي أي شيء. لم يتغير شيء.',
    systemChanged: (v) => `تم. نظام التصميم الآن في النسخة ${v}.`,
    partly: (why) => `لم يكتمل الباقي: ${why}`,
  },
};
