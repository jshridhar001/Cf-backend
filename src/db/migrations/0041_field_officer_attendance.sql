CREATE TABLE "field_officer_attendance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"officer_id" text NOT NULL,
	"attendance_date" date NOT NULL,
	"start_time" timestamp NOT NULL,
	"end_time" timestamp NOT NULL,
	"remarks" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "unique_officer_attendance_date" UNIQUE("officer_id","attendance_date"),
	CONSTRAINT "field_officer_attendance_end_on_or_after_start" CHECK ("field_officer_attendance"."end_time" >= "field_officer_attendance"."start_time")
);
--> statement-breakpoint
CREATE TABLE "field_officer_attendance_field" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attendance_id" uuid NOT NULL,
	"field_id" uuid NOT NULL,
	CONSTRAINT "unique_attendance_field" UNIQUE("attendance_id","field_id")
);
--> statement-breakpoint
ALTER TABLE "field_officer_attendance" ADD CONSTRAINT "field_officer_attendance_officer_id_user_id_fk" FOREIGN KEY ("officer_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_officer_attendance_field" ADD CONSTRAINT "field_officer_attendance_field_attendance_id_field_officer_attendance_id_fk" FOREIGN KEY ("attendance_id") REFERENCES "public"."field_officer_attendance"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_officer_attendance_field" ADD CONSTRAINT "field_officer_attendance_field_field_id_farmer_field_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."farmer_field"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "field_officer_attendance_officer_date_idx" ON "field_officer_attendance" USING btree ("officer_id","attendance_date");--> statement-breakpoint
CREATE INDEX "field_officer_attendance_field_attendance_idx" ON "field_officer_attendance_field" USING btree ("attendance_id");--> statement-breakpoint
CREATE INDEX "field_officer_attendance_field_field_idx" ON "field_officer_attendance_field" USING btree ("field_id");
