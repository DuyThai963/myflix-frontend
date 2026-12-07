"use client";

import { useEffect, useState } from "react";

// [Design Read] Zero-dependency CSS-only intro curtain removing framer-motion from the Home critical bundle.
export default function LoadingIntro({ isLoading }: { isLoading: boolean }) {
  const [isCompletelyHidden, setIsCompletelyHidden] = useState(false);

  useEffect(() => {
    setIsCompletelyHidden(false);
    if (!isLoading) {
      const timer = setTimeout(() => {
        setIsCompletelyHidden(true);
      }, 1400);
      return () => clearTimeout(timer);
    }
  }, [isLoading]);

  if (isCompletelyHidden) return null;

  return (
    <div
      className={`fixed inset-0 z-[9999] flex items-center justify-center bg-transparent overflow-hidden overscroll-none touch-none select-none transition-opacity duration-500 delay-700 ${
        isLoading ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
      }`}
      style={{ WebkitTouchCallout: "none" }}
    >
      <div className="absolute inset-0 flex w-full h-full z-10 pointer-events-none">
        {/* Cánh cửa TRÁI */}
        <div
          className={`relative w-1/2 h-full bg-[#050505] flex items-center justify-end overflow-hidden border-r border-zinc-900/40 transition-transform duration-1000 ease-in-out ${
            isLoading ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="relative translate-x-1/2 w-36 h-36 sm:w-40 sm:h-40 rounded-full border-[6px] border-red-600 shadow-[0_0_40px_rgba(220,38,38,0.4)] flex items-center justify-center">
            <span className="text-white text-6xl sm:text-7xl font-black italic tracking-tighter -translate-x-[30px]">
              D
            </span>
          </div>
        </div>

        {/* Cánh cửa PHẢI */}
        <div
          className={`relative w-1/2 h-full bg-[#050505] flex items-center justify-start overflow-hidden border-l border-zinc-900/40 transition-transform duration-1000 ease-in-out ${
            isLoading ? "translate-x-0" : "translate-x-full"
          }`}
        >
          <div className="relative -translate-x-1/2 w-36 h-36 sm:w-40 sm:h-40 rounded-full border-[6px] border-red-600 shadow-[0_0_40px_rgba(220,38,38,0.4)] flex items-center justify-center">
            <span className="text-white text-6xl sm:text-7xl font-black italic tracking-tighter translate-x-[18px]">
              T
            </span>
          </div>
        </div>
      </div>

      {/* Loading Bar */}
      <div
        className={`absolute bottom-16 z-30 flex flex-col items-center pointer-events-none transition-opacity duration-300 ${
          isLoading ? "opacity-100" : "opacity-0"
        }`}
      >
        <p className="text-zinc-500 font-medium tracking-[0.5em] text-[10px] uppercase">
          MyFlix Loading
        </p>
        <div className="mt-3 w-40 h-[2px] bg-zinc-900 overflow-hidden rounded-full">
          <div className="h-full w-1/2 bg-red-600 animate-pulse rounded-full mx-auto" />
        </div>
      </div>
    </div>
  );
}
