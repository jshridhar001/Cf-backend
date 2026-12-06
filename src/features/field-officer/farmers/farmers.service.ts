import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db/index.js";
import { farmerFields } from "@/db/schema/fields.js";
import {
  emptyFieldActivity,
  getActivityByFieldId,
} from "@/features/field-officer/activity-aggregates.js";

const officerFieldWith = {
  farmer: {
    columns: {
      id: true,
      name: true,
      accountNumber: true,
      accountType: true,
    },
    with: {
      station: {
        columns: {
          id: true,
          name: true,
        },
      },
      family: {
        columns: {
          id: true,
          name: true,
        },
      },
    },
  },
} as const;

type OfficerFarmer = {
  id: string;
  name: string;
  accountNumber: string;
  accountType: "INDIVIDUAL" | "FAMILY_PRIMARY" | "FAMILY_MEMBER";
  station: { id: string; name: string } | null;
  family: { id: string; name: string } | null;
  fields: Array<{
    id: string;
    name: string;
    acres: string;
    geoLocation: string | null;
    activity: ReturnType<typeof emptyFieldActivity>;
  }>;
};

export const fieldOfficerFarmersService = {
  async listFarmersForOfficer(officerId: string) {
    const rows = await db.query.farmerFields.findMany({
      where: eq(farmerFields.assignedOfficerId, officerId),
      orderBy: [asc(farmerFields.name), desc(farmerFields.createdAt)],
      columns: {
        farmerId: false,
        assignedOfficerId: false,
        createdAt: false,
        updatedAt: false,
      },
      with: officerFieldWith,
    });

    const fieldIds = rows.map((row) => row.id);
    const activityByField = await getActivityByFieldId(fieldIds);

    const farmersById = new Map<string, OfficerFarmer>();

    for (const row of rows) {
      let farmer = farmersById.get(row.farmer.id);
      if (!farmer) {
        farmer = {
          id: row.farmer.id,
          name: row.farmer.name,
          accountNumber: row.farmer.accountNumber,
          accountType: row.farmer.accountType,
          station: row.farmer.station,
          family: row.farmer.family,
          fields: [],
        };
        farmersById.set(row.farmer.id, farmer);
      }

      farmer.fields.push({
        id: row.id,
        name: row.name,
        acres: row.acres,
        geoLocation: row.geoLocation,
        activity: activityByField.get(row.id) ?? emptyFieldActivity(),
      });
    }

    return [...farmersById.values()].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
  },
};
