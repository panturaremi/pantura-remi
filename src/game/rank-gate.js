// Rank Gate (murni). Hanya gate yang gengnya sudah ada yang diaktifkan, supaya pemain tidak terkunci.
export const GATES = [{ min: 300, gang: "cupu", label: "Geng Cupu", streak: 10 }]; // FiveTing -> Sevenlop

// Pemain yang sudah di atas gate dianggap lulus. Yang belum lulus ditahan tepat di bawahnya.
export function applyGate(old, next, passed = {}) {
  const gate = GATES.find((g) => old < g.min && next >= g.min && !passed[g.gang]);
  return gate ? { points: gate.min - 1, gate } : { points: next, gate: null };
}
