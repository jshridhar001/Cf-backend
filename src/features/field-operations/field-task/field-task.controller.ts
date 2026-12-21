import type { FastifyReply, FastifyRequest } from "fastify";
import type {
  DailyReportQuery,
  FieldTaskIdParam,
  FieldTaskOfficerParam,
  ListFieldTaskQuery,
  UpdateFieldTaskBody,
} from "@/features/field-operations/field-task/field-task.schema.js";
import { fieldTasksService } from "@/features/field-operations/field-task/field-task.service.js";
import { isForeignKeyViolation } from "@/lib/postgres-errors.js";

export async function getAllFieldTasks(
  request: FastifyRequest<{ Querystring: ListFieldTaskQuery }>,
  reply: FastifyReply,
) {
  const data = await fieldTasksService.getAllFieldTasks(request.query);
  return reply.send({ success: true, data });
}

export async function getMyFieldTasks(request: FastifyRequest, reply: FastifyReply) {
  const officerId = request.user?.id;
  if (!officerId) {
    return reply.code(401).send({
      success: false,
      error: { code: "UNAUTHORIZED", message: "Authentication required" },
    });
  }

  const data = await fieldTasksService.getFieldTasksByOfficer(officerId);
  return reply.send({ success: true, data });
}

export async function getFieldTasksByOfficer(
  request: FastifyRequest<{ Params: FieldTaskOfficerParam }>,
  reply: FastifyReply,
) {
  const data = await fieldTasksService.getFieldTasksByOfficer(request.params.assignedOfficerId);
  return reply.send({ success: true, data });
}

export async function getDailyReport(
  request: FastifyRequest<{ Querystring: DailyReportQuery }>,
  reply: FastifyReply,
) {
  const data = await fieldTasksService.getDailyReport(request.query);
  return reply.send({ success: true, data });
}

export async function getFieldTaskById(
  request: FastifyRequest<{ Params: FieldTaskIdParam }>,
  reply: FastifyReply,
) {
  const data = await fieldTasksService.getFieldTaskById(request.params.id);

  if (!data) {
    return reply.status(404).send({ success: false, error: "Field task not found." });
  }

  return reply.send({ success: true, data });
}

export async function updateFieldTask(
  request: FastifyRequest<{ Params: FieldTaskIdParam; Body: UpdateFieldTaskBody }>,
  reply: FastifyReply,
) {
  try {
    const result = await fieldTasksService.updateFieldTask(request.params.id, request.body);

    if (result.status === "not_found") {
      return reply.status(404).send({ success: false, error: "Field task not found." });
    }
    if (result.status === "closed") {
      return reply
        .status(409)
        .send({ success: false, error: "Completed or cancelled tasks cannot be changed." });
    }

    return reply.send({ success: true, data: result.task });
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      return reply.status(400).send({ success: false, error: "Invalid assigned officer." });
    }
    throw error;
  }
}
