import "dotenv/config";
import { eq, sql } from "drizzle-orm";
import { db, queryClient } from "@/db/index.js";
import { farmerFamilies, farmers } from "@/db/schema/farmer.js";

function assertDevOnly() {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Refusing to run backfill-individual-farmers-to-families against production (NODE_ENV=production).",
    );
  }
}

async function backfillIndividualFarmersToFamilies() {
  assertDevOnly();

  const databaseName = new URL(process.env.DATABASE_URL_DEV ?? "").pathname.replace(/^\//, "");
  console.log(`Converting INDIVIDUAL farmers to FAMILY_PRIMARY on ${databaseName || "DEV"}...`);

  // Compare as text so this script still compiles after INDIVIDUAL is removed from the Drizzle enum.
  const individuals = await db
    .select({
      id: farmers.id,
      name: farmers.name,
      accountNumber: farmers.accountNumber,
      stationId: farmers.stationId,
    })
    .from(farmers)
    .where(sql`${farmers.accountType}::text = 'INDIVIDUAL'`);

  let converted = 0;

  for (const farmer of individuals) {
    await db.transaction(async (tx) => {
      const [createdFamily] = await tx
        .insert(farmerFamilies)
        .values({
          name: farmer.name,
          accountNumber: farmer.accountNumber,
          stationId: farmer.stationId,
        })
        .returning({ id: farmerFamilies.id });

      await tx
        .update(farmers)
        .set({
          accountType: "FAMILY_PRIMARY",
          familyId: createdFamily.id,
        })
        .where(eq(farmers.id, farmer.id));
    });

    converted += 1;
    console.log(`Converted ${farmer.accountNumber} ${farmer.name}`);
  }

  console.log(
    JSON.stringify(
      {
        scanned: individuals.length,
        converted,
      },
      null,
      2,
    ),
  );
}

backfillIndividualFarmersToFamilies()
  .then(async () => {
    await queryClient.end({ timeout: 5 });
  })
  .catch(async (error) => {
    console.error(error);
    await queryClient.end({ timeout: 5 });
    process.exit(1);
  });
