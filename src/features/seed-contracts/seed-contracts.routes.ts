import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { googleDriveRoutes } from "@/features/seed-contracts/google-drive/google-drive.routes.js";
import * as seedContractsController from "@/features/seed-contracts/seed-contracts.controller.js";
import {
  createSeedContractBodySchema,
  seedContractIdParamSchema,
  updateSeedContractBodySchema,
} from "@/features/seed-contracts/seed-contracts.schema.js";
import { requireAuth } from "@/middleware/require-auth.js";

export const seedContractsRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook("preHandler", requireAuth);

  await fastify.register(googleDriveRoutes);

  fastify.get("/", seedContractsController.getAllSeedContracts);

  fastify.get(
    "/:id",
    { schema: { params: seedContractIdParamSchema } },
    seedContractsController.getSeedContractById,
  );

  fastify.post(
    "/",
    { schema: { body: createSeedContractBodySchema } },
    seedContractsController.createSeedContract,
  );

  fastify.put(
    "/:id",
    {
      schema: {
        params: seedContractIdParamSchema,
        body: updateSeedContractBodySchema,
      },
    },
    seedContractsController.updateSeedContract,
  );

  fastify.delete("/all", seedContractsController.deleteAllSeedContracts);

  fastify.delete(
    "/:id",
    { schema: { params: seedContractIdParamSchema } },
    seedContractsController.deleteSeedContract,
  );
};
