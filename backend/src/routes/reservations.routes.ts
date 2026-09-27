import { Router } from "express";
import type { Response } from "express";
import { prisma } from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";

const router = Router();

const SLOT_STEP_MINUTES = 15;

type Interval = { start: number; end: number };

class BookingError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function parseTime(time: unknown): number | null {
  if (typeof time !== "string") return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function parseDate(date: unknown): Date | null {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
  return parsed;
}

function toTime(minutes: number): string {
  const h = String(Math.floor(minutes / 60)).padStart(2, "0");
  const m = String(minutes % 60).padStart(2, "0");
  return `${h}:${m}`;
}

function overlapsAny(start: number, end: number, booked: Interval[]): boolean {
  return booked.some((b) => b.start < end && b.end > start);
}

async function getBookingContext(staffId: string, serviceId: string, bookingDate: Date) {
  const [staff, service, hours] = await Promise.all([
    prisma.user.findUnique({ where: { id: staffId }, select: { role: true, salonId: true } }),
    prisma.service.findUnique({ where: { id: serviceId } }),
    prisma.workingHours.findUnique({
      where: { staffId_dayOfWeek: { staffId, dayOfWeek: bookingDate.getUTCDay() } },
    }),
  ]);

  if (!staff || staff.role !== "STAFF") throw new BookingError(404, "Staff member not found");
  if (!service) throw new BookingError(404, "Service not found");
  if (service.salonId !== staff.salonId) {
    throw new BookingError(400, "This service is not offered by this staff member's salon");
  }

  if (!hours) return { service, workingHours: null };

  const start = parseTime(hours.startTime);
  const end = parseTime(hours.endTime);
  if (start === null || end === null) throw new Error("Invalid working hours stored for staff");

  return { service, workingHours: { start, end } };
}

async function getBookedIntervals(db: Prisma.TransactionClient, staffId: string, bookingDate: Date): Promise<Interval[]> {
  const reservations = await db.reservation.findMany({
    where: { staffId, date: bookingDate, status: { not: "CANCELLED" } },
    select: { startTime: true, service: { select: { duration: true } } },
  });

  return reservations.map((r) => {
    const start = parseTime(r.startTime)!;
    return { start, end: start + r.service.duration };
  });
}

function handleBookingError(error: unknown, res: Response, fallbackMessage: string) {
  if (error instanceof BookingError) {
    return res.status(error.status).json({ error: error.message });
  }
  return res.status(500).json({ error: fallbackMessage });
}

router.get("/availability", async (req, res) => {
  const { staffId, serviceId, date } = req.query;

  if (typeof staffId !== "string" || typeof serviceId !== "string" || typeof date !== "string") {
    return res.status(400).json({ error: "staffId, serviceId, and date query parameters are required" });
  }

  const bookingDate = parseDate(date);
  if (!bookingDate) {
    return res.status(400).json({ error: "Invalid date, expected YYYY-MM-DD" });
  }

  try {
    const { service, workingHours } = await getBookingContext(staffId, serviceId, bookingDate);
    if (!workingHours) {
      return res.json({ date, slots: [] });
    }

    const booked = await getBookedIntervals(prisma, staffId, bookingDate);
    const now = new Date();
    const slots: string[] = [];

    for (let start = workingHours.start; start + service.duration <= workingHours.end; start += SLOT_STEP_MINUTES) {
      const time = toTime(start);
      if (new Date(`${date}T${time}:00`) < now) continue;
      if (overlapsAny(start, start + service.duration, booked)) continue;
      slots.push(time);
    }

    res.json({ date, slots });
  } catch (error) {
    handleBookingError(error, res, "Failed to load availability");
  }
});

router.post("/reservations", requireAuth, requireRole("CLIENT"), async (req, res) => {
  const { staffId, serviceId, date, startTime } = req.body;

  if (!staffId || !serviceId || !date || !startTime) {
    return res.status(400).json({ error: "staffId, serviceId, date, and startTime are required" });
  }

  if (!req.userId) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  const clientId = req.userId;

  const bookingDate = parseDate(date);
  if (!bookingDate) {
    return res.status(400).json({ error: "Invalid date, expected YYYY-MM-DD" });
  }

  const newStart = parseTime(startTime);
  if (newStart === null) {
    return res.status(400).json({ error: "Invalid time format, expected HH:MM" });
  }

  if (new Date(`${date}T${startTime}:00`) < new Date()) {
    return res.status(400).json({ error: "Cannot book a time in the past" });
  }

  try {
    const { service, workingHours } = await getBookingContext(staffId, serviceId, bookingDate);
    const newEnd = newStart + service.duration;

    if (!workingHours) {
      throw new BookingError(400, "This staff member does not work on this day");
    }
    if (newStart < workingHours.start || newEnd > workingHours.end) {
      throw new BookingError(400, "Outside this staff member's working hours");
    }

    const reservation = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${staffId}))`;

      const booked = await getBookedIntervals(tx, staffId, bookingDate);
      if (overlapsAny(newStart, newEnd, booked)) {
        throw new BookingError(409, "This time slot is no longer available");
      }

      return tx.reservation.create({
        data: {
          clientId,
          staffId,
          serviceId,
          date: bookingDate,
          startTime,
          priceAtBooking: service.price,
          status: "PENDING",
        },
      });
    });

    res.status(201).json({ message: "Reservation created", reservation });
  } catch (error) {
    handleBookingError(error, res, "Failed to create reservation");
  }
});

export default router;
