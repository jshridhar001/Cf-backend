import { desc, eq } from "drizzle-orm";
import { db } from "@/db/index.js";
import { farmerFields } from "@/db/schema/fields.js";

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

function mapOfficerField(row: {
  id: string;
  name: string;
  acres: string;
  geoLocation: string | null;
  createdAt: Date;
  updatedAt: Date;
  farmer: {
    id: string;
    name: string;
    accountNumber: string;
    accountType: "INDIVIDUAL" | "FAMILY_PRIMARY" | "FAMILY_MEMBER";
    station: { id: string; name: string } | null;
    family: { id: string; name: string } | null;
  };
}) {
  return {
    id: row.id,
    name: row.name,
    acres: row.acres,
    geoLocation: row.geoLocation,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    farmer: row.farmer,
  };
}

export const fieldOfficerFieldsService = {
  async listFieldsForOfficer(officerId: string) {
    const rows = await db.query.farmerFields.findMany({
      where: eq(farmerFields.assignedOfficerId, officerId),
      orderBy: [desc(farmerFields.createdAt)],
      columns: {
        farmerId: false,
        assignedOfficerId: false,
      },
      with: officerFieldWith,
    });

    return rows.map(mapOfficerField);
  },
};
