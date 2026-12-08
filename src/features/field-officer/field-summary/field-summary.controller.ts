import type { FastifyReply, FastifyRequest } from "fastify";
import type { FieldSummaryQuery } from "@/features/field-officer/field-summary/field-summary.schema.js";
import { fieldSummaryService } from "@/features/field-officer/field-summary/field-summary.service.js";
import { requireUser, resolveOfficerScope } from "@/features/field-officer/officer-scope.js";

export async function getFieldSummary(
  request: FastifyRequest<{ Querystring: FieldSummaryQuery }>,
  reply: FastifyReply,
) {
  const actor = requireUser(request, reply);
  if (!actor) return;

  const officerId = resolveOfficerScope(actor, request.query.officerId);
  const data = await fieldSummaryService.getSummaryForOfficer(officerId);
  return reply.send({ success: true, data });
}
