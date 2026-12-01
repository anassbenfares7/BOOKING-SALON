import "dotenv/config";

export type Environment = {
  NODE_ENV: "development" | "test" | "production";
  PORT: number;
  JWT_SECRET: string;
  DATABASE_URL: string;
  CLIENT_URL: string | undefined;
  GEMINI_API_KEY: string | undefined;
  GEMINI_MODEL: string;
};

function readRequired(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function readEnvironment(): Environment {
  const nodeEnv = process.env.NODE_ENV ?? "development";
  if (!["development", "test", "production"].includes(nodeEnv)) {
    throw new Error("NODE_ENV must be development, test, or production");
  }

  const jwtSecret = readRequired("JWT_SECRET");
  if (jwtSecret.length < 32) {
    throw new Error("JWT_SECRET must contain at least 32 characters");
  }

  const port = Number(process.env.PORT ?? "5000");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be a valid port number");
  }

  const clientUrl = process.env.CLIENT_URL?.trim() || undefined;
  if (nodeEnv === "production") {
    if (!clientUrl) {
      throw new Error("CLIENT_URL is required in production");
    }

    let parsedClientUrl: URL;
    try {
      parsedClientUrl = new URL(clientUrl);
    } catch {
      throw new Error("CLIENT_URL must be a valid HTTPS origin in production");
    }
    if (
      parsedClientUrl.protocol !== "https:" ||
      parsedClientUrl.origin !== clientUrl.replace(/\/$/, "") ||
      parsedClientUrl.username ||
      parsedClientUrl.password
    ) {
      throw new Error("CLIENT_URL must be a valid HTTPS origin in production");
    }
  }

  const databaseUrl = readRequired("DATABASE_URL");
  if (nodeEnv === "test") {
    let databaseName: string;
    try {
      databaseName = new URL(databaseUrl).pathname.replace(/^\/+/, "");
    } catch {
      throw new Error("DATABASE_URL must be a valid PostgreSQL URL in test mode");
    }
    if (!databaseName.endsWith("_test")) {
      throw new Error("Test DATABASE_URL database name must end with _test");
    }
  }

  return {
    NODE_ENV: nodeEnv as Environment["NODE_ENV"],
    PORT: port,
    JWT_SECRET: jwtSecret,
    DATABASE_URL: databaseUrl,
    CLIENT_URL: clientUrl,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY?.trim() || undefined,
    GEMINI_MODEL: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
  };
}
