import "dotenv/config";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { requireEnv } from "../env.server";

const client = createClient({
	url: requireEnv("DB_FILE_NAME"),
});

export const db = drizzle(client);
