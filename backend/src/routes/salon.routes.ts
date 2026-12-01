import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import { sendValidationError } from "../lib/http.js";
import { isUuid, validateSalonUpdateInput } from "../lib/validation.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";

const router = Router();

const publicSalonSelect = {
  id: true,
  name: true,
  address: true,
  staff: {
    where: { role: "STAFF", isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  },
  services: {
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, description: true, price: true, duration: true },
  },
} satisfies Prisma.SalonSelect;

const assistantSalonSelect = {
  id: true,
  name: true,
  address: true,
  staff: {
    where: { role: "STAFF", isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  },
  services: {
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, description: true, price: true, duration: true },
  },
} satisfies Prisma.SalonSelect;

export async function listPublicSalons() {
  return prisma.salon.findMany({
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: publicSalonSelect,
  });
}

export async function searchSalonsForAssistant(query?: string) {
  const searchTerm = query?.trim();
  return prisma.salon.findMany({
    ...(searchTerm
      ? {
          where: {
          OR: [
            { name: { contains: searchTerm, mode: "insensitive" } },
            { services: { some: { name: { contains: searchTerm, mode: "insensitive" } } } },
            {
              staff: {
                some: {
                  role: "STAFF",
                  isActive: true,
                  name: { contains: searchTerm, mode: "insensitive" },
                },
              },
            },
          ],
          },
        }
      : {}),
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 20,
    select: assistantSalonSelect,
  });
}

router.get("/salons", async (_req, res) => {
  const salons = await listPublicSalons();
  return res.json({ salons });
});

router.get("/salons/:id", async (req, res) => {
  const { id } = req.params;
  if (!isUuid(id)) return sendValidationError(res, ["id must be a valid UUID"]);

  const salon = await prisma.salon.findUnique({
    where: { id },
    select: publicSalonSelect,
  });
  if (!salon) return res.status(404).json({ error: "Salon not found" });

  return res.json({ salon });
});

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
