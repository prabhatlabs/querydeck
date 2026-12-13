/** Trailing-edge throttle: run at most once per `waitMs`, but always run the last call.
 *  Used for the schema canvas, where node drags fire continuously but only the
 *  final position has to reach the server. */
export interface Throttled<A extends unknown[]> {
  (...args: A): void;
  /** Run the pending call right now (if any) and reset the window. */
  flush(): void;
  /** Drop the pending call without running it. */
  cancel(): void;
}

export function throttle<A extends unknown[]>(fn: (...args: A) => void, waitMs: number): Throttled<A> {
  let lastRun = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: A | null = null;

  const run = (args: A) => {
    lastRun = Date.now();
    pending = null;
    fn(...args);
  };

  const throttled = ((...args: A) => {
    const elapsed = Date.now() - lastRun;
    if (elapsed >= waitMs) {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      run(args);
      return;
    }
    // Keep only the newest call — intermediate positions are worthless.
    pending = args;
    if (timer === null) {
      timer = setTimeout(() => {
        timer = null;
        if (pending) run(pending);
      }, waitMs - elapsed);
    }
  }) as Throttled<A>;

  throttled.flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (pending) run(pending);
  };

  throttled.cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    pending = null;
  };

  return throttled;
}
