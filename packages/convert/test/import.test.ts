import { validateCard } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { importVCards } from "../src/index.js";

const TWO_CARDS = [
	"BEGIN:VCARD",
	"VERSION:4.0",
	"FN:First",
	"END:VCARD",
	"BEGIN:VCARD",
	"VERSION:2.1",
	"N:Second;;;;",
	"TEL;PREF:1",
	"no colon here",
	"END:",
	"END:VCARD",
	"",
].join("\r\n");

describe("importVCards", () => {
	test("gives one Card per vCard, in the order of the file, whatever its version", () => {
		const { cards } = importVCards(TWO_CARDS);
		expect(cards).toEqual([
			{ "@type": "Card", version: "2.0", name: { full: "First" } },
			{
				"@type": "Card",
				version: "2.0",
				name: { components: [{ kind: "surname", value: "Second" }] },
				phones: { tel1: { number: "1", pref: 1 } },
			},
		]);
	});

	test("names the card of every issue, the reader's first, then each card's in turn", () => {
		const { issues } = importVCards(TWO_CARDS);
		expect(issues.map(({ code, card, line }) => ({ code, card, line }))).toEqual([
			{ code: "invalid-line", card: 1, line: 9 },
			{ code: "pref-to-param", card: 1, line: 8 },
			{ code: "begin-end-dropped", card: 1, line: 10 },
		]);
	});

	test("reads bytes as it reads text", () => {
		const bytes = new TextEncoder().encode(TWO_CARDS);
		expect(importVCards(bytes)).toEqual(importVCards(TWO_CARDS));
		expect(importVCards(bytes.buffer as ArrayBuffer)).toEqual(importVCards(TWO_CARDS));
	});

	test("hands its options to the reader", () => {
		const { cards, issues } = importVCards(TWO_CARDS, { maxContentLines: 3 });
		expect(cards).toEqual([]);
		expect(issues.map((issue) => issue.code)).toEqual(["too-many-lines"]);
		expect(() => importVCards("", { maxContentLines: 0 })).toThrow(RangeError);
	});

	test("makes no Card of what is no vCard", () => {
		expect(importVCards("").cards).toEqual([]);
		expect(importVCards("{ not: a vcard }\n").cards).toEqual([]);
	});

	test("cuts a card that is too large for one Card, and says which and where", () => {
		const big = `BEGIN:VCARD\r\nVERSION:4.0\r\n${"X-A:3\r\n".repeat(20_000)}END:VCARD\r\n`;
		const { cards, issues } = importVCards(`${TWO_CARDS}${big}`);
		expect(cards).toHaveLength(3);
		expect(cards[2]?.vCardProps).toHaveLength(19_999);
		expect(issues.at(-1)).toMatchObject({
			severity: "error",
			code: "card-truncated",
			card: 2,
			property: "X-A",
		});
		for (const card of cards) expect(validateCard(card).issues).toEqual([]);
	});

	test("caps the issues of a code over the whole file, not per card", () => {
		const card = "BEGIN:VCARD\r\nVERSION:4.0\r\nFN:A\r\nEND:\r\nEND:VCARD\r\n";
		const { cards, issues } = importVCards(card.repeat(1200));
		expect(cards).toHaveLength(1200);
		expect(issues.filter((issue) => issue.code === "begin-end-dropped")).toHaveLength(1000);
		expect(issues.at(-1)).toMatchObject({ code: "issues-truncated", card: 1000 });
		expect(issues).toHaveLength(1001);
	});
});
