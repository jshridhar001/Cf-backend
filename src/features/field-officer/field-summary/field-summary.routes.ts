import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import * as fieldSummaryController from "@/features/field-officer/field-summary/field-summary.controller.js";
import { fieldSummaryQuerySchema } from "@/features/field-officer/field-summary/field-summary.schema.js";
import { requireAuth } from "@/middleware/require-auth.js";

export const fieldSummaryRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook("preHandler", requireAuth);

  fastify.get(
    "/",
    { schema: { querystring: fieldSummaryQuerySchema } },
    fieldSummaryController.getFieldSummary,
  );
};
