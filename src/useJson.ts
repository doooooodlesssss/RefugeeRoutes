import { useEffect, useState } from "react";

export function useJson<T>(path: string): { data: T | null; failed: boolean } {
  const [state, setState] = useState<{ data: T | null; failed: boolean }>({ data: null, failed: false });
  useEffect(() => {
    const stop = new AbortController();
    fetch(path, { signal: stop.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: T) => setState({ data, failed: false }))
      .catch(() => { if (!stop.signal.aborted) setState({ data: null, failed: true }); });
    return () => stop.abort();
  }, [path]);
  return state;
}
