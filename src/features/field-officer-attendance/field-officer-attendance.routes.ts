import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import * as attendanceController from "@/features/field-officer-attendance/field-officer-attendance.controller.js";
import {
  attendanceIdParamSchema,
  createAttendanceBodySchema,
  listAttendanceQuerySchema,
  updateAttendanceBodySchema,
} from "@/features/field-officer-attendance/field-officer-attendance.schema.js";
import { requireAuth } from "@/middleware/require-auth.js";

export const fieldOfficerAttendanceRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook("preHandler", requireAuth);

  fastify.get(
    "/",
    { schema: { querystring: listAttendanceQuerySchema } },
    attendanceController.getAllAttendances,
  );

  fastify.get(
    "/:id",
    { schema: { params: attendanceIdParamSchema } },
    attendanceController.getAttendanceById,
  );

  fastify.post(
    "/",
    { schema: { body: createAttendanceBodySchema } },
    attendanceController.createAttendance,
  );

  fastify.put(
    "/:id",
    {
      schema: {
        params: attendanceIdParamSchema,
        body: updateAttendanceBodySchema,
      },
    },
    attendanceController.updateAttendance,
  );

  fastify.delete(
    "/:id",
    { schema: { params: attendanceIdParamSchema } },
    attendanceController.deleteAttendance,
  );
};
