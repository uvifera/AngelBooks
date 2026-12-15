import { useState } from 'react';

/**
 * Fullscreen-in-tab muted loop. The footer stays visible so the tab bar never
 * disappears while the video plays.
 */
export function GalleryView() {
  const [failed, setFailed] = useState(false);

  return (
    <div className="relative flex h-full min-h-full w-full flex-1 items-center justify-center overflow-hidden bg-black select-none">
      {failed ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-4 px-8 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-[20px] bg-tinted text-accent">
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="5" width="18" height="14" rx="3" />
              <path d="m8 15 3-3 2 2 3-4 2 5" />
              <circle cx="8.5" cy="9" r="1.2" />
            </svg>
          </div>
          <p className="font-display text-2xl text-ink">Gallery video ready</p>
          <p className="max-w-[300px] text-sm leading-relaxed text-dim">
            Drop <code className="rounded bg-tinted px-1.5 py-0.5 text-accent">gallery.mp4</code> into
            <code className="ml-1 rounded bg-tinted px-1.5 py-0.5 text-accent">public/</code> to play
            your muted looping video here.
          </p>
        </div>
      ) : (
        <video
          src={`${import.meta.env.BASE_URL}gallery.mp4`}
          className="h-full w-full object-contain"
          muted
          loop
          autoPlay
          playsInline
          preload="metadata"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}
