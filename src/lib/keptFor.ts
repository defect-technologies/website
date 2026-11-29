/**
 * Keeps what `load` gave for a short time, in this server instance, so a page that is shown again soon does not wait
 * for an outside service again. A load that fails keeps nothing. Callers that ask at the same moment share one load.
 */
export function keptFor<Value>(seconds: number, load: () => Promise<Value>, clock: () => number = Date.now) {
  let kept: { value: Value; until: number } | null = null;
  let loading: Promise<Value> | null = null;

  async function loadAndKeep(): Promise<Value> {
    try {
      const value = await load();
      kept = { value, until: clock() + seconds * 1000 };
      return value;
    } finally {
      loading = null;
    }
  }

  const read = (): Promise<Value> => {
    if (kept && clock() < kept.until) return Promise.resolve(kept.value);
    loading ??= loadAndKeep();
    return loading;
  };
  /** Drops the kept value, for when this instance changed what the service would say. */
  read.forget = () => {
    kept = null;
  };
  return read;
}
