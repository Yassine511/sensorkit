/**
 * Runs a design's simulation off the render path.
 *
 * The work is split into one chunk per filter candidate with a yield between
 * them, so taps and scrolling stay responsive while it runs. Results are
 * cached by key: going back to a sensor, or flipping an option back, is
 * instant. A newer request aborts the older one. While a new result is being
 * computed, the previous one stays on screen (`stale`).
 */
import { runSimulationAsync, type Simulation, type SimResult } from '@sensorkit/designer';
import { useEffect, useState } from 'react';

const cache = new Map<string, SimResult>();
const MAX = 16;

function remember(key: string, r: SimResult) {
  cache.delete(key);
  cache.set(key, r);
  while (cache.size > MAX) cache.delete(cache.keys().next().value!);
}

export function useSimulation(sim: Simulation | undefined, key: string) {
  // Reads a module cache that changes outside React: keep the compiler from memoising the lookup.
  'use no memo';
  const [last, setLast] = useState<SimResult | null>(null);
  const hit = cache.get(key) ?? null;

  useEffect(() => {
    if (!sim || cache.has(key)) return;
    const signal = { aborted: false };
    // let the screen paint first, then compute
    const t = setTimeout(() => {
      runSimulationAsync(sim, signal)
        .then((r) => {
          if (!r || signal.aborted) return;
          remember(key, r);
          setLast(r);
        })
        .catch(() => {});
    }, 16);
    return () => {
      signal.aborted = true;
      clearTimeout(t);
    };
  }, [sim, key]);

  return { result: hit, stale: hit ? null : last };
}
