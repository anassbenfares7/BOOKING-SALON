import type { ErrorRequestHandler } from "express";
import { getErrorType, logError } from "../lib/logger.js";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ApiError) {
    res.status(error.status).json({ error: error.message });
    return;
  }

  if (typeof error === "object" && error !== null && "type" in error && error.type === "entity.parse.failed") {
    res.status(400).json({ error: "Invalid JSON request body" });
    return;
  }

  if (typeof error === "object" && error !== null && "status" in error && error.status === 413) {
    res.status(413).json({ error: "Request body is too large" });
    return;
  }

  const requestId = typeof res.locals.requestId === "string" ? res.locals.requestId : "unavailable";
  logError("api.unhandled_error", {
    requestId,
    method: req.method,
    path: req.path,
    errorType: getErrorType(error),
  });
  res.status(500).json({ error: "Internal server error" });
};
