import type { FastifyInstance } from "fastify";
import { attendanceRoutes } from "@/features/field-officer/attendance/attendance.routes.js";
import { fieldOfficerFarmersRoutes } from "@/features/field-officer/farmers/farmers.routes.js";
import { fieldSummaryRoutes } from "@/features/field-officer/field-summary/field-summary.routes.js";
import { fieldOfficerFieldsRoutes } from "@/features/field-officer/fields/fields.routes.js";
import { fieldOfficerMonitorRoutes } from "@/features/field-officer/monitor/monitor.routes.js";

export async function fieldOfficerRoutes(fastify: FastifyInstance) {
  await fastify.register(fieldOfficerFarmersRoutes, { prefix: "/farmers" });
  await fastify.register(fieldOfficerFieldsRoutes, { prefix: "/fields" });
  await fastify.register(fieldSummaryRoutes, { prefix: "/field-summary" });
  await fastify.register(attendanceRoutes, { prefix: "/attendance" });
  await fastify.register(fieldOfficerMonitorRoutes, { prefix: "/monitor" });
}
