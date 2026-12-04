import { parseCards, serializeCards, validateCard } from "@vcards-io/jscontact";
import { parseVCards, upgradeTo40 } from "@vcards-io/vcard";
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { type ImportResult, importVCards, vcardToJSContact } from "../src/index.js";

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

const WORD = fc.string({ unit: "grapheme", maxLength: 12 }).filter((s) => !/[\r\n]/.test(s));
const GROUP = fc.constantFrom("", "", "item1.", "item1.", "item2.", "a.");
const DATE = fc.constantFrom(
	"1990-01-01",
	"19900101",
	"--0412",
	"1990",
	"19900101T120000Z",
	"19900101T000000+0100",
	"T1200",
	"soon",
	"",
);
const NUMBER = fc.integer({ min: -1, max: 15 }).map(String);
const LABEL = fc.constantFrom(
	"Boat",
	"_$!<Other>!$_",
	"_$!<Anniversary>!$_",
	"_$!<Home>!$_",
	"_$!<School>!$_",
	"_$!<>!$_",
	"__proto__",
	"",
);
const PARAM = fc.constantFrom(
	"",
	"",
	";TYPE=home",
	";TYPE=WORK,x-boat,X-ship",
	";TYPE=x-skype,x-custom,x-mother,friend",
	";TYPE=X-",
	";TYPE=X-OTHER,x-boat",
	";PREF=1",
	";PREF=0;TYPE=pref",
	";ALTID=1",
	";ALTID=1;LANGUAGE=fr",
	';ALTID=1;PHONETIC=ipa;SCRIPT="Latn"',
	";X-KIND=maiden",
	';X-KIND="custom:Pet"',
	";X-KIND=custom;TYPE=x-a",
	";DERIVED=true",
	";GROUP=g;__PROTO__=1",
	";VALUE=uri",
	";VALUE=text",
	";CALSCALE=gregorian",
	";LABEL=a;GEO=geo:1,2;TZ=Europe/Paris;CC=fr",
	";SORT-AS=a,b",
	";X-APPLE-OMIT-YEAR=1604",
	";INDEX=1;LEVEL=expert",
	";AUTHOR-NAME=a;CREATED=20200101T000000Z",
);
const TEXT_PROPERTY = fc.constantFrom(
	"FN",
	"NICKNAME",
	"EMAIL",
	"TEL",
	"IMPP",
	"URL",
	"PHOTO",
	"NOTE",
	"CATEGORIES",
	"TITLE",
	"ROLE",
	"RELATED",
	"MEMBER",
	"KIND",
	"UID",
	"LANGUAGE",
	"LANG",
	"GEO",
	"TZ",
	"BIRTHPLACE",
	"GRAMGENDER",
	"PRONOUNS",
	"EXPERTISE",
	"SOCIALPROFILE",
	"CALADRURI",
	"X-FOO",
	"X-ABRELATEDNAMES",
	"X-SKYPE-PSTNNUMBER",
	"X-AIM",
	"BEGIN",
	"END",
);
const DATE_PROPERTY = fc.constantFrom("BDAY", "ANNIVERSARY", "DEATHDATE", "X-ABDATE", "REV");
const STRUCTURED = fc.constantFrom("N", "ADR", "ORG", "GENDER");
const ANDROID = fc.constantFrom("nickname", "contact_event", "relation", "website");

/** Lines shaped like what the handlers and the group pass read, random where one could trip. */
const LINE = fc
	.oneof(
		{ weight: 6, arbitrary: fc.tuple(GROUP, TEXT_PROPERTY, PARAM, WORD) },
		{ weight: 3, arbitrary: fc.tuple(GROUP, DATE_PROPERTY, PARAM, DATE) },
		{ weight: 3, arbitrary: fc.tuple(GROUP, fc.constant("X-ABLabel"), PARAM, LABEL) },
		{
			weight: 2,
			arbitrary: fc.tuple(
				GROUP,
				STRUCTURED,
				PARAM,
				fc.array(WORD, { maxLength: 9 }).map((parts) => parts.join(";")),
			),
		},
		{
			weight: 3,
			arbitrary: fc.tuple(
				GROUP,
				fc.constant("X-ANDROID-CUSTOM"),
				fc.constant(""),
				fc
					.tuple(ANDROID, fc.oneof(WORD, DATE), NUMBER, WORD)
					.map(([mime, ...data]) => `vnd.android.cursor.item/${mime};${data.join(";")}`),
			),
		},
	)
	.map(([group, name, params, value]) => `${group}${name}${params}:${value}`);

const CARD = fc
	.tuple(fc.constantFrom("2.1", "3.0", "4.0"), fc.array(LINE, { maxLength: 14 }))
	.map(([version, lines]) => ["BEGIN:VCARD", `VERSION:${version}`, ...lines, "END:VCARD", ""]);

describe("importVCards fuzz", () => {
	test("is sound on arbitrary text", () => {
		fc.assert(
			fc.property(fc.string({ unit: "binary", maxLength: 1500 }), (text) => {
				sound(text);
			}),
			{ numRuns: 200 },
		);
	});

	test("is sound on arbitrary bytes", () => {
		fc.assert(
			fc.property(fc.uint8Array({ maxLength: 3000 }), (bytes) => {
				sound(bytes);
			}),
			{ numRuns: 200 },
		);
	});

	test("is sound on cards built from the shapes the handlers read", () => {
		fc.assert(
			fc.property(fc.array(CARD, { minLength: 1, maxLength: 3 }), (cards) => {
				const { cards: made } = sound(cards.flat().join("\r\n"));
				expect(made).toHaveLength(cards.length);
			}),
			{ numRuns: 1000 },
		);
	});

	test("leaves the card it is given as it was", () => {
		fc.assert(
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
});
