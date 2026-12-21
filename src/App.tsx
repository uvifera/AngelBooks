import { useEffect, useState } from 'react';
import { TabBar, type TabId } from './components/TabBar';
import { SplashScreen } from './components/SplashScreen';
import { HomeView } from './views/HomeView';
import { TextView } from './views/TextView';
import { DictionaryView } from './views/DictionaryView';
import { FlashcardsView } from './views/FlashcardsView';
import { QuotesView } from './views/QuotesView';
import { GalleryView } from './views/GalleryView';
import { SettingsView } from './views/SettingsView';
import { ReaderView } from './views/ReaderView';
import { refreshMonthlyLimits } from './services/translation';
import { ThemeProvider } from './context/ThemeContext';
import { saveLastOpenedBookId } from './utils/settings';

export default function App() {
  const [tab, setTab] = useState<TabId>('home');
  const [activeBookId, setActiveBookId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showSplash, setShowSplash] = useState(true);

  useEffect(() => {
    // Clears DeepL/Yandex "limit reached" flags when a new month starts.
    refreshMonthlyLimits().catch(() => {});

    const timer = window.setTimeout(() => setShowSplash(false), 1_800);
    return () => window.clearTimeout(timer);
  }, []);

  const openBook = (id: string) => {
    saveLastOpenedBookId(id);
    setShowSettings(false);
    setActiveBookId(id);
  };

  const selectTab = (next: TabId) => {
    setActiveBookId(null);
    setShowSettings(false);
    setTab(next);
  };

  return (
    <ThemeProvider>
      <div className="fixed inset-0 flex h-dvh justify-center overflow-hidden bg-canvas">
        <div
          className={`relative flex h-full w-full flex-col overflow-hidden bg-canvas text-ink transition-colors duration-300 ${
            (activeBookId || tab === 'text') && !showSettings ? '' : 'max-w-[440px] shadow-2xl'
          }`}
        >
          {showSettings ? (
            <main className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <SettingsView onBack={() => setShowSettings(false)} />
            </main>
          ) : activeBookId ? (
            <ReaderView
              bookId={activeBookId}
              onBack={() => setActiveBookId(null)}
              activeTab={tab === 'text' ? 'home' : tab}
              onSelectTab={selectTab}
            />
          ) : tab === 'text' ? (
            <TextView onSelectTab={selectTab} />
          ) : (
            <>
              <main className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {tab === 'home' && (
                  <HomeView
                    onOpenBook={openBook}
                    onOpenSettings={() => setShowSettings(true)}
                  />
                )}
                {tab === 'dictionary' && <DictionaryView />}
                {tab === 'flashcards' && <FlashcardsView />}
                {tab === 'quotes' && <QuotesView />}
                {tab === 'gallery' && <GalleryView />}
              </main>
              <TabBar active={tab} onChange={selectTab} />
            </>
          )}

          {showSplash && <SplashScreen />}
        </div>
      </div>
    </ThemeProvider>
  );
}
