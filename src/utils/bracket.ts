import type { MatchRecord, ScheduleDay, TeamInfo } from '../types/tournament.ts';

export type MatchSource = string | { w: number };

export const MATCH_NUMBERS = [39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49] as const;
export type MatchNumber = (typeof MATCH_NUMBERS)[number];

export const MATCH_DEFS: Record<number, [MatchSource, MatchSource]> = {
  41: ['dfd', 'utt'],
  40: ['gon', 'iub'],
  42: ['far', 'pri'],
  39: ['eas', 'grn'],
  44: ['prt', { w: 41 }],
  45: ['bar', { w: 40 }],
  43: ['chi', { w: 42 }],
  46: ['khu', { w: 39 }],
  47: [{ w: 44 }, { w: 45 }],
  48: [{ w: 43 }, { w: 46 }],
  49: [{ w: 47 }, { w: 48 }],
};

export const NEXT_MATCH: Record<number, number | undefined> = {
  41: 44,
  40: 45,
  42: 43,
  39: 46,
  44: 47,
  45: 47,
  43: 48,
  46: 48,
  47: 49,
  48: 49,
};

export type RoundKey = 'group' | 'quarter' | 'semi' | 'final';

export const ROUND_META: Record<number, { key: RoundKey; label: string }> = {
  39: { key: 'group', label: 'গ্রুপ স্টেজ' },
  40: { key: 'group', label: 'গ্রুপ স্টেজ' },
  41: { key: 'group', label: 'গ্রুপ স্টেজ' },
  42: { key: 'group', label: 'গ্রুপ স্টেজ' },
  43: { key: 'quarter', label: 'কোয়ার্টার ফাইনাল' },
  44: { key: 'quarter', label: 'কোয়ার্টার ফাইনাল' },
  45: { key: 'quarter', label: 'কোয়ার্টার ফাইনাল' },
  46: { key: 'quarter', label: 'কোয়ার্টার ফাইনাল' },
  47: { key: 'semi', label: 'সেমিফাইনাল' },
  48: { key: 'semi', label: 'সেমিফাইনাল' },
  49: { key: 'final', label: 'ফাইনাল' },
};

export const INITIAL_TEAMS: Record<string, TeamInfo> = {
  dfd: { id: 'dfd', name: 'ড্যাফোডিল ইন্টারন্যাশনাল ইউনিভার্সিটি', short: 'ড্যা', hue: 262, logo: null },
  utt: { id: 'utt', name: 'উত্তরা ইউনিভার্সিটি', short: 'উ', hue: 340, logo: null },
  gon: { id: 'gon', name: 'গণ বিশ্ববিদ্যালয়', short: 'গ', hue: 150, logo: null },
  iub: { id: 'iub', name: 'IUBAT', short: 'IU', hue: 200, logo: null },
  prt: { id: 'prt', name: 'পোর্ট সিটি ইন্টারন্যাশনাল ইউনিভার্সিটি', short: 'পো', hue: 20, logo: null },
  bar: { id: 'bar', name: 'বরেন্দ্র বিশ্ববিদ্যালয়', short: 'ব', hue: 95, logo: null },
  chi: { id: 'chi', name: 'চিটাগং ইন্ডিপেনডেন্ট ইউনিভার্সিটি', short: 'চি', hue: 175, logo: null },
  khu: { id: 'khu', name: 'খুলনা বিশ্ববিদ্যালয়', short: 'খু', hue: 45, logo: null },
  eas: { id: 'eas', name: 'ইস্টার্ন ইউনিভার্সিটি', short: 'ই', hue: 300, logo: null },
  grn: { id: 'grn', name: 'গ্রিন ইউনিভার্সিটি অব বাংলাদেশ', short: 'গ্রি', hue: 130, logo: null },
  far: { id: 'far', name: 'ফারইস্ট ইন্টারন্যাশনাল ইউনিভার্সিটি', short: 'ফা', hue: 230, logo: null },
  pri: { id: 'pri', name: 'প্রাইমএশিয়া বিশ্ববিদ্যালয়', short: 'প্রা', hue: 320, logo: null },
};

export const INITIAL_SCHEDULE: ScheduleDay[] = [
  {
    id: 'day-0',
    date: '১৪ ডিসেম্বর ২০২৬',
    weekday: 'সোমবার',
    matches: [{ matchNo: 39, time: 'নির্ধারিত' }],
  },
  {
    id: 'day-1',
    date: '১৫ ডিসেম্বর ২০২৬',
    weekday: 'মঙ্গলবার',
    matches: [
      { matchNo: 40, time: 'সকাল ৯:০০' },
      { matchNo: 41, time: 'সকাল ১১:৩০' },
      { matchNo: 42, time: 'দুপুর ২:৩০' },
    ],
  },
  {
    id: 'day-2',
    date: '১৭ ডিসেম্বর ২০২৬',
    weekday: 'বৃহস্পতিবার',
    matches: [
      { matchNo: 43, time: 'দুপুর ১:০০' },
      { matchNo: 44, time: 'দুপুর ২:০০' },
    ],
  },
  {
    id: 'day-3',
    date: '১৮ ডিসেম্বর ২০২৬',
    weekday: 'শুক্রবার',
    matches: [
      { matchNo: 45, time: 'সকাল ১০:০০' },
      { matchNo: 46, time: 'দুপুর ২:০০' },
    ],
  },
  {
    id: 'day-4',
    date: '২০ ডিসেম্বর ২০২৬',
    weekday: 'রবিবার',
    matches: [
      {
        matchNo: 47,
        time: 'সকাল ১১:০০',
        stage: 'সেমিফাইনাল, ঢাকা অঞ্চল',
        venue: 'জাতীয় স্টেডিয়াম, ঢাকা',
      },
      {
        matchNo: 48,
        time: 'দুপুর ২:৩০',
        stage: 'সেমিফাইনাল, ঢাকা অঞ্চল',
        venue: 'জাতীয় স্টেডিয়াম, ঢাকা',
      },
    ],
  },
  {
    id: 'day-5',
    date: '২৩ ডিসেম্বর ২০২৬',
    weekday: 'বুধবার',
    matches: [
      {
        matchNo: 49,
        time: 'দুপুর ২:৩০',
        stage: 'ফাইনাল, ঢাকা অঞ্চল',
        venue: 'জাতীয় স্টেডিয়াম, ঢাকা',
      },
    ],
  },
];

export const INITIAL_SETTINGS = {
  titleLine1: 'ইস্পাহানি-প্রথম আলো আন্তবিশ্ববিদ্যালয়',
  titleLine2: 'ফুটবল টুর্নামেন্ট-২০২৬',
  subtitle: 'চতুর্থ আসর · নকআউট পদ্ধতি · ৫০টি বিশ্ববিদ্যালয়, ৪টি অঞ্চল ও ৮টি গ্রুপ',
  venue: 'ড্যাফোডিল ইন্টারন্যাশনাল ইউনিভার্সিটি, ঢাকা',
};

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBn(val: number | string): string {
  return String(val).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function isValidScore(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

export function getTeamLogoSrc(logo: string): string {
  return logo.startsWith('data:') ? logo : `/api/uploads/${logo}`;
}

export function getWinnerIndex(
  matchNo: number,
  matches: Record<number, MatchRecord>
): 0 | 1 | null {
  const rec = matches[matchNo];
  if (!rec || !rec.done) return null;
  const resolved = resolveMatchTeams(matchNo, matches);
  if (!resolved[0] || !resolved[1]) return null;
  if (isValidScore(rec.sa) && isValidScore(rec.sb) && rec.sa !== rec.sb) {
    return rec.sa > rec.sb ? 0 : 1;
  }
  if (isValidScore(rec.pa) && isValidScore(rec.pb) && rec.pa !== rec.pb) {
    return rec.pa > rec.pb ? 0 : 1;
  }
  return rec.w === 0 || rec.w === 1 ? rec.w : null;
}

export function getWinnerTeamId(
  matchNo: number,
  matches: Record<number, MatchRecord>
): string | null {
  const idx = getWinnerIndex(matchNo, matches);
  if (idx === null) return null;
  return resolveMatchTeams(matchNo, matches)[idx];
}

export function resolveMatchTeams(
  matchNo: number,
  matches: Record<number, MatchRecord>,
  visited: Set<number> = new Set()
): [string | null, string | null] {
  const def = MATCH_DEFS[matchNo];
  if (!def || visited.has(matchNo)) return [null, null];
  const nextVisited = new Set(visited);
  nextVisited.add(matchNo);

  const resolveSlot = (src: MatchSource): string | null => {
    if (typeof src === 'string') return src;
    const idx = getWinnerIndexFromVisited(src.w, matches, nextVisited);
    if (idx === null) return null;
    return resolveMatchTeams(src.w, matches, nextVisited)[idx];
  };

  return [resolveSlot(def[0]), resolveSlot(def[1])];
}

function getWinnerIndexFromVisited(
  matchNo: number,
  matches: Record<number, MatchRecord>,
  visited: Set<number>
): 0 | 1 | null {
  const rec = matches[matchNo];
  if (!rec || !rec.done) return null;
  const resolved = resolveMatchTeams(matchNo, matches, visited);
  if (!resolved[0] || !resolved[1]) return null;
  if (isValidScore(rec.sa) && isValidScore(rec.sb) && rec.sa !== rec.sb) {
    return rec.sa > rec.sb ? 0 : 1;
  }
  if (isValidScore(rec.pa) && isValidScore(rec.pb) && rec.pa !== rec.pb) {
    return rec.pa > rec.pb ? 0 : 1;
  }
  return rec.w === 0 || rec.w === 1 ? rec.w : null;
}

export function buildScheduleMap(
  schedule: ScheduleDay[]
): Record<number, { dateShort: string; date: string; time: string; venue?: string; stage?: string }> {
  const map: Record<
    number,
    { dateShort: string; date: string; time: string; venue?: string; stage?: string }
  > = {};
  for (const day of schedule) {
    const dateShort = day.date.replace(/\s*২০২৬$/, '').trim();
    for (const slot of day.matches) {
      map[slot.matchNo] = {
        dateShort,
        date: day.date,
        time: slot.time,
        venue: slot.venue,
        stage: slot.stage,
      };
    }
  }
  return map;
}
