'use strict';

/**
 * CSV export. Cells that start with = + - @ (or a tab / carriage return) are
 * prefixed with a quote so spreadsheet apps do not run them as formulas.
 */

const FORMULA_START = /^[=+\-@\t\r]/;

function escapeCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

function toCsv(header, rows) {
  const lines = [header.map(escapeCell).join(',')];
  for (const row of rows) lines.push(row.map(escapeCell).join(','));
  return lines.join('\n');
}

const reminderText = (r) =>
  r && r.enabled ? `${String(r.hour).padStart(2, '0')}:${String(r.minute).padStart(2, '0')}` : '';

/** @param {object[]} habits */
function buildHabitsCsv(habits) {
  const rows = (habits ?? []).map((h) => [
    h.id,
    h.title,
    h.category,
    h.frequency,
    h.priority,
    reminderText(h.reminder),
    h.createdAt,
  ]);
  return toCsv(['id', 'title', 'category', 'frequency', 'priority', 'reminder', 'created_at'], rows);
}

/** @param {object[]} completions habit_completions rows */
function buildCompletionsCsv(completions) {
  const sorted = (completions ?? [])
    .slice()
    .sort((a, b) => String(a.done_date).localeCompare(String(b.done_date)));
  const rows = sorted.map((c) => [
    c.done_date,
    c.habit_id,
    c.habit_title,
    c.habit_category,
    c.status ?? 'done',
    c.xp_awarded ?? 0,
    c.note ?? '',
  ]);
  return toCsv(['done_date', 'habit_id', 'habit_title', 'category', 'status', 'xp', 'note'], rows);
}

module.exports = { buildCompletionsCsv, buildHabitsCsv, escapeCell };
