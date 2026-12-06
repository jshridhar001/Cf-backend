import type { FastifyReply, FastifyRequest } from "fastify";
import { isHeadOfficeRole } from "@/lib/roles.js";

export function isAdminViewer(role: string | null | undefined) {
  return isHeadOfficeRole(role);
}

export function requireUser(request: FastifyRequest, reply: FastifyReply) {
  const userId = request.user?.id;
  if (!userId) {
    reply.status(401).send({
      success: false,
      error: { code: "UNAUTHORIZED", message: "Authentication required" },
    });
    return null;
  }
  return { id: userId, role: request.user?.role };
}

/** Head office may pass officerId; everyone else is forced to self. */
export function resolveOfficerScope(
  actor: { id: string; role: string | null | undefined },
  requestedOfficerId?: string,
) {
  if (isAdminViewer(actor.role)) {
    return requestedOfficerId ?? actor.id;
  }
  return actor.id;
}
