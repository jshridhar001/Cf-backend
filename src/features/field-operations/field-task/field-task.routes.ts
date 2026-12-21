import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import * as fieldTaskController from "@/features/field-operations/field-task/field-task.controller.js";
import {
  dailyReportQuerySchema,
  fieldTaskIdParamSchema,
  fieldTaskOfficerParamSchema,
  listFieldTaskQuerySchema,
  updateFieldTaskBodySchema,
} from "@/features/field-operations/field-task/field-task.schema.js";
import { requireAuth } from "@/middleware/require-auth.js";
import { requireDashboardAccess } from "@/middleware/require-dashboard-access.js";
import { requireHeadOffice } from "@/middleware/require-head-office.js";

export const fieldTaskRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook("preHandler", requireAuth);

  fastify.get(
    "/",
    { schema: { querystring: listFieldTaskQuerySchema } },
    fieldTaskController.getAllFieldTasks,
  );

  fastify.get(
    "/daily-report",
    { preHandler: requireDashboardAccess, schema: { querystring: dailyReportQuerySchema } },
    fieldTaskController.getDailyReport,
  );

  fastify.get("/me", fieldTaskController.getMyFieldTasks);

  fastify.get(
    "/officers/:assignedOfficerId",
    { schema: { params: fieldTaskOfficerParamSchema } },
    fieldTaskController.getFieldTasksByOfficer,
  );

  fastify.get(
    "/:id",
    { schema: { params: fieldTaskIdParamSchema } },
    fieldTaskController.getFieldTaskById,
  );

  fastify.patch(
    "/:id",
    {
      preHandler: requireHeadOffice,
      schema: { params: fieldTaskIdParamSchema, body: updateFieldTaskBodySchema },
    },
    fieldTaskController.updateFieldTask,
  );
};
