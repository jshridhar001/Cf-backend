import type { FastifyReply, FastifyRequest } from "fastify";
import type { ListOfficerFieldsQuery } from "@/features/field-officer/fields/fields.schema.js";
import { fieldOfficerFieldsService } from "@/features/field-officer/fields/fields.service.js";
import { requireUser, resolveOfficerScope } from "@/features/field-officer/officer-scope.js";

export async function listOfficerFields(
  request: FastifyRequest<{ Querystring: ListOfficerFieldsQuery }>,
  reply: FastifyReply,
) {
  const actor = requireUser(request, reply);
  if (!actor) return;

  const officerId = resolveOfficerScope(actor, request.query.officerId);
  const data = await fieldOfficerFieldsService.listFieldsForOfficer(officerId);
  return reply.send({ success: true, data });
}
