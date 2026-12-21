import type { FastifyReply, FastifyRequest } from "fastify";
import type { UpdateTaskScheduleBody } from "@/features/master/task-schedule/task-schedule.schema.js";
import { taskScheduleService } from "@/features/master/task-schedule/task-schedule.service.js";

export async function getTaskSchedule(_request: FastifyRequest, reply: FastifyReply) {
  const data = await taskScheduleService.getTaskSchedule();
  return reply.send({ success: true, data });
}

export async function updateTaskSchedule(
  request: FastifyRequest<{ Body: UpdateTaskScheduleBody }>,
  reply: FastifyReply,
) {
  const data = await taskScheduleService.updateTaskSchedule(request.body);
  return reply.send({ success: true, data });
}

export async function applyTaskSchedule(_request: FastifyRequest, reply: FastifyReply) {
  const data = await taskScheduleService.applyToOpenTasks();
  return reply.send({ success: true, data });
}
