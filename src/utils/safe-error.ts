/**
 * A safe one-line summary of an error for logs.
 * Never log the whole error object from Google/Groq/DB calls:
 * it can contain request data with tokens and secrets.
 */
export function safeError(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return code ? `${error.name} (${String(code)}): ${error.message}` : `${error.name}: ${error.message}`;
  }
  return String(error);
}
