/**
 * SQLite reports constraint violations as driver errors (libsql wraps them
 * again), so look through the cause chain instead of matching one class.
 */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth += 1) {
    const { code, message } = current as { code?: unknown; message?: unknown };
    if (
      typeof code === 'string' &&
      (code.includes('SQLITE_CONSTRAINT_UNIQUE') ||
        code.includes('SQLITE_CONSTRAINT_PRIMARYKEY'))
    ) {
      return true;
    }
    if (
      typeof message === 'string' &&
      message.includes('UNIQUE constraint failed')
    ) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
