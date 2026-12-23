/** Things in a column that would like to stand somewhere, and must not overlap. */
export interface Spaced {
  /** Where its middle would like to be. */
  wish: number;
  height: number;
  /** How strongly it holds its place against the others. */
  weight: number;
}

/**
 * The middles of a column's items, in the order given, with `gap` between them and as close
 * to their wishes as that allows (least squares, by pooling neighbours that would overlap).
 */
export function spaceOut(items: readonly Spaced[], gap: number): number[] {
  /** How far each stands under the first when all of them touch. */
  const offsets: number[] = [];
  let at = 0;
  items.forEach(({ height }, i) => {
    if (i > 0) at += items[i - 1]!.height / 2 + gap + height / 2;
    offsets.push(at);
  });
  const pools: Array<{ top: number; weight: number; count: number }> = [];
  items.forEach(({ wish, weight }, i) => {
    let pool = { top: wish - offsets[i]!, weight, count: 1 };
    for (;;) {
      const last = pools.at(-1);
      if (!last || last.top <= pool.top) break;
      pools.pop();
      const total = last.weight + pool.weight;
      pool = {
        top: (last.top * last.weight + pool.top * pool.weight) / total,
        weight: total,
        count: last.count + pool.count,
      };
    }
    pools.push(pool);
  });
  const middles: number[] = [];
  for (const { top, count } of pools) {
    for (let i = 0; i < count; i += 1) {
      middles.push(top + offsets[middles.length]!);
    }
  }
  return middles;
}
