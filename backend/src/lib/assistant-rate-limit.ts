import { prisma } from "./prisma.js";

export const ASSISTANT_REQUESTS_PER_MINUTE = 10;

type RateLimitRow = {
  requestCount: number;
  retryAfterSeconds: number;
};

export async function consumeAssistantRequest(userId: string) {
  const rows = await prisma.$queryRaw<RateLimitRow[]>`
    INSERT INTO "AssistantRequestLimit" ("userId", "windowStartedAt", "requestCount")
    VALUES (${userId}, LOCALTIMESTAMP(3), 1)
    ON CONFLICT ("userId") DO UPDATE
    SET
      "windowStartedAt" = CASE
        WHEN "AssistantRequestLimit"."windowStartedAt" <= LOCALTIMESTAMP(3) - INTERVAL '1 minute'
          THEN LOCALTIMESTAMP(3)
        ELSE "AssistantRequestLimit"."windowStartedAt"
      END,
      "requestCount" = CASE
        WHEN "AssistantRequestLimit"."windowStartedAt" <= LOCALTIMESTAMP(3) - INTERVAL '1 minute'
          THEN 1
        ELSE LEAST("AssistantRequestLimit"."requestCount" + 1, ${ASSISTANT_REQUESTS_PER_MINUTE + 1})
      END
    RETURNING
      "requestCount",
      GREATEST(
        1,
        CEIL(EXTRACT(EPOCH FROM ("windowStartedAt" + INTERVAL '1 minute' - LOCALTIMESTAMP(3))))
      )::int AS "retryAfterSeconds"
  `;
  const row = rows[0];
  if (!row) {
    throw new Error("Assistant rate limit did not return a counter row");
  }

  return {
    allowed: row.requestCount <= ASSISTANT_REQUESTS_PER_MINUTE,
    remaining: Math.max(0, ASSISTANT_REQUESTS_PER_MINUTE - row.requestCount),
    retryAfterSeconds: row.retryAfterSeconds,
  };
}
