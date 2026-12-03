/**
 * برکتِ راه — the blessing between waves.
 *
 * After the first waves of a run the world holds still and three blessings are laid out; the
 * player takes one and carries it for the rest of the run. Every card has a category (so an offer
 * can be read at a glance), a rarity (rarer cards are offered less often) and, when two cards fit
 * together, a named synergy that fires the moment the pair is complete. One reroll per run lets a
 * bad offer be turned over.
 */
export type BlessingKind =
  | 'heart' | 'quiver' | 'power' | 'flame' | 'fortune' | 'feather'
  | 'heavy' | 'pierce' | 'bounce' | 'ward' | 'steady' | 'eagleEye' | 'reroll';

export type BlessingCategory = 'offense' | 'defense' | 'utility';
export type BlessingRarity = 'common' | 'rare' | 'epic';

export interface BlessingDef {
  kind: BlessingKind;
  /** Persian name, shown on the card. */
  name: string;
  /** One line saying exactly what it does. */
  line: string;
  /** Accent colour for the card's medallion and rim. */
  color: number;
  category: BlessingCategory;
  rarity: BlessingRarity;
}

export const CATEGORY_LABEL: Record<BlessingCategory, string> = {
  offense: 'تهاجمی',
  defense: 'دفاعی',
  utility: 'ابزاری',
};

export const RARITY_LABEL: Record<BlessingRarity, string> = {
  common: 'معمولی',
  rare: 'نادر',
  epic: 'افسانه',
};

export const RARITY_COLOR: Record<BlessingRarity, number> = {
  common: 0x9aa6cc,
  rare: 0x6ab0ff,
  epic: 0xffd24a,
};

/** How often a rarity turns up in an offer (weighted draw, not a percentage). */
export const RARITY_WEIGHT: Record<BlessingRarity, number> = {
  common: 3,
  rare: 2,
  epic: 1,
};

/**
 * A blessing whose boon cannot land still pays score, so a pick is never wasted: a full heart,
 * a full power orb, or a quiver already at its cap.
 */
export const WASTE_SCORE = { heart: 250, power: 250, quiver: 100, feather: 250, reroll: 300 } as const;

export const BLESSINGS: readonly BlessingDef[] = [
  // ---- offense
  {
    kind: 'quiver',
    name: 'ترکشِ پُر',
    line: 'سه تیر سه‌گانه به تیردان افزوده می‌شود؛ اگر پُر باشد، هر شارژ ۱۰۰ امتیاز.',
    color: 0xffd24a,
    category: 'offense',
    rarity: 'common',
  },
  {
    kind: 'flame',
    name: 'کمان آتشین',
    line: 'کمانت دو برابر همیشه شعله می‌کشد و تیرها را می‌سوزاند.',
    color: 0xff8a3a,
    category: 'offense',
    rarity: 'rare',
  },
  {
    kind: 'feather',
    name: 'پرِ سیمرغ',
    line: 'تیر بعدی‌ات خود راه قلب دیو را می‌یابد؛ اگر پر آماده باشد، ۲۵۰ امتیاز.',
    color: 0xb8fff0,
    category: 'offense',
    rarity: 'rare',
  },
  {
    kind: 'heavy',
    name: 'تیرِ گران',
    line: 'آسیب هر تیرت ۱۵٪ بیشتر می‌شود تا پایان نبرد.',
    color: 0xffa04a,
    category: 'offense',
    rarity: 'common',
  },
  {
    kind: 'pierce',
    name: 'پیکانِ نافذ',
    line: 'هر تیرت یک دشمن بیشتر را سوراخ می‌کند.',
    color: 0x6ab0ff,
    category: 'offense',
    rarity: 'rare',
  },
  {
    kind: 'bounce',
    name: 'کمانِ رستم',
    line: 'تیرهایت یک کمانهٔ بیشتر دارند؛ گوشه‌های تازه باز می‌شود.',
    color: 0xff7a4a,
    category: 'offense',
    rarity: 'epic',
  },
  // ---- defense
  {
    kind: 'heart',
    name: 'جان دوباره',
    line: 'یک جان به تو بازمی‌گردد؛ اگر پُر باشی، ۲۵۰ امتیاز.',
    color: 0xff6a6a,
    category: 'defense',
    rarity: 'common',
  },
  {
    kind: 'ward',
    name: 'سپرِ سیمرغ',
    line: 'یک ضربهٔ دیو را بی‌اثر می‌کند؛ تا نشکسته با توست.',
    color: 0x2fc4a2,
    category: 'defense',
    rarity: 'rare',
  },
  {
    kind: 'steady',
    name: 'پایداری',
    line: 'سنگ و صخره دیگر کمانت را نمی‌لرزاند.',
    color: 0x8a9ab8,
    category: 'defense',
    rarity: 'common',
  },
  // ---- utility
  {
    kind: 'power',
    name: 'خشم پهلوان',
    line: 'نیروی مکتبت اینک آماده است؛ اگر پُر باشد، ۲۵۰ امتیاز.',
    color: 0xb35cd1,
    category: 'utility',
    rarity: 'common',
  },
  {
    kind: 'fortune',
    name: 'غنیمت',
    line: '۶۰۰ امتیاز و مشتی سکه برای پایان نبرد.',
    color: 0x3cc4b4,
    category: 'utility',
    rarity: 'common',
  },
  {
    kind: 'eagleEye',
    name: 'چشمِ عقاب',
    line: 'نیروی مکتبت ۲۵٪ تندتر پر می‌شود.',
    color: 0x8a7cff,
    category: 'utility',
    rarity: 'rare',
  },
  {
    kind: 'reroll',
    name: 'برکتِ دوباره',
    line: 'یک ری‌رول دیگر برای برکت‌های این نبرد؛ اگر پیشنهادی نمانده، ۳۰۰ امتیاز.',
    color: 0xffd24a,
    category: 'utility',
    rarity: 'epic',
  },
];

// ---------------------------------------------------------------- synergies

export type SynergyId = 'dragon' | 'simorgh' | 'arash';

export interface SynergyDef {
  id: SynergyId;
  name: string;
  line: string;
  pair: readonly [BlessingKind, BlessingKind];
}

/** Two blessings that fit together: the moment both are held, the named boon wakes up. */
export const SYNERGIES: readonly SynergyDef[] = [
  {
    id: 'dragon',
    name: 'تیرِ اژدها',
    line: 'هر تیر سه‌گانه آتشین است و دشمن را می‌سوزاند.',
    pair: ['quiver', 'flame'],
  },
  {
    id: 'simorgh',
    name: 'جانِ سیمرغ',
    line: 'سپرِ سیمرغ که بشکند، یک جان به تو بازمی‌گرداند.',
    pair: ['ward', 'heart'],
  },
  {
    id: 'arash',
    name: 'تیرِ آرش',
    line: 'تیرِ راهنمای سیمرغ آتشین و سوراخ‌کننده است.',
    pair: ['feather', 'pierce'],
  },
];

/** Synergies whose both halves are held. Pure. */
export function synergiesFor(kinds: readonly BlessingKind[]): SynergyDef[] {
  return SYNERGIES.filter((s) => s.pair.every((k) => kinds.includes(k)));
}

// ---------------------------------------------------------------- draws

function weightOf(b: BlessingDef): number {
  return RARITY_WEIGHT[b.rarity];
}

/**
 * Draws up to `count` different blessings from `pool`, weighted by rarity, in a random order.
 * Pure (the rng is injected) so the offer can be tested without Phaser.
 */
export function pickBlessings(
  pool: readonly BlessingDef[] = BLESSINGS,
  count = 3,
  rnd: () => number = Math.random,
): BlessingDef[] {
  const bag = pool.slice();
  const want = Math.max(0, Math.min(count, bag.length));
  const out: BlessingDef[] = [];
  for (let i = 0; i < want; i++) {
    let total = 0;
    for (const b of bag) total += weightOf(b);
    let r = Math.max(0, Math.min(0.999999, rnd())) * total;
    let j = 0;
    while (j < bag.length - 1 && (r -= weightOf(bag[j])) >= 0) j++;
    out.push(bag.splice(j, 1)[0]);
  }
  return out;
}

/**
 * Adds `gain` triple-shot charges up to `max` and reports how many could not fit, so the scene can
 * pay for the overflow instead of silently losing it. Pure.
 */
export function quiverGain(current: number, gain: number, max: number): { next: number; wasted: number } {
  const next = Math.min(max, current + gain);
  return { next, wasted: Math.max(0, current + gain - next) };
}
