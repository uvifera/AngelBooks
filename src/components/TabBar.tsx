export type TabId =
  | 'home'
  | 'text'
  | 'dictionary'
  | 'flashcards'
  | 'quotes'
  | 'gallery';

interface TabBarProps {
  active: TabId;
  onChange: (tab: TabId) => void;
  /** Gallery keeps the bar, but a reading session can hide it if ever needed. */
  hidden?: boolean;
}

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'text', label: 'Text' },
  { id: 'dictionary', label: 'Dictionary' },
  { id: 'flashcards', label: 'Flashcards' },
  { id: 'quotes', label: 'Quotes' },
  { id: 'gallery', label: 'Gallery' },
];

function TabIcon({ id, active }: { id: TabId; active: boolean }) {
  const stroke = active ? 'var(--ab-accent)' : 'var(--ab-text-dim)';
  const common = {
    width: 21,
    height: 21,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke,
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  switch (id) {
    case 'home':
      return (
        <svg {...common}>
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5 9.5V21h14V9.5" />
        </svg>
      );
    case 'text':
      return (
        <svg {...common}>
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5V5.5Z" />
          <path d="M8 7.5h8M8 11h8M8 14.5h5" />
        </svg>
      );
    case 'dictionary':
      return (
        <svg {...common}>
          <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4Z" />
          <path d="M8 20a3 3 0 0 1 0-6h11" />
          <path d="M9 8h6" />
        </svg>
      );
    case 'flashcards':
      return (
        <svg {...common}>
          <rect x="3" y="7" width="14" height="12" rx="3" />
          <path d="M7 4h10a3 3 0 0 1 3 3v9" />
        </svg>
      );
    case 'quotes':
      return (
        <svg {...common}>
          <path d="M9 7H5v6h4v4H5" />
          <path d="M19 7h-4v6h4v4h-4" />
        </svg>
      );
    case 'gallery':
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="3" />
          <path d="m8 15 3-3 2 2 3-4 2 5" />
          <circle cx="8.5" cy="9" r="1.2" />
        </svg>
      );
    default:
      return null;
  }
}

export function TabBar({ active, onChange, hidden }: TabBarProps) {
  if (hidden) return null;

  return (
    <nav
      className="fixed bottom-0 left-1/2 z-50 w-full max-w-[440px] -translate-x-1/2 border-t border-line bg-card/95 backdrop-blur-xl transition-colors"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="flex h-[62px] w-full items-stretch justify-between gap-0.5 px-1">
        {TABS.map((tab) => {
          const isActive = tab.id === active;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              className="flex min-w-0 flex-1 flex-col items-center justify-center gap-[2px] rounded-[12px] py-1 transition active:scale-95"
              aria-label={tab.label}
              aria-current={isActive ? 'page' : undefined}
            >
              <div
                className={`flex h-[28px] w-[42px] items-center justify-center rounded-[14px] transition-colors ${
                  isActive ? 'bg-tinted' : 'bg-transparent'
                }`}
              >
                <TabIcon id={tab.id} active={isActive} />
              </div>
              <span
                className={`w-full truncate text-center text-[10px] leading-[13px] transition-colors ${
                  isActive ? 'font-bold text-accent' : 'font-semibold text-dim'
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
