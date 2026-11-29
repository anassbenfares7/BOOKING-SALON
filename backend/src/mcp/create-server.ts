import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

type McpApiConfig = {
  apiUrl?: string;
  sessionCookie?: string;
  fetchImpl?: typeof fetch;
  requestTimeoutMs?: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createSalonMcpServer(config: McpApiConfig = {}) {
  const apiUrl = (config.apiUrl ?? "http://localhost:5000").replace(/\/$/, "");
  const fetchImpl = config.fetchImpl ?? fetch;
  const requestTimeoutMs = config.requestTimeoutMs ?? 10_000;
  const server = new McpServer({ name: "booking-salon", version: "1.0.0" });

  async function apiRequest(path: string, options: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
    authenticated?: boolean;
  } = {}): Promise<unknown> {
    const headers: Record<string, string> = { Accept: "application/json", ...options.headers };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (options.authenticated) {
      const cookie = config.sessionCookie?.trim();
      if (!cookie || !/^token=[^\r\n;]+$/.test(cookie)) {
        throw new Error("Set MCP_SESSION_COOKIE to a valid client token cookie before using booking tools.");
      }
      headers.Cookie = cookie;
    }

    let response: Response;
    try {
      response = await fetchImpl(`${apiUrl}${path}`, {
        method: options.method ?? "GET",
        headers,
        signal: AbortSignal.timeout(requestTimeoutMs),
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      });
    } catch (error) {
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
        throw new Error(`Salon API request timed out after ${requestTimeoutMs} ms.`);
      }
      throw error;
    }
    const text = await response.text();
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error(`Salon API returned invalid JSON (${response.status}).`);
    }

    if (!response.ok) {
      const message = isRecord(payload) && typeof payload.error === "string"
        ? payload.error
        : `Salon API request failed (${response.status}).`;
      throw new Error(message);
    }
    return payload;
  }

  function registerTool(
    name: string,
    description: string,
    inputSchema: z.ZodType,
    handler: (input: Record<string, unknown>) => Promise<unknown>,
    destructive = false
  ) {
    server.registerTool(name, {
      title: name.replaceAll("_", " "),
      description,
      inputSchema,
      ...(destructive ? { annotations: { destructiveHint: true, idempotentHint: true } } : {}),
    }, async (input) => {
      try {
        const result = await handler(input as Record<string, unknown>);
        return { content: [{ type: "text", text: JSON.stringify(result) }] };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { isError: true, content: [{ type: "text", text: message }] };
      }
    });
  }

  registerTool(
    "list_salons",
    "Find public salons and return their services and active stylists. Use returned IDs for later calls.",
    z.object({}),
    () => apiRequest("/salons")
  );

  registerTool(
    "get_staff_schedule",
    "Read public weekly working hours for a stylist.",
    z.object({ staffId: z.string().uuid() }),
    ({ staffId }) => apiRequest(`/working-hours/${encodeURIComponent(String(staffId))}`)
  );

  registerTool(
    "check_availability",
    "Check live UTC slots for a service and stylist on a YYYY-MM-DD date.",
    z.object({
      staffId: z.string().uuid(),
      serviceId: z.string().uuid(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    ({ staffId, serviceId, date }) => {
      const query = new URLSearchParams({
        staffId: String(staffId),
        serviceId: String(serviceId),
        date: String(date),
      });
      return apiRequest(`/availability?${query}`);
    }
  );

  registerTool(
    "book_appointment",
    "Create a reservation only after the user explicitly confirms this exact salon, service, stylist, date, and UTC time. Send confirmed=true only after that confirmation. A stable idempotencyKey makes retries safe.",
    z.object({
      staffId: z.string().uuid(),
      serviceId: z.string().uuid(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      startTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
      confirmed: z.boolean(),
      idempotencyKey: z.string().regex(/^[A-Za-z0-9._:-]{8,128}$/),
    }),
    ({ staffId, serviceId, date, startTime, confirmed, idempotencyKey }) => {
      if (confirmed !== true) throw new Error("Booking not created. Obtain explicit user confirmation for the exact slot.");
      return apiRequest("/reservations", {
        method: "POST",
        body: { staffId, serviceId, date, startTime },
        headers: { "Idempotency-Key": String(idempotencyKey) },
        authenticated: true,
      });
    },
    true
  );

  registerTool(
    "cancel_appointment",
    "Cancel a reservation only after the client explicitly confirms cancellation. The authenticated client can cancel only their own eligible reservation.",
    z.object({
      reservationId: z.string().uuid(),
      confirmed: z.boolean(),
    }),
    ({ reservationId, confirmed }) => {
      if (confirmed !== true) throw new Error("Cancellation not submitted. Obtain explicit user confirmation first.");
      return apiRequest(`/reservations/${encodeURIComponent(String(reservationId))}/cancel`, {
        method: "PATCH",
        authenticated: true,
      });
    },
    true
  );

  return server;
}
