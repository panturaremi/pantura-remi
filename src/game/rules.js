export const RANKS = ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2"];
export const SERIES_RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
export const SUITS = ["♦", "♣", "♥", "♠"];

export const RANK_TIERS = [
  { name: "Beginner", min: 0, col: 0, row: 0, code: "BEG", color: "#34d399", bg: "#064e3b" },
  { name: "Triwajik", min: 100, col: 1, row: 0, code: "TRW", color: "#22d3ee", bg: "#164e63" },
  { name: "Fiveting", min: 200, col: 2, row: 0, code: "FIV", color: "#38bdf8", bg: "#0c4a6e" },
  { name: "Sevenlop", min: 300, col: 0, row: 1, code: "SVL", color: "#818cf8", bg: "#312e81" },
];

export function getRankTierInfo(pts = 0) {
  const n = Math.max(0, Number(pts) || 0);
  let cur = RANK_TIERS[0];
  let next = null;
  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (n >= RANK_TIERS[i].min) {
      cur = RANK_TIERS[i];
      next = RANK_TIERS[i + 1] || null;
    }
  }
  return { ...cur, nextMin: next ? next.min : null, tiers: RANK_TIERS };
}
