/** Number formatting for G-code words (SPEC §6.5). */

/** mm coordinates: 3 decimals, trailing zeros stripped, `-0` normalised to `0`. */
export function formatCoordinate(value: number, leadingZero = true): string {
  let text = value.toFixed(3);
  if (text.includes('.')) text = text.replace(/0+$/, '').replace(/\.$/, '');
  if (text === '-0') text = '0';
  if (!leadingZero) text = text.replace(/^(-?)0\./, '$1.');
  return text;
}

/** F words are whole numbers. S words are too on most controllers: see `formatS`. */
export function formatInteger(value: number): string {
  const rounded = Math.round(value);
  return rounded === 0 ? '0' : String(rounded);
}

export { formatS, powerToS } from '../../project/power-scale';

/** User header/footer text to G-code lines: trimmed, blank lines dropped. */
export function userLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}
