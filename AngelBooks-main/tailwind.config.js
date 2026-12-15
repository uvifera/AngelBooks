/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'var(--ab-bg)',
        ink: 'var(--ab-text)',
        dim: 'var(--ab-text-dim)',
        card: 'var(--ab-card)',
        tinted: 'var(--ab-tinted)',
        sheet: 'var(--ab-sheet)',
        study: 'var(--ab-study)',
        selected: 'var(--ab-selected)',
        line: 'var(--ab-border)',
        'line-strong': 'var(--ab-border-strong)',
        accent: 'var(--ab-accent)',
        'accent-strong': 'var(--ab-accent-strong)',
        action: 'var(--ab-action)',
        'action-ink': 'var(--ab-action-ink)',
        daily: 'var(--ab-daily)',
        'success-surface': 'var(--ab-success-surface)',
        'success-text': 'var(--ab-success-text)',
        warm: 'var(--ab-warm)',
        'warm-surface': 'var(--ab-warm-surface)',
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'system-ui', 'sans-serif'],
        display: ['Lora', 'Georgia', 'Cambria', 'serif'],
      },
      borderRadius: {
        '4xl': '2rem',
        '5xl': '2.5rem',
      },
      boxShadow: {
        soft: '0 12px 40px rgba(0, 0, 0, 0.35)',
        sheet: '0 12px 28px rgba(0, 0, 0, 0.52)',
      },
    },
  },
  plugins: [],
};
