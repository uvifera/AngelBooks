import type { ReaderThemeId } from '../types';

export interface ThemeTokens {
  '--ab-bg': string;
  '--ab-text': string;
  '--ab-text-dim': string;
  '--ab-card': string;
  '--ab-tinted': string;
  '--ab-sheet': string;
  '--ab-study': string;
  '--ab-selected': string;
  '--ab-border': string;
  '--ab-border-strong': string;
  '--ab-accent': string;
  '--ab-accent-strong': string;
  '--ab-action': string;
  '--ab-action-ink': string;
  '--ab-daily': string;
  '--ab-success-surface': string;
  '--ab-success-text': string;
  '--ab-warm': string;
  '--ab-warm-surface': string;
}

export interface ReaderTheme {
  id: ReaderThemeId;
  /** Short label used in Settings & compact selectors. */
  label: string;
  /** Label shown in the Figma appearance sheet ("Midnight blue", "Lesbian flag", "Rainbow"). */
  figmaLabel: string;
  background: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  accentSoft: string;
  /** Color swatches rendered inside the theme tile. */
  swatches: string[];
  gradient: string[];
  tokens: ThemeTokens;
}

export const readerThemes: Record<ReaderThemeId, ReaderTheme> = {
  'dark-blue': {
    id: 'dark-blue',
    label: 'Dark Blue',
    figmaLabel: 'Midnight blue',
    background: '#081323',
    surface: '#10233D',
    text: '#EBF5FF',
    muted: '#B4C9E0',
    accent: '#A6DAFF',
    accentSoft: '#193956',
    swatches: ['#071426', '#153763', '#286FBD', '#6CB8FF', '#D1ECFF'],
    gradient: ['#071426', '#153763', '#286FBD', '#6CB8FF', '#D1ECFF'],
    tokens: {
      '--ab-bg': '#081323',
      '--ab-text': '#EBF5FF',
      '--ab-text-dim': '#B4C9E0',
      '--ab-card': '#10233D',
      '--ab-tinted': '#193956',
      '--ab-sheet': '#162B47',
      '--ab-study': '#132F52',
      '--ab-selected': '#245484',
      '--ab-border': '#284361',
      '--ab-border-strong': '#456B98',
      '--ab-accent': '#A6DAFF',
      '--ab-accent-strong': '#69B9FF',
      '--ab-action': '#9BD8FF',
      '--ab-action-ink': '#071A30',
      '--ab-daily': '#143961',
      '--ab-success-surface': '#143446',
      '--ab-success-text': '#ADE1F7',
      '--ab-warm': '#B8D9F9',
      '--ab-warm-surface': '#172D47',
    },
  },
  sunset: {
    id: 'sunset',
    label: 'Warm Sunset',
    figmaLabel: 'Lesbian flag',
    background: '#1B0D18',
    surface: '#2A1424',
    text: '#FFF2F7',
    muted: '#E3B8CC',
    accent: '#FF9A56',
    accentSoft: '#3D1D33',
    swatches: ['#D52D00', '#FF9A56', '#FFFFFF', '#D362A4', '#A30262'],
    gradient: ['#D52D00', '#FF9A56', '#FFFFFF', '#D362A4', '#A30262'],
    tokens: {
      '--ab-bg': '#1B0D18',
      '--ab-text': '#FFF2F7',
      '--ab-text-dim': '#E3B8CC',
      '--ab-card': '#2A1424',
      '--ab-tinted': '#3D1D33',
      '--ab-sheet': '#34182C',
      '--ab-study': '#421C35',
      '--ab-selected': '#6E2550',
      '--ab-border': '#562947',
      '--ab-border-strong': '#8E4372',
      '--ab-accent': '#FF9A56',
      '--ab-accent-strong': '#FF7640',
      '--ab-action': '#FF9A56',
      '--ab-action-ink': '#260A1B',
      '--ab-daily': '#38182E',
      '--ab-success-surface': '#3D1B30',
      '--ab-success-text': '#FFB4D6',
      '--ab-warm': '#FFD1B3',
      '--ab-warm-surface': '#3A1A2B',
    },
  },
  rainbow: {
    id: 'rainbow',
    label: 'Vibrant Rainbow',
    figmaLabel: 'Rainbow',
    background: '#111022',
    surface: '#1B1934',
    text: '#F7F5FF',
    muted: '#C3BBE0',
    accent: '#B484FF',
    accentSoft: '#29244A',
    swatches: ['#FF5E6A', '#FF974D', '#FFDE61', '#59E3A7', '#54ACFF', '#B484FF'],
    gradient: ['#FF5E6A', '#FF974D', '#FFDE61', '#59E3A7', '#54ACFF', '#B484FF'],
    tokens: {
      '--ab-bg': '#111022',
      '--ab-text': '#F7F5FF',
      '--ab-text-dim': '#C3BBE0',
      '--ab-card': '#1B1934',
      '--ab-tinted': '#29244A',
      '--ab-sheet': '#221E3F',
      '--ab-study': '#27234B',
      '--ab-selected': '#433878',
      '--ab-border': '#3B3466',
      '--ab-border-strong': '#6357A6',
      '--ab-accent': '#B484FF',
      '--ab-accent-strong': '#54ACFF',
      '--ab-action': '#59E3A7',
      '--ab-action-ink': '#0A1F17',
      '--ab-daily': '#241F45',
      '--ab-success-surface': '#193638',
      '--ab-success-text': '#59E3A7',
      '--ab-warm': '#FFDE61',
      '--ab-warm-surface': '#2E2646',
    },
  },
};

/** Slider order: 1) Warm Sunset, 2) Vibrant Rainbow, 3) Dark Blue. */
export const readerThemeOrder: ReaderThemeId[] = ['sunset', 'rainbow', 'dark-blue'];

/** Display order used in the Figma appearance card selector. */
export const figmaThemeOrder: ReaderThemeId[] = ['dark-blue', 'sunset', 'rainbow'];

export function themeForSlider(value: number): ReaderThemeId {
  const index = Math.min(Math.max(Math.round(value), 0), readerThemeOrder.length - 1);
  return readerThemeOrder[index];
}

export function sliderForTheme(id: ReaderThemeId): number {
  const index = readerThemeOrder.indexOf(id);
  return index === -1 ? 2 : index;
}

export function applyThemeTokens(themeId: ReaderThemeId): void {
  if (typeof document === 'undefined') return;
  const theme = readerThemes[themeId] ?? readerThemes['dark-blue'];
  const root = document.documentElement;
  for (const [key, value] of Object.entries(theme.tokens)) {
    root.style.setProperty(key, value);
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme.background);
}
