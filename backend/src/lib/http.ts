import type { Response } from "express";

export function sendValidationError(res: Response, issues: string[]) {
  return res.status(400).json({
    error: "Validation failed",
    details: issues,
  });
}
