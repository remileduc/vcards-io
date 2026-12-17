import type { Card } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { ExportContext, PLACES, property } from "../../src/export/context.js";
import { cardOf } from "../helpers/export.js";

const text = (name: string, value = "v") => property(name, { kind: "text", value });

function contextOf(members: Partial<Card> = {}): ExportContext {
	return new ExportContext(cardOf(members), "rfc");
}

describe("places", () => {
	test("the properties come in the canonical order, whatever the order they were filed in", () => {
		const ctx = contextOf();
		for (const place of PLACES.toReversed()) ctx.add(place, `/${place}`, text(place));
		const { properties, paths } = ctx.close();
		// The order of "Human-readable output rules", written out: a place moved is a decision.
		const order = [
			...["FN", "N", "NICKNAME", "GRAMGENDER", "ORG", "TEL", "EMAIL", "ADR", "URL", "IMPP"],
			...["LANG", "CALURI", "BDAY", "RELATED", "EXPERTISE", "NOTE", "CATEGORIES", "KIND"],
			...["MEMBER", "LANGUAGE", "SOURCE", "UID", "CREATED", "REV", "PRODID", "X", "KEY"],
			...["LOGO", "SOUND", "PHOTO"],
		];
		expect(properties.map((p) => p.name)).toEqual(order);
		expect(paths).toEqual(order.map((place) => `/${place}`));
	});

	test("a place keeps what it was given in the order it came, each with its pointer", () => {
		const ctx = contextOf();
		ctx.add("X", "/vCardProps/0", text("X-B"));
		ctx.add("ORG", "/organizations/org1", text("ORG"));
		ctx.add("ORG", "/titles/title1", text("TITLE"));
		ctx.add("X", "/vCardProps/1", text("X-A"));
		ctx.add("FN", "/name/full", text("FN"));
		expect(ctx.close()).toEqual({
			properties: [text("FN"), text("ORG"), text("TITLE"), text("X-B"), text("X-A")],
			paths: [
				"/name/full",
				"/organizations/org1",
				"/titles/title1",
				"/vCardProps/0",
				"/vCardProps/1",
			],
		});
	});

	test("a card of nothing is no property", () => {
		expect(contextOf().close()).toEqual({ properties: [], paths: [] });
	});

	test("the readable order ends on the photo, after what was kept as it came", () => {
		expect(PLACES.slice(0, 2)).toEqual(["FN", "N"]);
		// A key, a logo and a sound may be a block of base64 as well: they follow what was kept.
		expect(PLACES.slice(-5)).toEqual(["X", "KEY", "LOGO", "SOUND", "PHOTO"]);
		expect(new Set(PLACES).size).toBe(PLACES.length);
	});
});

describe("groups", () => {
	test("a Card that names no group starts at item1", () => {
		const ctx = contextOf({ phones: { tel1: { number: "1" } } });
		expect([ctx.newGroup(), ctx.newGroup()]).toEqual(["item1", "item2"]);
	});

	test("a new group steps over every group the Card names, wherever it names it", () => {
		const ctx = contextOf({
			name: { full: "A", vCardParams: { group: "item1" } },
			phones: { tel1: { number: "1", vCardParams: { group: "item2", type: "x" } } },
			anniversaries: {
				date1: {
					kind: "birth",
					date: { year: 2000 },
					place: { full: "Paris", vCardParams: { group: "item3" } },
				},
			},
			speakToAs: {
				pronouns: { pron1: { pronouns: "they", vCardParams: { group: "item4" } } },
			},
			relatedTo: { "urn:a": { vCardParams: { group: "item5" } } },
			vCardProps: [["x-a", { group: "item6" }, "unknown", "a"]],
		});
		expect(ctx.newGroup()).toBe("item7");
	});

	test("it is the next number after the highest, not the first one free", () => {
		const ctx = contextOf({ vCardProps: [["x-a", { group: "item41" }, "unknown", "a"]] });
		expect([ctx.newGroup(), ctx.newGroup()]).toEqual(["item42", "item43"]);
	});

	test("a group is one name whatever its case, as the writer has it", () => {
		const ctx = contextOf({
			phones: { tel1: { number: "1", vCardParams: { group: "ITEM3" } } },
		});
		expect(ctx.newGroup()).toBe("item4");
	});

	test("a list of one group is that group, as it is written", () => {
		const ctx = contextOf({ vCardProps: [["x-a", { group: ["Item1"] }, "unknown", "a"]] });
		expect(ctx.newGroup()).toBe("item2");
	});

	test("a name that is no itemN, a list or a number too long to count is stepped over", () => {
		const ctx = contextOf({
			phones: {
				tel1: { number: "1", vCardParams: { group: "home" } },
				tel2: { number: "2", vCardParams: { group: ["item7", "item8"] } },
				tel3: { number: "3", vCardParams: { group: "item12345678901" } },
			},
			vCardProps: [["x-a", { group: "item2" }, "unknown", "a"]],
		});
		expect(ctx.newGroup()).toBe("item3");
	});

	test("five thousand long group names cost no more than their reading", () => {
		const long = "g".repeat(20_000);
		const vCardProps = Array.from(
			{ length: 5000 },
			(_, index): [string, { group: string }, string, string] => [
				"x-a",
				{ group: `${long}${String(index).padStart(5, "0")}` },
				"unknown",
				"a",
			],
		);
		const ctx = contextOf({ vCardProps });
		const start = performance.now();
		expect(ctx.newGroup()).toBe("item1");
		expect(performance.now() - start).toBeLessThan(5000);
	});
});

describe("what the writer rewrites without a word is said when the property is filed", () => {
	const filed = (value: Parameters<typeof property>[1]) => {
		const ctx = contextOf();
		ctx.add("X", "/vCardProps/0", property("X-A", value));
		return ctx.issues;
	};
	const altered = (what: string) => ({
		severity: "warning",
		code: "export-altered",
		message: `"X-A" holds ${what}: it reads back otherwise`,
		path: "/vCardProps/0",
	});
	const carriageReturn = altered("a carriage return, which no vCard text has");

	test("a carriage return, alone or before a line feed, in a text, a list or a component", () => {
		expect(filed({ kind: "text", value: "a\r\nb" })).toEqual([carriageReturn]);
		expect(filed({ kind: "text", value: "a\rb" })).toEqual([carriageReturn]);
		expect(filed({ kind: "text-list", values: ["a", "b\r\n"] })).toEqual([carriageReturn]);
		expect(filed({ kind: "structured", components: [["a"], ["b", "\rc"]] })).toEqual([
			carriageReturn,
		]);
	});

	test("a line feed in a text is the line break vCard has: nothing to say", () => {
		expect(filed({ kind: "text", value: "a\nb" })).toEqual([]);
		expect(filed({ kind: "structured", components: [["a\nb"]] })).toEqual([]);
	});

	test("any line break in a text kept raw, which has no escape to read back", () => {
		const raw = altered("a line break in a text kept raw, written as the two characters \\n");
		expect(filed({ kind: "unknown", raw: "a\nb" })).toEqual([raw]);
		expect(filed({ kind: "unknown", raw: "a\r\nb" })).toEqual([raw]);
		expect(filed({ kind: "unknown", raw: String.raw`a\nb` })).toEqual([]);
	});

	test("a lone surrogate, in any value that is a text", () => {
		const surrogate = altered("a lone surrogate, written as U+FFFD");
		expect(filed({ kind: "text", value: "a\uD800b" })).toEqual([surrogate]);
		expect(filed({ kind: "uri", value: "urn:\uDC00" })).toEqual([surrogate]);
		expect(filed({ kind: "unknown", raw: "\uD83D" })).toEqual([surrogate]);
		expect(filed({ kind: "text", value: "a\uD83D\uDE00b" })).toEqual([]);
	});

	test("not a line break in a URI, which the writer refuses and says itself", () => {
		expect(filed({ kind: "uri", value: "urn:a\r\nb" })).toEqual([]);
		expect(filed({ kind: "integer", value: 5 })).toEqual([]);
	});
});

describe("issues", () => {
	test("an issue is about a value of the Card: it has its pointer and no line", () => {
		const ctx = contextOf();
		ctx.report("warning", "export-altered", "Read as another", "/phones/tel1/number");
		ctx.noPlace("The thing", "/thing");
		expect(ctx.issues).toEqual([
			{
				severity: "warning",
				code: "export-altered",
				message: "Read as another",
				path: "/phones/tel1/number",
			},
			{
				severity: "info",
				code: "not-exported",
				message: "The thing is not written: the rfc profile has no place for it",
				path: "/thing",
			},
		]);
	});

	test("the issues of a code are capped, as everywhere", () => {
		const ctx = contextOf();
		for (let i = 0; i < 1200; i++) ctx.noPlace("It", `/keywords/${i}`);
		expect(ctx.issues).toHaveLength(1001);
		expect(ctx.issues.at(-1)).toMatchObject({ severity: "warning", code: "issues-truncated" });
	});

	test("a severity has its own cap: the infos of a code hide no error of that code", () => {
		const ctx = contextOf();
		for (let i = 0; i < 1200; i++) ctx.noPlace("It", `/keywords/${i}`);
		ctx.report("error", "not-exported", "Left out", "/updated");
		expect(ctx.issues.at(-1)).toMatchObject({ severity: "error", path: "/updated" });
	});

	test("the name of a property is input: a message quotes its start only", () => {
		const ctx = contextOf();
		const name = `X-${"A".repeat(5000)}`;
		ctx.add("X", "/vCardProps/0", property(name, { kind: "text", value: "a\rb" }));
		expect(ctx.issues[0]?.message.length).toBeLessThan(200);
	});
});
