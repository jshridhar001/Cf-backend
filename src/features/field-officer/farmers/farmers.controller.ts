import type { FastifyReply, FastifyRequest } from "fastify";
import type { ListOfficerFarmersQuery } from "@/features/field-officer/farmers/farmers.schema.js";
import { fieldOfficerFarmersService } from "@/features/field-officer/farmers/farmers.service.js";
import { requireUser, resolveOfficerScope } from "@/features/field-officer/officer-scope.js";

export async function listOfficerFarmers(
  request: FastifyRequest<{ Querystring: ListOfficerFarmersQuery }>,
  reply: FastifyReply,
) {
  const actor = requireUser(request, reply);
  if (!actor) return;

  const officerId = resolveOfficerScope(actor, request.query.officerId);
  const data = await fieldOfficerFarmersService.listFarmersForOfficer(officerId);
  return reply.send({ success: true, data });
}
