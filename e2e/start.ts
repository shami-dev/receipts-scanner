import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";

/**
 * Starts the built app for the end-to-end tests: on an empty database of its
 * own, with `stand-in.ts` for every outside service. Nothing here reads a real
 * key, and a `.env` can't bring one in: what is set below wins over it.
 */
const appPort = process.env.E2E_PORT ?? "5199";
const standInPort = String(Number(appPort) + 1);
const standIn = `http://127.0.0.1:${standInPort}`;
const folder = "e2e/.data";

const built = "build/server";
if (!existsSync(built)) throw new Error("Run `npm run build` first.");
// Vercel's preset names the folder after the function's settings.
const [bundle] = readdirSync(built).filter((name) => name.startsWith("nodejs"));

rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });

const env: NodeJS.ProcessEnv = {
	...process.env,
	// "production" insists on a remote database, and "test" keeps React Router
	// from logging what went wrong.
	NODE_ENV: "development",
	VERCEL: "",
	VERCEL_ENV: "",
	USE_REMOTE_DB: "",
	DB_FILE_NAME: `file:${folder}/e2e.db`,
	PORT: appPort,
	HOST: "127.0.0.1",
	STAND_IN_URL: standIn,
	STAND_IN_PORT: standInPort,
	BETTER_AUTH_SECRET: "made-up-secret-for-the-end-to-end-tests",
	BETTER_AUTH_URL: `http://127.0.0.1:${appPort}`,
	OPENAI_API_KEY: "made-up",
	CLOUDINARY_URL: `cloudinary://made-up:made-up@made-up?upload_prefix=${standIn}`,
	CLOUDINARY_CLOUD_NAME: "made-up",
	CLOUDINARY_API_KEY: "made-up",
	CLOUDINARY_API_SECRET: "made-up",
	PROD_CLOUDINARY_CLOUD_NAME: "",
	RESEND_API_KEY: "made-up",
	RESEND_FROM_EMAIL: "receipts@example.com",
	RESEND_WEBHOOK_SECRET: "whsec_bWFkZS11cC1zZWNyZXQ=",
	INBOUND_EMAIL_DOMAIN: "in.example.com",
};
const options = { env, stdio: "inherit" } as const;

const migrated = spawnSync(
	process.execPath,
	["--import", "tsx", "scripts/migrate.ts"],
	options,
);
if (migrated.status !== 0) process.exit(1);

const running = [
	spawn(process.execPath, ["--import", "tsx", "e2e/stand-in.ts"], options),
	spawn(
		process.execPath,
		[
			"--import",
			"./e2e/redirect.mjs",
			"node_modules/@react-router/serve/bin.cjs",
			`${built}/${bundle}/index.js`,
		],
		options,
	),
];
const stop = () => {
	for (const child of running) child.kill();
};
for (const child of running) child.on("exit", stop);
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
