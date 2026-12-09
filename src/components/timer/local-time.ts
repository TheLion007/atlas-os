/** `datetime-local` (with `step=1`) wants local time as "YYYY-MM-DDTHH:MM:SS". */
export const toLocalInput = (ms: number): string => {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 19);
};

export const fromLocalInput = (v: string): number => new Date(v).getTime();

/**
 * The moment to stop at: what the person typed, except that the suggestion accepted as it is keeps
 * its milliseconds (the field only shows seconds, and rounding it away would lose work).
 */
export function chosenStop(value: string, suggestedMs: number): number {
  return value === toLocalInput(suggestedMs) ? suggestedMs : fromLocalInput(value);
}
