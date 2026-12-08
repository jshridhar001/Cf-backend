import type { FastifyReply, FastifyRequest } from "fastify";
import { fieldOfficerMonitorService } from "@/features/field-officer/monitor/monitor.service.js";

export async function listMonitorRoster(_request: FastifyRequest, reply: FastifyReply) {
  const data = await fieldOfficerMonitorService.listRoster();
  return reply.send({ success: true, data });
}

export async function getMonitorOfficer(
  request: FastifyRequest<{ Params: { officerId: string } }>,
  reply: FastifyReply,
) {
  const data = await fieldOfficerMonitorService.getOfficerProfile(request.params.officerId);
  if (!data) {
    return reply.code(404).send({
      success: false,
      error: { code: "NOT_FOUND", message: "Field officer not found." },
    });
  }
  return reply.send({ success: true, data });
}
