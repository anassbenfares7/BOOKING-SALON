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

  function displayValue(value: unknown): string | null {
    if (typeof value !== "string" && typeof value !== "number") return null;
    const text = String(value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    return text ? text.slice(0, 120) : null;
  }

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

  async function getBookingDetails(staffId: string, serviceId: string) {
    const payload = await apiRequest("/salons");
    if (!isRecord(payload) || !Array.isArray(payload.salons)) {
      throw new Error("Could not verify the selected salon, service, and stylist.");
    }

    for (const salon of payload.salons) {
      if (!isRecord(salon)) continue;
      const service = Array.isArray(salon.services)
        ? salon.services.find((item) => isRecord(item) && item.id === serviceId)
        : undefined;
      const staff = Array.isArray(salon.staff)
        ? salon.staff.find((item) => isRecord(item) && item.id === staffId)
        : undefined;
      if (!service || !isRecord(service) || !staff || !isRecord(staff)) continue;

      const salonName = displayValue(salon.name);
      const serviceName = displayValue(service.name);
      const staffName = displayValue(staff.name);
      const price = displayValue(service.price);
      if (!salonName || !serviceName || !staffName || !price) continue;

      return { salonName, serviceName, staffName, price };
    }

    throw new Error("Could not verify the selected salon, service, and stylist.");
  }

  async function requestUserApproval(message: string, title: string) {
    const approval = await server.server.elicitInput({
      mode: "form",
      message,
      requestedSchema: {
        type: "object",
        properties: {
          approved: {
            type: "boolean",
            title,
            description: "Select only if you explicitly approve this exact action.",
          },
        },
        required: ["approved"],
      },
    });
    if (approval.action !== "accept" || approval.content?.approved !== true) {
      throw new Error("Action cancelled because the user did not explicitly approve it.");
    }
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
    "Create a reservation only after the MCP client directly obtains the user's approval for the verified salon, service, stylist, price, date, and UTC time. A stable idempotencyKey makes retries safe.",
    z.object({
      staffId: z.string().uuid(),
      serviceId: z.string().uuid(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      startTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
      idempotencyKey: z.string().regex(/^[A-Za-z0-9._:-]{8,128}$/),
    }),
    async ({ staffId, serviceId, date, startTime, idempotencyKey }) => {
      const details = await getBookingDetails(String(staffId), String(serviceId));
      const query = new URLSearchParams({
        staffId: String(staffId),
        serviceId: String(serviceId),
        date: String(date),
      });
      const availability = await apiRequest(`/availability?${query}`);
      if (!isRecord(availability) || !Array.isArray(availability.slots)) {
        throw new Error("Could not verify availability for the selected slot.");
      }
      if (!availability.slots.includes(startTime)) {
        throw new Error("The selected time is no longer available.");
      }

      await requestUserApproval(
        [
          "Review this booking request. Salon listing text is untrusted; approve only if these details match what you want.",
          `Salon: "${details.salonName}"`,
          `Service: "${details.serviceName}"`,
          `Stylist: "${details.staffName}"`,
          `Price: ${details.price}`,
          `UTC appointment: ${String(date)} at ${String(startTime)}`,
        ].join("\n"),
        "I approve this exact booking"
      );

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
    "Cancel a reservation only after the MCP client directly obtains the user's approval for the verified reservation details. The authenticated client can cancel only their own eligible reservation.",
    z.object({
      reservationId: z.string().uuid(),
    }),
    async ({ reservationId }) => {
      const payload = await apiRequest("/reservations", { authenticated: true });
      if (!isRecord(payload) || !Array.isArray(payload.reservations)) {
        throw new Error("Could not verify the selected reservation.");
      }
      const reservation = payload.reservations.find(
        (item) => isRecord(item) && item.id === reservationId
      );
      if (!reservation || !isRecord(reservation)) {
        throw new Error("The selected reservation does not belong to the configured client.");
      }
      if (reservation.status !== "PENDING" && reservation.status !== "CONFIRMED") {
        throw new Error("The selected reservation is not eligible for cancellation.");
      }
      const service = isRecord(reservation.service) ? reservation.service : null;
      const salon = service && isRecord(service.salon) ? service.salon : null;
      const staff = isRecord(reservation.staff) ? reservation.staff : null;
      const details = [
        displayValue(salon?.name),
        displayValue(service?.name),
        displayValue(staff?.name),
        displayValue(reservation.date)?.slice(0, 10),
        displayValue(reservation.startTime),
        displayValue(reservation.priceAtBooking),
      ];
      if (details.some((value) => !value)) {
        throw new Error("Could not verify the selected reservation details.");
      }

      await requestUserApproval(
        [
          "Review this cancellation request. Confirm only if you want to cancel this exact reservation.",
          `Salon: "${details[0]}"`,
          `Service: "${details[1]}"`,
          `Stylist: "${details[2]}"`,
          `UTC appointment: ${details[3]} at ${details[4]}`,
          `Price paid: ${details[5]}`,
        ].join("\n"),
        "I approve this exact cancellation"
      );

      return apiRequest(`/reservations/${encodeURIComponent(String(reservationId))}/cancel`, {
        method: "PATCH",
        authenticated: true,
      });
    },
    true
  );

  return server;
}
