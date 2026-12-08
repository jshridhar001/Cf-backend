import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import * as seedRequisitionsController from "@/features/seed-requisitions/seed-requisitions.controller.js";
import {
  createSeedRequisitionBodySchema,
  decideSeedRequisitionBodySchema,
  listSeedRequisitionsQuerySchema,
  seedRequisitionIdParamSchema,
  updateSeedRequisitionBodySchema,
} from "@/features/seed-requisitions/seed-requisitions.schema.js";
import { requireAuth } from "@/middleware/require-auth.js";
import { requireSeedRequisitionDecision } from "@/middleware/require-seed-requisition-decision.js";

export const seedRequisitionsRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook("preHandler", requireAuth);

  fastify.get(
    "/",
    { schema: { querystring: listSeedRequisitionsQuerySchema } },
    seedRequisitionsController.getAllSeedRequisitions,
  );

  fastify.get(
    "/:id",
    { schema: { params: seedRequisitionIdParamSchema } },
    seedRequisitionsController.getSeedRequisitionById,
  );

  fastify.post(
    "/",
    { schema: { body: createSeedRequisitionBodySchema } },
    seedRequisitionsController.createSeedRequisition,
  );

  fastify.put(
    "/:id",
    {
      schema: {
        params: seedRequisitionIdParamSchema,
        body: updateSeedRequisitionBodySchema,
      },
    },
    seedRequisitionsController.updateSeedRequisition,
  );

  fastify.patch(
    "/:id/decision",
    {
      preHandler: requireSeedRequisitionDecision,
      schema: {
        params: seedRequisitionIdParamSchema,
        body: decideSeedRequisitionBodySchema,
      },
    },
    seedRequisitionsController.decideSeedRequisition,
  );

  fastify.delete(
    "/:id",
    { schema: { params: seedRequisitionIdParamSchema } },
    seedRequisitionsController.deleteSeedRequisition,
  );
};
