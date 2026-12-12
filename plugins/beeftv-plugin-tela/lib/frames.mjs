export function framesFromDuration(seconds) {
  if (seconds === undefined || seconds === null || seconds === "") return 73;
  const n = Number(seconds);
  if (!Number.isFinite(n)) return 73;
  return Math.max(5, Math.round(n * 24));
}
