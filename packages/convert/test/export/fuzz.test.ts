import { type Card, validateCard } from "@vcards-io/jscontact";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
	EXPORT_PROFILES,
	type ExportProfile,
	exportVCards,
	importVCards,
} from "../../src/index.js";
import { HAND_WRITTEN, MEMBERS, objectOf } from "../helpers/cards.js";
import { contentLines, expectRoundTrip, expectSound, silentParts } from "../helpers/export.js";
import { CARD } from "../helpers/fuzz.js";

/**
 * A label that says it is derived. The normaliser counts it in its group and the converter
 * does not read it, so the file written without it is another file to the normaliser.
 */
const DERIVED_LABEL = /^[^:]*X-ABLabel[^:]*;DERIVED=true/i;

/**
 * A BEGIN or an END in a group. The import keeps it and the writer leaves it out, with an
 * error: what else is in its group is then tied, or labelled, otherwise.
 */
const GROUPED_DELIMITER = /^[^:;.]+\.(?:BEGIN|END)[;:]/i;

const comesBack = (lines: readonly string[]) =>
	!lines.some((line) => DERIVED_LABEL.test(line) || GROUPED_DELIMITER.test(line));

/** The files of the import fuzz, but the two shapes above that no file comes back from. */
const FILE = fc
	.array(CARD, { minLength: 1, maxLength: 3 })
	.map((cards) => cards.flat())
	.filter(comesBack);

/**
 * A card of the import fuzz less the lines the import keeps as they came: without each of
 * them `vCardProps` holds an entry less. What is left is what a profile has emitters for.
 */
function withoutKept(lines: readonly string[]): string[] {
	const kept = (of: readonly string[]) =>
		importVCards(of.join("\r\n")).cards[0]?.vCardProps?.length ?? 0;
	const all = kept(lines);
	// Two lines open a card and two close it: BEGIN and VERSION, END and the end of the file.
	const isOfCard = (index: number) => index < 2 || index >= lines.length - 2;
	return lines.filter(
		(_, index) => all === 0 || isOfCard(index) || kept(lines.toSpliced(index, 1)) >= all,
	);
}

/** The Cards an import makes of the files of its fuzz, every shape among them. */
const IMPORTED = fc
	.array(CARD, { minLength: 1, maxLength: 3 })
	.map((cards) => importVCards(cards.flat().join("\r\n")).cards);

describe("exportVCards fuzz", () => {
	// A member the generator stops making is one the properties below stop testing.
	test("the Cards written by hand are valid, and each type is made with each of its members", async () => {
		for (const [type, members] of Object.entries(MEMBERS)) {
			const made = await fc.sample(objectOf(type), { numRuns: 300, seed: 1 });
			const names = new Set(made.flatMap((object) => Object.keys(object)));
			expect(
				members.filter((member) => !names.has(member)),
				type,
			).toEqual([]);
		}
		for (const card of await fc.sample(HAND_WRITTEN, { numRuns: 300, seed: 1 })) {
			expect(
				validateCard(card).issues.filter(({ severity }) => severity === "error"),
			).toEqual([]);
		}
	});

	describe.each(EXPORT_PROFILES)("%s", (profile) => {
		test("is sound on Cards written by hand", async () => {
			await fc.assert(
				fc.property(fc.array(HAND_WRITTEN, { minLength: 1, maxLength: 2 }), (cards) => {
					expectSound(cards, profile);
				}),
				{ numRuns: 300 },
			);
		});

		test("is sound on the Cards of the import fuzz", async () => {
			await fc.assert(
				fc.property(IMPORTED, (cards) => {
					expectSound(cards, profile);
				}),
				{ numRuns: 500 },
			);
		});

		test("leaves nothing out in silence: each part of a Card is in the file or said", async () => {
			await fc.assert(
				fc.property(HAND_WRITTEN, (card) => {
					expect(silentParts(card, profile)).toEqual([]);
				}),
				{ numRuns: 100 },
			);
			await fc.assert(
				fc.property(IMPORTED, (cards) => {
					for (const card of cards) expect(silentParts(card, profile)).toEqual([]);
				}),
				{ numRuns: 500 },
			);
		});
	});
});

// A fixed seed for the three: without one, a file in some 150 000 reads otherwise the second
// time, each by a shape of its own no phone writes (docs/decisions.md, 2026-12-22, the freeze).
describe("the cards of the import fuzz come back", () => {
	test("through rfc, with no change but where the export said one", async () => {
		await fc.assert(
			fc.property(FILE, (lines) => {
				expectRoundTrip(importVCards(lines.join("\r\n")).cards);
			}),
			{ numRuns: 2000, seed: 20261217 },
		);
	});

	// What a Card kept as it came is no emitter's: the import reads some of it otherwise in a 3.0
	// file (a label whose parameter is gone), and a kept property comes back through rfc, above.
	test.each(["android", "apple"] as const)(
		"through %s, when they kept nothing as it came",
		async (phone) => {
			await fc.assert(
				fc.property(CARD.filter(comesBack).map(withoutKept), (lines) => {
					const { cards } = importVCards(lines.join("\r\n"));
					// A line may be kept for another one, which is then kept for nothing.
					fc.pre(cards.every((card) => card.vCardProps === undefined));
					expectRoundTrip(cards, phone);
				}),
				{ numRuns: 1000, seed: 20261222 },
			);
		},
	);
});

type Entries = Record<string, object>;

/** `count` entries of a map, each what `entry` gives for its index. */
function entriesOf(count: number, prefix: string, entry: (index: number) => object): Entries {
	return Object.fromEntries(
		Array.from({ length: count }, (_, index) => [`${prefix}${index}`, entry(index)]),
	);
}

type Shape = [name: string, members: object, lines: Record<ExportProfile, number>];

/** A Card of the members given, typed once here: the shapes below are written as plain JSON. */
const cardOf = (members: object) => ({ "@type": "Card", version: "2.0", ...members }) as Card;

const all = (lines: number): Record<ExportProfile, number> => ({
	android: lines,
	apple: lines,
	rfc: lines,
});

// What a scan per entry would make quadratic: the groups and their labels, the ALTID sets, the
// titles of an organization, the kinds of a relation. As many entries as a Card holds of each.
describe("a Card of 10 000 entries is written in linear time", () => {
	const ENTRIES = 10_000;
	const map = (prefix: string, entry: (index: number) => object) =>
		entriesOf(ENTRIES, prefix, entry);
	const date = { year: 1990, month: 1, day: 1 };
	const shapes: Shape[] = [
		[
			"a label each",
			{ phones: map("tel", (i) => ({ number: `${i}`, label: `L${i}` })) },
			{ android: ENTRIES, apple: 2 * ENTRIES, rfc: 2 * ENTRIES },
		],
		[
			"a label each, in a group the Card kept",
			{
				phones: map("tel", (i) => ({
					number: `${i}`,
					label: `L${i}`,
					vCardParams: { group: `g${i}` },
				})),
			},
			{ android: ENTRIES, apple: 2 * ENTRIES, rfc: 2 * ENTRIES },
		],
		[
			// Half as many of each: a Card holds 100 000 values at most.
			"a kept label in the group of each",
			{
				phones: entriesOf(ENTRIES / 2, "tel", (i) => ({
					number: `${i}`,
					vCardParams: { group: `g${i}` },
				})),
				vCardProps: Array.from({ length: ENTRIES / 2 }, (_, i) => [
					"x-ablabel",
					{ group: `g${i}`, "x-a": "b" },
					"text",
					"L",
				]),
			},
			all(ENTRIES),
		],
		[
			"one group for all",
			{
				emails: map("email", (i) => ({
					address: `${i}@b.example`,
					vCardParams: { group: "g" },
				})),
			},
			all(ENTRIES),
		],
		[
			"a group and an ALTID each",
			{
				nicknames: map("nick", (i) => ({
					name: `N${i}`,
					vCardParams: { group: `g${i % 100}`, altid: `${i}` },
				})),
			},
			all(ENTRIES),
		],
		[
			"dates",
			{ anniversaries: map("date", (i) => ({ kind: i % 2 ? "birth" : "wedding", date })) },
			// Apple holds one birthday: every other date is a line and its label.
			{ android: ENTRIES, apple: 2 * ENTRIES - 1, rfc: ENTRIES },
		],
		[
			"relations",
			{
				relatedTo: Object.fromEntries(
					Array.from({ length: ENTRIES }, (_, i) => [
						`N${i}`,
						{ relation: { friend: true } },
					]),
				),
			},
			{ android: ENTRIES, apple: 2 * ENTRIES, rfc: ENTRIES },
		],
		[
			"places",
			{
				addresses: map("adr", (i) => ({
					components: [{ kind: "locality", value: `${i}` }],
					countryCode: "fr",
					"remileduc.github.io:label": `L${i}`,
				})),
			},
			// Apple writes the country of an address as a line of its group.
			{ android: ENTRIES, apple: 3 * ENTRIES, rfc: 2 * ENTRIES },
		],
		[
			"a title for each organization",
			{
				organizations: map("org", (i) => ({ name: `O${i}` })),
				titles: map("title", (i) => ({ name: `T${i}`, organizationId: `org${i}` })),
			},
			all(2 * ENTRIES),
		],
		[
			"the titles of one organization",
			{
				organizations: { org0: { name: "O" } },
				titles: map("title", (i) => ({ name: `T${i}`, organizationId: "org0" })),
			},
			all(ENTRIES),
		],
		[
			"accounts",
			{
				onlineServices: map("os", (i) => ({
					service: "AIM",
					uri: `aim:${i}`,
					vCardName: "impp",
				})),
			},
			all(ENTRIES),
		],
		[
			"kept properties in groups",
			{
				vCardProps: Array.from({ length: ENTRIES }, (_, i) => [
					"x-foo",
					{ group: `g${i % 100}` },
					"text",
					`${i}`,
				]),
			},
			all(ENTRIES),
		],
		[
			"kept members of ALTID sets",
			{
				keywords: { a: true },
				vCardProps: Array.from({ length: ENTRIES }, (_, i) => [
					"categories",
					{ altid: `${i % 100}`, language: "fr" },
					"text",
					`${i}`,
				]),
			},
			// 3.0 has no ALTID: a phone gets the words of the Card alone.
			{ android: 1, apple: 1, rfc: ENTRIES + 1 },
		],
		[
			"the components of a name",
			{
				name: {
					components: Array.from({ length: ENTRIES }, (_, i) => ({
						kind: "given",
						value: `${i}`,
						phonetic: `${i}`,
					})),
					phoneticSystem: "ipa",
				},
			},
			all(1),
		],
	];

	describe.each(EXPORT_PROFILES)("through %s", (profile) => {
		test.each(shapes)("%s", (_name, members, lines) => {
			const card = cardOf(members);
			expect(validateCard(card).issues).toEqual([]);
			const start = performance.now();
			const { text, issues } = exportVCards([card], { profile });
			expect(performance.now() - start).toBeLessThan(2000);
			expect(issues.filter((issue) => issue.severity === "error")).toEqual([]);
			expect(contentLines(text).length).toBeGreaterThanOrEqual(lines[profile]);
		});
	});

	// V8 hashes a string past 16 383 characters by its length: a Map keyed by such texts of
	// the input is a list. One kind of name a test, so that each is told from the cost of all.
	describe.each(EXPORT_PROFILES)("and so is one of long names, through %s", (profile) => {
		const NAMES = 3000;
		const long = (index: number) => `${index}`.padStart(16_400, "x");
		const phones = (params: (index: number) => object, more?: object) =>
			entriesOf(NAMES, "tel", (i) => ({ number: `${i}`, ...more, vCardParams: params(i) }));
		const kept = Array.from({ length: NAMES }, (_, i) => [long(i), {}, "text", "x"]);
		test.each<[string, object]>([
			["groups", { phones: phones((i) => ({ group: long(i) })) }],
			["ALTIDs", { phones: phones((i) => ({ altid: long(i) })) }],
			["words of TYPE", { phones: phones((i) => ({ type: long(i) })) }],
			["kept properties", { vCardProps: kept }],
			[
				"groups of a label",
				{ phones: phones((i) => ({ group: long(i) }), { label: "Boat" }) },
			],
			[
				"words of TYPE of a service",
				{
					onlineServices: entriesOf(NAMES, "os", (i) => ({
						uri: `xmpp:${i}@b.example`,
						vCardParams: { type: long(i) },
					})),
				},
			],
		])("%s", (_name, members) => {
			const card = cardOf(members);
			const start = performance.now();
			exportVCards([card], { profile });
			expect(performance.now() - start).toBeLessThan(5000);
		});
	});
});
