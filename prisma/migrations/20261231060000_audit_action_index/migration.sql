-- Activity filtered by action reads in date order without scanning the whole log.
CREATE INDEX "AuditEntry_organizationId_action_createdAt_id_idx" ON "AuditEntry"("organizationId", "action", "createdAt", "id");
