import { useCallback, useEffect, useRef, useState } from 'react';

export function useRequest<T>() {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const sequence = useRef(0);

  const reset = useCallback(() => {
    sequence.current++;
    controller.current?.abort();
    setData(null);
    setError(null);
    setBusy(false);
  }, []);

  const run = useCallback(async (work: (signal: AbortSignal) => Promise<T>, onSuccess?: (value: T) => void) => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    const id = ++sequence.current;
    setBusy(true);
    setError(null);
    setData(null);
    try {
      const result = await work(current.signal);
      if (id === sequence.current && !current.signal.aborted) {
        setData(result);
        onSuccess?.(result);
      }
    } catch (reason) {
      if (id === sequence.current && !current.signal.aborted) {
        console.error('Demo request failed:', reason instanceof Error ? reason.name : 'Unknown');
        setError(reason instanceof Error ? reason.message : 'The request failed. Please try again.');
      }
    } finally {
      if (id === sequence.current) setBusy(false);
    }
  }, []);

  useEffect(() => () => {
    sequence.current++;
    controller.current?.abort();
  }, []);
  return { data, error, busy, run, reset };
}
