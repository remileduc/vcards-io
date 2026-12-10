import { readdirSync, readFileSync } from "node:fs";
import { type Card, parseCards } from "../../src/index.js";

const repoRoot = new URL("../../../../", import.meta.url);

/** `fixtures/jscontact/rfc9553-registry.json`: the IANA tables of RFC 9553 section 3. */
export interface Registry {
	versions: string[];
	types: string[];
	reservedTypes: string[];
	/** Reserved name, then the object types it is reserved in; `*` is every object. */
	reservedProperties: Record<string, string[]>;
	/** Object type, then property name, then the type signature as the RFC writes it. */
	properties: Record<string, Record<string, string>>;
	enumValues: { property: string; contexts: string[]; values: string[] }[];
}

/** One row of `docs/jscontact-constraints.md` with the Card that shows it. */
export interface ConstraintCase {
	section: string;
	rule: string;
	card: unknown;
}

export function readFixture<T>(name: string): T {
	return JSON.parse(readFileSync(new URL(`fixtures/jscontact/${name}`, repoRoot), "utf-8")) as T;
}

export function readDoc(name: string): string {
	return readFileSync(new URL(`docs/${name}`, repoRoot), "utf-8");
}

/**
 * The Cards of every `*.jscontact.json` present, the backup `convert` writes beside a fixture,
 * one set per file: an untracked local export is read too, without being named here.
 */
export function readFixtureSets(): Card[][] {
	return readdirSync(new URL("fixtures/", repoRoot), { withFileTypes: true, recursive: true })
		.filter((entry) => entry.isFile() && entry.name.endsWith(".jscontact.json"))
		.map((entry) => `${entry.parentPath}/${entry.name}`)
		.sort()
		.map(readBackup);
}

export const readFixtureCards = (): Card[] => readFixtureSets().flat();

// A backup that stopped parsing would otherwise leave the fuzz on fewer Cards, still passing.
function readBackup(file: string): Card[] {
	const { cards, issues } = parseCards(readFileSync(file, "utf-8"));
	const errors = issues.filter((issue) => issue.severity === "error");
	if (errors.length > 0) throw new Error(`${file}: ${JSON.stringify(errors)}`);
	return cards;
}
