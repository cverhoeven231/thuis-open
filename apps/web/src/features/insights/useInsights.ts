import type { HistoryInsights, InsightStep } from '@thuis/shared';
import { useEffect, useRef, useState } from 'react';
import { api, apiErrorText } from '../settings/api';
import { previousRange, type Period } from './period';

interface Query {
  from: number;
  to: number;
  bucket: InsightStep;
  resolution: InsightStep;
  tz: string;
}

/** Answers kept for this session: a minute for a running period, half an hour for one that's over. */
const cache = new Map<string, { at: number; ttl: number; promise: Promise<HistoryInsights> }>();

function fetchInsights(q: Query, settled: boolean): Promise<HistoryInsights> {
  const key = JSON.stringify(q);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.promise;
  const promise = api.historyInsights(q);
  cache.set(key, { at: Date.now(), ttl: settled ? 30 * 60_000 : 60_000, promise });
  promise.catch(() => cache.delete(key));
  if (cache.size > 40) cache.delete(cache.keys().next().value!);
  return promise;
}

export interface InsightsState {
  data: HistoryInsights | null;
  /** The period before, for comparisons (null for "All" or when it failed). */
  previous: HistoryInsights | null;
  /** The data shown is for another period than the one asked for (a new one is loading). */
  loading: boolean;
  error: string | null;
}

const seconds = (d: Date) => Math.floor(d.getTime() / 1000);

/**
 * The insights for a period and the one before it. While a new period loads,
 * the previous answer stays on screen (dimmed), so nothing jumps.
 */
export function useInsights(period: Period | null): InsightsState {
  const [state, setState] = useState<InsightsState>({ data: null, previous: null, loading: true, error: null });
  const [tick, setTick] = useState(0);
  const requested = useRef('');

  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const key = period ? `${period.kind}|${period.from.getTime()}|${period.to.getTime()}` : '';

  useEffect(() => {
    if (!period) return;
    requested.current = key;
    setState((s) => ({ ...s, loading: true }));
    const now = new Date();
    const current: Query = { from: seconds(period.from), to: seconds(period.to), bucket: period.bucket, resolution: period.resolution, tz };
    const before = previousRange(period, now);
    const settled = !period.current;
    Promise.all([
      fetchInsights(current, settled),
      before
        ? fetchInsights({ ...current, from: seconds(before.from), to: seconds(before.to) }, settled || before.to <= now).catch(() => null)
        : Promise.resolve(null),
    ]).then(
      ([data, previous]) => {
        if (requested.current === key) setState({ data, previous, loading: false, error: null });
      },
      (error: unknown) => {
        if (requested.current === key) setState((s) => ({ ...s, loading: false, error: apiErrorText(error) }));
      },
    );
    // `period` is described completely by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tz, tick]);

  // A running period is refreshed every few minutes.
  useEffect(() => {
    if (!period?.current) return;
    const timer = window.setInterval(() => setTick((t) => t + 1), 5 * 60_000);
    return () => window.clearInterval(timer);
  }, [period?.current]);

  return state;
}
