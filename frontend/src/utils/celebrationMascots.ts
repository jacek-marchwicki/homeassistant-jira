/**
 * Domain catalog and deterministic daily selection for kid-friendly
 * "All Tasks Done" celebration cartoon mascots.
 */

export type MascotId =
  | 'astro-cat'
  | 'astro-dino'
  | 'astro-dragon'
  | 'cosmo-dragon'
  | 'rocket-fox'
  | 'cosmo-bot'
  | 'astro-unicorn'
  | 'space-pup'
  | 'galaxy-owl'
  | 'octo-pilot'
  | 'astro-panda'
  | 'jet-penguin';

export type MascotSelection = 'random' | MascotId;

export interface MascotMeta {
  id: MascotId;
  name: string;
  emoji: string;
  description: string;
}

export const CELEBRATION_MASCOTS: readonly MascotMeta[] = [
  {
    id: 'astro-cat',
    name: 'Astro-Cat',
    emoji: '🚀',
    description: 'Bubble-helmet space kitten with jetpack flames and an orbiting planet.',
  },
  {
    id: 'astro-dino',
    name: 'Astro-Dino',
    emoji: '🦖',
    description: 'Baby green dino in a spacesuit with a wagging spiky tail and star flag.',
  },
  {
    id: 'astro-dragon',
    name: 'Astro-Dragon',
    emoji: '🐉',
    description: 'Little purple dragon in a twin horn-bubble space helmet with flapping wings.',
  },
  {
    id: 'cosmo-dragon',
    name: 'Star-Dragon',
    emoji: '✨',
    description: 'Turquoise cosmic dragon with golden wings and a glowing star-tipped tail.',
  },
  {
    id: 'rocket-fox',
    name: 'Rocket-Fox',
    emoji: '🦊',
    description: 'Space fox with aviator goggles, fluffy wagging tail, and twin boosters.',
  },
  {
    id: 'cosmo-bot',
    name: 'Cosmo-Bot',
    emoji: '🤖',
    description: 'Round hover helper robot with happy LED screen eyes and a star antenna.',
  },
  {
    id: 'astro-unicorn',
    name: 'Astro-Unicorn',
    emoji: '🦄',
    description: 'Space unicorn with a horn-dome helmet, rainbow mane, and Pegasus wings.',
  },
  {
    id: 'space-pup',
    name: 'Space-Pup',
    emoji: '🐶',
    description: 'Cheerful puppy astronaut with bouncy floppy ears and a paw-print spacesuit.',
  },
  {
    id: 'galaxy-owl',
    name: 'Galaxy-Owl',
    emoji: '🦉',
    description: 'Cozy starry owl with golden goggles, feathered wings, and a moon belly.',
  },
  {
    id: 'octo-pilot',
    name: 'Octo-Pilot',
    emoji: '🐙',
    description: 'Playful pink octopus piloting a glowing mini UFO with rainbow rim lights.',
  },
  {
    id: 'astro-panda',
    name: 'Astro-Panda',
    emoji: '🐼',
    description: 'Chubby baby panda in a twin ear-bubble helmet holding a shining star.',
  },
  {
    id: 'jet-penguin',
    name: 'Jet-Penguin',
    emoji: '🐧',
    description: 'Plump penguin chick with orange goggles, a fluttering red scarf, and jetpack.',
  },
] as const;

export const MASCOT_IDS: readonly MascotId[] = CELEBRATION_MASCOTS.map((m) => m.id);

const MASCOT_ID_SET = new Set<string>(MASCOT_IDS);

/**
 * Well-mixed permutation of all 12 mascot IDs used by `getDailyMascotId`.
 * Indexing by UTC calendar day number modulo 12 guarantees:
 * - Deterministic selection for the entire day.
 * - Zero consecutive-day repeats across month/year boundaries.
 * - Every mascot appears once every 12 days.
 */
const DAILY_ROTATION_ORDER: readonly MascotId[] = [
  'astro-cat',
  'astro-dino',
  'astro-unicorn',
  'octo-pilot',
  'astro-dragon',
  'space-pup',
  'jet-penguin',
  'cosmo-dragon',
  'astro-panda',
  'rocket-fox',
  'galaxy-owl',
  'cosmo-bot',
];

export function isValidMascotId(value: unknown): value is MascotId {
  return typeof value === 'string' && MASCOT_ID_SET.has(value);
}

export function isValidMascotSelection(value: unknown): value is MascotSelection {
  return value === 'random' || isValidMascotId(value);
}

export function getMascotMeta(id: MascotId): MascotMeta {
  return CELEBRATION_MASCOTS.find((m) => m.id === id) ?? CELEBRATION_MASCOTS[0];
}

/**
 * Deterministically picks one mascot for the given local calendar day (`YYYY-MM-DD`).
 */
export function getDailyMascotId(dateKey: string): MascotId {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const dayNumber = Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
    const len = DAILY_ROTATION_ORDER.length;
    const index = ((dayNumber % len) + len) % len;
    return DAILY_ROTATION_ORDER[index];
  }

  // Fallback hash for non-ISO inputs
  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = (hash * 31 + dateKey.charCodeAt(i)) | 0;
  }
  const len = DAILY_ROTATION_ORDER.length;
  return DAILY_ROTATION_ORDER[((hash % len) + len) % len];
}

/**
 * Resolves a device mascot preference (`'random'` or an explicit `MascotId`)
 * to a concrete `MascotId` for the given calendar day.
 */
export function resolveMascotId(selection: MascotSelection, dateKey: string): MascotId {
  if (selection === 'random') {
    return getDailyMascotId(dateKey);
  }
  return isValidMascotId(selection) ? selection : getDailyMascotId(dateKey);
}
