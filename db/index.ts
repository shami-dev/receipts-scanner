import "dotenv/config";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";

const dbUrl =
	process.env.DB_URL || process.env.DB_FILE_NAME || "file:db/data/local.db";
const dbAuthToken = process.env.DB_AUTH_TOKEN;

const client = createClient(
	dbAuthToken ? { url: dbUrl, authToken: dbAuthToken } : { url: dbUrl },
);

export const db = drizzle(client, { schema });
export { schema };
