import "dotenv/config";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createSalonMcpServer } from "./create-server.js";

const server = createSalonMcpServer({
  ...(process.env.MCP_API_URL ? { apiUrl: process.env.MCP_API_URL } : {}),
  ...(process.env.MCP_SESSION_COOKIE ? { sessionCookie: process.env.MCP_SESSION_COOKIE } : {}),
});

await server.connect(new StdioServerTransport());
