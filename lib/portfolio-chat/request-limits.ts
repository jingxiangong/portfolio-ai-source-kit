/** Bounds the rate and concurrency of work within one process. */
export function createRequestLimiter(perMinute: number, maxActive: number, now = Date.now) {
  let minute = -1;
  let requests = 0;
  let active = 0;
  return () => {
    const current = Math.floor(now() / 60_000);
    if (current !== minute) { minute = current; requests = 0; }
    if (requests >= perMinute || active >= maxActive) return null;
    requests++;
    active++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      active--;
    };
  };
}

export function createModelRequestLimiter(now = Date.now) {
  return createRequestLimiter(5, 2, now);
}
