/**
 * Format an epoch timestamp (ms) into the local `YYYY-MM-DDTHH:mm` format
 * expected by `<input type="datetime-local">`.
 */
export function toLocalDatetimeInput(epochMs: number): string {
  const d = new Date(epochMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
