import cors from "@fastify/cors";
import { fromNodeHeaders } from "better-auth/node";
import { config } from "dotenv";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { createRouteHandler } from "uploadthing/fastify";
import { adminRoutes } from "@/features/access-control/admin.routes.js";
import { coldStorageGatePassRoutes } from "@/features/cold-storage-gate-pass/cold-storage-gate-pass.routes.js";
import { dashboardRoutes } from "@/features/dashboard/dashboard.routes.js";
import { farmerRoutes } from "@/features/farmers/farmer.routes.js";
import { fieldOfficerRoutes } from "@/features/field-officer/field-officer.routes.js";
import { fieldOperationsRoutes } from "@/features/field-operations/field-operations.routes.js";
import { masterRoutes } from "@/features/master/master.routes.js";
import { googleDriveOAuthRoutes } from "@/features/seed-contracts/google-drive/google-drive.routes.js";
import { seedContractsRoutes } from "@/features/seed-contracts/seed-contracts.routes.js";
import { seedDispatchRoutes } from "@/features/seed-dispatch/seed-dispatch.routes.js";
import { seedRequisitionsRoutes } from "@/features/seed-requisitions/seed-requisitions.routes.js";
import { stockTransferRoutes } from "@/features/stock-transfer/stock-transfer.routes.js";
import { uploadRouter } from "@/features/uploads/upload.router.js";
import { auth } from "@/lib/auth.js";
import { authPlugin } from "@/plugins/auth.js";

config();

const clientOrigin = process.env.CLIENT_ORIGIN || "http://localhost:5173";

export const buildApp = async (): Promise<FastifyInstance> => {
  const isDev = process.env.NODE_ENV === "development";

  const fastify: FastifyInstance = Fastify({
    logger: isDev
      ? {
          level: process.env.LOG_LEVEL || "info",
          transport: {
            target: "pino-pretty",
            options: {
              colorize: true,
              translateTime: "HH:MM:ss Z",
              ignore: "pid,hostname",
            },
          },
        }
      : {
          level: process.env.LOG_LEVEL || "info",
        },
  });

  fastify.setValidatorCompiler(validatorCompiler);
  fastify.setSerializerCompiler(serializerCompiler);

  await fastify.register(cors, {
    origin: process.env.CORS_ORIGIN || clientOrigin,
    credentials: false,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Requested-With",
      "x-uploadthing-package",
      "x-uploadthing-version",
      "b3",
      "traceparent",
    ],
    exposedHeaders: ["set-auth-token"],
    maxAge: 86400,
  });

  await fastify.register(authPlugin);

  fastify.get("/api/me", async (request: FastifyRequest, reply: FastifyReply) => {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    });

    if (!session) {
      return reply.status(401).send({
        success: false,
        error: { code: "UNAUTHORIZED", message: "Unauthorized" },
      });
    }

    return reply.send(session);
  });

  await fastify.register(adminRoutes, { prefix: "/api/v1/access-control" });
  await fastify.register(farmerRoutes, { prefix: "/api/v1/farmers" });
  await fastify.register(dashboardRoutes, { prefix: "/api/v1/dashboard" });
  await fastify.register(masterRoutes, { prefix: "/api/v1/masters" });
  await fastify.register(googleDriveOAuthRoutes, {
    prefix: "/api/v1/seed-contracts/google-drive",
  });
  await fastify.register(seedContractsRoutes, { prefix: "/api/v1/seed-contracts" });
  await fastify.register(seedRequisitionsRoutes, { prefix: "/api/v1/seed-requisitions" });
  await fastify.register(seedDispatchRoutes, { prefix: "/api/v1/seed-dispatches" });
  await fastify.register(fieldOperationsRoutes, { prefix: "/api/v1/field-operations" });
  await fastify.register(fieldOfficerRoutes, { prefix: "/api/v1/field-officer" });
  await fastify.register(coldStorageGatePassRoutes, {
    prefix: "/api/v1/cold-storage-gate-passes",
  });
  await fastify.register(stockTransferRoutes, { prefix: "/api/v1/stock-transfers" });
  await fastify.register(createRouteHandler, {
    router: uploadRouter,
  });

  fastify.get("/health", () => ({
    status: "ok",
    timestamp: new Date().toISOString(),
    service: "Bhatti-Agritech-Contract-Farming-Service",
  }));

  fastify.setErrorHandler((error: Error, _request: FastifyRequest, reply: FastifyReply) => {
    fastify.log.error(error, "Unhandled error");
    void reply.code(500).send({
      success: false,
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message:
          process.env.NODE_ENV === "development" ? error.message : "An unexpected error occurred",
      },
    });
  });

  return fastify;
};
