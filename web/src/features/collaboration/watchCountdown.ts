/** Report the time until `endsAt` passes, then stop. Returns a cleanup. */
export function watchCountdown(endsAt: number, onTime: (now: number) => void) {
  let timer: ReturnType<typeof setInterval> | undefined;
  const tick = () => {
    const now = Date.now();
    onTime(now);
    if (now >= endsAt) clearInterval(timer);
    return now < endsAt;
  };
  if (tick()) timer = setInterval(tick, 500);
  return () => clearInterval(timer);
}
