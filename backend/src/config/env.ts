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

  return {
    NODE_ENV: nodeEnv as Environment["NODE_ENV"],
    PORT: port,
    JWT_SECRET: jwtSecret,
    DATABASE_URL: readRequired("DATABASE_URL"),
    CLIENT_URL: process.env.CLIENT_URL?.trim() || undefined,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY?.trim() || undefined,
    GEMINI_MODEL: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
  };
}
