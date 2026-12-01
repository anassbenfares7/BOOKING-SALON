import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createSalonMcpServer } from "../src/mcp/create-server.js";

const activeClients: Client[] = [];
const activeServers: ReturnType<typeof createSalonMcpServer>[] = [];
const staffId = "0b56d6c6-b486-4ff9-bac0-ff6d80fa476d";
const serviceId = "5116614a-61a7-4e02-b241-579a532ac472";
const reservationId = "aa56d6c6-b486-4ff9-bac0-ff6d80fa476d";

afterEach(async () => {
  await Promise.all(activeClients.splice(0).map((client) => client.close()));
  await Promise.all(activeServers.splice(0).map((server) => server.close()));
});

async function connectMcp(
  config: Parameters<typeof createSalonMcpServer>[0] = {},
  approvePrompt?: (message: string) => boolean
) {
  const server = createSalonMcpServer(config);
  const client = new Client(
    { name: "booking-salon-tests", version: "1.0.0" },
    approvePrompt ? { capabilities: { elicitation: { form: {} } } } : undefined
  );
  if (approvePrompt) {
    client.setRequestHandler(ElicitRequestSchema, async (request) =>
      approvePrompt(request.params.message)
        ? { action: "accept", content: { approved: true } }
        : { action: "decline" }
    );
  }
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  activeServers.push(server);
  activeClients.push(client);
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function publicSalonsResponse() {
  return new Response(JSON.stringify({
    salons: [{
      id: "salon-id",
      name: "Verified Salon",
      staff: [{ id: staffId, name: "Verified Stylist" }],
      services: [{ id: serviceId, name: "Verified Service", price: "35.00" }],
    }],
  }), { status: 200, headers: { "content-type": "application/json" } });
}

test("MCP exposes the guarded salon booking tool set", async () => {
  const client = await connectMcp();
  const tools = await client.listTools();
  assert.deepEqual(
    tools.tools.map((tool) => tool.name).sort(),
    ["book_appointment", "cancel_appointment", "check_availability", "get_staff_schedule", "list_salons"].sort()
  );
});

test("MCP booking requires direct user approval and forwards the authenticated request", async () => {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const approvalMessages: string[] = [];
  const client = await connectMcp({
    apiUrl: "http://salon-api.test",
    sessionCookie: "token=test-session",
    fetchImpl: async (input, init) => {
      calls.push({ url: String(input), init });
      if (String(input) === "http://salon-api.test/salons") return publicSalonsResponse();
      if (String(input).includes("/availability?")) {
        return new Response(JSON.stringify({ slots: ["09:00"] }), { status: 200 });
      }
      return new Response(JSON.stringify({ message: "Reservation created", reservation: { id: "reservation-1" } }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    },
  }, (message) => {
    approvalMessages.push(message);
    return true;
  });

  const result = await client.callTool({ name: "book_appointment", arguments: {
    staffId,
    serviceId,
    date: "2030-07-01",
    startTime: "09:00",
    idempotencyKey: "test-booking-0001",
  } });

  assert.equal(result.isError, undefined);
  assert.equal(calls.length, 3);
  assert.equal(calls[2]?.url, "http://salon-api.test/reservations");
  assert.equal(new Headers(calls[2]?.init?.headers).get("cookie"), "token=test-session");
  assert.equal(new Headers(calls[2]?.init?.headers).get("Idempotency-Key"), "test-booking-0001");
  assert.match(approvalMessages[0] ?? "", /Verified Salon/);
  assert.match(approvalMessages[0] ?? "", /Verified Service/);
  assert.match(approvalMessages[0] ?? "", /Verified Stylist/);
  assert.match(approvalMessages[0] ?? "", /UTC appointment: 2030-07-01 at 09:00/);
});

test("MCP booking fails closed when the client cannot elicit user approval", async () => {
  let bookingRequests = 0;
  const client = await connectMcp({
    sessionCookie: "token=test-session",
    fetchImpl: async (input) => {
      if (String(input).endsWith("/salons")) return publicSalonsResponse();
      if (String(input).includes("/availability?")) {
        return new Response(JSON.stringify({ slots: ["09:00"] }), { status: 200 });
      }
      bookingRequests += 1;
      return new Response(JSON.stringify({ reservation: {} }), { status: 201 });
    },
  });

  const result = await client.callTool({ name: "book_appointment", arguments: {
    staffId,
    serviceId,
    date: "2030-07-01",
    startTime: "09:00",
    idempotencyKey: "test-booking-0002",
    confirmed: true,
  } });

  assert.equal(result.isError, true);
  assert.equal(bookingRequests, 0);
});

test("MCP booking does not create a reservation when the user declines", async () => {
  let bookingRequests = 0;
  const client = await connectMcp({
    sessionCookie: "token=test-session",
    fetchImpl: async (input) => {
      if (String(input).endsWith("/salons")) return publicSalonsResponse();
      if (String(input).includes("/availability?")) {
        return new Response(JSON.stringify({ slots: ["09:00"] }), { status: 200 });
      }
      bookingRequests += 1;
      return new Response(JSON.stringify({ reservation: {} }), { status: 201 });
    },
  }, () => false);

  const result = await client.callTool({ name: "book_appointment", arguments: {
    staffId,
    serviceId,
    date: "2030-07-01",
    startTime: "09:00",
    idempotencyKey: "test-booking-0003",
  } });

  assert.equal(result.isError, true);
  assert.equal(bookingRequests, 0);
});

test("MCP refuses mutations when no client session cookie is configured", async () => {
  let requestCount = 0;
  const client = await connectMcp({
    fetchImpl: async () => {
      requestCount += 1;
      return new Response("{}", { status: 200 });
    },
  });

  const result = await client.callTool({ name: "cancel_appointment", arguments: {
    reservationId,
  } });

  assert.equal(result.isError, true);
  assert.equal(requestCount, 0);
  assert.match(String(result.content[0]?.type === "text" ? result.content[0].text : ""), /MCP_SESSION_COOKIE/);
});

test("MCP cancellation requires direct approval of the verified reservation", async () => {
  const approvalMessages: string[] = [];
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const client = await connectMcp({
    sessionCookie: "token=test-session",
    fetchImpl: async (input, init) => {
      calls.push({ url: String(input), init });
      if (init?.method === "PATCH") {
        return new Response(JSON.stringify({ message: "Reservation cancelled" }), { status: 200 });
      }
      return new Response(JSON.stringify({
        reservations: [{
          id: reservationId,
          date: "2030-07-01T00:00:00.000Z",
          startTime: "09:00",
          priceAtBooking: "35.00",
          status: "PENDING",
          staff: { id: staffId, name: "Verified Stylist" },
          service: {
            id: serviceId,
            name: "Verified Service",
            salon: { id: "salon-id", name: "Verified Salon" },
          },
        }],
      }), { status: 200 });
    },
  }, (message) => {
    approvalMessages.push(message);
    return true;
  });

  const result = await client.callTool({ name: "cancel_appointment", arguments: { reservationId } });

  assert.equal(result.isError, undefined);
  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.url, "http://localhost:5000/reservations");
  assert.equal(calls[1]?.url, `http://localhost:5000/reservations/${reservationId}/cancel`);
  assert.equal(new Headers(calls[1]?.init?.headers).get("cookie"), "token=test-session");
  assert.match(approvalMessages[0] ?? "", /Verified Salon/);
  assert.match(approvalMessages[0] ?? "", /Verified Service/);
  assert.match(approvalMessages[0] ?? "", /Verified Stylist/);
  assert.match(approvalMessages[0] ?? "", /UTC appointment: 2030-07-01 at 09:00/);
});

test("MCP rejects malformed availability IDs before contacting the API", async () => {
  let requestCount = 0;
  const client = await connectMcp({
    fetchImpl: async () => {
      requestCount += 1;
      return new Response("{}", { status: 200 });
    },
  });

  const result = await client.callTool({ name: "check_availability", arguments: {
    staffId: "not-an-id",
    serviceId: "also-not-an-id",
    date: "2030-07-01",
  } });

  assert.equal(result.isError, true);
  assert.equal(requestCount, 0);
});

test("MCP reports an API timeout instead of waiting indefinitely", async () => {
  const client = await connectMcp({
    requestTimeoutMs: 5,
    fetchImpl: (_input, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        reject(new DOMException("The operation timed out", "TimeoutError"));
      }, { once: true });
    }),
  });

  const result = await client.callTool({ name: "list_salons", arguments: {} });

  assert.equal(result.isError, true);
  assert.match(String(result.content[0]?.type === "text" ? result.content[0].text : ""), /timed out after 5 ms/);
});

test("MCP surfaces upstream authorization failures and booking conflicts", async () => {
  const errors = [
    { status: 401, error: "Authentication required" },
    { status: 409, error: "This time slot is no longer available" },
  ];
  const client = await connectMcp({
    sessionCookie: "token=test-session",
    fetchImpl: async (input) => {
      if (String(input).endsWith("/salons")) return publicSalonsResponse();
      if (String(input).includes("/availability?")) {
        return new Response(JSON.stringify({ slots: ["09:00"] }), { status: 200 });
      }
      const failure = errors.shift();
      return new Response(JSON.stringify(failure), {
        status: failure?.status ?? 500,
        headers: { "content-type": "application/json" },
      });
    },
  }, () => true);

  const args = {
    staffId,
    serviceId,
    date: "2030-07-01",
    startTime: "09:00",
    idempotencyKey: "test-booking-0002",
  };
  const unauthorized = await client.callTool({ name: "book_appointment", arguments: args });
  const conflict = await client.callTool({ name: "book_appointment", arguments: args });

  assert.equal(unauthorized.isError, true);
  assert.match(String(unauthorized.content[0]?.type === "text" ? unauthorized.content[0].text : ""), /Authentication required/);
  assert.equal(conflict.isError, true);
  assert.match(String(conflict.content[0]?.type === "text" ? conflict.content[0].text : ""), /no longer available/);
});
