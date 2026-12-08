import { relations, sql } from "drizzle-orm";
import {
  check,
  decimal,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "@/db/schema/access-control.js";
import { reqStatusEnum } from "@/db/schema/req-status.js";
import { seedContracts } from "@/db/schema/seed-contract.js";
import { dispatchRequisitions } from "@/db/schema/seed-dispatch.js";

export const seedRequisitions = pgTable(
  "seed_requisition",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => seedContracts.id, { onDelete: "cascade" }),
    deliveryDate: timestamp("delivery_date").notNull(),
    acres: decimal("acres", { precision: 10, scale: 2 }),
    bags: integer("bags"),
    status: reqStatusEnum("status").default("PENDING").notNull(),
    approvedById: text("approved_by_id").references(() => user.id),
    rejectedById: text("rejected_by_id").references(() => user.id),
    rejectionRemarks: text("rejection_remarks"),
    approvedAt: timestamp("approved_at"),
    rejectedAt: timestamp("rejected_at"),
    createdById: text("created_by_id").references(() => user.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    unique("seed_requisition_contract_date").on(t.contractId, t.deliveryDate),
    index("seed_requisition_delivery_date_idx").on(t.deliveryDate),
    check(
      "seed_requisition_one_quantity",
      sql`(${t.acres} IS NOT NULL AND ${t.bags} IS NULL) OR (${t.acres} IS NULL AND ${t.bags} IS NOT NULL)`,
    ),
    check("seed_requisition_acres_positive", sql`${t.acres} IS NULL OR ${t.acres} > 0`),
    check("seed_requisition_bags_positive", sql`${t.bags} IS NULL OR ${t.bags} > 0`),
  ],
);

export const seedRequisitionRelations = relations(seedRequisitions, ({ one, many }) => ({
  contract: one(seedContracts, {
    fields: [seedRequisitions.contractId],
    references: [seedContracts.id],
  }),
  createdBy: one(user, {
    fields: [seedRequisitions.createdById],
    references: [user.id],
  }),
  dispatchStops: many(dispatchRequisitions),
}));
