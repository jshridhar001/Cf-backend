ALTER TABLE "seed_requisition" ADD COLUMN "created_by_id" text;--> statement-breakpoint
ALTER TABLE "seed_requisition" ADD CONSTRAINT "seed_requisition_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;
