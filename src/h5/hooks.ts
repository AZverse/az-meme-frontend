import { useCallback, useEffect, useRef, useState } from "react";
import { isUnauthorized } from "./errors";

/** Fired when any request learns the login expired, so session state re-reads storage. */
export const AUTH_EVENT = "h5:auth-changed";
export function notifyAuthChanged(): void {
  window.dispatchEvent(new Event(AUTH_EVENT));
}

/** Polling period for market lists, token detail and account data. */
export const REFRESH_MS = 15_000;

export interface Remote<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload(): void;
}

interface RemoteState<T> {
  key: string | null;
  data?: T;
  error?: unknown;
  loading: boolean;
}

/**
 * Loads `key`'s data and optionally keeps polling it. A null key disables loading.
 * Data of a previous key is never shown for a new key.
 */
export function useRemote<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<T>,
  pollMs?: number,
): Remote<T> {
  const [state, setState] = useState<RemoteState<T>>({ key, loading: key !== null });
  const [revision, setRevision] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    let timer: number | undefined;
    setState((previous) =>
      previous.key === key ? { ...previous, loading: true } : { key, loading: true },
    );
    const run = () => {
      loadRef
        .current(controller.signal)
        .then(
          (data) => {
            if (!controller.signal.aborted) setState({ key, data, loading: false });
          },
          (error: unknown) => {
            if (controller.signal.aborted) return;
            if (isUnauthorized(error)) notifyAuthChanged();
            setState((previous) => ({
              key,
              data: previous.key === key ? previous.data : undefined,
              error,
              loading: false,
            }));
          },
        )
        .finally(() => {
          if (pollMs && !controller.signal.aborted) timer = window.setTimeout(run, pollMs);
        });
    };
    run();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [key, pollMs, revision]);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  const current = state.key === key ? state : { key, loading: key !== null };
  return {
    data: current.data,
    error: "error" in current ? current.error : undefined,
    loading: current.loading,
    reload,
  };
}

export function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
