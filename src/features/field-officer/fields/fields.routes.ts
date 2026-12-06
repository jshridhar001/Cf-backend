import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import * as fieldsController from "@/features/field-officer/fields/fields.controller.js";
import { listOfficerFieldsQuerySchema } from "@/features/field-officer/fields/fields.schema.js";
import { requireAuth } from "@/middleware/require-auth.js";

export const fieldOfficerFieldsRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook("preHandler", requireAuth);

  fastify.get(
    "/",
    { schema: { querystring: listOfficerFieldsQuerySchema } },
    fieldsController.listOfficerFields,
  );
};
