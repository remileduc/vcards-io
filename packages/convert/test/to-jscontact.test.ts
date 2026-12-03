import { validateCard } from "@vcards-io/jscontact";
import { parseVCards, type VCard, type VProperty } from "@vcards-io/vcard";
import { describe, expect, test } from "vitest";
import { importVCards, vcardToJSContact } from "../src/index.js";
import { vcard } from "./helpers/fixtures.js";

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

	test("keeps every property in vCardProps, in file order, and invents no uid", () => {
		const { card, issues } = vcardToJSContact(parsed("FN:Jane Doe", "item1.TEL:+1 555 0100"));
		expect(card).toEqual({
			"@type": "Card",
			version: "2.0",
			vCardProps: [
				["fn", {}, "text", "Jane Doe"],
				["tel", { group: "item1" }, "text", "+1 555 0100"],
			],
		});
		expect(issues).toEqual([]);
	});

	test("leaves its input as it was and gives the same Card twice", () => {
		const source = parsed("N:Doe;Jane,Janet;;;", "TEL;TYPE=home,work:1", "END:");
		const before = structuredClone(source);
		const first = vcardToJSContact(source);
		expect(source).toEqual(before);
		expect(vcardToJSContact(source)).toEqual(first);
		// A copy, not the arrays of the model: editing the Card must not reach the vCard.
		const types = first.card.vCardProps?.[1]?.[1]?.[TYPE];
		expect(types).toEqual(["home", "work"]);
		expect(types).not.toBe(source.properties[1]?.params.get("TYPE"));
	});

	test("drops a stray BEGIN or END the reader kept, with an info", () => {
		const { card, issues } = vcardToJSContact(parsed("FN:A", "END:", "BEGIN:"));
		expect(card.vCardProps).toEqual([["fn", {}, "text", "A"]]);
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

	test("drops a parameter no jCard object can hold, with a warning", () => {
		const { card, issues } = vcardToJSContact(parsed("item1.TEL;__PROTO__=1;GROUP=x;PREF=1:3"));
		const params = card.vCardProps?.[0]?.[1];
		expect(params).toEqual({ pref: "1", group: "item1" });
		expect(Object.getPrototypeOf(params)).toBe(Object.prototype);
		expect(issues).toEqual([
			{
				severity: "warning",
				code: "parameter-dropped",
				message:
					'Parameter "__PROTO__" dropped with its value "1": a Card keeps no key named __proto__ or longer than 255 characters',
				line: 3,
				property: "item1.TEL",
			},
			{
				severity: "warning",
				code: "parameter-dropped",
				message:
					'Parameter "GROUP" dropped with its value "x": jCard keeps the group of the property under that name',
				line: 3,
				property: "item1.TEL",
			},
		]);
		expect(validateCard(card).issues).toEqual([]);
	});

	test("keeps a parameter name of 255 characters and drops a longer one", () => {
		// The worst name: every character is escaped in the path the validator measures.
		const longest = `X${"~".repeat(254)}`;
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
		expect(card.vCardProps).toEqual([
			["tel", { [longest.toLowerCase()]: "a" }, "text", "1"],
			["tel", {}, "text", "2"],
		]);
		expect(issues.map((issue) => issue.code)).toEqual(["parameter-dropped"]);
		// The name is quoted cut short: a megabyte of name is not a megabyte of message.
		expect(issues[0]?.message.length).toBeLessThan(200);
		expect(validateCard(card).issues).toEqual([]);
	});

	test("a name the reader accepts and no Card can hold costs the parameter, not the Card", () => {
		const { cards, issues } = importVCards(vcard(`TEL;X-${"A".repeat(1100)}=1:3`));
		expect(cards[0]?.vCardProps).toEqual([["tel", {}, "text", "3"]]);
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
		expect(card.vCardProps).toHaveLength(2);
		expect(issues).toEqual([
			{
				severity: "error",
				code: "card-invalid",
				message:
					"The converted Card is not valid (value-not-json): A Card holds JSON values only, found the number NaN",
				path: "/vCardProps/1/3",
			},
		]);
	});

	// The cap of a card is settled in checkpoint 4 of M4; until then the validator's is the one.
	test("reports a card over the validator's size cap instead of throwing", () => {
		const lines = Array.from({ length: 20_000 }, () => "TEL:3");
		const { card, issues } = vcardToJSContact(parsed(...lines));
		expect(card.vCardProps).toHaveLength(20_000);
		expect(issues).toHaveLength(1);
		expect(issues[0]).toMatchObject({ severity: "error", code: "card-invalid", path: "" });
		expect(issues[0]?.message).toContain("card-too-large");
	});

	test("caps its issues per code, as the reader does", () => {
		const lines = Array.from({ length: 1500 }, () => "TEL;__PROTO__=1:3");
		const [card] = importVCards(vcard(...lines)).cards;
		const { issues } = vcardToJSContact(parsed(...lines));
		expect(card?.vCardProps).toHaveLength(1500);
		expect(issues).toHaveLength(1001);
		expect(issues.at(-1)).toMatchObject({ code: "issues-truncated", line: 1003 });
	});
});
