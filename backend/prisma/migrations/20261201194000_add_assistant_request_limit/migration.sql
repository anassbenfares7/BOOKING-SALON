CREATE TABLE "AssistantRequestLimit" (
    "userId" TEXT NOT NULL,
    "windowStartedAt" TIMESTAMP(3) NOT NULL,
    "requestCount" INTEGER NOT NULL,

    CONSTRAINT "AssistantRequestLimit_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "AssistantRequestLimit"
ADD CONSTRAINT "AssistantRequestLimit_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
