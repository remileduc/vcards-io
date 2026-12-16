import { readFileSync } from "node:fs";
import { type Card, diffCards, jsonPointer, validateCard } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { EXPORT_PROFILES, exportVCards, importVCards } from "../../src/index.js";
import { pointers } from "../helpers/export.js";
import { vcardFixtures as files, readFigures, fixtureRoot as root } from "../helpers/fixtures.js";

// What stops a line from being written, per fixture and in every profile. A fixture not listed
// here exports without an error.
const EXPECTED_ERRORS: Record<string, string[]> = {
	// `\nArbitrary_String: Another custom field`, a name no line holds: the writer leaves it out.
	"google/cozy-google-full.vcf": ["property-not-written"],
};

/**
 * A Card written through rfc and read again: no change but under the pointers the export said
 * something of, each of which names a value the Card has, so that it hides no other change.
 */
function expectRoundTrip(cards: readonly Card[]): void {
	const { text, issues } = exportVCards(cards, { profile: "rfc" });
	const again = importVCards(text).cards;
	expect(again).toHaveLength(cards.length);
	for (const [index, card] of cards.entries()) {
		const ignore = pointers(issues, index);
		expect(
			ignore.filter((path) => jsonPointer.get(card, path) === undefined),
			`card ${index}: pointers to nothing`,
		).toEqual([]);
		expect(diffCards(card, again[index] ?? { ...card }, { ignore }), `card ${index}`).toEqual(
			[],
		);
	}
}

describe("every vCard fixture exports through every profile", () => {
	const imported = new Map(
		files.map((file) => [file, importVCards(readFileSync(`${root}${file}`))]),
	);
	const cardsOf = (file: string) => imported.get(file)?.cards ?? [];

	describe.each(EXPORT_PROFILES)("%s", (profile) => {
		test.each(files)("%s", (file) => {
			const cards = cardsOf(file);
			const { text, issues } = exportVCards(cards, { profile });
			expect(text.match(/^BEGIN:VCARD\r$/gm) ?? []).toHaveLength(cards.length);
			expect(
				issues.filter((issue) => issue.severity === "error").map((issue) => issue.code),
			).toEqual(EXPECTED_ERRORS[file] ?? []);
			// A loss is said of a value: an issue of the export names the Card and where in it.
			expect(
				issues.filter((issue) => issue.card === undefined || issue.path === undefined),
			).toEqual([]);
		});
	});

	test.each(files)("%s comes back through rfc", (file) => {
		expectRoundTrip(cardsOf(file));
	});
});

describe("every hand-written Card comes back through rfc", () => {
	const read = <T>(file: string): Record<string, T> =>
		JSON.parse(readFileSync(`${root}jscontact/${file}`, "utf-8")) as Record<string, T>;
	const cases: [string, Card][] = [
		...Object.entries(read<Card>("rfc9553-figures.json")),
		...Object.entries(read<{ card: Card }>("constraints-valid.json")).map(
			([name, { card }]): [string, Card] => [name, card],
		),
		...Object.entries(readFigures()).map(([name, { card }]): [string, Card] => [
			`RFC 9555 ${name}`,
			card,
		]),
	];

	test.each(cases)("%s", (_name, card) => {
		expect(validateCard(card).issues.filter((issue) => issue.severity === "error")).toEqual([]);
		expectRoundTrip([card]);
	});
});
