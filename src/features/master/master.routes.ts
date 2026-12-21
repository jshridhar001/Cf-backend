import type { FastifyInstance } from "fastify";
import { districtRoutes } from "@/features/master/districts/districts.routes.js";
import { facilityRoutes } from "@/features/master/facilities/facilities.routes.js";
import { facilityStockRoutes } from "@/features/master/facility-stock/facility-stock.routes.js";
import { generationRoutes } from "@/features/master/generations/generations.routes.js";
import { pincodeRoutes } from "@/features/master/pincodes/pincodes.routes.js";
import { policeStationRoutes } from "@/features/master/police-stations/police-stations.routes.js";
import { postOfficeRoutes } from "@/features/master/post-offices/post-offices.routes.js";
import { seedSizeRoutes } from "@/features/master/seed-size/seed-size.routes.js";
import { stateRoutes } from "@/features/master/states/states.routes.js";
import { stationRoutes } from "@/features/master/stations/stations.routes.js";
import { taskScheduleRoutes } from "@/features/master/task-schedule/task-schedule.routes.js";
import { tuberSizeRoutes } from "@/features/master/tuber-size/tuber-size.routes.js";
import { varietyRoutes } from "@/features/master/varieties/varieties.routes.js";
import { villageRoutes } from "@/features/master/villages/villages.routes.js";
import { requireMasterAccess } from "@/middleware/require-head-office.js";

export async function masterRoutes(fastify: FastifyInstance) {
  // Reads are available to any signed-in role. Writes stay head office.
  fastify.addHook("preHandler", requireMasterAccess);

  await fastify.register(varietyRoutes, { prefix: "/varieties" });
  await fastify.register(generationRoutes, { prefix: "/generations" });
  await fastify.register(seedSizeRoutes, { prefix: "/seed-sizes" });
  await fastify.register(facilityRoutes, { prefix: "/facilities" });
  await fastify.register(facilityStockRoutes, { prefix: "/facility-stock" });
  await fastify.register(tuberSizeRoutes, { prefix: "/tuber-sizes" });
  await fastify.register(stationRoutes, { prefix: "/stations" });
  await fastify.register(villageRoutes, { prefix: "/villages" });
  await fastify.register(postOfficeRoutes, { prefix: "/post-offices" });
  await fastify.register(policeStationRoutes, { prefix: "/police-stations" });
  await fastify.register(districtRoutes, { prefix: "/districts" });
  await fastify.register(stateRoutes, { prefix: "/states" });
  await fastify.register(pincodeRoutes, { prefix: "/pincodes" });
  await fastify.register(taskScheduleRoutes, { prefix: "/task-schedule" });
}
