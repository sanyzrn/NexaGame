/**
 * برکتِ راه — the blessing between waves.
 *
 * After the first waves of a run the world holds still and three blessings are laid out; the
 * player takes one and carries it for the rest of the run. They are deliberately small, readable
 * boons (one heart, a quiver of triple shots, a filled power orb, a longer flame bow, score, a
 * guided feather) so the choice bends the run without breaking its balance.
 */
export type BlessingKind = 'heart' | 'quiver' | 'power' | 'flame' | 'fortune' | 'feather';

export interface BlessingDef {
  kind: BlessingKind;
  /** Persian name, shown on the card. */
  name: string;
  /** One line saying exactly what it does. */
  line: string;
  /** Accent colour for the card's medallion and rim. */
  color: number;
}

export const BLESSINGS: readonly BlessingDef[] = [
  {
    kind: 'heart',
    name: 'جان دوباره',
    line: 'یک جان به تو بازمی‌گردد؛ اگر پُر باشی، ۲۵۰ امتیاز.',
    color: 0xff6a6a,
  },
  {
    kind: 'quiver',
    name: 'ترکشِ پُر',
    line: 'سه تیر سه‌گانه به تیردان تو افزوده می‌شود.',
    color: 0xffd24a,
  },
  {
    kind: 'power',
    name: 'خشم پهلوان',
    line: 'نیروی مکتبت اینک آماده است — همین حالا رهایش کن.',
    color: 0xb35cd1,
  },
  {
    kind: 'flame',
    name: 'کمان آتشین',
    line: 'کمانت دو برابر همیشه شعله می‌کشد و تیرها را می‌سوزاند.',
    color: 0xff8a3a,
  },
  {
    kind: 'fortune',
    name: 'غنیمت',
    line: '۶۰۰ امتیاز و مشتی سکه برای پایان نبرد.',
    color: 0x3cc4b4,
  },
  {
    kind: 'feather',
    name: 'پرِ سیمرغ',
    line: 'تیر بعدی‌ات خود راه قلب دیو را می‌یابد.',
    color: 0xb8fff0,
  },
];

/**
 * Draws up to `count` different blessings from `pool`, in a random order.
 * Pure (the rng is injected) so the offer can be tested without Phaser.
 */
export function pickBlessings(
  pool: readonly BlessingDef[] = BLESSINGS,
  count = 3,
  rnd: () => number = Math.random,
): BlessingDef[] {
  const bag = pool.slice();
  const want = Math.max(0, Math.min(count, bag.length));
  for (let i = 0; i < want; i++) {
    const r = Math.max(0, Math.min(0.999999, rnd()));
    const j = i + Math.floor(r * (bag.length - i));
    const swap = bag[i];
    bag[i] = bag[j];
    bag[j] = swap;
  }
  return bag.slice(0, want);
}
