import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { resolveDatabaseUrl } from "@/db/resolve-database-url.js";
import * as schema from "@/db/schema/index.js";

config();

// Supabase transaction pooler (port 6543) rejects prepared statements.
// max_pipeline must stay 1: 0 skips postgres.js' transaction reservation, and the
// default 100 pipelines queries the pooler then mixes up, which Drizzle reports
// as "value.toISOString is not a function" while mapping date columns.
// Runtime option exists in postgres@3; types omit it until v4.
const client = postgres(resolveDatabaseUrl(), {
  prepare: false,
  max_pipeline: 1,
} as postgres.Options<{}> & { max_pipeline?: number });

// Modern initialization passing an object containing the client and schema
export const db = drizzle({ client, schema });

export { client as queryClient };
