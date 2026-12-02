import type { FastifyInstance } from "fastify";
import { dehaulmingRoutes } from "@/features/field-operations/dehaulming/dehaulming.routes.js";
import { fieldTaskRoutes } from "@/features/field-operations/field-task/field-task.routes.js";
import { fieldVisitRoutes } from "@/features/field-operations/field-visit/field-visit.routes.js";
import { fieldRoutes } from "@/features/field-operations/fields/fields.routes.js";
import { irrigationRoutes } from "@/features/field-operations/irrigation/irrigation.routes.js";
import { plantationRoutes } from "@/features/field-operations/plantation/plantation.routes.js";
import { rougingRoutes } from "@/features/field-operations/rouging/rouging.routes.js";
import { stripTestGroupRoutes } from "@/features/field-operations/strip-test/strip-test.routes.js";

export async function fieldOperationsRoutes(fastify: FastifyInstance) {
  await fastify.register(fieldRoutes, { prefix: "/fields" });
  await fastify.register(plantationRoutes, { prefix: "/plantations" });
  await fastify.register(fieldTaskRoutes, { prefix: "/field-tasks" });
  await fastify.register(irrigationRoutes, { prefix: "/irrigations" });
  await fastify.register(dehaulmingRoutes, { prefix: "/dehaulmings" });
  await fastify.register(fieldVisitRoutes, { prefix: "/field-visits" });
  await fastify.register(rougingRoutes, { prefix: "/rougings" });
  await fastify.register(stripTestGroupRoutes, { prefix: "/strip-test-groups" });
}
