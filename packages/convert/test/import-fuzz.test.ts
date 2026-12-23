import { parseCards, serializeCards, validateCard } from "@vcards-io/jscontact";
import { parseVCards, upgradeTo40, type VCard, type VProperty } from "@vcards-io/vcard";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { HANDLERS } from "../src/handlers.js";
import { type ImportResult, importVCards, vcardToJSContact } from "../src/index.js";
import { CARD } from "./helpers/fuzz.js";

type Input = string | Uint8Array;

/**
 * Imports twice: never throws, every Card is one the validator accepts and the backup gives
 * back, and the same input makes the same Cards and says the same of them.
 */
function sound(input: Input): ImportResult {
	const result = importVCards(input);
	for (const card of result.cards) expect(validateCard(card).issues).toEqual([]);
	// The one refusal an input can cause is the size of a Card, and that one is cut to fit.
	expect(result.issues.filter((issue) => issue.code === "card-invalid")).toEqual([]);
	for (const issue of result.issues) {
		if (issue.card !== undefined) expect(result.cards[issue.card]).toBeDefined();
	}
	const backup = serializeCards(result.cards);
	const restored = parseCards(backup);
	expect(restored.issues).toEqual([]);
	expect(restored.cards).toEqual(result.cards);
	const again = importVCards(input);
	expect(again).toEqual(result);
	expect(serializeCards(again.cards)).toBe(backup);
	return result;
}

/** Where in a card the noise goes: noise alone makes no card, and tests the reader again. */
const NOISY = <Noise>(noise: fc.Arbitrary<Noise>) => fc.tuple(CARD, noise, fc.nat());

/** Every name of a Card and of the objects in it, the Ids and the words of its sets among them. */
function namesIn(value: unknown, names: Set<string>): void {
	if (typeof value !== "object" || value === null) return;
	for (const [name, child] of Object.entries(value)) {
		names.add(name);
		namesIn(child, names);
	}
}

// `localizations` is not converted (README), and `kind` is also a name of other objects.
const REACHED = [
	...["created", "language", "members", "prodId", "relatedTo", "uid", "updated", "name"],
	...["nicknames", "organizations", "speakToAs", "titles", "emails", "onlineServices", "phones"],
	...["preferredLanguages", "calendars", "schedulingAddresses", "addresses", "cryptoKeys"],
	...["directories", "links", "media", "anniversaries", "keywords", "notes", "personalInfo"],
	...["vCardProps", "vCardParams", "features", "coordinates", "timeZone", "countryCode"],
	...["organizationId", "phoneticSystem", "phoneticScript", "phonetic", "place", "label"],
];

// A word, a member or a relation said twice is in its set once, a place or a zone in its
// Address once, be it said by a second line or by a parameter of an ADR: it adds nothing.
const SETS: ReadonlySet<string> = new Set(["CATEGORIES", "MEMBER", "RELATED", "GEO", "TZ"]);

/** The properties without which the converter makes the same Card and says the same of it. */
function silentIn(card: VCard): VProperty[] {
	const said = JSON.stringify(vcardToJSContact(card));
	const saysToo = (other: VProperty, p: VProperty) =>
		other.name === p.name || (other.name === "ADR" && other.params.has(p.name));
	const isSaidTwice = (p: VProperty) =>
		SETS.has(p.name) && card.properties.some((other) => other !== p && saysToo(other, p));
	return card.properties.filter((p, index) => {
		const without = { ...card, properties: card.properties.toSpliced(index, 1) };
		return !isSaidTwice(p) && JSON.stringify(vcardToJSContact(without)) === said;
	});
}

describe("importVCards fuzz", () => {
	// A shape the generators stop making is a handler the properties below stop testing.
	test("the generated cards reach every collection of a Card", async () => {
		const names = new Set<string>();
		for (const lines of await fc.sample(CARD, { numRuns: 5000, seed: 1 })) {
			for (const card of importVCards(lines.join("\r\n")).cards) namesIn(card, names);
		}
		expect(REACHED.filter((name) => !names.has(name))).toEqual([]);
	});

	test("is sound on a card with arbitrary text in it", async () => {
		const noise = fc.string({ unit: "binary", maxLength: 300 });
		await fc.assert(
			fc.property(NOISY(noise), ([lines, text, at]) => {
				const card = lines.join("\r\n");
				const cut = at % (card.length + 1);
				sound(card.slice(0, cut) + text + card.slice(cut));
			}),
			{ numRuns: 300 },
		);
	});

	test("is sound on a card with arbitrary bytes in it", async () => {
		await fc.assert(
			fc.property(NOISY(fc.uint8Array({ maxLength: 300 })), ([lines, bytes, at]) => {
				const card = new TextEncoder().encode(lines.join("\r\n"));
				const cut = at % (card.length + 1);
				sound(Uint8Array.of(...card.subarray(0, cut), ...bytes, ...card.subarray(cut)));
			}),
			{ numRuns: 300 },
		);
	});

	test("is sound on cards built from the shapes the handlers read", async () => {
		await fc.assert(
			fc.property(fc.array(CARD, { minLength: 1, maxLength: 3 }), (cards) => {
				const { cards: made } = sound(cards.flat().join("\r\n"));
				expect(made).toHaveLength(cards.length);
			}),
			{ numRuns: 1000 },
		);
	});

	test("loses no property in silence: each is in the Card or in what is said of it", async () => {
		await fc.assert(
			fc.property(CARD, (lines) => {
				for (const parsed of parseVCards(lines.join("\r\n")).cards) {
					const { card } = upgradeTo40(parsed);
					expect(silentIn(card)).toEqual([]);
					// One the Card has a place for and that is kept as written is said to be,
					// unless it is empty.
					const { card: made, issues } = vcardToJSContact(card);
					const kept = made.vCardProps?.filter(
						([name, , , ...values]) =>
							HANDLERS.has(name.toUpperCase()) &&
							values.flat(2).some((value) => value !== ""),
					);
					const told = issues.filter((issue) => issue.code === "not-converted");
					expect(told).toHaveLength(kept?.length ?? 0);
				}
			}),
			{ numRuns: 1000 },
		);
	});

	test("leaves the card it is given as it was", async () => {
		await fc.assert(
			fc.property(CARD, (lines) => {
				for (const parsed of parseVCards(lines.join("\r\n")).cards) {
					const { card } = upgradeTo40(parsed);
					const before = structuredClone(card);
					vcardToJSContact(card);
					expect(card).toEqual(before);
				}
			}),
			{ numRuns: 300 },
		);
	});
});

/** One 3.0 card of `count` rows, each of the lines `row` gives. */
function cardOf(count: number, row: (index: number) => string[]): string {
	const rows = Array.from({ length: count }, (_, index) => row(index)).flat();
	return ["BEGIN:VCARD", "VERSION:3.0", "FN:A", ...rows, "END:VCARD", ""].join("\r\n");
}

const android = (mime: string, ...data: (string | number)[]): string =>
	`X-ANDROID-CUSTOM:vnd.android.cursor.item/${mime};${data.join(";")};;;;;;;;;;;;`;

type Shape = [name: string, row: (index: number) => string[], collection: string, made: number];

// What a scan per row would make quadratic: the groups, the labels, the Ids, the dates picked
// ahead, the relations of one name. As many rows as one Card holds of each shape.
describe("a card of 10 000 rows is converted in linear time", () => {
	const ROWS = 10_000;
	const shapes: Shape[] = [
		["a label each", (i) => [`item${i}.TEL:${i}`, `item${i}.X-ABLabel:L${i}`], "phones", ROWS],
		["one group for all", (i) => [`g.EMAIL;TYPE=x-l${i}:${i}@b.example`], "emails", ROWS],
		[
			"events",
			(i) => [android("contact_event", "2015-03-07", 0, `L${i}`)],
			"anniversaries",
			ROWS,
		],
		[
			"dates and places",
			(i) => [i % 2 ? "BDAY:19900101" : `BIRTHPLACE:${i}`],
			"anniversaries",
			ROWS / 2,
		],
		["relations", (i) => [android("relation", `N${i}`, 0, `L${i}`)], "relatedTo", ROWS],
		["relations to one name", (i) => [android("relation", "Alex", i % 15)], "relatedTo", 1],
		["nicknames", (i) => [android("nickname", `N${i}`, 0, `L${i}`)], "nicknames", ROWS],
		["places", (i) => [`item${i}.ADR:;;${i};;;;`, `item${i}.GEO:1;2`], "addresses", ROWS],
	];

	test.each(shapes)("%s", (_name, row, collection, made) => {
		const text = cardOf(ROWS, row);
		const start = performance.now();
		const { cards, issues } = importVCards(text);
		expect(performance.now() - start).toBeLessThan(2000);
		expect(issues.filter((issue) => issue.severity === "error")).toEqual([]);
		const entries = (cards[0] as Record<string, object> | undefined)?.[collection] ?? {};
		expect(Object.keys(entries)).toHaveLength(made);
	});

	test("and so is one cut for its size, however many rows follow the cut", () => {
		const text = cardOf(60_000, (i) => [`TEL;TYPE=cell:${i}`]);
		const start = performance.now();
		const { cards, issues } = importVCards(text);
		expect(performance.now() - start).toBeLessThan(10_000);
		expect(issues.map((issue) => issue.code)).toEqual(["card-truncated"]);
		expect(validateCard(cards[0]).issues).toEqual([]);
		// Above the budget asserted here, so that it decides and not Vitest's default of 5 s.
	}, 30_000);

	const inGroup = (p: VProperty, name: string) => {
		p.group = name;
	};
	type LongShape = [
		name: string,
		line: (index: number) => string,
		give: (p: VProperty, name: string) => void,
		collection: string,
		made: number,
	];
	const NAMES = 3000;
	const longShapes: LongShape[] = [
		["groups", (i) => `TEL:${i}`, inGroup, "phones", NAMES],
		["ALTIDs", (i) => `TEL:${i}`, (p, name) => p.params.set("ALTID", [name]), "phones", NAMES],
		["groups of ADR", (i) => `ADR:;;${i};;;;`, inGroup, "addresses", NAMES],
		["groups of GEO", (i) => `GEO:1;0.${i}`, inGroup, "addresses", NAMES],
		// The LABEL joins an ADR, which the normaliser looks for by group.
		[
			"groups of ADR and a LABEL",
			(i) => (i === 0 ? "LABEL:Home" : `ADR:;;${i};;;;`),
			inGroup,
			"addresses",
			NAMES - 1,
		],
		[
			"accounts",
			(i) => `IMPP:xmpp:${i}`,
			(p, name) => {
				p.value = { kind: "uri", value: `xmpp:${name}` };
			},
			"onlineServices",
			NAMES,
		],
	];

	// V8 hashes a string past 16 383 characters by its length: a Map keyed by such texts of
	// the input is a list. What the import keys by a text of the file is under its token.
	test.each(longShapes)(
		"and so is one of long names: %s",
		(_name, line, give, collection, made) => {
			const [parsed] = parseVCards(cardOf(NAMES, (index) => [line(index)])).cards;
			if (parsed === undefined) throw new Error("no card parsed");
			// Named once read: the parser takes seconds under coverage to read 49 MB of names.
			const rows = parsed.properties.filter((p) => p.name !== "FN");
			for (const [index, p] of rows.entries()) give(p, `${index}`.padStart(16_400, "x"));
			const start = performance.now();
			const { card, issues } = vcardToJSContact(upgradeTo40(parsed).card);
			expect(performance.now() - start).toBeLessThan(2000);
			expect(issues.filter((issue) => issue.severity === "error")).toEqual([]);
			const entries: object = Reflect.get(card, collection) ?? {};
			expect(Object.keys(entries)).toHaveLength(made);
		},
	);
});
