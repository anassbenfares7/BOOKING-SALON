ALTER TABLE "Reservation" ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "Reservation_clientId_idempotencyKey_key"
ON "Reservation"("clientId", "idempotencyKey");
