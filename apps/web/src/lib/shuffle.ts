/** Fisher–Yates with an injectable RNG (crypto-strength by default). Returns a new array. */
export function secureRandom(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 2 ** 32;
}

export function shuffle<T>(items: readonly T[], rng: () => number = secureRandom): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Shuffle questions inside each section but keep sections in their original order. */
export function shuffleWithinSections<T extends { sectionId: string | null }>(items: readonly T[], rng: () => number = secureRandom): T[] {
  const order: (string | null)[] = [];
  const groups = new Map<string | null, T[]>();
  for (const it of items) {
    if (!groups.has(it.sectionId)) { groups.set(it.sectionId, []); order.push(it.sectionId); }
    groups.get(it.sectionId)!.push(it);
  }
  return order.flatMap((s) => shuffle(groups.get(s)!, rng));
}
