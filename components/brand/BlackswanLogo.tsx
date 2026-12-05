"use client";

import React from "react";

interface BlackswanLogoProps {
  size?: number;
  animated?: boolean;
  showWordmark?: boolean;
}

export function BlackswanLogo({
  size = 36,
  animated = true,
  showWordmark = false,
}: BlackswanLogoProps) {
  const animClass = animated ? "bs-candle-anim" : "";
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="BLACKSWAN Candlestick Swan Emblem"
      >
        {/* Terminal Frame */}
        <rect
          x="2"
          y="2"
          width="60"
          height="60"
          rx="8"
          fill="#10141B"
          stroke="#28313E"
          strokeWidth="1.5"
        />
        {/* Baseline market horizon */}
        <line x1="8" y1="48" x2="56" y2="48" stroke="#28313E" strokeWidth="1" />

        {/* Candlestick Tail & Wing Architecture forming Geometric Swan */}
        {/* Candle 1 (Tail Drop - Risk Red) */}
        <g className={animClass} style={{ animationDelay: "0s" }}>
          <line x1="14" y1="24" x2="14" y2="47" stroke="#FF5263" strokeWidth="1.4" />
          <rect x="11.5" y="28" width="5" height="14" fill="#FF5263" rx="0.8" />
        </g>

        {/* Candle 2 (Lower Wing) */}
        <g className={animClass} style={{ animationDelay: "0.25s" }}>
          <line x1="21" y1="22" x2="21" y2="48" stroke="#D4AE63" strokeWidth="1.4" />
          <rect x="18.5" y="27" width="5" height="17" fill="#D4AE63" rx="0.8" />
        </g>

        {/* Candle 3 (Wing Peak) */}
        <g className={animClass} style={{ animationDelay: "0.5s" }}>
          <line x1="28" y1="19" x2="28" y2="48" stroke="#D4AE63" strokeWidth="1.4" />
          <rect x="25.5" y="24" width="5" height="21" fill="#D4AE63" rx="0.8" />
        </g>

        {/* Candle 4 (Breast / Chest) */}
        <g className={animClass} style={{ animationDelay: "0.75s" }}>
          <line x1="35" y1="28" x2="35" y2="48" stroke="#38C7D9" strokeWidth="1.4" />
          <rect x="32.5" y="33" width="5" height="13" fill="#38C7D9" rx="0.8" />
        </g>

        {/* Geometric Swan Neck & Beak Vector */}
        <path
          d="M36 42L43 22L47 13L53 16L48.5 18.5L46 28L41 44L13 44"
          stroke="#F1F4F8"
          strokeWidth="2.1"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {/* Beak Tip Accent */}
        <polygon points="48,14 55,16.5 48.5,18.5" fill="#D4AE63" />
        {/* Swan Eye */}
        <circle cx="47.2" cy="15.7" r="1.1" fill="#07090D" />
      </svg>

      {showWordmark && (
        <span className="flex flex-col leading-none">
          <span className="font-display text-sm font-bold tracking-[0.18em] text-[#F1F4F8]">
            BLACKSWAN
          </span>
          <span className="font-mono-num text-[9px] tracking-[0.14em] text-[#8792A5] uppercase">
            Quant Risk Terminal
          </span>
        </span>
      )}
    </span>
  );
}
