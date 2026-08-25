import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listUnlabelledFiles, loadUnlabelledCorpus } from "./unlabelled-corpus";

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "bench-unlabelled-"));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe("listUnlabelledFiles", () => {
	it("returns an empty list for a directory that does not exist", () => {
		expect(listUnlabelledFiles(join(dir, "missing"))).toEqual([]);
	});

	it("lists real files, sorted, ignoring .gitkeep", () => {
		writeFileSync(join(dir, "b.jpg"), "b");
		writeFileSync(join(dir, "a.jpg"), "a");
		writeFileSync(join(dir, ".gitkeep"), "");
		expect(listUnlabelledFiles(dir)).toEqual(["a.jpg", "b.jpg"]);
	});
});

describe("loadUnlabelledCorpus", () => {
	it("loads every file into a ReceiptSource keyed by its basename without extension", () => {
		writeFileSync(join(dir, "2026-01-01_loja_001.jpg"), "photo bytes");
		const { sources, errors } = loadUnlabelledCorpus(dir);
		expect(errors).toEqual([]);
		expect(sources).toHaveLength(1);
		expect(sources[0]).toMatchObject({
			id: "2026-01-01_loja_001",
			strata: [],
			file: "2026-01-01_loja_001.jpg",
		});
		expect(new TextDecoder().decode(sources[0].bytes)).toBe("photo bytes");
	});

	it("errors on a .gold.json file rather than silently oracle-scoring a labelled receipt", () => {
		writeFileSync(join(dir, "2026-01-01_loja_001.jpg"), "photo bytes");
		writeFileSync(join(dir, "2026-01-01_loja_001.gold.json"), "{}");
		const { sources, errors } = loadUnlabelledCorpus(dir);
		expect(sources.map((s) => s.id)).toEqual(["2026-01-01_loja_001"]);
		expect(errors).toHaveLength(1);
		expect(errors[0].file).toBe("2026-01-01_loja_001.gold.json");
	});

	it("errors when two files share a basename", () => {
		writeFileSync(join(dir, "receipt.jpg"), "a");
		writeFileSync(join(dir, "receipt.png"), "b");
		const { sources, errors } = loadUnlabelledCorpus(dir);
		expect(sources).toHaveLength(1);
		expect(errors).toHaveLength(1);
		expect(errors[0].message).toContain("collides");
	});
});
