import { z } from "zod";

export const monitorRosterOfficerSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  banned: z.boolean().nullable(),
  farmerCount: z.number().int().nonnegative(),
  fieldCount: z.number().int().nonnegative(),
  fieldAcres: z.string(),
  openTaskCount: z.number().int().nonnegative(),
  lastAttendanceDate: z.string().nullable(),
  recentEntryCount: z.number().int().nonnegative(),
});

export type MonitorRosterOfficer = z.infer<typeof monitorRosterOfficerSchema>;
