export function SplashScreen() {
  return (
    <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#05070C]">
      <p className="text-2xl font-semibold tracking-tight text-white">Jarvis, open Ao3</p>
      <div className="mt-4 flex items-center gap-4">
        <span
          className="inline-block text-6xl font-black text-[#56CCF2]"
          style={{ animation: 'bounce-a 0.9s ease-in-out infinite alternate' }}
        >
          6
        </span>
        <span
          className="inline-block text-6xl font-black text-[#FF6FB5]"
          style={{ animation: 'bounce-b 0.9s ease-in-out infinite alternate' }}
        >
          7
        </span>
      </div>
    </div>
  );
}
