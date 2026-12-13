/// <reference path="../types/express.d.ts" />

import { GoogleGenAI, FunctionCallingConfigMode, Type, type Content, type Tool } from "@google/genai";
import { Router, type Response } from "express";
import { z } from "zod";
import { readEnvironment } from "../config/env.js";
import { findAvailableSlots } from "./reservations.routes.js";
import { searchSalonsForAssistant } from "./salon.routes.js";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { sendValidationError } from "../lib/http.js";
import { getErrorType, logError } from "../lib/logger.js";
import { ASSISTANT_REQUESTS_PER_MINUTE, consumeAssistantRequest } from "../lib/assistant-rate-limit.js";

const router = Router();
const env = readEnvironment();

const messagesSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(["user", "model"]),
    text: z.string().trim().min(1).max(2000),
  })).min(1).max(12),
});

const tools: Tool[] = [{
  functionDeclarations: [
    {
      name: "list_salons",
      description: "Find salons and their public services and active stylists. Use real IDs returned by this tool.",
      parameters: {
        type: Type.OBJECT,
        properties: { query: { type: Type.STRING, description: "Optional salon, service, or stylist name to search for." } },
      },
    },
    {
      name: "check_availability",
      description: "Check live appointment slots for a specific service and stylist on a YYYY-MM-DD date. Times are UTC.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          staffId: { type: Type.STRING },
          serviceId: { type: Type.STRING },
          date: { type: Type.STRING, description: "Date in YYYY-MM-DD format." },
        },
        required: ["staffId", "serviceId", "date"],
      },
    },
    {
      name: "prepare_booking",
      description: "Verify one exact user-selected slot and return a booking proposal. This tool NEVER creates a reservation.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          staffId: { type: Type.STRING },
          serviceId: { type: Type.STRING },
          date: { type: Type.STRING, description: "Date in YYYY-MM-DD format." },
          startTime: { type: Type.STRING, description: "Exact 24-hour UTC time, HH:MM." },
        },
        required: ["staffId", "serviceId", "date", "startTime"],
      },
    },
  ],
}];

const listSalonsInput = z.object({ query: z.string().trim().max(120).optional() });
const availabilityInput = z.object({
  staffId: z.string().uuid(),
  serviceId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
const bookingInput = availabilityInput.extend({
  startTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
});

type BookingProposal = {
  staffId: string;
  serviceId: string;
  date: string;
  startTime: string;
  salonName: string;
  serviceName: string;
  staffName: string;
  price: string;
  duration: number;
};

const systemInstruction = [
  "You are Serein, a concise salon-booking assistant.",
  "Ask for missing salon, service, stylist, date, or time details before preparing a booking.",
  "Use tools for live salon data and availability. Never invent IDs, slots, prices, or schedules.",
  "All appointment times are UTC; state the full date and UTC time.",
  "prepare_booking only checks an exact slot and creates a proposal; it never books.",
  "Never claim an appointment is booked. A client must review the proposal and click the separate confirmation button.",
  "Do not ask for or send personal details such as names, phone numbers, or email addresses.",
].join(" ");

export function reportAssistantToolFailure(error: unknown, requestId: string) {
  logError("assistant.tool_failed", { requestId, errorType: getErrorType(error) });
  return { error: "The assistant couldn't complete that lookup. Please try again or use the booking form." };
}

export class AssistantRequestTimeoutError extends Error {
  constructor() {
    super("Assistant request timed out");
    this.name = "AssistantRequestTimeoutError";
  }
}

export async function withAssistantDeadline<T>(
  signal: AbortSignal,
  request: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  try {
    return await request(signal);
  } catch (error) {
    if (signal.aborted) throw new AssistantRequestTimeoutError();
    throw error;
  }
}

function sendAssistantTimeout(res: Response, requestId: string) {
  logError("assistant.request_timed_out", { requestId });
  return res.status(504).json({ error: "The assistant timed out. Please try again." });
}

async function runTool(name: string, rawArgs: Record<string, unknown>) {
  if (name === "list_salons") {
    const args = listSalonsInput.safeParse(rawArgs);
    if (!args.success) return { error: "Search input is invalid." };
    const salons = await searchSalonsForAssistant(args.data.query);
    return {
      salons: salons.map((salon) => ({
        ...salon,
        services: salon.services.map((service) => ({ ...service, price: String(service.price) })),
      })),
    };
  }

  if (name === "check_availability") {
    const args = availabilityInput.safeParse(rawArgs);
    if (!args.success) return { error: "Provide valid stylist and service IDs plus a YYYY-MM-DD date." };
    return { date: args.data.date, timezone: "UTC", slots: await findAvailableSlots(args.data.staffId, args.data.serviceId, args.data.date) };
  }

  if (name === "prepare_booking") {
    const args = bookingInput.safeParse(rawArgs);
    if (!args.success) return { error: "Provide valid IDs, a YYYY-MM-DD date, and an HH:MM UTC start time." };
    const { staffId, serviceId, date, startTime } = args.data;
    const slots = await findAvailableSlots(staffId, serviceId, date);
    if (!slots.includes(startTime)) {
      return { available: false, date, timezone: "UTC", requestedTime: startTime, alternatives: slots.slice(0, 20) };
    }

    const [service, staff] = await Promise.all([
      prisma.service.findUnique({
        where: { id: serviceId },
        select: { id: true, name: true, duration: true, price: true, salon: { select: { id: true, name: true } } },
      }),
      prisma.user.findUnique({ where: { id: staffId }, select: { id: true, name: true } }),
    ]);
    if (!service || !staff) return { error: "The selected service or stylist is no longer available." };

    const proposal: BookingProposal = {
      staffId,
      serviceId,
      date,
      startTime,
      salonName: service.salon.name,
      serviceName: service.name,
      staffName: staff.name,
      price: String(service.price),
      duration: service.duration,
    };
    return { available: true, timezone: "UTC", proposal };
  }

  return { error: "The assistant requested an unsupported tool." };
}

router.post("/assistant/chat", requireAuth, requireRole("CLIENT"), async (req, res) => {
  const validation = messagesSchema.safeParse(req.body);
  if (!validation.success) {
    return sendValidationError(res, validation.error.issues.map((issue) => issue.message));
  }
  const messages = validation.data.messages;
  if (messages[messages.length - 1]?.role !== "user") {
    return sendValidationError(res, ["The last conversation message must be from the user"]);
  }

  if (!req.userId) return res.status(401).json({ error: "Not authenticated" });
  const rateLimit = await consumeAssistantRequest(req.userId);
  res.setHeader("RateLimit-Limit", String(ASSISTANT_REQUESTS_PER_MINUTE));
  res.setHeader("RateLimit-Remaining", String(rateLimit.remaining));
  res.setHeader("RateLimit-Reset", String(rateLimit.retryAfterSeconds));
  if (!rateLimit.allowed) {
    res.setHeader("Retry-After", String(rateLimit.retryAfterSeconds));
    return res.status(429).json({ error: "Assistant request limit reached. Please try again later." });
  }

  if (!env.GEMINI_API_KEY) {
    return res.status(503).json({ error: "The assistant is not configured. Set GEMINI_API_KEY on the backend." });
  }

  const contents: Content[] = messages.map((message) => ({
    role: message.role,
    parts: [{ text: message.text }],
  }));
  const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  let pendingBooking: BookingProposal | null = null;
  const requestId = typeof res.locals.requestId === "string" ? res.locals.requestId : "unavailable";
  const requestDeadline = AbortSignal.timeout(30_000);

  for (let turn = 0; turn < 4; turn += 1) {
    let response;
    try {
      response = await withAssistantDeadline(requestDeadline, (signal) =>
        ai.models.generateContent({
          model: env.GEMINI_MODEL,
          contents,
          config: {
            systemInstruction,
            tools,
            toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.AUTO } },
            temperature: 0.2,
            maxOutputTokens: 600,
            abortSignal: signal,
          },
        })
      );
    } catch (error) {
      if (error instanceof AssistantRequestTimeoutError) {
        return sendAssistantTimeout(res, requestId);
      }
      throw error;
    }

    const functionCalls = response.functionCalls ?? [];
    if (functionCalls.length === 0) {
      const message = response.text?.trim();
      if (!message) return res.status(502).json({ error: "Gemini returned no assistant response." });
      return res.json({ message, pendingBooking });
    }

    const modelContent = response.candidates?.[0]?.content;
    if (!modelContent) return res.status(502).json({ error: "Gemini returned an incomplete tool call." });
    contents.push(modelContent);

    for (const call of functionCalls) {
      if (!call.name) return res.status(502).json({ error: "Gemini returned a tool call without a name." });
      let result: Record<string, unknown>;
      try {
        result = await runTool(call.name, call.args ?? {});
      } catch (error) {
        const requestId = typeof res.locals.requestId === "string" ? res.locals.requestId : "unavailable";
        result = reportAssistantToolFailure(error, requestId);
      }
      if (call.name === "prepare_booking" && result.available === true && result.proposal) {
        pendingBooking = result.proposal as BookingProposal;
      }
      contents.push({
        role: "user",
        parts: [{ functionResponse: { name: call.name, response: result } }],
      });
    }
    if (requestDeadline.aborted) return sendAssistantTimeout(res, requestId);
  }

  return res.status(502).json({ error: "The assistant could not finish its tool sequence. Please try again." });
});

export default router;
