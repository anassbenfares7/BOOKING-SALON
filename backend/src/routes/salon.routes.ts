import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { sendValidationError } from "../lib/http.js";
import { validateSalonUpdateInput } from "../lib/validation.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";

const router = Router();

router.get("/owner/salon", requireAuth, requireRole("OWNER"), async (req, res) => {
  if (!req.userId || !req.salonId) {
    return res.status(404).json({ error: "Salon not found" });
  }

  const salon = await prisma.salon.findFirst({
    where: { id: req.salonId, ownerId: req.userId },
    select: {
      id: true,
      name: true,
      address: true,
      createdAt: true,
      staff: {
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
        select: { id: true, name: true, email: true, isActive: true },
      },
      services: {
        orderBy: { name: "asc" },
        select: { id: true, name: true, description: true, price: true, duration: true },
      },
    },
  });
  if (!salon) return res.status(404).json({ error: "Salon not found" });

  return res.json({ salon });
});

router.patch("/owner/salon", requireAuth, requireRole("OWNER"), async (req, res) => {
  if (!req.userId || !req.salonId) {
    return res.status(404).json({ error: "Salon not found" });
  }

  const validation = validateSalonUpdateInput(req.body);
  if (!validation.valid) return sendValidationError(res, validation.issues);

  const result = await prisma.salon.updateMany({
    where: { id: req.salonId, ownerId: req.userId },
    data: validation.value,
  });
  if (result.count !== 1) return res.status(404).json({ error: "Salon not found" });

  const salon = await prisma.salon.findFirst({
    where: { id: req.salonId, ownerId: req.userId },
    select: { id: true, name: true, address: true, createdAt: true },
  });
  if (!salon) return res.status(404).json({ error: "Salon not found" });

  return res.json({ message: "Salon updated successfully", salon });
});

export default router;
