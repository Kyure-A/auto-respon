export function parseAttendCode(input: string): string | null {
  const value = input.trim();
  return /^\d{9}$/.test(value) ? value : null;
}
