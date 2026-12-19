/**
 * Shared IST (Asia/Kolkata) calendar and numeric rounding helpers.
 */

export function round2(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}

export function getIstParts(date: Date = new Date()): {
  year: string;
  month: string;
  day: string;
  dateStr: string;
  monthKey: string;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value || '2026';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';

  return {
    year,
    month,
    day,
    dateStr: `${year}-${month}-${day}`,
    monthKey: `${year}-${month}`
  };
}

export function normalizeMonthKey(raw?: unknown, fallbackDate?: Date): string {
  if (typeof raw === 'string' && /^\d{4}-\d{2}$/.test(raw.trim())) {
    return raw.trim();
  }
  return getIstParts(fallbackDate || new Date()).monthKey;
}

export function getDaysInMonth(monthKey: string): number {
  const [yStr, mStr] = monthKey.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  if (!y || !m) return 30;
  return new Date(y, m, 0).getDate();
}

export function getPreviousMonthKey(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  if (!y || !m) return getIstParts(new Date()).monthKey;
  const prevM = m === 1 ? 12 : m - 1;
  const prevY = m === 1 ? y - 1 : y;
  return `${prevY}-${String(prevM).padStart(2, '0')}`;
}

export function getIstMonthBounds(monthKey: string): { start: Date; end: Date } {
  const days = getDaysInMonth(monthKey);
  const start = new Date(`${monthKey}-01T00:00:00+05:30`);
  const end = new Date(`${monthKey}-${String(days).padStart(2, '0')}T23:59:59.999+05:30`);
  return { start, end };
}

export function parseIstDateInput(raw?: unknown): Date {
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      if (trimmed === getIstParts(new Date()).dateStr) {
        return new Date();
      }
      const d = new Date(`${trimmed}T12:00:00+05:30`);
      if (!isNaN(d.getTime())) return d;
    }
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}
