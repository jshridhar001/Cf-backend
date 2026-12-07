DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "farmer"
    WHERE "account_type"::text = 'INDIVIDUAL'
  ) THEN
    RAISE EXCEPTION
      'Cannot drop INDIVIDUAL from farmer_account_type: convert remaining INDIVIDUAL farmers first (pnpm db:backfill:individual-to-families).';
  END IF;
END $$;
--> statement-breakpoint
DROP INDEX IF EXISTS "unique_family_primary";
--> statement-breakpoint
ALTER TABLE "farmer" ALTER COLUMN "account_type" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "farmer" ALTER COLUMN "account_type" SET DATA TYPE text;
--> statement-breakpoint
DROP TYPE "public"."farmer_account_type";
--> statement-breakpoint
CREATE TYPE "public"."farmer_account_type" AS ENUM('FAMILY_PRIMARY', 'FAMILY_MEMBER');
--> statement-breakpoint
ALTER TABLE "farmer" ALTER COLUMN "account_type" SET DATA TYPE "public"."farmer_account_type" USING "account_type"::"public"."farmer_account_type";
--> statement-breakpoint
ALTER TABLE "farmer" ALTER COLUMN "account_type" SET DEFAULT 'FAMILY_PRIMARY'::"public"."farmer_account_type";
--> statement-breakpoint
CREATE UNIQUE INDEX "unique_family_primary" ON "farmer" USING btree ("family_id") WHERE "farmer"."account_type" = 'FAMILY_PRIMARY';
