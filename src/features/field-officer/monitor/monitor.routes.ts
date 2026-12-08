import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import * as monitorController from "@/features/field-officer/monitor/monitor.controller.js";
import { requireHeadOffice } from "@/middleware/require-head-office.js";

const officerIdParamSchema = z.object({
  officerId: z.string().min(1),
});

export const fieldOfficerMonitorRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook("preHandler", requireHeadOffice);

  fastify.get("/roster", monitorController.listMonitorRoster);

  fastify.get(
    "/officers/:officerId",
    { schema: { params: officerIdParamSchema } },
    monitorController.getMonitorOfficer,
  );
};
