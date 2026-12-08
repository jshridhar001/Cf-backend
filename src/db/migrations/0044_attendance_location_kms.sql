ALTER TABLE "field_officer_attendance" ADD COLUMN "starting_location" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "field_officer_attendance" ADD COLUMN "ending_location" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "field_officer_attendance" ADD COLUMN "kms_travelled" numeric(10, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "field_officer_attendance" ALTER COLUMN "starting_location" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "field_officer_attendance" ALTER COLUMN "ending_location" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "field_officer_attendance" ALTER COLUMN "kms_travelled" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "field_officer_attendance" ADD CONSTRAINT "field_officer_attendance_kms_nonnegative" CHECK ("field_officer_attendance"."kms_travelled" >= 0);
