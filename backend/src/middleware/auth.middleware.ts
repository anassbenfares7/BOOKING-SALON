/// <reference path="../types/express.d.ts" />

import jwt from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
import { readEnvironment } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { isUuid } from "../lib/validation.js";

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies.token;

  if (!token) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const jwtSecret = readEnvironment().JWT_SECRET;
  let userId: string;
  try {
    const payload = jwt.verify(token, jwtSecret);
    if (typeof payload === "string" || !isUuid(payload.userId)) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }
    userId = payload.userId;
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      salonId: true,
      isActive: true,
      ownedSalon: { select: { id: true } },
    },
  });

  if (!user || !user.isActive) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }

  req.userId = userId;
  req.userRole = user.role;
  req.salonId = user.role === "OWNER"
    ? user.ownedSalon?.id ?? null
    : user.role === "STAFF"
      ? user.salonId
      : null;
  next();
}
