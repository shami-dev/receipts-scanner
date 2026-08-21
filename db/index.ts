import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { resolveDbConfig } from "./config";
import * as schema from "./schema";

const { url, authToken } = resolveDbConfig();

const client = createClient(authToken ? { url, authToken } : { url });

export const db = drizzle(client, { schema });
export { schema };
