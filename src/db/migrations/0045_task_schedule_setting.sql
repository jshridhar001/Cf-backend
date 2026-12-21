CREATE TABLE "task_schedule_setting" (
	"key" text PRIMARY KEY NOT NULL,
	"days" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_schedule_setting_days_positive" CHECK ("task_schedule_setting"."days" > 0)
);
--> statement-breakpoint
INSERT INTO "task_schedule_setting" ("key", "days") VALUES
	('ROUGING_OCT', 30),
	('ROUGING_NOV_1_10', 35),
	('ROUGING_NOV_11_18', 40),
	('ROUGING_NOV_19_PLUS', 40),
	('STRIP_PRE_BEFORE_NOV_19', 55),
	('STRIP_PRE_FROM_NOV_19', 60),
	('DEHAULMING_BEFORE_NOV_19', 55),
	('DEHAULMING_FROM_NOV_19', 60),
	('STRIP_TEST_POST', 14),
	('HARVEST_DEC_1_JAN_15', 42),
	('HARVEST_JAN_16_31', 35),
	('HARVEST_FEB', 27)
ON CONFLICT ("key") DO NOTHING;
