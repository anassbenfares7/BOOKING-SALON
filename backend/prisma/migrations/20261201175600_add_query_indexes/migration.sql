CREATE INDEX "Salon_name_id_idx" ON "Salon"("name", "id");

CREATE INDEX "User_salonId_role_isActive_idx" ON "User"("salonId", "role", "isActive");

CREATE INDEX "Service_salonId_name_idx" ON "Service"("salonId", "name");

CREATE INDEX "Reservation_staffId_date_status_idx" ON "Reservation"("staffId", "date", "status");

CREATE INDEX "Reservation_clientId_date_startTime_idx" ON "Reservation"("clientId", "date", "startTime");

CREATE INDEX "Reservation_staffId_date_startTime_idx" ON "Reservation"("staffId", "date", "startTime");

CREATE INDEX "Reservation_serviceId_date_startTime_idx" ON "Reservation"("serviceId", "date", "startTime");
