import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import * as farmersController from "@/features/field-officer/farmers/farmers.controller.js";
import { listOfficerFarmersQuerySchema } from "@/features/field-officer/farmers/farmers.schema.js";
import { requireAuth } from "@/middleware/require-auth.js";

export const fieldOfficerFarmersRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook("preHandler", requireAuth);

  fastify.get(
    "/",
    { schema: { querystring: listOfficerFarmersQuerySchema } },
    farmersController.listOfficerFarmers,
  );
};
