import { pgEnum } from "drizzle-orm/pg-core";

export const reqStatusEnum = pgEnum("req_status", ["PENDING", "APPROVED", "REJECTED"]);
