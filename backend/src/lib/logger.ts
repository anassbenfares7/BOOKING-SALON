type LogDetails = Record<string, string | number | boolean>;
type LogLevel = "info" | "error";

function writeLog(level: LogLevel, event: string, details: LogDetails = {}) {
  const record = {
    ...details,
    timestamp: new Date().toISOString(),
    level,
    event,
  };
  const output = `${JSON.stringify(record)}\n`;

  if (level === "error") {
    process.stderr.write(output);
  } else {
    process.stdout.write(output);
  }
}

export function logInfo(event: string, details?: LogDetails) {
  writeLog("info", event, details);
}

export function logError(event: string, details?: LogDetails) {
  writeLog("error", event, details);
}

export function getErrorType(error: unknown): string {
  if (!(error instanceof Error)) return "UnknownError";
  return /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name) ? error.name : "Error";
}
