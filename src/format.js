// Date and money formatting for the UI (no Intl dependency, same output on every device).

import { addDays } from '../lib/streak';
import { isoWeekday } from '../lib/habits';
import { formatAmount } from '../lib/payments';

const dayOf = (key) => Number(key.slice(8, 10));
const monthIndex = (key) => Number(key.slice(5, 7)) - 1;

/** "Пятница, 27 ноября" / "Friday, November 27". */
export function formatLongDate(t, dateKey) {
  const weekday = t.list('weekdays.long')[isoWeekday(dateKey) - 1] ?? '';
  const month = t.list('months')[monthIndex(dateKey)] ?? '';
  return t.language === 'ru' ? `${weekday}, ${dayOf(dateKey)} ${month}` : `${weekday}, ${month} ${dayOf(dateKey)}`;
}

/** "27 ноября" / "November 27". */
export function formatShortDate(t, dateKey) {
  const month = t.list('months')[monthIndex(dateKey)] ?? '';
  return t.language === 'ru' ? `${dayOf(dateKey)} ${month}` : `${month} ${dayOf(dateKey)}`;
}

/** "23–29 ноября" or "30 ноября – 6 декабря". */
export function formatWeekRange(t, weekStart) {
  const end = addDays(weekStart, 6);
  if (monthIndex(weekStart) === monthIndex(end)) {
    const month = t.list('months')[monthIndex(end)] ?? '';
    return t.language === 'ru'
      ? `${dayOf(weekStart)}–${dayOf(end)} ${month}`
      : `${month} ${dayOf(weekStart)}–${dayOf(end)}`;
  }
  return `${formatShortDate(t, weekStart)} – ${formatShortDate(t, end)}`;
}

export const rub = (amount) => formatAmount(amount, 'RUB');

export const formatTime = (hour, minute) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

/** Whole number with thin-space thousands, like money: "4 210" / "4,210". */
export const formatNumber = (t, value) => {
  const digits = String(Math.round(Number(value) || 0));
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, t.language === 'ru' ? ' ' : ',');
};
