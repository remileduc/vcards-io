import { type Card, parseCards, serializeCards, validateCard } from "@vcards-io/jscontact";
import { parseVCards, type VCard, type VProperty } from "@vcards-io/vcard";
import { describe, expect, test } from "vitest";
import { importVCards, vcardToJSContact } from "../src/index.js";
import { CARD, declined, vcard } from "./helpers/fixtures.js";

function parsed(...lines: string[]): VCard {
	const [card] = parseVCards(vcard(...lines)).cards;
	if (card === undefined) throw new Error("the card did not parse");
	return card;
}

const TYPE = "type";

function property(name: string, value: VProperty["value"]): VProperty {
	return { group: null, name, params: new Map(), value };
}

describe("vcardToJSContact", () => {
	test("refuses a card that is not 4.0", () => {
		for (const version of ["2.1", "3.0"] as const) {
			expect(() => vcardToJSContact({ version, properties: [] })).toThrow(RangeError);
		}
	});

	test("a card without a property is a Card and nothing more", () => {
		expect(vcardToJSContact({ version: "4.0", properties: [] })).toEqual({
			card: { "@type": "Card", version: "2.0" },
			issues: [],
		});
	});

	test("keeps what has no handler in vCardProps, in file order, and invents no uid", () => {
		const lines = ["GENDER:F", "FN:Jane Doe", "item1.X-FOO:bar", "XML:<a/>"];
		const { card, issues } = vcardToJSContact(parsed(...lines));
		expect(card).toEqual({
			"@type": "Card",
			version: "2.0",
			name: { full: "Jane Doe" },
			vCardProps: [
				["gender", {}, "text", ["F"]],
				["x-foo", { group: "item1" }, "unknown", "bar"],
				["xml", {}, "text", "<a/>"],
			],
		});
		expect(issues).toEqual([]);
	});

	test("keeps a property its handler cannot read, where it stood in the file", () => {
		const lines = [
			"X-A:1",
			"EMAIL;VALUE=uri:a",
			"KIND:thing",
			"TEL;VALUE=boolean:true",
			"X-B:2",
		];
		expect(vcardToJSContact(parsed(...lines))).toEqual({
			card: {
				"@type": "Card",
				version: "2.0",
				vCardProps: [
					["x-a", {}, "unknown", "1"],
					["email", {}, "uri", "a"],
					["kind", {}, "text", "thing"],
					["tel", {}, "boolean", true],
					["x-b", {}, "unknown", "2"],
				],
			},
			issues: [declined("EMAIL", 4), declined("KIND", 5), declined("TEL", 6)],
		});
	});

	test("keeps an empty property without a word: the Card misses nothing of it", () => {
		// A field left blank.
		const lines = ["ORG:", "ADR;TYPE=home:;;;;;;", "CATEGORIES:", "BDAY:"];
		const { card, issues } = vcardToJSContact(parsed(...lines));
		expect(card.vCardProps?.map(([name]) => name)).toEqual([
			"org",
			"adr",
			"categories",
			"bday",
		]);
		expect(issues).toEqual([]);
	});

	test("keeps no empty FN and no empty N: what a phone writes for a contact of no name", () => {
		const { card, issues } = vcardToJSContact(parsed("N:;;;;", "FN:", "TEL:1"));
		expect(card).toEqual({
			"@type": "Card",
			version: "2.0",
			phones: { tel1: { number: "1" } },
		});
		expect(
			issues.map(({ severity, code, property }) => ({ severity, code, property })),
		).toEqual([
			{ severity: "info", code: "empty-name-dropped", property: "N" },
			{ severity: "info", code: "empty-name-dropped", property: "FN" },
		]);
	});

	test("does not convert a property that says it is derived, with an info", () => {
		const { card, issues } = vcardToJSContact(
			parsed("FN;DERIVED=TRUE:Jane Doe", "X-FOO;DERIVED=true:1", "TEL;DERIVED=FALSE:2"),
		);
		expect(card).toEqual({
			"@type": "Card",
			version: "2.0",
			phones: { tel1: { number: "2", vCardParams: { derived: "FALSE" } } },
		});
		expect(issues).toEqual([
			{
				severity: "info",
				code: "derived-skipped",
				message: "FN says it is derived from the rest: not converted",
				line: 3,
				property: "FN",
			},
			{
				severity: "info",
				code: "derived-skipped",
				message: "X-FOO says it is derived from the rest: not converted",
				line: 4,
				property: "X-FOO",
			},
		]);
	});

	test("leaves its input as it was and gives the same Card twice", () => {
		const lines = ["N:Doe;Jane,Janet;;;", "X-FOO;TYPE=a,b:1", "TEL;TYPE=home,c,d:2", "END:"];
		const source = parsed(...lines);
		const before = structuredClone(source);
		const first = vcardToJSContact(source);
		expect(source).toEqual(before);
		expect(vcardToJSContact(source)).toEqual(first);
		// Copies, not the arrays of the model: editing the Card must not reach the vCard.
		const kept = first.card.vCardProps?.[0]?.[1]?.[TYPE];
		expect(kept).toEqual(["a", "b"]);
		expect(kept).not.toBe(source.properties[1]?.params.get("TYPE"));
		const left = Object.values(first.card.phones ?? {})[0]?.vCardParams?.[TYPE];
		expect(left).toEqual(["c", "d"]);
		expect(source.properties[2]?.params.get("TYPE")).toEqual(["home", "c", "d"]);
	});

	test("drops a stray BEGIN or END the reader kept, with an info", () => {
		const { card, issues } = vcardToJSContact(parsed("X-A:1", "END:", "BEGIN:"));
		expect(card.vCardProps).toEqual([["x-a", {}, "unknown", "1"]]);
		expect(issues).toEqual([
			{
				severity: "info",
				code: "begin-end-dropped",
				message: "END is no property of a card: dropped",
				line: 4,
				property: "END",
			},
			{
				severity: "info",
				code: "begin-end-dropped",
				message: "BEGIN is no property of a card: dropped",
				line: 5,
				property: "BEGIN",
			},
		]);
	});

	test("keeps a BEGIN or END that holds a value, as any other property", () => {
		const { card, issues } = vcardToJSContact(parsed("BEGIN:VCALENDAR", "END:VCALENDAR"));
		expect(card.vCardProps).toEqual([
			["begin", {}, "unknown", "VCALENDAR"],
			["end", {}, "unknown", "VCALENDAR"],
		]);
		expect(issues).toEqual([]);
	});

	// The same guard for the two places a parameter name becomes a key.
	test.each([
		["vCardProps", "X-FOO", (card: Card) => card.vCardProps?.[0]?.[1]],
		["vCardParams", "NOTE", (card: Card) => Object.values(card.notes ?? {})[0]?.vCardParams],
	])("drops a parameter %s cannot hold, with a warning", (_where, name, paramsOf) => {
		const line = `item1.${name};__PROTO__=1;GROUP=x;PREF=1:3`;
		const { card, issues } = vcardToJSContact(parsed(line, "item1.X-BAR:4"));
		const params = paramsOf(card);
		expect(params).toEqual({ pref: "1", group: "item1" });
		expect(Object.getPrototypeOf(params)).toBe(Object.prototype);
		expect(issues).toEqual([
			{
				severity: "warning",
				code: "parameter-dropped",
				message:
					'Parameter "__PROTO__" dropped with its value "1": a Card keeps no key named __proto__ or longer than 255 characters in a path',
				line: 3,
				property: `item1.${name}`,
			},
			{
				severity: "warning",
				code: "parameter-dropped",
				message:
					'Parameter "GROUP" dropped with its value "x": jCard keeps the group of the property under that name',
				line: 3,
				property: `item1.${name}`,
			},
		]);
		expect(validateCard(card).issues).toEqual([]);
	});

	test("keeps a parameter name of 255 characters and drops a longer one", () => {
		const longest = `X-${"A".repeat(253)}`;
		const source: VCard = {
			version: "4.0",
			properties: [
				{
					...property("TEL", { kind: "text", value: "1" }),
					params: new Map([[longest, ["a"]]]),
				},
				{
					...property("TEL", { kind: "text", value: "2" }),
					params: new Map([[`${longest}Y`, ["b"]]]),
				},
			],
		};
		const { card, issues } = vcardToJSContact(source);
		expect(card.phones).toEqual({
			tel1: { number: "1", vCardParams: { [longest.toLowerCase()]: "a" } },
			tel2: { number: "2" },
		});
		expect(issues.map((issue) => issue.code)).toEqual(["parameter-dropped"]);
		// The name is quoted cut short: a megabyte of name is not a megabyte of message.
		expect(issues[0]?.message.length).toBeLessThan(200);
		expect(validateCard(card).issues).toEqual([]);
	});

	test("two keys of the input in one path are a Card the backup reads back", () => {
		// The worst of each: every character is escaped in the path the validator measures.
		const name = "~".repeat(127);
		const value = "/".repeat(127);
		const { cards, issues } = importVCards(
			vcard("FN:A", `RELATED;${name}=1;VALUE=text:${value}`),
		);
		expect(issues).toEqual([]);
		expect(cards[0]?.relatedTo).toEqual({ [value]: { vCardParams: { [name]: "1" } } });
		const restored = parseCards(serializeCards(cards));
		expect(restored.issues).toEqual([]);
		expect(restored.cards).toEqual(cards);
		expect(validateCard(cards[0]).issues).toEqual([]);
		// One character more in either and it is no key: the property, or the parameter, pays.
		const longer = importVCards(vcard(`RELATED;${name}~=1;VALUE=text:${value}/`));
		expect(longer.cards[0]?.relatedTo).toBeUndefined();
		expect(longer.cards[0]?.vCardProps).toEqual([["related", {}, "text", `${value}/`]]);
		expect(longer.issues.map((issue) => issue.code)).toEqual([
			"parameter-dropped",
			"not-converted",
		]);
	});

	test("a name the reader accepts and no Card can hold costs the parameter, not the Card", () => {
		const { cards, issues } = importVCards(vcard(`TEL;X-${"A".repeat(1100)}=1:3`));
		expect(cards[0]?.phones).toEqual({ tel1: { number: "3" } });
		expect(issues.map((issue) => issue.code)).toEqual(["parameter-dropped"]);
	});

	test("says where the validator refuses the result, and still returns it", () => {
		const { card, issues } = vcardToJSContact({
			version: "4.0",
			properties: [
				property("FN", { kind: "text", value: "A" }),
				property("X-N", { kind: "float", value: Number.NaN }),
			],
		});
		expect(card.name).toEqual({ full: "A" });
		expect(card.vCardProps).toHaveLength(1);
		expect(issues).toEqual([
			{
				severity: "error",
				code: "card-invalid",
				message:
					"The converted Card is not valid (value-not-json): A Card holds JSON values only, found the number NaN",
				path: "/vCardProps/0/3",
			},
		]);
	});

	test("cuts a card that makes more than a Card holds after the last property that fits", () => {
		const lines = Array.from({ length: 30_000 }, (_, i) => `X-A:${i}`);
		const { card, issues } = vcardToJSContact(parsed("FN:A", ...lines));
		expect(validateCard(card).issues).toEqual([]);
		// Five values for the Card and its name, five for each property kept: 100 000 in all.
		expect(card.name).toEqual({ full: "A" });
		expect(card.vCardProps).toHaveLength(19_999);
		expect(card.vCardProps?.at(-1)).toEqual(["x-a", {}, "unknown", "19998"]);
		expect(issues).toEqual([
			{
				severity: "error",
				code: "card-truncated",
				message:
					"The card is too large for one Card (More than 100000 values in one Card): the last 10001 of its 30001 properties are dropped",
				line: 20_003,
				property: "X-A",
			},
		]);
	});

	test("cuts before a property that is too large by itself, and keeps what came first", () => {
		const long = `CATEGORIES:${Array.from({ length: 100_001 }, (_, i) => i).join(",")}`;
		const { card, issues } = vcardToJSContact(parsed("TEL:1", long, "TEL:2"));
		expect(card).toEqual({ ...CARD, phones: { tel1: { number: "1" } } });
		expect(issues).toMatchObject([{ code: "card-truncated", property: "CATEGORIES" }]);
		const first = vcardToJSContact(parsed(long, "TEL:2"));
		expect(first.card).toEqual(CARD);
		expect(first.issues).toMatchObject([{ code: "card-truncated", line: 3 }]);
	});

	test("a card that just fits is whole and says nothing", () => {
		const lines = Array.from({ length: 19_999 }, (_, i) => `X-A:${i}`);
		const { card, issues } = vcardToJSContact(parsed("FN:A", ...lines));
		expect(card.vCardProps).toHaveLength(19_999);
		expect(issues).toEqual([]);
	});

	test("caps its issues per code, as the reader does", () => {
		const lines = Array.from({ length: 1500 }, () => "TEL;__PROTO__=1:3");
		const [card] = importVCards(vcard(...lines)).cards;
		const { issues } = vcardToJSContact(parsed(...lines));
		expect(Object.keys(card?.phones ?? {})).toHaveLength(1500);
		expect(issues).toHaveLength(1001);
		expect(issues.at(-1)).toMatchObject({ code: "issues-truncated", line: 1003 });
	});
});
