import { describe, expect, test } from "vitest";
import { alignCards } from "../src/align.js";
import { canonical } from "../src/canonical.js";
import {
	type Card,
	diffCards,
	ID_PREFIXES,
	type IdCollection,
	type JCardProp,
	jsonPointer,
	mergeCards,
	validateCard,
} from "../src/index.js";
import { emailKey, phoneKey, textKey } from "../src/keys.js";
import { PROPERTIES } from "../src/schema.js";
import { card, frozen, told } from "./helpers/card-cases.js";
import { pathOf, pointer } from "./helpers/id-cases.js";

/** A Card with entries of one Id map, of any collection: the test says what each entry is. */
function holding(collection: IdCollection, entries: Record<string, unknown>): Card {
	const held = collection === "pronouns" ? { pronouns: entries } : entries;
	return { ...card(), [pathOf(collection)[0] ?? collection]: held } as Card;
}

describe("the keys values are compared by", () => {
	test("a text is in NFC, lowercased, its white space collapsed", () => {
		expect(textKey("  Zoë  DE\tla\nCruz ")).toBe("zoë de la cruz");
		expect(textKey("Zoë")).toBe(textKey("Zoë"));
		expect(textKey(" \t ")).toBe("");
		expect(textKey(undefined)).toBe("");
	});

	test("a phone number is what it dials, an email address is trimmed and lowercased", () => {
		expect(phoneKey("tel:+33-6 12.34 (56) 78")).toBe("33612345678");
		expect(phoneKey("TEL:12")).toBe("12");
		expect(phoneKey(" \ttel:12")).toBe("12");
		expect(phoneKey("٠٦ ١٢")).toBe("٠٦١٢");
		expect(phoneKey("ext")).toBe("");
		expect(phoneKey("1-800-FLOWERS")).toBe("1800flowers");
		expect(phoneKey("*100#")).not.toBe(phoneKey("#100#"));
		expect(phoneKey("sip:alice1@example.com")).not.toBe(phoneKey("sip:bob1@example.org"));
		expect(emailKey(" John.Doe@Example.COM ")).toBe("john.doe@example.com");
	});
});

describe("the canonical string of a value", () => {
	const { phones, name } = PROPERTIES.Card;

	test("does not tell the order of the keys, at any depth", () => {
		const a = { tel1: { number: "1", contexts: { work: true, private: true } } };
		const b = { tel1: { contexts: { private: true, work: true }, number: "1" } };
		expect(canonical(a, phones)).toBe(canonical(b, phones));
		expect(canonical({ x: { b: 1, a: [{ d: 1, c: 2 }] } })).toBe(
			'{"x":{"a":[{"c":2,"d":1}],"b":1}}',
		);
	});

	test("nor an @type the schema implies, an empty map or an object with nothing in it", () => {
		const plain = canonical({ tel1: { number: "1" } }, phones);
		expect(canonical({ tel1: { "@type": "Phone", number: "1" } }, phones)).toBe(plain);
		expect(canonical({ tel1: { number: "1", contexts: {}, vCardParams: {} } }, phones)).toBe(
			plain,
		);
		const { notes } = PROPERTIES.Card;
		expect(canonical({ n: { note: "x", author: { "@type": "Author" } } }, notes)).toBe(
			canonical({ n: { note: "x" } }, notes),
		);
	});

	test("reads the elements of a list by the table too", () => {
		const { organizations } = PROPERTIES.Card;
		const unit = { "@type": "OrgUnit", name: "R&D", vCardParams: {} };
		expect(canonical({ org1: { units: [unit] } }, organizations)).toBe(
			canonical({ org1: { units: [{ name: "R&D" }] } }, organizations),
		);
	});

	test("tells a type that is not the first, the order of a list and an empty list", () => {
		const { date } = PROPERTIES.Anniversary;
		expect(canonical({ "@type": "PartialDate", year: 1990 }, date)).toBe('{"year":1990}');
		expect(canonical({ "@type": "Timestamp", utc: "x" }, date)).toBe(
			'{"@type":"Timestamp","utc":"x"}',
		);
		const given = { kind: "given", value: "A" };
		const surname = { kind: "surname", value: "B" };
		const ordered = (components: object[]) => ({ components, isOrdered: true });
		expect(canonical(ordered([given, surname]), name)).not.toBe(
			canonical(ordered([surname, given]), name),
		);
		const { units } = PROPERTIES.Organization;
		expect(canonical([{ name: "A" }, { name: "B" }], units)).not.toBe(
			canonical([{ name: "B" }, { name: "A" }], units),
		);
		expect(canonical({ components: [] }, name)).toBe('{"components":[]}');
	});

	test("reads the components of a Name or an Address that states no order as a set", () => {
		const given = { kind: "given", value: "A" };
		const surname = { kind: "surname", value: "B" };
		for (const isOrdered of [undefined, false]) {
			const held = (components: object[]) =>
				isOrdered === undefined ? { components } : { components, isOrdered };
			expect(canonical(held([given, surname]), name)).toBe(
				canonical(held([surname, given]), name),
			);
		}
		const { addresses } = PROPERTIES.Card;
		const locality = { kind: "locality", value: "Town" };
		const country = { kind: "country", value: "Land" };
		expect(canonical({ a: { components: [locality, country] } }, addresses)).toBe(
			canonical({ a: { components: [country, locality] } }, addresses),
		);
		// One more of the same is one more.
		expect(canonical({ components: [given, given] }, name)).not.toBe(
			canonical({ components: [given] }, name),
		);
	});

	test("reads a Title that leaves its kind to the default as one that states it", () => {
		const { titles } = PROPERTIES.Card;
		expect(canonical({ t: { name: "Boss" } }, titles)).toBe(
			canonical({ t: { name: "Boss", kind: "title" } }, titles),
		);
		expect(canonical({ t: { name: "Boss" } }, titles)).not.toBe(
			canonical({ t: { name: "Boss", kind: "role" } }, titles),
		);
	});

	test("leaves a value the schema does not know as it is, an empty object included", () => {
		expect(canonical({ full: "A", "example.com:x": {} }, name)).toBe(
			'{"example.com:x":{},"full":"A"}',
		);
	});
});

describe("pairing the entries of two Cards", () => {
	test("an entry goes with the one of equal value, whatever the Id of each", () => {
		const a = card({ phones: { tel1: { number: "111" }, tel2: { number: "222" } } });
		const b = card({ phones: { tel1: { number: "222" }, tel2: { number: "111" } } });
		expect(diffCards(a, b)).toEqual([]);
		expect(diffCards(a, a)).toEqual([]);
	});

	test("then with the one of the same identity, and the change is told inside the entry", () => {
		const a = card({ phones: { tel1: { number: "+33 6 12 34 56 78" } } });
		const b = card({ phones: { p9: { number: "+33612345678", label: "work" } } });
		expect(diffCards(a, b)).toEqual([
			{
				path: "/phones/tel1/number",
				op: "replace",
				before: "+33 6 12 34 56 78",
				after: "+33612345678",
			},
			{ path: "/phones/tel1/label", op: "add", after: "work" },
		]);
	});

	test("two numbers of the same digits that differ by a letter or a sign are two entries", () => {
		const a = card({ phones: { tel1: { number: "*100#" } } });
		const b = card({ phones: { tel1: { number: "#100#" } } });
		expect(told(diffCards(a, b))).toEqual(["remove /phones/tel1", "add /phones/tel2"]);
	});

	test("equal values go first: one number as home and as work, listed the other way", () => {
		const a = card({
			phones: {
				tel1: { number: "111", contexts: { private: true } },
				tel2: { number: "111", contexts: { work: true } },
			},
		});
		const b = card({
			phones: {
				tel1: { number: "111", contexts: { work: true } },
				tel2: { number: "111", contexts: { private: true }, label: "x" },
			},
		});
		expect(diffCards(a, b)).toEqual([{ path: "/phones/tel1/label", op: "add", after: "x" }]);
	});

	test("entries of one identity go first with first, in map order", () => {
		const a = card({
			phones: { tel1: { number: "111", label: "a" }, tel2: { number: "111", label: "b" } },
		});
		const b = card({
			phones: {
				x1: { number: "111", label: "c" },
				x2: { number: "111", label: "d" },
				x3: { number: "111", label: "e" },
			},
		});
		expect(diffCards(a, b)).toEqual([
			{ path: "/phones/tel1/label", op: "replace", before: "a", after: "c" },
			{ path: "/phones/tel2/label", op: "replace", before: "b", after: "d" },
			{ path: "/phones/x3", op: "add", after: { number: "111", label: "e" } },
		]);
	});

	test("never by Id: a number replaced is a number removed and a number added", () => {
		const a = card({ phones: { tel1: { number: "111" } } });
		const b = card({ phones: { tel1: { number: "222" } } });
		expect(diffCards(a, b)).toEqual([
			{ path: "/phones/tel1", op: "remove", before: { number: "111" } },
			{ path: "/phones/tel2", op: "add", after: { number: "222" } },
		]);
	});

	const date = { year: 1990, month: 1, day: 2 };
	// One row per identity of the table of docs/plan.md: two entries it says are one, with what
	// the second changes of the first.
	const SAME: [IdCollection, object, object, string[]][] = [
		["phones", { number: "06 12-34" }, { number: "061234" }, ["replace /number"]],
		[
			"emails",
			{ address: "John@Example.com" },
			{ address: " john@example.com " },
			["replace /address"],
		],
		[
			"calendars",
			{ kind: "calendar", uri: "https://c" },
			{ kind: "freeBusy", uri: "https://c" },
			["replace /kind"],
		],
		["cryptoKeys", { uri: "https://k" }, { uri: "https://k", label: "l" }, ["add /label"]],
		[
			"directories",
			{ kind: "entry", uri: "https://d" },
			{ kind: "entry", uri: "https://d", listAs: 1 },
			["add /listAs"],
		],
		["links", { uri: "https://l", kind: "contact" }, { uri: "https://l" }, ["remove /kind"]],
		[
			"media",
			{ kind: "photo", uri: "data:x" },
			{ kind: "logo", uri: "data:x" },
			["replace /kind"],
		],
		[
			"schedulingAddresses",
			{ uri: "mailto:a@b" },
			{ uri: "mailto:a@b", pref: 1 },
			["add /pref"],
		],
		[
			"onlineServices",
			{ uri: "xmpp:a@b", service: "XMPP" },
			{ uri: "xmpp:a@b", service: "Jabber" },
			["replace /service"],
		],
		[
			"onlineServices",
			{ service: "Mastodon", user: "@a@b" },
			{ service: "mastodon", user: "@A@b", label: "l" },
			["replace /service", "replace /user", "add /label"],
		],
		["nicknames", { name: "Bob" }, { name: "  bob", pref: 1 }, ["replace /name", "add /pref"]],
		[
			"organizations",
			{ name: "ACME" },
			{ name: "acme", units: [{ name: "R&D" }] },
			["replace /name", "add /units"],
		],
		[
			"organizations",
			{ units: [{ name: "R&D" }, { name: "Lab" }] },
			{ units: [{ name: "r&d" }, { name: "Lab" }], sortAs: "x" },
			["replace /units/0/name", "add /sortAs"],
		],
		["titles", { name: "Boss" }, { name: "boss", kind: "title" }, ["replace /name"]],
		[
			"notes",
			{ note: "Hello  world" },
			{ note: "hello world", created: "2020-01-01T00:00:00Z" },
			["replace /note", "add /created"],
		],
		[
			"personalInfo",
			{ kind: "hobby", value: "Chess" },
			{ kind: "hobby", value: "chess", level: "high" },
			["replace /value", "add /level"],
		],
		[
			"preferredLanguages",
			{ language: "fr-CA" },
			{ language: " fr-ca ", pref: 1 },
			["replace /language", "add /pref"],
		],
		[
			"pronouns",
			{ pronouns: "They/Them" },
			{ pronouns: "they/them", pref: 1 },
			["replace /pronouns", "add /pref"],
		],
		[
			"anniversaries",
			{ kind: "birth", date },
			{ kind: "birth", date: { "@type": "PartialDate", ...date }, place: { full: "Paris" } },
			["add /place/full"],
		],
		[
			"anniversaries",
			{ kind: "remileduc.github.io:other", date, "remileduc.github.io:label": "Met" },
			{
				kind: "remileduc.github.io:other",
				date,
				"remileduc.github.io:label": "met",
				vCardName: "x-abdate",
			},
			["replace /remileduc.github.io:label", "add /vCardName"],
		],
		[
			"addresses",
			{
				components: [
					{ kind: "name", value: "Oak St" },
					{ kind: "separator", value: ", " },
					{ kind: "locality", value: "Reston" },
				],
				isOrdered: true,
			},
			{
				components: [
					{ kind: "name", value: "oak st" },
					{ kind: "locality", value: "Reston" },
				],
			},
			["replace /components", "remove /isOrdered"],
		],
		[
			"addresses",
			{
				components: [
					{ kind: "locality", value: "Paris" },
					{ kind: "region", value: " " },
				],
			},
			{ components: [{ kind: "locality", value: "paris" }] },
			["replace /components"],
		],
		[
			"addresses",
			{ full: "1 rue X" },
			{ full: "1  Rue x", countryCode: "FR" },
			["add /countryCode", "replace /full"],
		],
	];

	test.each(SAME)("%s: %j and %j are one entry", (collection, first, second, expected) => {
		const changes = diffCards(
			holding(collection, { a1: first }),
			holding(collection, { b1: second }),
		);
		const entry = `${pointer(pathOf(collection))}/a1`;
		expect(told(changes)).toEqual(expected.map((line) => line.replace(" ", ` ${entry}`)));
	});

	test("the table has a row for every Id map", () => {
		const covered = new Set(SAME.map(([collection]) => collection));
		expect([...covered].sort()).toEqual(Object.keys(ID_PREFIXES).sort());
	});

	// Two entries the table says are two, and two that have no identity at all.
	const OTHER: [IdCollection, object, object][] = [
		["phones", { number: "111" }, { number: "1112" }],
		["phones", { number: "ext" }, { number: "ext", label: "x" }],
		["emails", { address: "a@example.com" }, { address: "b@example.com" }],
		["links", { uri: "https://l" }, { uri: "https://L" }],
		["links", { uri: " " }, { uri: " ", label: "x" }],
		["onlineServices", { service: "X", user: "a" }, { service: "Y", user: "a" }],
		["onlineServices", { uri: "x:a" }, { service: "x:a" }],
		["onlineServices", { label: "a" }, { label: "b" }],
		["onlineServices", { uri: " " }, { uri: " ", label: "x" }],
		["nicknames", { name: " " }, { name: " ", pref: 1 }],
		["organizations", { name: "ACME" }, { units: [{ name: "ACME" }] }],
		["organizations", { sortAs: "a" }, { sortAs: "b" }],
		["organizations", { units: [{ name: " " }] }, { units: [{ name: " " }], sortAs: "x" }],
		["titles", { name: "Boss", kind: "role" }, { name: "Boss" }],
		["titles", { name: "" }, { name: "", kind: "role" }],
		["notes", { note: "" }, { note: "", created: "2020-01-01T00:00:00Z" }],
		["personalInfo", { kind: "hobby", value: "Chess" }, { kind: "interest", value: "Chess" }],
		["personalInfo", { kind: "hobby", value: "" }, { kind: "hobby", value: "", label: "x" }],
		["preferredLanguages", { language: "fr" }, { language: "fr-CA" }],
		["pronouns", { pronouns: "" }, { pronouns: "", pref: 1 }],
		["anniversaries", { kind: "birth", date }, { kind: "death", date }],
		["anniversaries", { kind: "birth", date }, { kind: "birth", date: { year: 1990 } }],
		[
			"anniversaries",
			{ kind: "birth", date },
			{ kind: "birth", date, "remileduc.github.io:label": "x" },
		],
		["addresses", { full: "Paris" }, { components: [{ kind: "locality", value: "Paris" }] }],
		["addresses", { countryCode: "FR" }, { countryCode: "FR", pref: 1 }],
		[
			"addresses",
			{ components: [{ kind: "separator", value: ", " }] },
			{ components: [{ kind: "separator", value: ", " }], pref: 1 },
		],
	];

	test.each(OTHER)("%s: %j and %j are two", (collection, first, second) => {
		const changes = diffCards(
			holding(collection, { a1: first }),
			holding(collection, { b1: second }),
		);
		const map = pointer(pathOf(collection));
		expect(changes).toEqual([
			{ path: `${map}/a1`, op: "remove", before: first },
			{ path: `${map}/b1`, op: "add", after: second },
		]);
	});
});

describe("the copy of B that takes the Ids of A", () => {
	const phones = (numbers: Record<string, string>): Card =>
		card({
			phones: Object.fromEntries(
				Object.entries(numbers).map(([id, number]) => [id, { number }]),
			),
		});

	test("two entries swap their Ids, each staying where B listed it", () => {
		const aligned = alignCards(
			phones({ tel1: "111", tel2: "222" }),
			phones({ tel1: "222", tel2: "111" }),
		);
		expect(JSON.stringify(aligned.phones)).toBe(
			'{"tel2":{"number":"222"},"tel1":{"number":"111"}}',
		);
	});

	test("an entry only B has keeps its Id while no entry has it, else takes the next free", () => {
		const a = phones({ tel1: "111", tel3: "333", tel5: "555" });
		const b = phones({ tel1: "999", tel2: "888", tel3: "111", tel5: "666" });
		// tel4 and not tel2, which B keeps; then tel6: the counter does not go back.
		expect(JSON.stringify(alignCards(a, b).phones)).toBe(
			JSON.stringify({
				tel4: { number: "999" },
				tel2: { number: "888" },
				tel1: { number: "111" },
				tel6: { number: "666" },
			}),
		);
		expect(told(diffCards(a, b))).toEqual([
			"remove /phones/tel3",
			"remove /phones/tel5",
			"add /phones/tel4",
			"add /phones/tel2",
			"add /phones/tel6",
		]);
	});

	test("the new Id has the prefix of its map, never one cut from an Id", () => {
		const a = card({ emails: { 1: { address: "a@example.com" } } });
		const b = card({ emails: { 1: { address: "b@example.com" } } });
		expect(told(diffCards(a, b))).toEqual(["remove /emails/1", "add /emails/email1"]);
	});

	test("B is not changed, and the copy shares nothing with it", () => {
		const a = phones({ tel1: "111" });
		const b = frozen(phones({ tel7: "111" }));
		const aligned = alignCards(frozen(a), b);
		expect(aligned).toEqual(phones({ tel1: "111" }));
		expect(b).toEqual(phones({ tel7: "111" }));
		expect(Object.values(aligned.phones ?? {})[0]).not.toBe(Object.values(b.phones ?? {})[0]);
	});

	test("a Title follows its organization, so the same title of the same one is no change", () => {
		const a = card({
			organizations: { org1: { name: "ACME" }, org2: { name: "Other" } },
			titles: { title1: { name: "Writer", organizationId: "org1" } },
		});
		const b = card({
			organizations: { org1: { name: "Other" }, org2: { name: "ACME" } },
			titles: { t: { name: "Writer", organizationId: "org2" } },
		});
		expect(diffCards(a, b)).toEqual([]);
		const moved = card({ ...b, titles: { t: { name: "Writer", organizationId: "org1" } } });
		expect(diffCards(a, moved)).toEqual([
			{ path: "/titles/title1/organizationId", op: "replace", before: "org1", after: "org2" },
		]);
	});

	test("organizations go first: two titles of one name are told apart by the one each names", () => {
		const a = card({
			organizations: { org1: { name: "ACME" }, org2: { name: "Other" } },
			titles: {
				title1: { name: "Writer", organizationId: "org1" },
				title2: { name: "Writer", organizationId: "org2" },
			},
		});
		const b = card({
			organizations: { org1: { name: "Other" }, org2: { name: "ACME" } },
			titles: {
				title1: { name: "Writer", organizationId: "org1" },
				title2: { name: "Writer", organizationId: "org2" },
			},
		});
		expect(diffCards(a, b)).toEqual([]);
	});

	test("the localization patches of B follow its entries", () => {
		const a = card({
			phones: { tel1: { number: "111" }, tel2: { number: "222" } },
			localizations: { fr: { "phones/tel2/label": "travail" } },
		});
		const b = card({
			phones: { tel1: { number: "222" }, tel2: { number: "111" } },
			localizations: { fr: { "phones/tel1/label": "travail" } },
		});
		expect(diffCards(a, b)).toEqual([]);
		const other = card({ ...b, localizations: { fr: { "phones/tel2/label": "travail" } } });
		expect(diffCards(a, other)).toEqual([
			{
				path: "/localizations/fr",
				op: "replace",
				before: { "phones/tel2/label": "travail" },
				after: { "phones/tel1/label": "travail" },
			},
		]);
	});

	test("an Id only a patch of B names is bound to no entry of A", () => {
		const a = phones({ tel1: "111" });
		const b = card({
			phones: { tel7: { number: "111" } },
			localizations: { ja: { "phones/tel1": { number: "999" }, "phones/tel7/label": "x" } },
		});
		// Without it the rename is refused: tel7 would become tel1, which the patch has.
		expect(alignCards(a, b)).toEqual({
			...a,
			localizations: { ja: { "phones/tel2": { number: "999" }, "phones/tel1/label": "x" } },
		});
	});

	test("nor is one only a Title of B names", () => {
		const a = card({ organizations: { org1: { name: "ACME" } } });
		const b = card({ titles: { title1: { name: "Boss", organizationId: "org1" } } });
		expect(alignCards(a, b).titles).toEqual({
			title1: { name: "Boss", organizationId: "org2" },
		});
	});

	test("an entry only B has is not what a patch or a Title of A names", () => {
		const a = card({
			phones: { tel1: { number: "111" } },
			titles: { title1: { name: "Boss", organizationId: "org1" } },
			localizations: { fr: { "phones/tel2": { number: "999" } } },
		});
		const b = card({
			organizations: { org1: { name: "ACME" } },
			phones: { tel1: { number: "111" }, tel2: { number: "222" } },
		});
		const aligned = alignCards(a, b);
		expect(Object.keys(aligned.phones ?? {})).toEqual(["tel1", "tel3"]);
		expect(Object.keys(aligned.organizations ?? {})).toEqual(["org2"]);
	});

	test("an Id that only patches or Titles name on both sides stays: it binds nothing", () => {
		const a = card({
			phones: { tel1: { number: "111" } },
			titles: { title1: { name: "Boss", organizationId: "gone" } },
			localizations: { fr: { "phones/added": { number: "999" } } },
		});
		expect(diffCards(a, structuredClone(a))).toEqual([]);
	});

	test("it is for Cards the validator accepts: an Id of A that is none stops the rename", () => {
		const a = card({ phones: { "a b": { number: "111" } } });
		const b = card({ phones: { tel1: { number: "111" } } });
		expect(validateCard(a).card).toBeNull();
		expect(() => diffCards(a, b)).toThrow("the Ids of phones");
	});

	test("20 000 entries are numbered without starting over at each", () => {
		const count = 20_000;
		const numbered = (from: number): Card =>
			card({
				phones: Object.fromEntries(
					Array.from({ length: count }, (_, i) => [
						`tel${i + 1}`,
						{ number: `${from + i}` },
					]),
				),
			});
		const a = numbered(100_000);
		const b = numbered(200_000);
		const ids = Object.keys(alignCards(a, b).phones ?? {});
		expect(ids).toHaveLength(count);
		expect(ids.at(0)).toBe(`tel${count + 1}`);
		expect(ids.at(-1)).toBe(`tel${2 * count}`);
		expect(diffCards(a, b)).toHaveLength(2 * count);
	});

	// A `Map` keyed by such texts is one chain: V8 hashes them by their length alone.
	test("3 000 notes and as many vCardProps of one length past 16 383 characters, in time", () => {
		const texts = Array.from(
			{ length: 3000 },
			(_, at) => `${"x".repeat(17_000)}${String(at).padStart(6, "0")}`,
		);
		const holding = (listed: readonly string[]): Card =>
			card({
				notes: Object.fromEntries(listed.map((note, at) => [`note${at + 1}`, { note }])),
				vCardProps: listed.map((text): JCardProp => ["x-long", {}, "text", text]),
			});
		const [a, b] = [holding(texts), holding(texts.toReversed())];
		const start = performance.now();
		expect(diffCards(a, b)).toEqual([]);
		expect(performance.now() - start).toBeLessThan(10_000);
	});
});

describe("components that state no order, and a Title of no kind", () => {
	const given = { kind: "given", value: "John" } as const;
	const surname = { kind: "surname", value: "Smith" } as const;
	const title = { kind: "title", value: "Dr." } as const;

	test("the components of a Name in another order are no change", () => {
		const a = card({ name: { components: [title, given, surname] } });
		const b = card({ name: { components: [surname, given, title] } });
		expect(diffCards(a, b)).toEqual([]);
		expect(diffCards(b, a)).toEqual([]);
	});

	test("one that differs is told where A has it, the others standing where theirs stand", () => {
		const a = card({ name: { components: [title, given, surname] } });
		const b = card({ name: { components: [surname, { kind: "given", value: "Jon" }, title] } });
		expect(diffCards(a, b)).toEqual([
			{ path: "/name/components/1/value", op: "replace", before: "John", after: "Jon" },
		]);
	});

	test("in a Name that states an order, on either side, the order is told", () => {
		const a = card({ name: { components: [given, surname], isOrdered: true } });
		const b = card({ name: { components: [surname, given], isOrdered: true } });
		expect(told(diffCards(a, b)).length).toBeGreaterThan(0);
		const unordered = card({ name: { components: [surname, given] } });
		expect(told(diffCards(a, unordered))).toContain("remove /name/isOrdered");
		expect(told(diffCards(a, unordered)).length).toBeGreaterThan(1);
	});

	test("an Address pairs by its components whatever their order, and tells none", () => {
		const locality = { kind: "locality", value: "Reston" } as const;
		const country = { kind: "country", value: "USA" } as const;
		const a = holding("addresses", { a1: { components: [locality, country] } });
		const b = holding("addresses", { x9: { components: [country, locality], pref: 1 } });
		expect(told(diffCards(a, b))).toEqual(["add /addresses/a1/pref"]);
		// One that states its order is another address in another order.
		const ordered = holding("addresses", {
			x9: { components: [country, locality], isOrdered: true },
		});
		const stated = holding("addresses", {
			a1: { components: [locality, country], isOrdered: true },
		});
		expect(told(diffCards(stated, ordered))).toEqual([
			"remove /addresses/a1",
			"add /addresses/x9",
		]);
	});

	test("a Title that leaves its kind to the default is the one that states it", () => {
		const a = holding("titles", { t1: { name: "Boss" } });
		const b = holding("titles", { t1: { name: "Boss", kind: "title" } });
		expect(diffCards(a, b)).toEqual([]);
		expect(diffCards(b, a)).toEqual([]);
	});

	test("the two merge without a conflict, the Name of A as A has it", () => {
		const a = card({ name: { components: [given, surname], full: "John Smith" } });
		const b = card({ name: { components: [surname, given], sortAs: { surname: "Smith" } } });
		const { card: merged, conflicts } = mergeCards(a, b);
		expect(conflicts).toEqual([]);
		expect(merged?.name).toEqual({
			components: [given, surname],
			full: "John Smith",
			sortAs: { surname: "Smith" },
		});
	});
});

describe("the walk of the property table", () => {
	test("values, the members of an object, the keys of a map, in the order of RFC 9553", () => {
		const a = card({
			kind: "individual",
			language: "en",
			name: {
				full: "John",
				isOrdered: true,
				components: [{ kind: "given", value: "John" }],
				sortAs: { surname: "Doe" },
			},
			keywords: { a: true, b: true },
			"example.com:x": { deep: [1, 2] },
		});
		const b = card({
			kind: "org",
			prodId: "x",
			name: {
				full: "Jon",
				components: [{ kind: "given", value: "Jon" }],
				sortAs: { surname: "Do", given: "J" },
				defaultSeparator: " ",
			},
			keywords: { b: true, c: true },
			"example.com:x": { deep: [1, 3] },
			"example.com:a/b~c": 1,
		});
		expect(diffCards(a, b, { ignore: [] })).toEqual([
			{ path: "/kind", op: "replace", before: "individual", after: "org" },
			{ path: "/language", op: "remove", before: "en" },
			{ path: "/prodId", op: "add", after: "x" },
			{ path: "/name/components/0/value", op: "replace", before: "John", after: "Jon" },
			{ path: "/name/isOrdered", op: "remove", before: true },
			{ path: "/name/defaultSeparator", op: "add", after: " " },
			{ path: "/name/full", op: "replace", before: "John", after: "Jon" },
			{ path: "/name/sortAs/surname", op: "replace", before: "Doe", after: "Do" },
			{ path: "/name/sortAs/given", op: "add", after: "J" },
			{ path: "/keywords/a", op: "remove", before: true },
			{ path: "/keywords/c", op: "add", after: true },
			{ path: "/example.com:a~1b~0c", op: "add", after: 1 },
			{
				path: "/example.com:x",
				op: "replace",
				before: { deep: [1, 2] },
				after: { deep: [1, 3] },
			},
		]);
	});

	test("an object only one side has is told member by member", () => {
		const a = card();
		const b = card({ name: { full: "John" }, speakToAs: { grammaticalGender: "neuter" } });
		expect(diffCards(a, b)).toEqual([
			{ path: "/name/full", op: "add", after: "John" },
			{ path: "/speakToAs/grammaticalGender", op: "add", after: "neuter" },
		]);
		expect(told(diffCards(b, a))).toEqual([
			"remove /name/full",
			"remove /speakToAs/grammaticalGender",
		]);
	});

	test("a list of another length, or one only a side has, is one value", () => {
		const given = { kind: "given", value: "John" } as const;
		const a = card({ name: { components: [given, { kind: "surname", value: "Doe" }] } });
		const shorter = card({ name: { components: [given] } });
		expect(diffCards(a, shorter)).toEqual([
			{
				path: "/name/components",
				op: "replace",
				before: a.name?.components,
				after: [given],
			},
		]);
		expect(
			diffCards(card({ name: { full: "J" } }), card({ name: { full: "J", components: [] } })),
		).toEqual([{ path: "/name/components", op: "add", after: [] }]);
	});

	test("relatedTo is told uid by uid, then as an object", () => {
		const a = card({
			relatedTo: { "https://example.com/a": { relation: { friend: true } }, u2: {} },
		});
		const b = card({
			relatedTo: {
				"https://example.com/a": { relation: { friend: true, colleague: true } },
				u3: { relation: { child: true } },
			},
		});
		expect(diffCards(a, b)).toEqual([
			{
				path: "/relatedTo/https:~1~1example.com~1a/relation/colleague",
				op: "add",
				after: true,
			},
			{ path: "/relatedTo/u2", op: "remove", before: {} },
			{ path: "/relatedTo/u3", op: "add", after: { relation: { child: true } } },
		]);
	});

	test("localizations are told language by language, a PatchObject as one value", () => {
		const a = card({ localizations: { fr: { "name/full": "Jean" }, de: { kind: "org" } } });
		const b = card({ localizations: { fr: { "name/full": "Jeanne" }, ja: {} } });
		expect(diffCards(a, b)).toEqual([
			{
				path: "/localizations/fr",
				op: "replace",
				before: { "name/full": "Jean" },
				after: { "name/full": "Jeanne" },
			},
			{ path: "/localizations/de", op: "remove", before: { kind: "org" } },
			{ path: "/localizations/ja", op: "add", after: {} },
		]);
	});

	test("vCardProps is a multiset: an entry of B is placed after those of A", () => {
		const x: JCardProp = ["x-a", { group: "item1", type: "work" }, "text", "1"];
		const y: JCardProp = ["x-b", {}, "text", "2"];
		const z: JCardProp = ["x-c", {}, "text", ["3", "4"]];
		const w: JCardProp = ["x-d", {}, "unknown", "5"];
		const a = card({ vCardProps: [x, y, x, z] });
		const sameAsX: JCardProp = ["x-a", { type: "work", group: "item1" }, "text", "1"];
		const b = card({ vCardProps: [z, sameAsX, w, w] });
		expect(diffCards(a, b)).toEqual([
			{ path: "/vCardProps/1", op: "remove", before: y },
			{ path: "/vCardProps/2", op: "remove", before: x },
			{ path: "/vCardProps/4", op: "add", after: w },
			{ path: "/vCardProps/5", op: "add", after: w },
		]);
		expect(told(diffCards(card(), b))).toEqual([0, 1, 2, 3].map((i) => `add /vCardProps/${i}`));
		expect(diffCards(card({ vCardProps: [w] }), card({ vCardProps: [w, w, w] }))).toEqual([
			{ path: "/vCardProps/1", op: "add", after: w },
			{ path: "/vCardProps/2", op: "add", after: w },
		]);
	});

	test("a vCardProps entry of each side that is left, of one property, is that entry replaced", () => {
		const before: JCardProp = ["x-a", { pid: "1.1" }, "unknown", "1"];
		const after: JCardProp = ["X-A", {}, "unknown", "1"];
		const other: JCardProp = ["x-a", {}, "unknown", "2"];
		const kept: JCardProp = ["x-b", {}, "unknown", "3"];
		const gone: JCardProp = ["x-c", {}, "unknown", "4"];
		const fresh: JCardProp = ["x-d", {}, "unknown", "5"];
		const a = card({ vCardProps: [gone, before, kept, before] });
		const b = card({ vCardProps: [fresh, kept, other, after, other] });
		// First with first, whatever the case of the name; an add is where the merge puts it.
		expect(diffCards(a, b)).toEqual([
			{ path: "/vCardProps/0", op: "remove", before: gone },
			{ path: "/vCardProps/1", op: "replace", before, after: other },
			{ path: "/vCardProps/3", op: "replace", before, after },
			{ path: "/vCardProps/4", op: "add", after: fresh },
			{ path: "/vCardProps/7", op: "add", after: other },
		]);
		const merged = mergeCards(a, b).card?.vCardProps;
		expect([merged?.[4], merged?.[7]]).toEqual([fresh, other]);
		// The pointer of an entry of A covers what it became: no pointer has to name B.
		expect(told(diffCards(a, b, { ignore: ["/vCardProps/1", "/vCardProps/3"] }))).toEqual([
			"remove /vCardProps/0",
			"add /vCardProps/4",
			"add /vCardProps/7",
		]);
		expect(told(diffCards(b, a))).toEqual([
			"remove /vCardProps/0",
			"replace /vCardProps/2",
			"replace /vCardProps/3",
			"remove /vCardProps/4",
			"add /vCardProps/5",
		]);
	});

	test("an @type the schema implies is no difference", () => {
		const a = card({ anniversaries: { d1: { kind: "birth", date: { year: 1990 } } } });
		const b = card({
			anniversaries: {
				d1: {
					"@type": "Anniversary",
					kind: "birth",
					date: { "@type": "PartialDate", year: 1990 },
				},
			},
			name: { "@type": "Name", full: "J" },
		});
		expect(diffCards(a, b)).toEqual([{ path: "/name/full", op: "add", after: "J" }]);
	});

	test("an empty map, an empty vCardProps or an object with nothing in it is none", () => {
		const empty = card({
			phones: {},
			keywords: {},
			name: {},
			vCardProps: [],
			localizations: {},
		});
		expect(diffCards(empty, card())).toEqual([]);
		expect(diffCards(card(), empty)).toEqual([]);
		const a = card({ phones: { tel1: { number: "1", contexts: {}, features: {} } } });
		const b = card({ phones: { x: { number: "1", vCardParams: {} } } });
		expect(diffCards(a, b)).toEqual([]);
	});

	test("an Id or a key a prototype answers to is read as any other", () => {
		const a = card({
			phones: { constructor: { number: "1" }, toString: { number: "2" } },
			keywords: { constructor: true as const },
		});
		const b = card({
			phones: { valueOf: { number: "2" }, hasOwnProperty: { number: "3" } },
			keywords: { toString: true as const },
		});
		expect(diffCards(a, b)).toEqual([
			{ path: "/phones/constructor", op: "remove", before: { number: "1" } },
			{ path: "/phones/hasOwnProperty", op: "add", after: { number: "3" } },
			{ path: "/keywords/constructor", op: "remove", before: true },
			{ path: "/keywords/toString", op: "add", after: true },
		]);
	});
});

describe("what a diff leaves out, and what it leaves alone", () => {
	const a = card({
		updated: "2020-01-01T00:00:00Z",
		name: { full: "A" },
		phones: { tel1: { number: "1", label: "a" }, tel10: { number: "10", label: "a" } },
		notes: { note1: { note: "a" } },
	});
	const b = card({
		updated: "2021-01-01T00:00:00Z",
		name: { full: "B" },
		phones: { tel1: { number: "1", label: "b" }, tel10: { number: "10", label: "b" } },
		notes: { note1: { note: "a", created: "2020-01-01T00:00:00Z" } },
	});
	const ALL = [
		"replace /updated",
		"replace /name/full",
		"replace /phones/tel1/label",
		"replace /phones/tel10/label",
		"add /notes/note1/created",
	];

	test("`updated` by default, nothing when the list is empty", () => {
		expect(told(diffCards(a, b))).toEqual(ALL.slice(1));
		expect(told(diffCards(a, b, {}))).toEqual(ALL.slice(1));
		expect(told(diffCards(a, b, { ignore: [] }))).toEqual(ALL);
	});

	test("the whole record by default: a stored Card against the one a file has", () => {
		const stored = card({
			uid: "urn:uuid:1",
			created: "2020-01-01T00:00:00Z",
			updated: "2021-01-01T00:00:00Z",
			prodId: "store",
			name: { full: "A" },
		});
		const read = card({ version: "1.0", prodId: "phone", name: { full: "A" } });
		expect(diffCards(stored, read)).toEqual([]);
		expect(told(diffCards(stored, read, { ignore: [] })).sort()).toEqual([
			"remove /created",
			"remove /uid",
			"remove /updated",
			"replace /prodId",
			"replace /version",
		]);
	});

	test.each([
		[["/phones/tel1"], [0, 1, 3, 4]],
		[["/phones/tel1/label"], [0, 1, 3, 4]],
		[["/phones", "/name/full", "/updated"], [4]],
		[
			["/note", "/name/ful", "/phones/tel", "name", "/phones/tel1/label/"],
			[0, 1, 2, 3, 4],
		],
		[["/notes/note1/created/deeper"], [0, 1, 2, 3, 4]],
		[[""], []],
	])("a change at or under %j is left out, and no other", (ignore, kept) => {
		expect(told(diffCards(a, b, { ignore }))).toEqual(kept.map((index) => ALL[index]));
	});

	test("neither Card is changed, and a change holds the value of A itself", () => {
		const first = frozen(structuredClone(a));
		const second = frozen(card({ ...structuredClone(b), phones: { tel1: { number: "5" } } }));
		const text = JSON.stringify([first, second]);
		const changes = diffCards(first, second);
		expect(JSON.stringify([first, second])).toBe(text);
		const removed = changes.filter(({ op }) => op === "remove");
		expect(told(removed)).toEqual(["remove /phones/tel1", "remove /phones/tel10"]);
		for (const { path, before } of removed) expect(jsonPointer.get(first, path)).toBe(before);
	});
});
