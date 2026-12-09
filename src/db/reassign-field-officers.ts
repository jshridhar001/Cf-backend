import "dotenv/config";
import { eq, inArray, sql } from "drizzle-orm";
import { db, queryClient } from "@/db/index.js";
import { user } from "@/db/schema/access-control.js";
import { fieldTasks } from "@/db/schema/field-task.js";
import { farmerFields } from "@/db/schema/fields.js";

const OFFICERS = {
  kuldeep: { name: "Kuldeep Singh", email: "deepsinghgill9677@gmail.com" },
  rajesh: { name: "Rajesh Kumar", email: "rajeshrajk29@gmail.com" },
  yashpal: { name: "Yashpal Bisht", email: "yashbisht2020@gmail.com" },
} as const;

const confirm = process.argv.includes("--confirm");

async function resolveOfficer(email: string, expectedName: string) {
  const normalized = email.toLowerCase();
  const [row] = await db
    .select({ id: user.id, name: user.name, email: user.email, role: user.role })
    .from(user)
    .where(sql`lower(${user.email}) = ${normalized}`)
    .limit(1);

  if (!row) {
    throw new Error(`Officer not found for email ${email}`);
  }

  console.log(`Resolved ${expectedName}: id=${row.id} name=${row.name} role=${row.role}`);
  return row;
}

async function countFields(officerId: string) {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(farmerFields)
    .where(eq(farmerFields.assignedOfficerId, officerId));
  return row?.count ?? 0;
}

async function countTasks(officerId: string) {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(fieldTasks)
    .where(eq(fieldTasks.assignedOfficerId, officerId));
  return row?.count ?? 0;
}

async function reassignFieldOfficers() {
  const isProduction = process.env.NODE_ENV === "production";
  const databaseUrl = isProduction ? process.env.DATABASE_URL : process.env.DATABASE_URL_DEV;
  const databaseName = new URL(databaseUrl ?? "").pathname.replace(/^\//, "");

  console.log(
    `Target: ${isProduction ? "PRODUCTION" : "DEV"} db=${databaseName || "unknown"} mode=${confirm ? "CONFIRM (writes)" : "DRY RUN"}`,
  );

  const kuldeep = await resolveOfficer(OFFICERS.kuldeep.email, OFFICERS.kuldeep.name);
  const rajesh = await resolveOfficer(OFFICERS.rajesh.email, OFFICERS.rajesh.name);
  const yashpal = await resolveOfficer(OFFICERS.yashpal.email, OFFICERS.yashpal.name);

  const before = {
    kuldeepFields: await countFields(kuldeep.id),
    rajeshFields: await countFields(rajesh.id),
    yashpalFields: await countFields(yashpal.id),
    kuldeepTasks: await countTasks(kuldeep.id),
    rajeshTasks: await countTasks(rajesh.id),
    yashpalTasks: await countTasks(yashpal.id),
  };

  const kuldeepFieldIds = (
    await db
      .select({ id: farmerFields.id })
      .from(farmerFields)
      .where(eq(farmerFields.assignedOfficerId, kuldeep.id))
  ).map((row) => row.id);

  const rajeshFieldIds = (
    await db
      .select({ id: farmerFields.id })
      .from(farmerFields)
      .where(eq(farmerFields.assignedOfficerId, rajesh.id))
  ).map((row) => row.id);

  console.log(
    JSON.stringify(
      {
        before,
        move: {
          kuldeepToYashpalFields: kuldeepFieldIds.length,
          rajeshToKuldeepFields: rajeshFieldIds.length,
        },
      },
      null,
      2,
    ),
  );

  if (!confirm) {
    console.log("Dry run only. Re-run with --confirm to apply writes.");
    return;
  }

  await db.transaction(async (tx) => {
    // 1) Kuldeep → Yashpal (fields + tasks on those fields)
    if (kuldeepFieldIds.length > 0) {
      await tx
        .update(farmerFields)
        .set({ assignedOfficerId: yashpal.id })
        .where(inArray(farmerFields.id, kuldeepFieldIds));

      await tx
        .update(fieldTasks)
        .set({ assignedOfficerId: yashpal.id })
        .where(inArray(fieldTasks.fieldId, kuldeepFieldIds));
    }

    // 2) Rajesh → Kuldeep (fields + tasks on those fields)
    if (rajeshFieldIds.length > 0) {
      await tx
        .update(farmerFields)
        .set({ assignedOfficerId: kuldeep.id })
        .where(inArray(farmerFields.id, rajeshFieldIds));

      await tx
        .update(fieldTasks)
        .set({ assignedOfficerId: kuldeep.id })
        .where(inArray(fieldTasks.fieldId, rajeshFieldIds));
    }
  });

  const after = {
    kuldeepFields: await countFields(kuldeep.id),
    rajeshFields: await countFields(rajesh.id),
    yashpalFields: await countFields(yashpal.id),
    kuldeepTasks: await countTasks(kuldeep.id),
    rajeshTasks: await countTasks(rajesh.id),
    yashpalTasks: await countTasks(yashpal.id),
  };

  console.log(JSON.stringify({ after }, null, 2));

  if (after.rajeshFields !== 0) {
    throw new Error(`Expected Rajesh to have 0 fields, found ${after.rajeshFields}`);
  }

  console.log("Reassignment complete.");
}

reassignFieldOfficers()
  .then(async () => {
    await queryClient.end({ timeout: 5 });
  })
  .catch(async (error) => {
    console.error(error);
    await queryClient.end({ timeout: 5 });
    process.exit(1);
  });
