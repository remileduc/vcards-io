import { readFileSync } from "node:fs";
import { serializeCards, validateCard } from "@vcards-io/jscontact";
import { parseVCards, upgradeTo40 } from "@vcards-io/vcard";
import { describe, expect, test } from "vitest";
import { CONVERT_ISSUE_CODES, importVCards } from "../src/index.js";
import { vcardFixtures as files, fixtureRoot as root } from "./helpers/fixtures.js";

const ownCodes: readonly string[] = CONVERT_ISSUE_CODES;

// What the converter itself says of a fixture, each a defect of the input. A fixture not
// listed here converts without a word.
const EXPECTED_ISSUES: Record<string, string[]> = {
	// A bare `END:` line right after VERSION.
	"other/cozy-contactA-davdroid.vcf": ["begin-end-dropped"],
};

const isDelimiter = (name: string) => name === "BEGIN" || name === "END";

describe("every fixture converts to Cards the validator accepts", () => {
	test.each(files)("%s", async (file) => {
		const bytes = readFileSync(`${root}${file}`);
		const sources = parseVCards(bytes).cards.map((card) => upgradeTo40(card).card);
		const { cards, issues } = importVCards(bytes);

		expect(cards).toHaveLength(sources.length);
		expect(issues.filter((issue) => issue.severity === "error")).toEqual([]);
		expect(
			issues.filter((issue) => ownCodes.includes(issue.code)).map((issue) => issue.code),
		).toEqual(EXPECTED_ISSUES[file] ?? []);
		for (const [index, card] of cards.entries()) {
			expect(validateCard(card).issues, `card ${index}`).toEqual([]);
			// Until the handlers come (M4, checkpoint 2): the whole card is in vCardProps.
			expect(Object.keys(card), `card ${index}`).toEqual(["@type", "version", "vCardProps"]);
			const kept = sources[index]?.properties.filter((p) => !isDelimiter(p.name)) ?? [];
			expect(card.vCardProps, `card ${index}`).toHaveLength(kept.length);
		}
		// The JSON backup of the import, reviewed beside the fixture; `vitest -u` rewrites it.
		await expect(serializeCards(cards)).toMatchFileSnapshot(
			`${root}${file.replace(/\.vcf$/, ".jscontact.json")}`,
		);
	});
});
