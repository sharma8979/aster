/** Monotonic clock (immune to the user changing the system time). Isolated so components stay render-pure. */
export const monoNow = () => performance.now();
