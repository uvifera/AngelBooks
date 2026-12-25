import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import {
  downloadJSON,
  exportDatabase,
  formatReadingTime,
  getApiLog,
  getFlashcards,
  getProgress,
  getWords,
  importDatabase,
  uid,
  type DatabaseExport,
} from '../data/db';
import { figmaThemeOrder, readerThemes } from '../utils/theme';
import { loadSettings, saveSettings, type AppSettings } from '../utils/settings';
import {
  getAchievementDefinitions,
  getUnlockedAchievements,
  registerAchievementDefinition,
  removeAchievement,
  unlockAchievement,
  type AchievementDefinition,
} from '../services/achievements';
import { useTheme } from '../context/ThemeContext';
import type { Achievement, ApiLog, ReaderThemeId, UserProgress } from '../types';

interface SettingsViewProps {
  onBack?: () => void;
}

export function SettingsView({ onBack }: SettingsViewProps) {
  const { themeId, setThemeId } = useTheme();
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [progress, setProgress] = useState<UserProgress | null>(null);
  const [apiLog, setApiLog] = useState<ApiLog | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [counts, setCounts] = useState({ words: 0, cards: 0 });
  const [achievements, setAchievements] = useState<Achievement[]>(() =>
    getUnlockedAchievements()
  );
  const [definitions, setDefinitions] = useState<AchievementDefinition[]>(() =>
    getAchievementDefinitions()
  );
  const [showDev, setShowDev] = useState(false);
  const [devTitle, setDevTitle] = useState('');
  const [devDescription, setDevDescription] = useState('');
  const importRef = useRef<HTMLInputElement>(null);

  const loadData = async () => {
    const [words, cards, nextProgress, nextLog] = await Promise.all([
      getWords(),
      getFlashcards(),
      getProgress(),
      getApiLog(),
    ]);
    setCounts({ words: words.length, cards: cards.length });
    setProgress(nextProgress);
    setApiLog(nextLog);
  };

  const refreshAchievements = () => {
    setAchievements(getUnlockedAchievements());
    setDefinitions(getAchievementDefinitions());
  };

  useEffect(() => {
    loadData().catch(() => {});
  }, []);

  const update = (patch: Partial<AppSettings>) => {
    setSettings((previous) => {
      const next = { ...previous, ...patch };
      saveSettings(next);
      return next;
    });
    if (patch.defaultTheme) {
      setThemeId(patch.defaultTheme);
    }
  };

  const handleSelectTheme = (nextTheme: ReaderThemeId) => {
    setThemeId(nextTheme);
    setSettings((previous) => {
      const next = { ...previous, defaultTheme: nextTheme };
      saveSettings(next);
      return next;
    });
  };

  const handleExport = async () => {
    try {
      const data = await exportDatabase();
      const stamp = new Date().toISOString().slice(0, 10);
      downloadJSON(data, `angelbooks-backup-${stamp}.json`);
      setMessage('Backup downloaded. Keep it somewhere safe.');
    } catch (error) {
      setMessage((error as Error).message);
    }
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as DatabaseExport;
      await importDatabase(data);
      setMessage('Backup imported successfully.');
      await loadData();
      refreshAchievements();
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      event.target.value = '';
    }
  };

  const handleRegisterAchievement = () => {
    const title = devTitle.trim();
    if (!title) return;
    registerAchievementDefinition({
      id: `custom-${uid()}`,
      title,
      description: devDescription.trim() || 'Custom achievement',
      variant: 'accent',
    });
    setDevTitle('');
    setDevDescription('');
    refreshAchievements();
    setMessage('Achievement added to the registry.');
  };

  return (
    <div className="flex flex-col pt-[max(0.75rem,env(safe-area-inset-top))]">
      {/* Header with back button — Settings lives in Home now, not the TabBar */}
      <header className="flex items-start gap-3 px-5 pb-2 pt-[10px]">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Home"
            className="mt-1 flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[14px] bg-tinted text-accent outline outline-1 -outline-offset-1 outline-line transition active:scale-95"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
        )}
        <div className="flex min-w-0 flex-col items-start gap-[3px]">
          <h1 className="font-display text-[34px] font-normal leading-[42px] text-ink sm:text-[40px]">
            Settings
          </h1>
          <p className="text-[13px] font-normal leading-[19px] text-dim">
            Everything stays on this device.
          </p>
        </div>
      </header>

      <div className="flex flex-col gap-[15px] px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[9px]">
        {message && (
          <div className="rounded-[15px] bg-tinted px-4 py-3 text-xs font-semibold text-accent outline outline-1 -outline-offset-1 outline-line-strong">
            {message}
          </div>
        )}

        {/* Reading stats: total time + maximum streak only */}
        <section className="grid grid-cols-2 gap-[10px]">
          <div className="flex flex-col items-start gap-[6px] rounded-[18px] bg-daily p-4">
            <div className="flex h-[32px] w-[32px] items-center justify-center rounded-[11px] bg-tinted text-action">
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
            </div>
            <span className="font-display text-[21px] leading-[25px] text-ink">
              {formatReadingTime(progress?.totalSeconds ?? 0)}
            </span>
            <span className="text-[10px] font-bold uppercase leading-[14px] tracking-[1.1px] text-dim">
              Total Reading Time
            </span>
          </div>

          <div className="flex flex-col items-start gap-[6px] rounded-[18px] bg-tinted p-4">
            <div className="flex h-[32px] w-[32px] items-center justify-center rounded-[11px] bg-card text-accent">
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 3c2.5 3.5 5 6.5 5 10.5a5 5 0 1 1-10 0c0-2 1-4 2.5-5.5 0 2 1.5 3 2.5 2-.5-2.5-.5-4.5 0-7Z" />
              </svg>
            </div>
            <span className="font-display text-[21px] leading-[25px] text-ink">
              {progress?.longestStreak ?? 0} days
            </span>
            <span className="text-[10px] font-bold uppercase leading-[14px] tracking-[1.1px] text-dim">
              Maximum Streak
            </span>
          </div>
        </section>

        {/* Appearance & manual Theme selector */}
        <section className="flex flex-col items-start gap-[15px] rounded-[23px] bg-sheet p-[18px] shadow-sheet outline outline-1 -outline-offset-1 outline-line-strong">
          <div className="flex w-full items-center justify-between">
            <div className="flex flex-col items-start gap-[2px]">
              <span className="text-[10px] font-bold uppercase leading-[14px] tracking-[1.30px] text-accent">
                READING SETTINGS
              </span>
              <h2 className="font-display text-[27px] font-normal leading-[34px] text-ink">
                Appearance
              </h2>
            </div>
          </div>

          <div className="flex w-full flex-col items-start gap-[8px]">
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-[13px] font-bold leading-[19px] text-ink">Theme color</span>
              <span className="truncate text-[12px] font-semibold leading-[18px] text-accent">
                {readerThemes[themeId].figmaLabel}
              </span>
            </div>

            <div className="flex w-full items-stretch gap-[6px]">
              {figmaThemeOrder.map((id) => {
                const item = readerThemes[id];
                const isSelected = id === themeId;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleSelectTheme(id)}
                    className={`relative flex min-w-0 flex-1 flex-col items-center justify-center gap-[7px] rounded-[11px] px-[6px] py-[8px] transition ${
                      isSelected
                        ? 'bg-selected/75 outline outline-1 -outline-offset-1 outline-accent'
                        : 'bg-tinted'
                    }`}
                  >
                    <div className="flex h-[19px] w-full overflow-hidden rounded-[4px]">
                      {item.swatches.map((hex, idx) => (
                        <span
                          key={idx}
                          className="h-full flex-1"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    <span className="w-full truncate text-center text-[10px] font-bold leading-[15px] text-ink">
                      {item.label}
                    </span>
                    {isSelected && (
                      <span className="absolute right-[7px] top-[6px] h-[5px] w-[5px] rounded-full bg-accent" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="h-px w-full bg-line" />

          <Toggle
            label="Format reminders"
            checked={settings.formatReminders}
            onChange={(checked) => update({ formatReminders: checked })}
          />

          <p className="text-[12px] font-medium leading-[17px] text-dim">
            Supported formats: EPUB, TXT. (MOBI/AZW3 coming soon)
          </p>
        </section>

        {/* Translation cascade & monthly quota */}
        <Section title="TRANSLATION" heading="API Cascade">
          <Field
            label="DeepL API key (500k chars / month)"
            value={settings.deeplKey}
            placeholder="DeepL-Auth-Key…"
            onChange={(value) => update({ deeplKey: value })}
          />
          <Field
            label="Yandex Translate API key"
            value={settings.yandexKey}
            placeholder="Optional"
            onChange={(value) => update({ yandexKey: value })}
          />
          <Field
            label="Yandex folder ID"
            value={settings.yandexFolderId}
            placeholder="Optional"
            onChange={(value) => update({ yandexFolderId: value })}
          />
          <Field
            label="CORS proxy base URL"
            value={settings.proxyBase}
            placeholder="https://your-proxy.workers.dev"
            onChange={(value) => update({ proxyBase: value })}
          />
          <div className="rounded-[12px] bg-tinted px-3.5 py-2.5 text-[11px] leading-[16px] text-dim">
            <p>
              Cascade: <span className="font-semibold text-ink">DeepL → Yandex → Google → MyMemory</span>.
              Quotas reset automatically on the 1st of each month.
            </p>
            {apiLog && (
              <p className="mt-1 text-accent">
                Month {apiLog.lastResetMonth} · DeepL chars: {apiLog.totalDeepLChars} · DeepL limit
                reached: {apiLog.limits.deepl.limitReached ? 'Yes' : 'No'}
              </p>
            )}
          </div>
        </Section>

        {/* Backup (Export / Import) */}
        <Section title="DATABASE" heading="Backup & Restore">
          <p className="text-[12px] text-dim">
            {counts.words} dictionary words · {counts.cards} flashcards stored locally in IndexedDB.
          </p>
          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleExport}
              className="flex h-[44px] flex-1 items-center justify-center rounded-[12px] bg-action text-[12px] font-bold text-action-ink transition active:scale-[0.99]"
            >
              ⬇ Export
            </button>
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="flex h-[44px] flex-1 items-center justify-center rounded-[12px] bg-tinted text-[12px] font-semibold text-accent outline outline-1 -outline-offset-1 outline-line transition active:scale-[0.99]"
            >
              ⬆ Import
            </button>
          </div>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={handleImport}
          />
        </Section>

        {/* Developer: achievement registry manager */}
        <Section title="DEVELOPER" heading="Achievements">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] leading-[17px] text-dim">
              {achievements.length} unlocked · {definitions.length} rules registered
            </p>
            <button
              type="button"
              onClick={() => {
                refreshAchievements();
                setShowDev((prev) => !prev);
              }}
              className="shrink-0 rounded-full bg-tinted px-3 py-1.5 text-[11px] font-semibold text-accent outline outline-1 -outline-offset-1 outline-line"
            >
              {showDev ? 'Hide' : 'Manage'}
            </button>
          </div>

          {showDev && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-2">
                {definitions.map((definition) => {
                  const isUnlocked = achievements.some((item) => item.id === definition.id);
                  return (
                    <div
                      key={definition.id}
                      className="flex items-center gap-2 rounded-[12px] bg-tinted px-3 py-2.5"
                    >
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-[12px] font-bold text-ink">
                          {definition.title}
                        </span>
                        <span className="truncate text-[10px] text-dim">
                          {definition.description || definition.id}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (isUnlocked) removeAchievement(definition.id);
                          else unlockAchievement(definition.id);
                          refreshAchievements();
                        }}
                        className={`shrink-0 rounded-full px-3 py-1 text-[10px] font-bold transition ${
                          isUnlocked
                            ? 'bg-red-500/20 text-red-100'
                            : 'bg-action text-action-ink'
                        }`}
                      >
                        {isUnlocked ? 'Lock' : 'Unlock'}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-col gap-2 rounded-[12px] bg-tinted p-3">
                <span className="text-[10px] font-bold uppercase tracking-[1.2px] text-accent">
                  ADD ACHIEVEMENT
                </span>
                <input
                  value={devTitle}
                  onChange={(event) => setDevTitle(event.target.value)}
                  placeholder="Title"
                  className="w-full rounded-[10px] bg-card px-3 py-2 text-[16px] text-ink outline-none placeholder:text-dim/55 focus:ring-1 focus:ring-accent"
                />
                <input
                  value={devDescription}
                  onChange={(event) => setDevDescription(event.target.value)}
                  placeholder="Description"
                  className="w-full rounded-[10px] bg-card px-3 py-2 text-[16px] text-ink outline-none placeholder:text-dim/55 focus:ring-1 focus:ring-accent"
                />
                <button
                  type="button"
                  onClick={handleRegisterAchievement}
                  disabled={!devTitle.trim()}
                  className="flex h-[38px] items-center justify-center rounded-[10px] bg-action text-[12px] font-bold text-action-ink transition active:scale-[0.99] disabled:opacity-50"
                >
                  Register achievement
                </button>
              </div>

              <p className="text-[10px] leading-[15px] text-dim/80">
                Console API: window.AngelBooksAchievements.unlock(id) · .list() · .register({'{ id, title, description }'}).
              </p>
            </div>
          )}
        </Section>

        <div className="flex flex-col items-center gap-1.5 pt-2">
          <p className="text-center text-[11px] text-dim/70">
            Feedback:{' '}
            <a
              href="https://instagram.com/uviferae"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-accent"
            >
              Instagram @uviferae
            </a>
          </p>
          <p className="text-center text-[11px] text-dim/70">
            AngelBooks · personal use only · v2.0
          </p>
        </div>
      </div>
    </div>
  );
}

function Section({
  title,
  heading,
  children,
}: {
  title: string;
  heading: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-[12px] rounded-[23px] bg-card p-[18px] outline outline-1 -outline-offset-1 outline-line">
      <div className="flex flex-col items-start gap-[2px]">
        <span className="text-[10px] font-bold uppercase leading-[14px] tracking-[1.30px] text-accent">
          {title}
        </span>
        <h2 className="font-display text-[24px] font-normal leading-[30px] text-ink">{heading}</h2>
      </div>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}

function Field({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[12px] font-semibold text-dim">{label}</span>
      <input
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-[12px] bg-tinted px-4 py-3 text-[16px] text-ink outline-none placeholder:text-dim/55 focus:ring-1 focus:ring-accent"
      />
    </label>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex w-full items-center justify-between gap-3">
      <span className="text-[13px] font-bold text-ink">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-7 w-12 shrink-0 rounded-full transition ${
          checked ? 'bg-action' : 'bg-tinted'
        }`}
      >
        <span
          className={`absolute top-0.5 h-6 w-6 rounded-full shadow transition-all ${
            checked ? 'left-[22px] bg-action-ink' : 'left-0.5 bg-dim'
          }`}
        />
      </button>
    </div>
  );
}
