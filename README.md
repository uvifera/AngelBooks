# AngelBooks PWA

An offline-first, iPhone-first reading companion built with **React + Vite + TypeScript + Tailwind CSS + IndexedDB**. It mirrors the native SwiftUI concept and can be installed to the iPhone home screen as a standalone PWA.

## Quick start

```bash
cd web
npm.cmd install        # Windows PowerShell: use npm.cmd (npm.ps1 may be blocked)
npm.cmd run dev        # http://localhost:5173
npm.cmd run build      # typecheck + production build into dist/
npm.cmd run preview    # serve the production build locally
npm.cmd run typecheck  # tsc --noEmit only
```

On macOS/Linux use `npm` normally. Node 18+ recommended.

## Folder structure

```
web/
├── index.html                  # iOS meta tags + manifest link + fonts
├── public/
│   ├── manifest.webmanifest    # PWA manifest (standalone)
│   ├── sw.js                   # offline service worker
│   ├── icons/icon.svg          # source icon (export PNGs from this)
│   └── gallery.mp4             # add your muted looping clip here
└── src/
    ├── App.tsx                 # tab shell + splash + reader routing
    ├── main.tsx                # React root + service worker registration
    ├── index.css               # Tailwind + --ab-* theme tokens + mobile safe areas
    ├── types.ts                # shared domain types
    ├── context/
    │   └── ThemeContext.tsx    # global theme/font-size provider (writes CSS vars)
    ├── data/
    │   └── db.ts               # IndexedDB schema + CRUD + export/import
    ├── services/
    │   ├── translation.ts      # DeepL → Yandex → MyMemory + monthly reset
    │   ├── books.ts            # EPUB (JSZip) / TXT parsing
    │   ├── achievements.ts     # rule-based achievements + dev console API
    │   └── tts.ts              # Web Speech API (en-US)
    ├── utils/
    │   ├── underline.tsx       # dictionary-word underlining
    │   ├── theme.ts            # 3 reader themes + CSS variable tokens
    │   └── settings.ts         # localStorage preferences + API keys
    ├── components/
    │   ├── TabBar.tsx
    │   └── SplashScreen.tsx
    └── views/
        ├── HomeView.tsx        # library, reading stats, achievements, settings entry
        ├── TextView.tsx        # resumes last opened book at saved position
        ├── ReaderView.tsx
        ├── DictionaryView.tsx
        ├── FlashcardsView.tsx
        ├── QuotesView.tsx
        ├── GalleryView.tsx
        └── SettingsView.tsx
```

## Install on iPhone

1. Deploy the `dist/` folder over **HTTPS** (Netlify, Vercel, GitHub Pages, Cloudflare Pages…). Service workers require HTTPS.
2. Open the site in **Safari**.
3. Share → **Add to Home Screen**.
4. Launch from the home screen — it opens standalone with the black-translucent status bar.

`manifest.webmanifest` uses `display: "standalone"`, `orientation: "any"` (portrait and landscape), and `index.html` contains `apple-mobile-web-app-capable=yes` plus `apple-mobile-web-app-status-bar-style=black-translucent`.

### Icons

The manifest references `icons/icon-192.png` and `icons/icon-512.png` (relative to the manifest, so they resolve correctly under the `/AngelBooks/` base path). Export them from `public/icons/icon.svg` (or replace with your own art). iOS uses `apple-touch-icon`; it points to the PNG because iOS does not support SVG for home-screen icons. After replacing the icon, re-add the site to the home screen for iOS to pick up the new image.

### Gallery video

Drop a muted, looping clip at `web/public/gallery.mp4`. The Gallery tab plays it with `muted loop autoPlay playsInline` and the footer tab bar stays visible. If the file is missing, a placeholder is shown.

## Translation

The cascade lives in `src/services/translation.ts`:

1. **DeepL** — used when a key exists and its limit flag is false.
2. **Yandex Translate** — used when a key exists and its limit flag is false.
3. **MyMemory** — always available, no key required.

DeepL/Yandex monthly limits are persisted in IndexedDB (`apiLog`). `refreshMonthlyLimits()` runs at app launch and before each translation; when the stored `YYYY-MM` differs from the current month, every `limitReached` flag is cleared automatically — the first request of a new month retries DeepL with no user action.

Keys are entered in **Settings** and stored in `localStorage` on the device.

### CORS note

Browsers call translation APIs directly, so **MyMemory works out of the box** but **DeepL and Yandex usually block cross-origin requests**. Deploy a small proxy (Cloudflare Worker, Netlify function, etc.) that forwards:

- `/v2/translate` → `https://api-free.deepl.com/v2/translate`
- `/api/v1.5/tr.json/translate` → `https://translate.yandex.net/api/v1.5/tr.json/translate`

Then paste its base URL into **Settings → CORS proxy base URL**.

## Data & backup

Everything (books, dictionary, flashcards, quotes, progress, API log) lives in **IndexedDB** (`angelbooks`), not localStorage. **Settings → Export Database** downloads a JSON snapshot; **Import Database** restores it. Reading progress (percentage + virtual page index) and per-book reading time are saved automatically while reading.

## Reading features

- The **Text** tab resumes the last opened book at the exact saved position.
- Any saved dictionary word (including phrases like “set up”) is underlined in the reader via `renderUnderlinedText`.
- Select text or tap a word to open the translation pop-up (translation, IPA, definition, provider, speak). The popup stays inside the viewport and scrolls internally for long selections.
- The popup actions are **Add to dictionary** and **Add to quotes** (quotes are saved with book title, chapter, and page).
- Font size and the three reader themes (Dark Blue / Midnight blue, Warm Sunset / Lesbian flag, Vibrant Rainbow / Rainbow) are available in the reader Appearance sheet and in Settings.
- Deleting a book from Home asks for confirmation before removal.

## Achievements

No achievements are shown by default. Built-in rules in `src/services/achievements.ts` unlock automatically when conditions are met (first book, 7-day streak, 50 words, etc.). Developers can manage them from Settings → Developer → Achievements or from the browser console:

```js
window.AngelBooksAchievements.list();
window.AngelBooksAchievements.unlock('my-id', { title: 'Night owl', description: 'Read after midnight' });
window.AngelBooksAchievements.register({ id: 'custom-1', title: 'Custom', description: 'Manual badge' });
```
