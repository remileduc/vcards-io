import { describe, expect, test } from "vitest";
import { type ExportProfile, exportVCards, importVCards } from "../../src/index.js";
import { besideName, cardOf, contentLines, said, written } from "../helpers/export.js";

const PHONES: readonly ExportProfile[] = ["android", "apple"];
const ALL: readonly ExportProfile[] = [...PHONES, "rfc"];

/** The lines of a Card but those of its name, which every card has. */
const lines = (...args: Parameters<typeof written>) => besideName(written(...args).lines);
const empty = (path: string) => ({ severity: "info", code: "not-exported", path });

describe("uid", () => {
	test("a URI is the UID as it is, in every profile", () => {
		for (const profile of ALL) {
			const { issues } = written(
				{ uid: "urn:uuid:4fbe8971-0bc3-424c-9c26-36c3e1eff6b1" },
				profile,
			);
			expect(
				lines({ uid: "urn:uuid:4fbe8971-0bc3-424c-9c26-36c3e1eff6b1" }, profile),
			).toEqual(["UID:urn:uuid:4fbe8971-0bc3-424c-9c26-36c3e1eff6b1"]);
			expect(issues.filter((issue) => issue.path === "/uid")).toEqual([]);
		}
	});

	test("a uid that is no URI is a text, which 4.0 says and 3.0 need not", () => {
		expect(lines({ uid: "a;b,c" }, "rfc")).toEqual([String.raw`UID;VALUE=text:a\;b\,c`]);
		expect(lines({ uid: "a;b,c" }, "android")).toEqual([String.raw`UID:a\;b\,c`]);
	});

	test("a uid with a scheme and a space or a line break is a text, which has an escape for it", () => {
		const { lines: all, issues } = written({ uid: "urn:a\nX-FORGED:1" });
		expect(all.slice(1)).toEqual([String.raw`UID;VALUE=text:urn:a\nX-FORGED:1`]);
		expect(issues).toEqual([]);
	});

	test("a line the writer leaves out is told at the pointer of its value", () => {
		const members = { "urn:a\nX-FORGED:1": true } as const;
		const { issues } = written({ kind: "group", members });
		expect(said(issues)).toEqual([
			{ severity: "error", code: "property-not-written", path: "/members/urn:a\nX-FORGED:1" },
		]);
	});

	test("an empty uid is no UID, and that is said", () => {
		const { lines: all, issues } = written({ uid: "" });
		expect(all).toHaveLength(1);
		expect(issues).toEqual([
			{ ...empty("/uid"), message: "An empty text is not written", card: 0 },
		]);
	});
});

describe("kind", () => {
	test("rfc writes a kind of RFC 9553 as KIND", () => {
		expect(lines({ kind: "org" })).toEqual(["KIND:org"]);
		expect(lines({ kind: "individual" })).toEqual(["KIND:individual"]);
	});

	test("a kind vCard has not is left out and said", () => {
		for (const kind of ["example.com:robot", "Group"] as const) {
			// @ts-expect-error a miscased word is no kind of the types: the validator lets it through
			const { lines: all, issues } = written({ kind });
			expect(all).toHaveLength(1);
			expect(said(issues)).toEqual([empty("/kind")]);
		}
	});
});

describe("members", () => {
	test("rfc writes each member of a group as a MEMBER", () => {
		const { lines: all, issues } = written({
			kind: "group",
			members: { "urn:uuid:1": true, "urn:uuid:2": true },
		});
		expect(all.slice(1)).toEqual(["KIND:group", "MEMBER:urn:uuid:1", "MEMBER:urn:uuid:2"]);
		expect(issues).toEqual([]);
	});

	test("a Card that is no group has none to write: an error, on the whole set", () => {
		for (const kind of [undefined, "individual", "example.com:team"] as const) {
			const members = { "urn:uuid:1": true, "urn:uuid:2": true } as const;
			const { lines: all, issues } = written(
				kind === undefined ? { members } : { kind, members },
			);
			expect(all.filter((line) => line.startsWith("MEMBER"))).toEqual([]);
			expect(said(issues)).toContainEqual({
				severity: "error",
				code: "not-exported",
				path: "/members",
			});
		}
	});

	test("an empty set is nothing to say", () => {
		expect(written({ members: {} })).toEqual({
			lines: ["FN;DERIVED=TRUE:"],
			issues: [],
		});
	});

	test("an empty key is left out and said, a key no line holds is the writer's to say", () => {
		const long = `urn:${"k".repeat(252)}`;
		const { lines: all, issues } = written({
			kind: "group",
			members: { "": true, "urn:a\nb": true, "a/b~c": true, [long]: true },
		});
		expect(all.slice(2)).toEqual(["MEMBER:a/b~c"]);
		expect(said(issues)).toEqual([
			empty("/members/"),
			// Longer than a key the import reads: written, it would come back in vCardProps.
			{ severity: "error", code: "not-exported", path: `/members/${long}` },
			{ severity: "error", code: "property-not-written", path: "/members/urn:a\nb" },
		]);
		expect(issues[1]?.message).toBe(
			`The key ${JSON.stringify(`${long.slice(0, 40)}…`)} is not written: the import reads no key over 255 characters`,
		);
	});
});

describe("keywords", () => {
	test("every profile writes them as one CATEGORIES, in their order", () => {
		for (const profile of ALL) {
			expect(lines({ keywords: { work: true, "a, b": true, été: true } }, profile)).toEqual([
				String.raw`CATEGORIES:work,a\, b,été`,
			]);
		}
	});

	test("an empty key is left out and said, at its own pointer", () => {
		const { lines: all, issues } = written({ keywords: { "": true, a: true } });
		expect(all.slice(1)).toEqual(["CATEGORIES:a"]);
		expect(said(issues)).toEqual([empty("/keywords/")]);
	});

	test("a key longer than the import reads is left out alone, with an error", () => {
		const long = "k".repeat(256);
		const card = cardOf({
			keywords: { a: true, [long]: true, [`${"/".repeat(128)}`]: true, b: true },
		});
		const { text, issues } = exportVCards([card], { profile: "rfc" });
		expect(contentLines(text).slice(1)).toEqual(["CATEGORIES:a,b"]);
		expect(said(issues)).toEqual([
			{ severity: "error", code: "not-exported", path: `/keywords/${long}` },
			{ severity: "error", code: "not-exported", path: `/keywords/${"~1".repeat(128)}` },
		]);
		expect(importVCards(text).cards[0]?.keywords).toEqual({ a: true, b: true });
		// One of 255 characters is a key still.
		expect(lines({ keywords: { ["k".repeat(255)]: true } })).toEqual([
			`CATEGORIES:${"k".repeat(255)}`,
		]);
	});

	test("no keyword is no CATEGORIES", () => {
		expect(lines({ keywords: {} })).toEqual([]);
		expect(lines({ keywords: { "": true } })).toEqual([]);
	});
});

describe("language", () => {
	test("rfc writes a language tag as LANGUAGE", () => {
		expect(lines({ language: "fr-CA" })).toEqual(["LANGUAGE:fr-CA"]);
	});

	test("what is no language tag is left out with an error", () => {
		for (const language of ["", "fr CA", "français", "fr\nX-FORGED:1"]) {
			const { lines: all, issues } = written({ language });
			expect(all).toHaveLength(1);
			expect(said(issues)).toEqual([
				{ severity: "error", code: "not-exported", path: "/language" },
			]);
		}
	});
});

describe("prodId", () => {
	test("every profile writes the one of the Card", () => {
		for (const profile of ALL) {
			expect(lines({ prodId: "-//Example//Contacts 1.0//EN" }, profile)).toEqual([
				"PRODID:-//Example//Contacts 1.0//EN",
			]);
		}
	});

	test("the one the caller gives replaces it without a word, and stands where there is none", () => {
		for (const card of [cardOf({ prodId: "theirs" }), cardOf({ prodId: "" }), cardOf()]) {
			const { text, issues } = exportVCards([card], { profile: "rfc", prodId: "vcards-io" });
			expect(contentLines(text).slice(1)).toEqual(["PRODID:vcards-io"]);
			expect(issues).toEqual([]);
		}
	});

	test("an empty one is no PRODID, and that is said", () => {
		const { lines: all, issues } = written({ prodId: "" });
		expect(all).toHaveLength(1);
		expect(said(issues)).toEqual([empty("/prodId")]);
	});
});

describe("created and updated", () => {
	test("rfc writes both, in the basic form of 4.0", () => {
		const { lines: all, issues } = written({
			created: "1994-09-30T14:00:00Z",
			updated: "1995-10-31T22:27:10Z",
		});
		expect(all.slice(1)).toEqual(["CREATED:19940930T140000Z", "REV:19951031T222710Z"]);
		expect(issues).toEqual([]);
	});

	test("a phone gets REV in the extended form of 3.0", () => {
		for (const profile of PHONES) {
			expect(lines({ updated: "1995-10-31T22:27:10Z" }, profile)).toEqual([
				"REV:1995-10-31T22:27:10Z",
			]);
		}
	});

	test("a fraction of a second has no place in vCard: written to the second, with a warning", () => {
		for (const updated of ["2026-12-16T08:09:10.123Z", "2026-12-16T08:09:10.000Z"]) {
			const { lines: all, issues } = written({ updated });
			expect(all.slice(1)).toEqual(["REV:20261216T080910Z"]);
			expect(issues).toEqual([
				{
					severity: "warning",
					code: "export-altered",
					message: "REV is written to the second: vCard has no fraction of one",
					path: "/updated",
					card: 0,
				},
			]);
		}
	});

	test("a leap second is written, and said to be read as the second after", () => {
		const { lines: all, issues } = written({ updated: "2016-12-31T23:59:60Z" });
		expect(all.slice(1)).toEqual(["REV:20161231T235960Z"]);
		expect(said(issues)).toEqual([
			{ severity: "warning", code: "export-altered", path: "/updated" },
		]);
		const [again] = importVCards(
			exportVCards([cardOf({ updated: "2016-12-31T23:59:60Z" })], { profile: "rfc" }).text,
		).cards;
		expect(again?.updated).toBe("2017-01-01T00:00:00Z");
	});

	test.each([
		["a month 13", "2026-13-01T00:00:00Z"],
		["a 30th of February", "2026-02-30T00:00:00Z"],
		["an hour 24", "2026-01-01T24:00:00Z"],
		["a date alone", "2026-01-01"],
		["an offset", "2026-01-01T00:00:00+01:00"],
		["no zone", "2026-01-01T00:00:00"],
		["lowercase letters", "2026-01-01t00:00:00z"],
		["a text before it", "x2026-01-01T00:00:00Z"],
		["a point and no fraction", "2026-01-01T00:00:00.Z"],
		["a text", "yesterday"],
		["nothing", ""],
		["a line of its own", "2026-01-01T00:00:00Z\r\nX-FORGED:1"],
	])("what is no date and time in UTC is left out with an error: %s", (_what, value) => {
		const { lines: all, issues } = written({ created: value, updated: value });
		expect(all).toHaveLength(1);
		expect(said(issues)).toEqual([
			{ severity: "error", code: "not-exported", path: "/created" },
			{ severity: "error", code: "not-exported", path: "/updated" },
		]);
	});
});

describe("the values of a Card come back", () => {
	test("through rfc, each as it was", () => {
		const card = cardOf({
			uid: "urn:uuid:4fbe8971-0bc3-424c-9c26-36c3e1eff6b1",
			kind: "group",
			members: { "urn:uuid:1": true, "mailto:a@b.example": true },
			language: "de-AT",
			prodId: "-//Example//EN",
			created: "1994-09-30T14:00:00Z",
			updated: "1995-10-31T22:27:10Z",
			keywords: { "a, b": true, "c;d": true, "e\\f": true, "g\nh": true },
			name: { full: "The Doe; Family, all" },
		});
		const { text, issues } = exportVCards([card], { profile: "rfc" });
		expect(issues).toEqual([]);
		expect(importVCards(text)).toEqual({ cards: [card], issues: [] });
	});

	test("through a phone, those it has a place for", () => {
		const card = cardOf({
			uid: "not a uri",
			prodId: "-//Example//EN",
			updated: "1995-10-31T22:27:10Z",
			keywords: { "a, b": true, c: true },
			name: { full: "Jane Doe" },
		});
		for (const profile of PHONES) {
			const { text, issues } = exportVCards([card], { profile });
			expect(issues).toEqual([]);
			expect(importVCards(text).cards).toEqual([card]);
		}
	});
});
