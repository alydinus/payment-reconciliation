import type { ReactNode } from "react";
import type { ArtKind } from "./catalog";

/*
 * Product line art. Every drawing sits on a 120 × 120 grid, uses one stroke weight and is
 * drawn in currentColor on the product's tint, so the catalog reads as one printed spec sheet.
 * The art is decorative: product names are always in the text next to it.
 */

const keyRows = [
  { y: 50, from: 24, count: 9 },
  { y: 59, from: 28, count: 8 },
  { y: 68, from: 24, count: 9 },
];

const DRAWINGS: Record<ArtKind, ReactNode> = {
  headphones: (
    <>
      <path d="M31 62v-2a29 29 0 0 1 58 0v2h-6v-2a23 23 0 0 0-46 0v2z" />
      <rect x="19" y="62" width="19" height="32" rx="8" />
      <rect x="82" y="62" width="19" height="32" rx="8" />
      <rect x="38" y="67" width="6" height="22" rx="3" />
      <rect x="76" y="67" width="6" height="22" rx="3" />
    </>
  ),
  keyboard: (
    <>
      <path d="M60 39v-7c0-6 9-5 9-12" />
      <rect x="14" y="39" width="92" height="42" rx="7" />
      {keyRows.map(({ y, from, count }) => (
        <path key={y} d={Array.from({ length: count }, (_, index) => `M${from + index * 9} ${y}h2`).join("")} />
      ))}
      <path d="M42 74h36" />
    </>
  ),
  speaker: (
    <>
      <ellipse cx="52" cy="38" rx="26" ry="7" />
      <ellipse cx="52" cy="38" rx="13" ry="3" />
      <path d="M26 38v46c0 4 12 7 26 7s26-3 26-7V38" />
      <path d="M41 56h2M51 56h2M61 56h2M36 66h2M46 66h2M56 66h2M66 66h2M41 76h2M51 76h2M61 76h2" />
      <path d="M88 52q6 10 0 20M97 45q10 17 0 34" />
    </>
  ),
  watch: (
    <>
      <path d="M47 38l3-20h20l3 20M47 82l3 20h20l3-20" />
      <rect x="39" y="38" width="42" height="44" rx="13" />
      <path d="M81 54h2a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-2" />
      <path d="M60 60V49M60 60l7 4" />
    </>
  ),
  earbuds: (
    <>
      {[
        "rotate(-14 44 60)",
        "translate(120 0) scale(-1 1) rotate(-14 44 60)",
      ].map((transform) => (
        <g key={transform} transform={transform}>
          <circle cx="44" cy="44" r="12" />
          <circle cx="41" cy="43" r="4" />
          <path d="M39 55v31a5 5 0 0 0 10 0V55" />
        </g>
      ))}
    </>
  ),
  mouse: (
    <>
      <rect x="39" y="24" width="42" height="72" rx="21" />
      <path d="M60 24v26M40 50q20 6 40 0" />
      <path d="M60 33v7" />
    </>
  ),
  webcam: (
    <>
      <rect x="24" y="32" width="72" height="38" rx="19" />
      <circle cx="60" cy="51" r="11" />
      <circle cx="60" cy="51" r="4" />
      <path d="M37 51h1M82 51h1" />
      <path d="M60 70v14" />
      <rect x="42" y="84" width="36" height="9" rx="4.5" />
    </>
  ),
  charger: (
    <>
      <path d="M51 38V24M69 38V24" />
      <rect x="35" y="38" width="50" height="58" rx="11" />
      <rect x="50" y="55" width="20" height="6" rx="3" />
      <rect x="50" y="67" width="20" height="6" rx="3" />
      <rect x="49" y="79" width="22" height="7" rx="1.5" />
    </>
  ),
  lamp: (
    <>
      <rect x="26" y="92" width="42" height="8" rx="4" />
      <path d="M47 92L37 63l32-22" />
      <circle cx="37" cy="63" r="3" />
      <path d="M76.4 40.2l22 11-25.6 19.2-4.4-24.2z" />
      <path d="M89.2 65.6l3.6 4.8M97.2 59.6l3.6 4.8M81.2 71.6l3.6 4.8" />
    </>
  ),
  controller: (
    <>
      <path d="M38 43h44c12 0 18 10 21 26s-3 25-11 23c-6-2-10-12-16-16H44c-6 4-10 14-16 16-8 2-14-7-11-23s9-26 21-26z" />
      <path d="M36 52v12M30 58h12" />
      <path d="M84 51h0M90 58h0M78 58h0M84 65h0" strokeWidth="5" />
      <circle cx="50" cy="66" r="5" />
      <circle cx="70" cy="66" r="5" />
    </>
  ),
};

interface Props { kind: ArtKind; tint: string; className?: string }

export function ProductArt({ kind, tint, className }: Props) {
  return (
    <svg className={"art" + (className ? " " + className : "")} viewBox="0 0 120 120" aria-hidden="true" focusable="false"
      style={{ backgroundColor: tint }} fill="none" stroke="currentColor" strokeWidth="3"
      strokeLinecap="round" strokeLinejoin="round">
      {DRAWINGS[kind]}
    </svg>
  );
}
