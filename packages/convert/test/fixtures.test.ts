import { readFileSync } from "node:fs";
import { parseCards, serializeCards, validateCard } from "@vcards-io/jscontact";
import { parseVCards } from "@vcards-io/vcard";
import { describe, expect, test } from "vitest";
import { HANDLERS } from "../src/handlers.js";
import { CONVERT_ISSUE_CODES, importVCards } from "../src/index.js";
import { vcardFixtures as files, fixtureRoot as root } from "./helpers/fixtures.js";

const ownCodes: readonly string[] = CONVERT_ISSUE_CODES;

/** A list of examples says a name, a date or a zone several times: all but one are kept as written. */
const notConverted = (count: number) => Array.from({ length: count }, () => "not-converted");

// What the converter itself says of a fixture. A fixture not listed here converts without
// a word.
const EXPECTED_ISSUES: Record<string, string[]> = {
	// A bare `END:` line right after VERSION.
	"other/cozy-contactA-davdroid.vcf": ["begin-end-dropped"],
	// Three places of a birth that has no date, two more of the death, a date that is a text.
	"rfc/rfc-extensions.vcf": notConverted(6),
	"rfc/rfc2426-properties.vcf": notConverted(7),
	"rfc/rfc6350-properties.vcf": notConverted(6),
	// `FN;PID=1.1`, once in each of its four cards: a name has no place for a PID.
	"rfc/rfc6350-sync.vcf": Array.from({ length: 4 }, () => "parameter-dropped"),
	// The street of the ADR of section 2.1, written again as a number and a name.
	"rfc/rfc9554-properties.vcf": [
		"component-dropped",
		...notConverted(3),
		"derived-skipped",
		...notConverted(2),
	],
	// `FN;LANGUAGE=EN` of figure 3, the `LANGUAGE=yue` of the pronunciation of figure 5, which
	// the Name has no place for, the derived FN of figure 51 and the street of figure 15.
	"rfc/rfc9555-figures.vcf": [
		"parameter-dropped",
		"not-converted",
		"parameter-dropped",
		"not-converted",
		"derived-skipped",
		"not-converted",
		"component-dropped",
	],
	// A PHOTO that names a part of the message it came in.
	"rfc/versit21-examples.vcf": ["not-converted"],
	// `REV:19951031T222710`, the form versit prints.
	"rfc/versit21-properties.vcf": ["not-converted", "utc-assumed", ...notConverted(2)],
};

/** The folders of what a phone or an address book wrote, where no file is a list of examples. */
const isExport = (file: string) => !file.startsWith("rfc/");

describe("every fixture converts to Cards the validator accepts", () => {
	test.each(files)("%s", async (file) => {
		const bytes = readFileSync(`${root}${file}`);
		const { cards, issues } = importVCards(bytes);

		expect(cards).toHaveLength(parseVCards(bytes).cards.length);
		expect(issues.filter((issue) => issue.severity === "error")).toEqual([]);
		expect(
			issues.filter((issue) => ownCodes.includes(issue.code)).map((issue) => issue.code),
		).toEqual(EXPECTED_ISSUES[file] ?? []);
		for (const [index, card] of cards.entries()) {
			expect(validateCard(card).issues, `card ${index}`).toEqual([]);
			if (!isExport(file)) continue;
			// A property that has a handler is read by it: an export has none it refuses.
			const unread = card.vCardProps?.map(([name]) => name.toUpperCase()) ?? [];
			expect(
				unread.filter((name) => HANDLERS.has(name)),
				`card ${index}`,
			).toEqual([]);
		}
		// The JSON backup of the import, reviewed beside the fixture; `vitest -u` rewrites it.
		const backup = serializeCards(cards);
		// It holds the Cards whole: an import and the backup of it are the same contacts.
		const restored = parseCards(backup);
		expect(restored.issues).toEqual([]);
		expect(restored.cards).toEqual(cards);
		await expect(backup).toMatchFileSnapshot(
			`${root}${file.replace(/\.vcf$/, ".jscontact.json")}`,
		);
	});
});
