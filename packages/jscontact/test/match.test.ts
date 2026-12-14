import { describe, expect, test } from "vitest";
import {
	type Card,
	diffCardSets,
	diffCards,
	MATCH_EVIDENCE,
	type MatchEvidence,
	type MatchResult,
	matchCardSets,
	WEAK_EVIDENCE,
} from "../src/index.js";
import { card, frozen, numbered } from "./helpers/card-cases.js";

/** A contact as a phone exports it: a name, numbers, addresses, each under the Id of its place. */
function contact(
	full?: string,
	phones: readonly string[] = [],
	emails: readonly string[] = [],
	more: Partial<Card> = {},
): Card {
	return card({
		...(full === undefined ? {} : { name: { full } }),
		...(phones.length === 0
			? {}
			: {
					phones: numbered(
						"tel",
						phones.map((number) => ({ number })),
					),
				}),
		...(emails.length === 0
			? {}
			: {
					emails: numbered(
						"email",
						emails.map((address) => ({ address })),
					),
				}),
		...more,
	});
}

const NONE: MatchResult = { pairs: [], onlyA: [], onlyB: [], ambiguous: [] };
const note = (text: string): Partial<Card> => ({ notes: { note1: { note: text } } });

const ANN = contact("Ann Lee", ["+33 6 12 34 56 78"]);
const BOB = contact("Bob Ray", ["01 23 45"], ["bob@example.com"]);

describe("one edit between two backups (docs/plan.md, Tests of the matching)", () => {
	test("none: `exact`, `uid` where a card has one, cards of one name each with its copy", () => {
		const set = [
			ANN,
			{ ...BOB, uid: "urn:uuid:1" },
			contact("Ann Lee", ["555"]),
			contact("Ann Lee"),
		];
		expect(matchCardSets(set, structuredClone(set))).toEqual({
			...NONE,
			pairs: [
				{ a: 0, b: 0, by: "exact" },
				{ a: 1, b: 1, by: "uid" },
				{ a: 2, b: 2, by: "exact" },
				{ a: 3, b: 3, by: "exact" },
			],
		});
	});

	test("a nickname, a note or a photo added: `exact`, and the diff tells the change", () => {
		const photo = { kind: "photo", uri: "data:image/png;base64,AAAA" } as const;
		const edited = {
			...ANN,
			nicknames: { nick1: { name: "Annie" } },
			media: { photo1: photo },
		};
		expect(diffCardSets([ANN, BOB], [{ ...BOB, ...note("Plays chess") }, edited])).toEqual({
			...NONE,
			pairs: [
				{
					a: 0,
					b: 1,
					by: "exact",
					changes: [
						{ path: "/nicknames/nick1", op: "add", after: { name: "Annie" } },
						{ path: "/media/photo1", op: "add", after: photo },
					],
				},
				{
					a: 1,
					b: 0,
					by: "exact",
					changes: [{ path: "/notes/note1", op: "add", after: { note: "Plays chess" } }],
				},
			],
		});
	});

	test("a phone and an email added: `name+id`", () => {
		const edited = contact("Ann Lee", ["+33 6 12 34 56 78", "555"], ["ann@example.com"]);
		expect(matchCardSets([ANN], [edited])).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "name+id" }],
		});
	});

	test("the only number replaced: `name`, and `name+id` when an email stays", () => {
		expect(matchCardSets([ANN], [contact("Ann Lee", ["555"])])).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "name" }],
		});
		expect(matchCardSets([BOB], [contact("Bob Ray", ["555"], ["bob@example.com"])])).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "name+id" }],
		});
	});

	test("renamed, the numbers kept: `id`", () => {
		expect(matchCardSets([ANN], [contact("Ann Ray", ["+33 6 12 34 56 78"])])).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "id" }],
		});
	});

	test("renamed and the number replaced: no pair, and `id` when an email stays", () => {
		expect(matchCardSets([ANN], [contact("Ann Ray", ["555"])])).toEqual({
			...NONE,
			onlyA: [0],
			onlyB: [0],
		});
		expect(matchCardSets([BOB], [contact("Rob Ray", ["555"], ["bob@example.com"])])).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "id" }],
		});
	});

	test("a phone added to a card that has only a name: `name`, a weak pair", () => {
		expect(matchCardSets([contact("Ann Lee")], [ANN])).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "name" }],
		});
	});

	test("one of two cards of the same name edited: the other `exact`, this one `name+id`", () => {
		const [first, second] = [contact("Ann Lee", ["111"]), contact("Ann Lee", ["222"])];
		const edited = contact("Ann Lee", ["222", "333"]);
		expect(matchCardSets([first, second], [edited, first])).toEqual({
			...NONE,
			pairs: [
				{ a: 0, b: 1, by: "exact" },
				{ a: 1, b: 0, by: "name+id" },
			],
		});
		// The same of two cards that have one number: the copy left as it was takes one of them.
		expect(matchCardSets([first, first], [contact("Ann Lee", ["111", "333"]), first])).toEqual({
			...NONE,
			pairs: [
				{ a: 0, b: 1, by: "exact" },
				{ a: 1, b: 0, by: "name+id" },
			],
		});
	});

	test("one card deleted, one added: `onlyA`, `onlyB`", () => {
		const added = contact("Cy Fox", ["999"]);
		expect(matchCardSets([ANN, BOB], [added, ANN])).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 1, by: "exact" }],
			onlyA: [1],
			onlyB: [0],
		});
	});

	test("one twin deleted, the other edited: the three are one ambiguous group", () => {
		const edited = contact("Ann Lee", ["+33 6 12 34 56 78"], ["ann@example.com"]);
		expect(matchCardSets([ANN, ANN], [edited])).toEqual({
			...NONE,
			ambiguous: [{ a: [0, 1], b: [0] }],
		});
	});

	test("a card with no key at all, twice: `exact` with an equal Card", () => {
		const bare = [card(), card(note("no name, no number")), card({ addresses: {} })];
		expect(matchCardSets(bare, structuredClone(bare))).toEqual({
			...NONE,
			pairs: [
				{ a: 0, b: 0, by: "exact" },
				{ a: 1, b: 1, by: "exact" },
				{ a: 2, b: 2, by: "exact" },
			],
		});
		// The record does not count: a stored card against the same one of a file.
		const stored = { ...card(note("x")), uid: "urn:uuid:1", updated: "2026-01-01T00:00:00Z" };
		expect(matchCardSets([stored], [card(note("x"))])).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "exact" }],
		});
	});

	test("a card with no key at all, edited: nothing says the two are one contact", () => {
		const [x, y, z] = [card(note("x")), card(note("y")), card(note("z"))];
		expect(matchCardSets([x], [y])).toEqual({ ...NONE, onlyA: [0], onlyB: [0] });
		// Those that are not equal are not paired in input order, as twins are.
		expect(matchCardSets([x, y], [y, z])).toEqual({
			...NONE,
			pairs: [{ a: 1, b: 0, by: "exact" }],
			onlyA: [0],
			onlyB: [1],
		});
	});

	test("a card with no key at all, under other Ids: no equal Card, the Ids count", () => {
		const [paris, lyon] = [{ full: "Paris" }, { full: "Lyon" }];
		const a = card({ addresses: { adr1: paris, adr2: lyon } });
		const b = card({ addresses: { adr1: lyon, adr2: paris } });
		expect(diffCards(a, b)).toEqual([]);
		expect(matchCardSets([a], [b])).toEqual({ ...NONE, onlyA: [0], onlyB: [0] });
	});
});

describe("the name of a card", () => {
	const byName = (a: Card, b: Card): MatchResult => matchCardSets([a], [b]);
	const PAIRED: MatchResult = { ...NONE, pairs: [{ a: 0, b: 0, by: "name" }] };
	const APART: MatchResult = { ...NONE, onlyA: [0], onlyB: [0] };

	test("is compared in NFC, without case, its white space collapsed", () => {
		const composed = contact("  Zoë\tLEE ", ["111"]);
		const decomposed = contact("zoë lee", ["222"]);
		expect(byName(composed, decomposed)).toEqual(PAIRED);
		expect(byName(composed, contact("zoe lee", ["222"]))).toEqual(APART);
	});

	test("is the line of the contact list: a nickname, an organization, a job title", () => {
		const phones = { tel1: { number: "111" } };
		const named = (full: string) => contact(full, ["222"]);
		expect(
			byName(card({ nicknames: { n1: { name: "Annie" } }, phones }), named("annie")),
		).toEqual(PAIRED);
		expect(
			byName(card({ organizations: { o1: { name: "ACME" } }, phones }), named("Acme")),
		).toEqual(PAIRED);
		expect(
			byName(card({ titles: { t1: { name: "Editor" } }, phones }), named("editor")),
		).toEqual(PAIRED);
	});

	test("is not a line read from a phone number or an email address", () => {
		expect(byName(contact(undefined, ["111"]), contact("111", ["222"]))).toEqual(APART);
		expect(
			byName(
				contact(undefined, [], ["ann@example.com"]),
				contact("ann@example.com", ["222"]),
			),
		).toEqual(APART);
	});

	test("may be the text a card without a name shows", () => {
		expect(byName(contact("(no name)", ["111"]), contact("(no name)", ["222"]))).toEqual(
			PAIRED,
		);
		expect(byName(card(), contact("(no name)"))).toEqual(APART);
	});

	test("goes before a number another name has", () => {
		const cards = [contact("Ann Lee", ["222"]), contact("Bea Roy", ["111"])];
		expect(matchCardSets([contact("Ann Lee", ["111"])], cards)).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "name" }],
			onlyB: [1],
		});
	});
});

describe("the phones and emails of a card", () => {
	const byId = (a: Card, b: Card): MatchResult => matchCardSets([a], [b]);
	const PAIRED: MatchResult = { ...NONE, pairs: [{ a: 0, b: 0, by: "id" }] };
	const APART: MatchResult = { ...NONE, onlyA: [0], onlyB: [0] };
	const ann = (...phones: string[]) => contact("Ann", phones);
	const bea = (...phones: string[]) => contact("Bea", phones);

	test("a number is what it dials: no `tel:`, no separators", () => {
		expect(byId(ann("+33 (0)6-12.34"), bea("tel:+33061234"))).toEqual(PAIRED);
		expect(byId(ann("+33 6 12 34"), bea("+33 6 12 35"))).toEqual(APART);
	});

	test("its letters, `*` and `#` count, without case", () => {
		expect(byId(ann("1-800-FLOWERS"), bea("1 800 flowers"))).toEqual(PAIRED);
		expect(byId(ann("1-800-FLOWERS"), bea("1-800"))).toEqual(APART);
		expect(byId(ann("*100#"), bea("#100#"))).toEqual(APART);
	});

	test("a number without a digit is no key", () => {
		expect(byId(ann("sip:ann"), bea("sip:ann"))).toEqual(APART);
	});

	test("a digit of any script is one: two numbers of one name are no `exact` pair", () => {
		expect(byId(ann("٠٦ ١٢"), bea("٠٦١٢"))).toEqual(PAIRED);
		expect(byId(ann("٠٦١٢"), ann("٠٧٩٩"))).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "name" }],
		});
	});

	test("an address is compared trimmed and without case", () => {
		const [a, b] = [
			contact("Ann", [], [" Ann@Example.COM "]),
			contact("Bea", [], ["ann@example.com"]),
		];
		expect(byId(a, b)).toEqual(PAIRED);
		expect(byId(a, contact("Bea", [], ["ann@example.org"]))).toEqual(APART);
	});

	test("a number and an address of the same text are two keys", () => {
		expect(byId(ann("123"), contact("Bea", [], ["123"]))).toEqual(APART);
	});

	test("the same number twice in a card is one key: `exact` with the card that has it once", () => {
		expect(matchCardSets([ann("12 34", "1234")], [ann("1234")])).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "exact" }],
		});
	});

	test("a blank address is no key", () => {
		expect(byId(contact("Ann", [], [""]), contact("Bea", [], ["  "]))).toEqual(APART);
	});

	test("no text makes the keys of two cards meet: a name and an address are never joined", () => {
		// "a" with "b mailto:c" against "a mailto:b" with "c": the same text once put end to end.
		const [a, b] = [contact("a", [], ["b mailto:c"]), contact("a mailto:b", [], ["c"])];
		expect(byId(a, b)).toEqual(APART);
		// A name that reads as a name and the token of a number: tokens are counted from 1.
		const tokens = ["x 1", "x 2", "x 3"].map((full) => contact(full));
		expect(matchCardSets([contact("x", ["111"])], tokens)).toEqual({
			...NONE,
			onlyA: [0],
			onlyB: [0, 1, 2],
		});
		// One address that reads as two is not the two.
		const [one, two] = [contact("x", [], ["a mailto:b"]), contact("x", [], ["a", "b"])];
		expect(matchCardSets([one], [two])).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "name" }],
		});
	});

	test("the order of the numbers of a card does not count", () => {
		expect(matchCardSets([ann("111", "222")], [ann("222", "111")])).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "exact" }],
		});
	});

	test("`exact` takes every key: one number more is `name+id`, one name less is `id`", () => {
		expect(matchCardSets([ann("111", "222")], [ann("111")])).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "name+id" }],
		});
		expect(matchCardSets([ann("111")], [contact(undefined, ["111"])])).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "id" }],
		});
		// No name on both sides is the same name.
		expect(matchCardSets([contact(undefined, ["111"])], [contact(undefined, ["111"])])).toEqual(
			{
				...NONE,
				pairs: [{ a: 0, b: 0, by: "exact" }],
			},
		);
	});
});

describe("the `uid` pass", () => {
	const withUid = (uid: string, properties: Card): Card => ({ ...properties, uid });

	test("pairs two cards that share nothing else, before any other evidence", () => {
		const a = [withUid("u1", ANN), withUid("u2", BOB)];
		const b = [withUid("u2", ANN), withUid("u1", contact("Cy Fox", ["999"]))];
		expect(matchCardSets(a, b)).toEqual({
			...NONE,
			pairs: [
				{ a: 0, b: 1, by: "uid" },
				{ a: 1, b: 0, by: "uid" },
			],
		});
	});

	test("a `uid` two cards of a side have pairs none: they go by the rest", () => {
		const a = [withUid("u1", ANN), withUid("u1", BOB)];
		expect(matchCardSets(a, [withUid("u1", BOB), withUid("u1", ANN)])).toEqual({
			...NONE,
			pairs: [
				{ a: 0, b: 1, by: "exact" },
				{ a: 1, b: 0, by: "exact" },
			],
		});
		// A card of that `uid` on the other side is no pair either, even alone there.
		expect(matchCardSets(a, [withUid("u1", contact("Cy Fox", ["999"]))])).toEqual({
			...NONE,
			ambiguous: [{ a: [0, 1], b: [0] }],
		});
	});

	test("an empty `uid` is none", () => {
		expect(matchCardSets([withUid("", ANN)], [withUid("", BOB)])).toEqual({
			...NONE,
			onlyA: [0],
			onlyB: [0],
		});
	});
});

describe("several candidates", () => {
	test("a pass pairs two cards only when each is the other's one candidate", () => {
		const both = contact("Ann Lee", ["111", "222"]);
		const halves = [contact("Ann Lee", ["111"]), contact("Ann Lee", ["222"])];
		expect(matchCardSets([both], halves)).toEqual({
			...NONE,
			ambiguous: [{ a: [0], b: [0, 1] }],
		});
		// The same from the other side: the one candidate of a card may have two itself.
		expect(matchCardSets(halves, [both])).toEqual({
			...NONE,
			ambiguous: [{ a: [0, 1], b: [0] }],
		});
	});

	test("each group has its cards in the order of their set, the groups in the order of A", () => {
		const a = [contact("Ann Lee", ["111"]), contact("Bea Roy", ["777"])];
		const b = [
			contact("Cy Fox", ["777"]),
			contact("Ann Lee", ["222"]),
			contact("Di Paz", ["777"]),
			contact("Ann Lee", ["333"]),
		];
		expect(matchCardSets(a, b)).toEqual({
			...NONE,
			ambiguous: [
				{ a: [0], b: [1, 3] },
				{ a: [1], b: [0, 2] },
			],
		});
	});

	test("the candidates are among the cards left: a card paired is none", () => {
		const a = [contact("Ann Lee", ["111"]), contact("Ann Lee", ["222"])];
		const b = [contact("Ann Lee", ["111"])];
		expect(matchCardSets(a, b)).toEqual({
			...NONE,
			pairs: [{ a: 0, b: 0, by: "exact" }],
			onlyA: [1],
		});
	});

	test("a pass runs once: a card whose rival a later pass paired is a group with the other", () => {
		const a = [contact("Ann Lee", ["111"]), contact("Cy Fox", ["333"])];
		const b = [contact("Ann Lee", ["222"]), contact("Ann Lee", ["333"])];
		expect(matchCardSets(a, b)).toEqual({
			...NONE,
			pairs: [{ a: 1, b: 1, by: "id" }],
			ambiguous: [{ a: [0], b: [0] }],
		});
	});

	test("a group has every candidate, however many, whatever key each was found by", () => {
		const shared = Array.from({ length: 12 }, (_, at) => contact(`Number ${at}`, ["111"]));
		expect(matchCardSets([contact("Ann Lee", ["111"])], shared)).toEqual({
			...NONE,
			ambiguous: [{ a: [0], b: [...shared.keys()] }],
		});
		const others = Array.from({ length: 12 }, (_, at) => contact(`Other ${at}`, [`9${at}`]));
		const b = others.with(11, contact("Bea Roy", ["111"])).with(2, contact("Cy Fox", ["222"]));
		const { ambiguous } = matchCardSets([contact("Ann Lee", ["111", "222"])], b);
		expect(ambiguous).toEqual([{ a: [0], b: [2, 11] }]);
	});

	test("a card that is a candidate of two joins them: not each of A may be each of B", () => {
		const a = [
			contact("Ann Lee", ["111"]),
			contact("Cy Fox", ["333"]),
			contact("Di Paz", ["333"]),
		];
		// The second is the namesake of one card and has the number of two others.
		const b = [contact("Ann Lee", ["222"]), contact("Ann Lee", ["333"])];
		expect(matchCardSets(a, b)).toEqual({ ...NONE, ambiguous: [{ a: [0, 1, 2], b: [0, 1] }] });
		expect(matchCardSets(b, a)).toEqual({ ...NONE, ambiguous: [{ a: [0, 1], b: [0, 1, 2] }] });
	});

	test("every holder of a number a card has is its candidate, one with namesakes too", () => {
		const a = [
			contact("Ann Lee", ["1"]),
			contact("Ann Lee", ["2"]),
			contact("Bea Roy", ["3"]),
			contact("Bea Roy", ["4"]),
			contact("Cy Fox", ["333"]),
		];
		// Each has two namesakes; the last card of A has the number of both and no namesake.
		const b = [contact("Ann Lee", ["333"]), contact("Bea Roy", ["333"])];
		expect(matchCardSets(a, b)).toEqual({
			...NONE,
			ambiguous: [{ a: [0, 1, 2, 3, 4], b: [0, 1] }],
		});
		expect(matchCardSets(a.slice(0, 4), b).ambiguous).toEqual([
			{ a: [0, 1], b: [0] },
			{ a: [2, 3], b: [1] },
		]);
	});

	test("a card is joined by its strongest evidence only: a number shared besides joins none", () => {
		const a = [contact("Ann Lee", ["111", "900"]), contact("Bea Roy", ["444"])];
		const b = [
			contact("Ann Lee", ["111", "222"]),
			contact("Ann Lee", ["111", "333"]),
			contact("Bea Roy", ["444", "900"]),
			contact("Bea Roy", ["444", "555"]),
		];
		expect(matchCardSets(a, b)).toEqual({
			...NONE,
			ambiguous: [
				{ a: [0], b: [0, 1] },
				{ a: [1], b: [2, 3] },
			],
		});
	});
});

describe("one contact imported twice: several cards of one name, phones and emails", () => {
	const plain = contact("Ann Lee", ["111"]);
	const noted = (text: string): Card => ({ ...plain, ...note(text) });

	test("each goes first with a Card equal to it, whatever the order of the two sets", () => {
		const expected: MatchResult = {
			...NONE,
			pairs: [
				{ a: 0, b: 1, by: "exact" },
				{ a: 1, b: 0, by: "exact" },
			],
		};
		expect(matchCardSets([plain, noted("x")], [noted("x"), plain])).toEqual(expected);
		expect(matchCardSets([noted("x"), plain], [plain, noted("x")])).toEqual(expected);
	});

	test("the record does not count: a store against a file that has no `uid`", () => {
		const stored = [
			{ ...noted("x"), uid: "urn:uuid:1", updated: "2026-01-01T00:00:00Z", prodId: "store" },
			{ ...noted("y"), uid: "urn:uuid:2", updated: "2026-02-02T00:00:00Z" },
		];
		const imported = [
			{ ...noted("y"), updated: "2026-03-03T00:00:00Z", created: "2020-01-01T00:00:00Z" },
			{ ...noted("x"), prodId: "phone" },
		];
		expect(matchCardSets(stored, imported)).toEqual({
			...NONE,
			pairs: [
				{ a: 0, b: 1, by: "exact" },
				{ a: 1, b: 0, by: "exact" },
			],
		});
	});

	test("equal is as the diff reads it: the order of keys and an empty map do not count", () => {
		const rewritten: Card = { notes: { note1: { note: "x" } }, ...plain, addresses: {} };
		expect(matchCardSets([plain, noted("x")], [rewritten, plain])).toEqual({
			...NONE,
			pairs: [
				{ a: 0, b: 1, by: "exact" },
				{ a: 1, b: 0, by: "exact" },
			],
		});
	});

	test("then the rest in input order, as many as both sides have", () => {
		const a = [noted("one"), noted("two"), noted("three"), noted("four")];
		const b = [noted("five"), noted("three"), noted("six")];
		expect(matchCardSets(a, b)).toEqual({
			...NONE,
			pairs: [
				{ a: 0, b: 0, by: "exact" },
				{ a: 1, b: 2, by: "exact" },
				{ a: 2, b: 1, by: "exact" },
			],
			onlyA: [3],
		});
		expect(matchCardSets(b, a)).toEqual({
			...NONE,
			pairs: [
				{ a: 0, b: 0, by: "exact" },
				{ a: 1, b: 2, by: "exact" },
				{ a: 2, b: 1, by: "exact" },
			],
			onlyB: [3],
		});
	});

	test("only `exact` does it: twins that gained a number are ambiguous", () => {
		const grown = contact("Ann Lee", ["111", "222"]);
		const { pairs, ambiguous } = matchCardSets([plain, plain], [grown, grown]);
		expect(pairs).toEqual([]);
		expect(ambiguous).toEqual([{ a: [0, 1], b: [0, 1] }]);
	});
});

describe("the result", () => {
	test("the evidence is listed strongest first", () => {
		expect(MATCH_EVIDENCE).toEqual(["uid", "exact", "name+id", "name", "id"]);
	});

	test("the weak evidence is the last passes: what two contacts may share", () => {
		expect(WEAK_EVIDENCE).toEqual(MATCH_EVIDENCE.slice(-2));
	});

	test("the pairs come in the order of the first set, whatever pass made each", () => {
		const a = [
			contact("Ann Lee", ["111"]),
			contact("Bea Roy", ["222"]),
			contact("Cy Fox", ["333"]),
			{ ...contact("Di Paz", ["444"]), uid: "u1" },
			contact("Eve Orr", ["555"]),
		];
		const b = [
			{ ...contact("Di Paz-Orr", ["000"]), uid: "u1" },
			contact("Eve Orr", ["555", "556"]),
			contact("Cy Fox", ["999"]),
			contact("Bea Poe", ["222"]),
			contact("Ann Lee", ["111"]),
			contact("Flo Nye", ["666"]),
		];
		expect(matchCardSets(a, b)).toEqual({
			pairs: [
				{ a: 0, b: 4, by: "exact" },
				{ a: 1, b: 3, by: "id" },
				{ a: 2, b: 2, by: "name" },
				{ a: 3, b: 0, by: "uid" },
				{ a: 4, b: 1, by: "name+id" },
			],
			onlyA: [],
			onlyB: [5],
			ambiguous: [],
		});
	});

	test("an empty set pairs nothing", () => {
		expect(matchCardSets([], [])).toEqual(NONE);
		expect(matchCardSets([ANN, BOB], [])).toEqual({ ...NONE, onlyA: [0, 1] });
		expect(matchCardSets([], [ANN, BOB])).toEqual({ ...NONE, onlyB: [0, 1] });
	});

	test("neither set nor any Card is changed", () => {
		const a = frozen([ANN, ANN, { ...BOB, uid: "u1" }].map((each) => structuredClone(each)));
		const b = frozen([contact("Ann Lee", ["555"]), ANN].map((each) => structuredClone(each)));
		expect(diffCardSets(a, b).pairs).toHaveLength(2);
	});
});

describe("diffCardSets", () => {
	const old: Card = { ...contact("Ann Lee", ["111"]), updated: "2026-01-01T00:00:00Z" };
	const recent: Card = { ...contact("Ann Lee", ["111", "222"]), updated: "2026-02-02T00:00:00Z" };

	test("is the match, each pair with the changes of `diffCards`", () => {
		const [a, b] = [
			[old, BOB, contact("Cy Fox")],
			[BOB, recent, contact("Di Paz")],
		];
		expect(diffCardSets(a, b)).toEqual({
			pairs: [
				{ a: 0, b: 1, by: "name+id", changes: diffCards(old, recent) },
				{ a: 1, b: 0, by: "exact", changes: [] },
			],
			onlyA: [2],
			onlyB: [2],
			ambiguous: [],
		});
		expect(diffCards(old, recent)).toEqual([
			{ path: "/phones/tel2", op: "add", after: { number: "222" } },
		]);
	});

	test("passes its options on: `ignore` replaces the default", () => {
		const [pair] = diffCardSets([old], [recent], { ignore: ["/phones"] }).pairs;
		expect(pair?.changes).toEqual([
			{
				path: "/updated",
				op: "replace",
				before: "2026-01-01T00:00:00Z",
				after: "2026-02-02T00:00:00Z",
			},
		]);
	});
});

describe("sets made to be slow", () => {
	test("100 000 cards that share one number under as many names: one group, in time", () => {
		const named = (tag: string): Card[] =>
			Array.from({ length: 50_000 }, (_, at) => contact(`${tag} ${at}`, ["111"]));
		const [a, b] = [named("a"), named("b")];
		const start = performance.now();
		const { ambiguous } = matchCardSets(a, b);
		expect(performance.now() - start).toBeLessThan(10_000);
		expect(ambiguous).toHaveLength(1);
		expect(ambiguous[0]?.a).toEqual([...a.keys()]);
		expect(ambiguous[0]?.b).toEqual([...b.keys()]);
	});

	test("40 000 equal cards against as many: each with one of them, in time", () => {
		const twins = Array.from({ length: 40_000 }, () => ANN);
		const start = performance.now();
		const { pairs } = matchCardSets(twins, twins);
		expect(performance.now() - start).toBeLessThan(10_000);
		expect(pairs).toHaveLength(40_000);
	});

	// A `Map` keyed by such texts is one chain: V8 hashes them by their length alone.
	const long = (at: number): string => `${"x".repeat(17_000)}${String(at).padStart(6, "0")}`;

	test("keys of one length past 16 383 characters: a uid, a name, an address", () => {
		const sets: [MatchEvidence, (at: number) => Card][] = [
			["uid", (at) => card({ uid: long(at) })],
			["exact", (at) => contact(long(at))],
			["exact", (at) => contact(undefined, [], [long(at)])],
		];
		for (const [by, make] of sets) {
			const cards = Array.from({ length: 2000 }, (_, at) => make(at));
			const start = performance.now();
			const { pairs } = matchCardSets(cards, cards);
			expect(performance.now() - start).toBeLessThan(5000);
			expect(pairs).toEqual(cards.map((_, at) => ({ a: at, b: at, by })));
		}
	});

	test("twins that differ by a note of that length", () => {
		const twins = Array.from({ length: 3000 }, (_, at) => ({ ...ANN, ...note(long(at)) }));
		const start = performance.now();
		const { pairs } = matchCardSets(twins, twins.toReversed());
		expect(performance.now() - start).toBeLessThan(5000);
		expect(pairs.every((pair) => pair.a + pair.b === 2999 && pair.by === "exact")).toBe(true);
		expect(pairs).toHaveLength(3000);
	});
});
