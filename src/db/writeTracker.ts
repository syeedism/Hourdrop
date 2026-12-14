const pendingWrites = new Set<Promise<unknown>>();

export function trackDbWrite<T>(promise: Promise<T>): Promise<T> {
  const wrapped = promise.catch((err) => {
    throw err;
  });
  pendingWrites.add(wrapped);
  void wrapped.finally(() => {
    pendingWrites.delete(wrapped);
  });
  return promise;
}

export async function flushTrackedDbWrites(timeoutMs = 4500): Promise<void> {
  if (pendingWrites.size === 0) return;
  const snapshot = Array.from(pendingWrites);
  await Promise.race([
    Promise.allSettled(snapshot),
    new Promise<void>((resolve) => {
      const t = setTimeout(resolve, timeoutMs);
      t.unref?.();
    }),
  ]);
}
