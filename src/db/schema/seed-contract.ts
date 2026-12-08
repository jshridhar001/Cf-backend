import { relations } from "drizzle-orm";
import { decimal, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "@/db/schema/access-control.js";
import { farmers } from "@/db/schema/farmer.js";
import { seedSizes, varieties } from "@/db/schema/masters.js";
import { reqStatusEnum } from "@/db/schema/req-status.js";
import { dispatchRequisitions } from "@/db/schema/seed-dispatch.js";
import { seedRequisitions } from "@/db/schema/seed-requisition.js";

export { reqStatusEnum };

export const seedContracts = pgTable(
  "seed_contract",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    farmerId: uuid("farmer_id")
      .notNull()
      .references(() => farmers.id, { onDelete: "restrict" }),
    varietyId: uuid("variety_id")
      .notNull()
      .references(() => varieties.id),
    // Forecast only. Dispatch records the size that was actually sent.
    expectedSizeId: uuid("expected_size_id").references(() => seedSizes.id),

    status: reqStatusEnum("status").default("PENDING").notNull(),

    // Exactly one of these is set. The other stays null.
    requestedBags: integer("requested_bags"),
    requestedAcres: decimal("requested_acres", { precision: 10, scale: 2 }),

    // Track fulfillment progress
    fulfilledBags: integer("fulfilled_bags").default(0).notNull(),
    fulfilledAcres: decimal("fulfilled_acres", { precision: 10, scale: 2 }).default("0").notNull(),

    requisitionDate: timestamp("requisition_date"),
    contractDate: timestamp("contract_date").notNull(),
    engContractUrl: text("eng_contract_url"),
    hindiContractUrl: text("hindi_contract_url"),
    remarks: text("remarks"),

    createdById: text("created_by_id")
      .notNull()
      .references(() => user.id),

    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [
    index("seed_contract_status_idx").on(t.status),
    index("seed_contract_farmer_id_idx").on(t.farmerId),
  ],
);

export const seedContractRelations = relations(seedContracts, ({ one, many }) => ({
  farmer: one(farmers, {
    fields: [seedContracts.farmerId],
    references: [farmers.id],
  }),
  variety: one(varieties, {
    fields: [seedContracts.varietyId],
    references: [varieties.id],
  }),
  expectedSize: one(seedSizes, {
    fields: [seedContracts.expectedSizeId],
    references: [seedSizes.id],
  }),
  createdBy: one(user, {
    fields: [seedContracts.createdById],
    references: [user.id],
  }),
  requisitions: many(seedRequisitions),
  dispatchStops: many(dispatchRequisitions),
}));
