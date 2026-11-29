import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createSalonMcpServer } from "../src/mcp/create-server.js";

const activeClients: Client[] = [];
const activeServers: ReturnType<typeof createSalonMcpServer>[] = [];

afterEach(async () => {
  await Promise.all(activeClients.splice(0).map((client) => client.close()));
  await Promise.all(activeServers.splice(0).map((server) => server.close()));
});

async function connectMcp(config: Parameters<typeof createSalonMcpServer>[0] = {}) {
  const server = createSalonMcpServer(config);
  const client = new Client({ name: "booking-salon-tests", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  activeServers.push(server);
  activeClients.push(client);
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

test("MCP exposes the guarded salon booking tool set", async () => {
  const client = await connectMcp({
    fetchImpl: async () => new Response(JSON.stringify({ salons: [] }), { status: 200 }),
  });
  const tools = await client.listTools();
  assert.deepEqual(
    tools.tools.map((tool) => tool.name).sort(),
    ["book_appointment", "cancel_appointment", "check_availability", "get_staff_schedule", "list_salons"].sort()
  );
  const result = await client.callTool({ name: "book_appointment", arguments: {
    staffId: "0b56d6c6-b486-4ff9-bac0-ff6d80fa476d",
    serviceId: "5116614a-61a7-4e02-b241-579a532ac472",
    date: "2030-07-01",
    startTime: "09:00",
    confirmed: false,
    idempotencyKey: "test-booking-0001",
  } });
  assert.equal(result.isError, true);
  assert.match(String(result.content[0]?.type === "text" ? result.content[0].text : ""), /explicit user confirmation/);
});

test("MCP booking forwards the authenticated cookie and idempotency key to the API", async () => {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const client = await connectMcp({
    apiUrl: "http://salon-api.test",
    sessionCookie: "token=test-session",
    fetchImpl: async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response(JSON.stringify({ message: "Reservation created", reservation: { id: "reservation-1" } }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const result = await client.callTool({ name: "book_appointment", arguments: {
    staffId: "0b56d6c6-b486-4ff9-bac0-ff6d80fa476d",
    serviceId: "5116614a-61a7-4e02-b241-579a532ac472",
    date: "2030-07-01",
    startTime: "09:00",
    confirmed: true,
    idempotencyKey: "test-booking-0001",
  } });

  assert.equal(result.isError, undefined);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, "http://salon-api.test/reservations");
  assert.equal(new Headers(calls[0]?.init?.headers).get("cookie"), "token=test-session");
  assert.equal(new Headers(calls[0]?.init?.headers).get("Idempotency-Key"), "test-booking-0001");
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
    reservationId: "0b56d6c6-b486-4ff9-bac0-ff6d80fa476d",
    confirmed: true,
  } });

  assert.equal(result.isError, true);
  assert.equal(requestCount, 0);
  assert.match(String(result.content[0]?.type === "text" ? result.content[0].text : ""), /MCP_SESSION_COOKIE/);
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
    fetchImpl: async () => new Response(JSON.stringify(errors.shift()), {
      status: errors.length === 0 ? 409 : 401,
      headers: { "content-type": "application/json" },
    }),
  });

  const args = {
    staffId: "0b56d6c6-b486-4ff9-bac0-ff6d80fa476d",
    serviceId: "5116614a-61a7-4e02-b241-579a532ac472",
    date: "2030-07-01",
    startTime: "09:00",
    confirmed: true,
    idempotencyKey: "test-booking-0002",
  };
  const unauthorized = await client.callTool({ name: "book_appointment", arguments: args });
  const conflict = await client.callTool({ name: "book_appointment", arguments: args });

  assert.equal(unauthorized.isError, true);
  assert.match(String(unauthorized.content[0]?.type === "text" ? unauthorized.content[0].text : ""), /Authentication required/);
  assert.equal(conflict.isError, true);
  assert.match(String(conflict.content[0]?.type === "text" ? conflict.content[0].text : ""), /no longer available/);
});
