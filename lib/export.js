// Writes a CSV file to the cache folder and opens the system share sheet.

import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

const SAFE_NAME = /^[\w.-]{1,80}$/;

/**
 * @param {{filename: string, content: string}} args
 * @returns {Promise<{ok: true} | {ok: false, error: string}>}
 */
export async function shareCsv({ filename, content }) {
  if (!SAFE_NAME.test(filename)) return { ok: false, error: 'bad_filename' };
  try {
    const file = new File(Paths.cache, filename);
    if (file.exists) file.delete();
    file.create();
    file.write(content);
    if (!(await Sharing.isAvailableAsync())) return { ok: false, error: 'sharing_unavailable' };
    await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: filename, UTI: 'public.comma-separated-values-text' });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}
