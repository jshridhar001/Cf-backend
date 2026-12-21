import type { FastifyInstance } from "fastify";
import * as taskScheduleController from "@/features/master/task-schedule/task-schedule.controller.js";
import { updateTaskScheduleBodySchema } from "@/features/master/task-schedule/task-schedule.schema.js";

export async function taskScheduleRoutes(fastify: FastifyInstance) {
  fastify.get("/", taskScheduleController.getTaskSchedule);

  fastify.put(
    "/",
    { schema: { body: updateTaskScheduleBodySchema } },
    taskScheduleController.updateTaskSchedule,
  );

  fastify.post("/apply", taskScheduleController.applyTaskSchedule);
}
