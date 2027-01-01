/** The last errors of this page, kept in memory only. They go along with a bug report. */
const recent: string[] = [];

function keep(message: string): void {
  recent.push(`${new Date().toISOString().slice(11, 19)} ${message.slice(0, 400)}`);
  if (recent.length > 5) recent.shift();
}

/** An error that a part of the page caught, so the browser did not report it. */
export const notePageError = (error: unknown): void => keep(error instanceof Error ? `${error.name}: ${error.message}` : String(error));

export function watchPageErrors(): void {
  window.addEventListener('error', (e) => keep(`${e.message} (${e.filename}:${e.lineno}:${e.colno})`));
  window.addEventListener('unhandledrejection', (e) => keep(e.reason instanceof Error ? `${e.reason.name}: ${e.reason.message}` : String(e.reason)));
}

export const recentPageErrors = () => recent.join('\n');
