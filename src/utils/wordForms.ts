import type { DictionaryWord } from '../types';

/**
 * Generates the surface forms of an English dictionary word/phrase so saved
 * words stay underlined when they appear inflected in the book text
 * (occur → occurs, occurred, occurring; set up → sets up, setting up).
 *
 * The generator is intentionally generous: it may include a rare/incorrect
 * spelling (e.g. both occurred and occured), which is harmless because the
 * reader only underlines forms that actually appear in the book.
 */

const IRREGULAR_FORMS: Record<string, string[]> = {
  // Verbs
  be: ['am', 'is', 'are', 'was', 'were', 'been', 'being'],
  have: ['has', 'had', 'having'],
  do: ['does', 'did', 'done', 'doing'],
  go: ['goes', 'went', 'gone', 'going'],
  say: ['says', 'said', 'saying'],
  get: ['gets', 'got', 'gotten', 'getting'],
  make: ['makes', 'made', 'making'],
  know: ['knows', 'knew', 'known', 'knowing'],
  think: ['thinks', 'thought', 'thinking'],
  take: ['takes', 'took', 'taken', 'taking'],
  see: ['sees', 'saw', 'seen', 'seeing'],
  come: ['comes', 'came', 'coming'],
  find: ['finds', 'found', 'finding'],
  give: ['gives', 'gave', 'given', 'giving'],
  tell: ['tells', 'told', 'telling'],
  feel: ['feels', 'felt', 'feeling'],
  become: ['becomes', 'became', 'becoming'],
  leave: ['leaves', 'left', 'leaving'],
  put: ['puts', 'putting'],
  mean: ['means', 'meant', 'meaning'],
  keep: ['keeps', 'kept', 'keeping'],
  let: ['lets', 'letting'],
  begin: ['begins', 'began', 'begun', 'beginning'],
  hold: ['holds', 'held', 'holding'],
  bring: ['brings', 'brought', 'bringing'],
  write: ['writes', 'wrote', 'written', 'writing'],
  sit: ['sits', 'sat', 'sitting'],
  stand: ['stands', 'stood', 'standing'],
  lose: ['loses', 'lost', 'losing'],
  pay: ['pays', 'paid', 'paying'],
  meet: ['meets', 'met', 'meeting'],
  set: ['sets', 'setting'],
  learn: ['learns', 'learned', 'learnt', 'learning'],
  lead: ['leads', 'led', 'leading'],
  understand: ['understands', 'understood', 'understanding'],
  speak: ['speaks', 'spoke', 'spoken', 'speaking'],
  grow: ['grows', 'grew', 'grown', 'growing'],
  win: ['wins', 'won', 'winning'],
  buy: ['buys', 'bought', 'buying'],
  send: ['sends', 'sent', 'sending'],
  build: ['builds', 'built', 'building'],
  fall: ['falls', 'fell', 'fallen', 'falling'],
  cut: ['cuts', 'cutting'],
  sell: ['sells', 'sold', 'selling'],
  break: ['breaks', 'broke', 'broken', 'breaking'],
  spend: ['spends', 'spent', 'spending'],
  drive: ['drives', 'drove', 'driven', 'driving'],
  draw: ['draws', 'drew', 'drawn', 'drawing'],
  eat: ['eats', 'ate', 'eaten', 'eating'],
  drink: ['drinks', 'drank', 'drunk', 'drinking'],
  sleep: ['sleeps', 'slept', 'sleeping'],
  wake: ['wakes', 'woke', 'woken', 'waking'],
  wear: ['wears', 'wore', 'worn', 'wearing'],
  choose: ['chooses', 'chose', 'chosen', 'choosing'],
  forget: ['forgets', 'forgot', 'forgotten', 'forgetting'],
  forgive: ['forgives', 'forgave', 'forgiven', 'forgiving'],
  freeze: ['freezes', 'froze', 'frozen', 'freezing'],
  hide: ['hides', 'hid', 'hidden', 'hiding'],
  ride: ['rides', 'rode', 'ridden', 'riding'],
  rise: ['rises', 'rose', 'risen', 'rising'],
  shake: ['shakes', 'shook', 'shaken', 'shaking'],
  sing: ['sings', 'sang', 'sung', 'singing'],
  steal: ['steals', 'stole', 'stolen', 'stealing'],
  swim: ['swims', 'swam', 'swum', 'swimming'],
  throw: ['throws', 'threw', 'thrown', 'throwing'],
  fly: ['flies', 'flew', 'flown', 'flying'],
  lie: ['lies', 'lay', 'lain', 'lying'],
  lay: ['lays', 'laid', 'laying'],
  hit: ['hits', 'hitting'],
  hurt: ['hurts', 'hurting'],
  cost: ['costs', 'costing'],
  teach: ['teaches', 'taught', 'teaching'],
  catch: ['catches', 'caught', 'catching'],
  fight: ['fights', 'fought', 'fighting'],
  seek: ['seeks', 'sought', 'seeking'],
  sling: ['slings', 'slung', 'slinging'],
  strike: ['strikes', 'struck', 'striking'],
  cling: ['clings', 'clung', 'clinging'],
  dig: ['digs', 'dug', 'digging'],
  hang: ['hangs', 'hung', 'hanging'],
  shine: ['shines', 'shone', 'shining'],
  shoot: ['shoots', 'shot', 'shooting'],
  light: ['lights', 'lit', 'lighting'],
  deal: ['deals', 'dealt', 'dealing'],
  dream: ['dreams', 'dreamed', 'dreamt', 'dreaming'],
  burn: ['burns', 'burned', 'burnt', 'burning'],
  smell: ['smells', 'smelled', 'smelt', 'smelling'],
  spell: ['spells', 'spelled', 'spelt', 'spelling'],
  spill: ['spills', 'spilled', 'spilt', 'spilling'],
  spoil: ['spoils', 'spoiled', 'spoilt', 'spoiling'],
  prove: ['proves', 'proved', 'proven', 'proving'],
  show: ['shows', 'showed', 'shown', 'showing'],
  run: ['runs', 'ran', 'running'],
  read: ['reads', 'reading'],
  // Irregular nouns
  man: ['men'],
  woman: ['women'],
  child: ['children'],
  person: ['people'],
  mouse: ['mice'],
  foot: ['feet'],
  tooth: ['teeth'],
  goose: ['geese'],
  ox: ['oxen'],
  life: ['lives'],
  wife: ['wives'],
  knife: ['knives'],
  leaf: ['leaves'],
  wolf: ['wolves'],
  shelf: ['shelves'],
  half: ['halves'],
  self: ['selves'],
  thief: ['thieves'],
  loaf: ['loaves'],
  calf: ['calves'],
  analysis: ['analyses'],
  crisis: ['crises'],
  thesis: ['theses'],
  phenomenon: ['phenomena'],
  criterion: ['criteria'],
  datum: ['data'],
  medium: ['media'],
  index: ['indices', 'indexes'],
  matrix: ['matrices'],
  vertex: ['vertices'],
  cactus: ['cacti'],
  focus: ['foci'],
  fungus: ['fungi'],
  nucleus: ['nuclei'],
  radius: ['radii'],
  stimulus: ['stimuli'],
  syllabus: ['syllabi'],
  alumnus: ['alumni'],
  // Irregular adjectives
  good: ['better', 'best'],
  bad: ['worse', 'worst'],
  far: ['farther', 'further', 'farthest', 'furthest'],
  little: ['less', 'least'],
  many: ['more', 'most'],
  much: ['more', 'most'],
  old: ['older', 'elder', 'oldest', 'eldest'],
};

function doubledFinalConsonant(word: string): string | null {
  if (word.length < 3) return null;
  if (!/[^aeiou][aeiou][bcdfghjklmnpqrstvwxz]$/i.test(word)) return null;
  const last = word[word.length - 1];
  if (/[wxy]/i.test(last)) return null;
  return `${word}${last}`;
}

function generateRegularForms(word: string): string[] {
  const forms = new Set<string>([word]);
  const lower = word.toLowerCase();
  if (lower.length <= 2) {
    // Very short words ("in", "at", "to") would otherwise underline unrelated
    // words just by adding -s/-ing. Only irregular forms are useful there.
    return [...forms];
  }

  // Plural / third-person singular
  if (/[^aeiou]y$/i.test(lower)) {
    forms.add(`${lower.slice(0, -1)}ies`);
  } else if (/(?:s|x|z|ch|sh)$/i.test(lower)) {
    forms.add(`${lower}es`);
  } else if (/o$/i.test(lower)) {
    forms.add(`${lower}s`);
    forms.add(`${lower}es`);
  } else {
    forms.add(`${lower}s`);
  }

  // Past tense / past participle
  if (/e$/i.test(lower)) {
    forms.add(`${lower}d`);
  } else if (/[^aeiou]y$/i.test(lower)) {
    forms.add(`${lower.slice(0, -1)}ied`);
  } else {
    forms.add(`${lower}ed`);
    const doubled = doubledFinalConsonant(lower);
    if (doubled) forms.add(`${doubled}ed`);
    if (/c$/i.test(lower)) forms.add(`${lower}ked`);
  }

  // Present participle (-ing)
  if (/ie$/i.test(lower)) {
    forms.add(`${lower.slice(0, -2)}ying`);
  } else if (/e$/i.test(lower) && !/(?:ee|ye|oe)$/i.test(lower)) {
    forms.add(`${lower.slice(0, -1)}ing`);
  } else {
    forms.add(`${lower}ing`);
    const doubled = doubledFinalConsonant(lower);
    if (doubled) forms.add(`${doubled}ing`);
    if (/c$/i.test(lower)) forms.add(`${lower}king`);
  }

  return [...forms];
}

const IRREGULAR_BASE_BY_FORM = new Map<string, string>();
for (const [base, forms] of Object.entries(IRREGULAR_FORMS)) {
  for (const form of forms) {
    if (!IRREGULAR_BASE_BY_FORM.has(form.toLowerCase())) {
      IRREGULAR_BASE_BY_FORM.set(form.toLowerCase(), base);
    }
  }
}

const BASE_CANDIDATE_STOPWORDS = new Set([
  'the',
  'she',
  'he',
  'we',
  'me',
  'be',
  'by',
  'to',
  'in',
  'on',
  'at',
  'as',
  'is',
  'it',
  'of',
  'or',
  'an',
  'am',
  'do',
  'go',
  'so',
  'no',
  'my',
  'up',
  'us',
  'if',
]);

/** Best-effort base forms for a saved word that was itself inflected. */
function inferBaseCandidates(word: string): string[] {
  const candidates = new Set<string>();
  const lower = word.toLowerCase();
  if (lower.length < 4) return [];

  if (lower.endsWith('ied')) candidates.add(`${lower.slice(0, -3)}y`);
  if (lower.endsWith('ies')) candidates.add(`${lower.slice(0, -3)}y`);

  if (lower.endsWith('ed')) {
    const stem = lower.slice(0, -2);
    if (stem.length >= 3) candidates.add(stem);
    if (stem.length >= 2) candidates.add(`${stem}e`);
    if (/([bcdfghjklmnpqrstvwxz])\1$/i.test(stem)) candidates.add(stem.slice(0, -1));
  }

  if (lower.endsWith('ing')) {
    const stem = lower.slice(0, -3);
    if (stem.length >= 3) candidates.add(stem);
    if (stem.length >= 2) candidates.add(`${stem}e`);
    if (/([bcdfghjklmnpqrstvwxz])\1$/i.test(stem)) candidates.add(stem.slice(0, -1));
  }

  if (lower.endsWith('es')) {
    candidates.add(lower.slice(0, -2));
    candidates.add(lower.slice(0, -1));
  } else if (lower.endsWith('s') && !lower.endsWith('ss')) {
    candidates.add(lower.slice(0, -1));
  }

  const irregularBase = IRREGULAR_BASE_BY_FORM.get(lower);
  if (irregularBase) candidates.add(irregularBase);

  candidates.delete(lower);
  return [...candidates].filter(
    (candidate) =>
      candidate.length >= 3 &&
      /[aeiouy]/i.test(candidate) &&
      !BASE_CANDIDATE_STOPWORDS.has(candidate)
  );
}

function formsForBase(lower: string): string[] {
  const forms = new Set<string>([lower]);
  const irregular = IRREGULAR_FORMS[lower];
  if (irregular) {
    for (const form of irregular) forms.add(form.toLowerCase());
  }

  for (const form of generateRegularForms(lower)) {
    if (!irregular || form.endsWith('ing') || form.endsWith('s')) {
      forms.add(form);
    }
  }

  return [...forms];
}

function generateSingleWordForms(word: string): string[] {
  const lower = word.trim().toLowerCase();
  if (!lower) return [];

  const inferredBases = inferBaseCandidates(lower);
  const bases = inferredBases.length > 0 ? inferredBases : [lower];
  const forms = new Set<string>([lower]);
  for (const base of bases) {
    for (const form of formsForBase(base)) forms.add(form);
  }
  return [...forms];
}

export function generateWordForms(word: string): string[] {
  const trimmed = word.trim();
  if (!trimmed) return [];

  // Phrasal verbs / chosen phrases: inflect the first word
  // (set up → sets up, setting up; take care of → takes care of).
  const parts = trimmed.split(/\s+/);
  if (parts.length > 1) {
    const rest = parts.slice(1).join(' ');
    const headForms = generateSingleWordForms(parts[0]);
    return [...new Set(headForms.map((form) => `${form} ${rest.toLowerCase()}`))];
  }

  return generateSingleWordForms(trimmed);
}

export function findDictionaryWordForForm(
  words: DictionaryWord[],
  text: string
): DictionaryWord | undefined {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return undefined;
  const exact = words.find((word) => word.word.trim().toLowerCase() === normalized);
  if (exact) return exact;
  return words.find((word) => generateWordForms(word.word).includes(normalized));
}
