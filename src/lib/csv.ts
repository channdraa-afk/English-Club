/**
 * Escapes CSV cell values and prevents Excel/Google Sheets formula injection (=, +, -, @, tab, CR).
 */
export function sanitizeCSV(val: string | number | null | undefined): string {
  const str = String(val ?? '');
  const escaped = str.replace(/"/g, '""');
  if (/^[=+\-@\t\r]/.test(escaped)) {
    return `"'${escaped}"`;
  }
  return `"${escaped}"`;
}
