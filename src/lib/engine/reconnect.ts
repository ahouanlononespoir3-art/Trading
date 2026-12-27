/** Deterministic exponential retry delay with a hard ceiling. */
export function getReconnectDelay(
  attempt: number,
  baseDelayMs = 1_000,
  maximumDelayMs = 30_000,
): number {
  if (!Number.isFinite(attempt) || !Number.isFinite(baseDelayMs) ||
      !Number.isFinite(maximumDelayMs) || baseDelayMs <= 0 || maximumDelayMs <= 0) {
    return 1_000;
  }
  const safeAttempt = Math.max(0, Math.min(30, Math.floor(attempt)));
  return Math.min(maximumDelayMs, baseDelayMs * 2 ** safeAttempt);
}

/** True when the socket has stopped delivering messages beyond its heartbeat window. */
export function isSocketMessageStale(
  lastMessageAt: number,
  now: number,
  timeoutMs = 75_000,
): boolean {
  return !Number.isFinite(lastMessageAt) || !Number.isFinite(now) ||
    !Number.isFinite(timeoutMs) || timeoutMs <= 0 ||
    now - lastMessageAt > timeoutMs;
}
