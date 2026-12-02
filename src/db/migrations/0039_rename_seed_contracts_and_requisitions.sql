ALTER TABLE "seed_requisition" RENAME TO "seed_contract";--> statement-breakpoint
ALTER INDEX "seed_requisition_status_idx" RENAME TO "seed_contract_status_idx";--> statement-breakpoint
ALTER INDEX "seed_requisition_farmer_id_idx" RENAME TO "seed_contract_farmer_id_idx";--> statement-breakpoint
ALTER TABLE "seed_requisition_delivery" RENAME TO "seed_requisition";--> statement-breakpoint
ALTER TABLE "seed_requisition" RENAME COLUMN "requisition_id" TO "contract_id";--> statement-breakpoint
ALTER TABLE "seed_requisition" RENAME CONSTRAINT "seed_requisition_delivery_req_date" TO "seed_requisition_contract_date";--> statement-breakpoint
ALTER TABLE "seed_requisition" RENAME CONSTRAINT "seed_requisition_delivery_one_quantity" TO "seed_requisition_one_quantity";--> statement-breakpoint
ALTER TABLE "seed_requisition" RENAME CONSTRAINT "seed_requisition_delivery_acres_positive" TO "seed_requisition_acres_positive";--> statement-breakpoint
ALTER TABLE "seed_requisition" RENAME CONSTRAINT "seed_requisition_delivery_bags_positive" TO "seed_requisition_bags_positive";--> statement-breakpoint
ALTER TABLE "dispatch_requisition" RENAME COLUMN "requisition_id" TO "contract_id";--> statement-breakpoint
ALTER TABLE "dispatch_requisition" RENAME COLUMN "delivery_id" TO "requisition_id";--> statement-breakpoint
ALTER TABLE "dispatch_requisition" RENAME CONSTRAINT "unique_dispatch_delivery" TO "unique_dispatch_requisition";--> statement-breakpoint
ALTER INDEX "dispatch_requisition_req_id_idx" RENAME TO "dispatch_requisition_contract_id_idx";--> statement-breakpoint
ALTER INDEX "dispatch_requisition_delivery_id_idx" RENAME TO "dispatch_requisition_requisition_id_idx";--> statement-breakpoint
ALTER TABLE "field_plantation" RENAME COLUMN "requisition_id" TO "contract_id";
