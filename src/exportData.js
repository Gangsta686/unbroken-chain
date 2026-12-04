import { buildCompletionsCsv, buildHabitsCsv } from '../lib/csv';
import { shareCsv } from '../lib/export';

/** Builds the CSV of habits + checks and opens the share sheet. */
export function exportMyData({ habits, completions, todayKey }) {
  const content = [buildHabitsCsv(habits), '', buildCompletionsCsv(completions)].join('\n');
  return shareCsv({ filename: `unbroken-chain-${todayKey}.csv`, content });
}
