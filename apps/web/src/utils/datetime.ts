/** Formats a date as the local "YYYY-MM-DDTHH:mm" value a datetime-local input expects. */
export function toLocalInput(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
