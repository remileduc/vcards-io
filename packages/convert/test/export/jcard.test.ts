import type { JCardProp } from "@vcards-io/jscontact";
import { serializeVCards, type VProperty } from "@vcards-io/vcard";
import { describe, expect, test } from "vitest";
import { fromJCardProp } from "../../src/export/jcard.js";
import { exportVCards, importVCards } from "../../src/index.js";
import {
	besideName,
	cardOf,
	contentLines,
	expectRoundTrip,
	said,
	written,
} from "../helpers/export.js";
import { vCardPropsOf, vcard } from "../helpers/fixtures.js";

/** The lines the entries of `vCardProps` are written as, in 4.0. */
function linesOf(entries: JCardProp[]): string[] {
	const properties = entries.map(fromJCardProp).filter((p) => p !== undefined);
	return contentLines(serializeVCards([{ version: "4.0", properties }], { version: "4.0" }).text);
}

describe("a property kept in vCardProps is written back as the line it was", () => {
	test.each([
		["text, escaped once", String.raw`NOTE:a\, b\nc\\n\;`],
		["a list", "NICKNAME:Bob,Bobby"],
		["a list of one value that holds a comma", String.raw`NICKNAME:Bob\, Jr.`],
		[
			"a structured value, a component of several values",
			"N:Stevenson;John;Philip,Paul;;Jr.,M.D.;;Jr.",
		],
		[
			"an empty structured value, of the seven components the normaliser gives an N",
			"N:;;;;;;",
		],
		["an empty text", "ORG:"],
		[
			"a structured value whose comma is no separator",
			String.raw`ORG:ABC\, Inc.;North\; South`,
		],
		["a URI, written as it is", "URL:https://example.com/a,b;c"],
		["a language tag", "LANG:fr-CA"],
		["a date", "BDAY:19960415"],
		["a date without a year", "BDAY:--0415"],
		["a year and a month", "BDAY:1996-04"],
		["a time", "BDAY:T102200Z"],
		["a truncated time with its zone", "BDAY:T-2050+0530"],
		["a date and time", "ANNIVERSARY:20090808T1430-0500"],
		["a timestamp", "REV:19951031T222710Z"],
		["an offset", "TZ;VALUE=utc-offset:-0500"],
		["a value of a type the property has not by default", "X-A;VALUE=integer:-5"],
		["a float", "X-A;VALUE=float:1.5"],
		["a boolean", "X-A;VALUE=boolean:TRUE"],
		["a date on a property the registry has not", "X-A;VALUE=date-and-or-time:19960415"],
		["a text the reader could not type, its escapes kept", String.raw`X-A:a\;b\\c\,d\n`],
		["a text that is not of the type it states", "X-A;VALUE=integer:five"],
		["a date that is none", "BDAY;VALUE=date-and-or-time:circa 1800"],
		["a text on a property that is none by default", "BDAY;VALUE=text:circa 1800"],
		[
			"a text the file stated on a property the registry has not",
			String.raw`X-A;VALUE=text:a\, b\nc`,
		],
		["a date of a calendar that is not read", "BDAY;CALSCALE=chinese:20000101"],
		["a group", "item1.X-ABLABEL:Boat"],
		["parameters, one of several values and one quoted", 'X-A;TYPE=x-One,two;X-P="a;b":c'],
		["a parameter of 4.0", "TITLE;ALTID=1;LANGUAGE=fr:Patron"],
		["GENDER, its comma no separator", String.raw`GENDER:M;it's complicated\, really`],
		["CLIENTPIDMAP", "CLIENTPIDMAP:1;urn:uuid:53e374d9-337e-4727-8803-a1e9c14e0556"],
	])("%s", (_what, line) => {
		const kept = vCardPropsOf(line);
		expect(kept).toHaveLength(1);
		expect(linesOf(kept)).toEqual([line]);
	});

	test("a date is written in the form of the version, not as the Card spells it", () => {
		const vCardProps: JCardProp[] = [
			["x-a", {}, "date-and-or-time", "1996-04-15"],
			["x-b", {}, "timestamp", "1995-10-31T22:27:10Z"],
			["x-c", {}, "utc-offset", "-05:00"],
		];
		expect(written({ vCardProps }, "rfc").lines.slice(1)).toEqual([
			"X-A;VALUE=date-and-or-time:19960415",
			"X-B;VALUE=timestamp:19951031T222710Z",
			"X-C;VALUE=utc-offset:-0500",
		]);
		expect(besideName(written({ vCardProps }, "android").lines)).toEqual([
			"X-A;VALUE=date:1996-04-15",
			"X-B;VALUE=date-time:1995-10-31T22:27:10Z",
			"X-C;VALUE=utc-offset:-05:00",
		]);
	});
});

describe("the property of an entry", () => {
	const property = (entry: JCardProp): VProperty | undefined => fromJCardProp(entry);

	test("is named in capitals, its group apart from its parameters", () => {
		expect(property(["x-thing", { group: "item2", type: "a" }, "unknown", "v"])).toEqual({
			group: "item2",
			name: "X-THING",
			params: new Map([["TYPE", ["a"]]]),
			value: { kind: "unknown", raw: "v" },
		});
	});

	test("has the kind its values show: a text, a list or a structured value", () => {
		expect(property(["note", {}, "text", "a"])?.value).toEqual({ kind: "text", value: "a" });
		expect(property(["nickname", {}, "text", "a", "b"])?.value).toEqual({
			kind: "text-list",
			values: ["a", "b"],
		});
		expect(property(["n", {}, "text", ["a", ["b", "c"], ""]])?.value).toEqual({
			kind: "structured",
			components: [["a"], ["b", "c"], [""]],
		});
	});

	test("has a typed value where its text reads as its type, else the text as it is", () => {
		expect(property(["bday", {}, "date-and-or-time", "--04-15"])?.value).toEqual({
			kind: "date-and-or-time",
			value: { month: 4, day: 15 },
			raw: "--04-15",
		});
		expect(property(["x-a", {}, "integer", 5])?.value).toEqual({ kind: "integer", value: 5 });
		expect(property(["x-a", {}, "boolean", false])?.value).toEqual({
			kind: "boolean",
			value: false,
		});
		for (const type of ["date-and-or-time", "timestamp", "utc-offset", "integer", "date"]) {
			expect(property(["x-a", {}, type, "soon"]), type).toEqual({
				group: null,
				name: "X-A",
				params: new Map([["VALUE", [type]]]),
				value: { kind: "unknown", raw: "soon" },
			});
		}
	});

	test("states no VALUE of its own: the writer derives it, or copies the type of a raw text", () => {
		expect(property(["url", { value: "text" }, "uri", "https://a.example"])?.params).toEqual(
			new Map(),
		);
		expect(property(["x-a", { value: "uri" }, "unknown", "v"])?.params).toEqual(new Map());
		expect(property(["x-a", { value: "uri" }, "float", "v"])?.params).toEqual(
			new Map([["VALUE", ["float"]]]),
		);
	});

	test.each<[string, JCardProp]>([
		["a number under text", ["note", {}, "text", 5]],
		["a list of a text and a number", ["nickname", {}, "text", "a", 5]],
		["an array beside a text", ["n", {}, "text", ["a"], "b"]],
		["an array in a component of a component", ["n", {}, "text", ["a", [["b"]]]]],
		["a number in a component", ["n", {}, "text", ["a", [1]]]],
		["two values that are no texts", ["x-a", {}, "uri", "a", "b"]],
		["an array under a type that is no text", ["x-a", {}, "uri", ["a"]]],
		["a number under a type that is none", ["x-a", {}, "uri", 5]],
		["a boolean under a number", ["x-a", {}, "integer", true]],
		["a number under boolean", ["x-a", {}, "boolean", 1]],
	])("is none when its values are not those of its type: %s", (_what, entry) => {
		expect(property(entry)).toBeUndefined();
	});
});

describe("the entries of a Card", () => {
	test("go where the canonical order has the X- properties, in their order", () => {
		const { lines, issues } = written({
			uid: "urn:uuid:1",
			name: { full: "A" },
			vCardProps: [
				["x-b", {}, "unknown", "2"],
				["fn", { language: "fr", altid: "1" }, "text", "B"],
				["x-a", {}, "unknown", "1"],
			],
		});
		expect(lines).toEqual([
			"FN:A",
			"UID:urn:uuid:1",
			"X-B:2",
			"FN;LANGUAGE=fr;ALTID=1:B",
			"X-A:1",
		]);
		expect(issues).toEqual([]);
	});

	test("one that is no jCard is left out and said, and the others are written", () => {
		const { lines, issues } = written({
			vCardProps: [
				["x-a", {}, "unknown", "1"],
				["x-b", {}, "uri", 5],
				["x-c", {}, "unknown", "3"],
			],
		});
		expect(lines.slice(1)).toEqual(["X-A:1", "X-C:3"]);
		expect(issues).toEqual([
			{
				severity: "error",
				code: "not-exported",
				message:
					'The vCardProps entry "x-b" is not written: its value is none of type "uri" in jCard',
				path: "/vCardProps/1",
				card: 0,
			},
		]);
	});

	test.each([
		["BEGIN", "begin", {}],
		["END", "end", {}],
		["VERSION", "version", {}],
		["a name no line holds", "x a", {}],
		["a parameter name no line holds", "x-a", { "a b": "c" }],
		["a group no line holds", "x-a", { group: "a.b" }],
		["a group that is a list", "x-a", { group: ["item1", "item2"] }],
		["a TYPE that holds a comma", "x-a", { type: "a,b" }],
	])(
		"the writer leaves out %s and says so, with the pointer of the entry",
		(_what, name, params) => {
			const cards = [
				cardOf(),
				cardOf({
					vCardProps: [
						["x-first", {}, "unknown", "1"],
						[name, params, "unknown", "2"],
						["x-last", {}, "unknown", "3"],
					],
				}),
			];
			const { text, issues } = exportVCards(cards, { profile: "rfc" });
			expect(contentLines(text).filter((line) => line.startsWith("X-"))).toEqual([
				"X-FIRST:1",
				"X-LAST:3",
			]);
			expect(issues).toHaveLength(1);
			expect(issues[0]).toMatchObject({
				severity: "error",
				code: "property-not-written",
				card: 1,
				path: "/vCardProps/1",
			});
		},
	);

	test("one whose shape no file gives its property is written as held, and said to read back otherwise", () => {
		const { lines, issues } = written({
			vCardProps: [
				["x-list", {}, "text", "a", "b"],
				["x-structured", {}, "text", ["a", ["b", "c"], ""]],
				["x-ablabel", {}, "text", "a", "b"],
				["gender", {}, "text", "M"],
				["x-altbday", {}, "text", ["a", "b"]],
				// Read back as they are: a text under the VALUE it came with, a list of one value.
				["x-text", {}, "text", "a, b"],
				["gender", {}, "text", ["M", "a, b"]],
				["x-altbday", {}, "text", "a, b"],
			],
		});
		expect(lines.slice(1)).toEqual([
			"X-LIST;VALUE=text:a,b",
			"X-STRUCTURED;VALUE=text:a;b,c;",
			"X-ABLABEL:a,b",
			"GENDER:M",
			"X-ALTBDAY;VALUE=text:a;b",
			String.raw`X-TEXT;VALUE=text:a\, b`,
			String.raw`GENDER:M;a\, b`,
			String.raw`X-ALTBDAY;VALUE=text:a\, b`,
		]);
		expect(said(issues)).toEqual(
			[0, 1, 2, 3, 4].map((index) => ({
				severity: "info",
				code: "export-altered",
				path: `/vCardProps/${index}`,
			})),
		);
		expect(issues[0]?.message).toBe(
			'"X-LIST" is written as held, in a shape or a type its reader takes for another: it reads back otherwise',
		);
	});

	test("a timestamp under a property that has none by default is a date and time to 3.0, and said", () => {
		const vCardProps: JCardProp[] = [
			["x-foo", {}, "timestamp", "2024-01-01T10:00:00Z"],
			["x-foo", {}, "date-and-or-time", "2024-01-01T10:00:00Z"],
		];
		expect(written({ vCardProps }, "rfc")).toEqual({
			lines: [
				"FN;DERIVED=TRUE:",
				"X-FOO;VALUE=timestamp:20240101T100000Z",
				"X-FOO;VALUE=date-and-or-time:20240101T100000Z",
			],
			issues: [],
		});
		const { lines, issues } = written({ vCardProps }, "apple");
		expect(besideName(lines)).toEqual([
			"X-FOO;VALUE=date-time:2024-01-01T10:00:00Z",
			"X-FOO;VALUE=date-time:2024-01-01T10:00:00Z",
		]);
		expect(said(issues)).toEqual([
			{ severity: "info", code: "export-altered", path: "/vCardProps/0" },
		]);
	});

	test("a timestamp under a property that has one by default reads back as it is from 3.0 too", () => {
		// The second REV of a file: the Card took the first.
		const vCardProps: JCardProp[] = [["rev", {}, "timestamp", "2025-01-01T10:00:00Z"]];
		const { lines, issues } = written(
			{ updated: "2024-01-01T10:00:00Z", vCardProps },
			"android",
		);
		expect(besideName(lines)).toEqual(["REV:2024-01-01T10:00:00Z", "REV:2025-01-01T10:00:00Z"]);
		expect(issues).toEqual([]);
	});

	test("a text that is not of the type it states stays under that type, whatever its property", () => {
		const vCardProps: JCardProp[] = [["note", {}, "integer", "five"]];
		expect(written({ vCardProps }, "rfc")).toEqual({
			lines: ["FN;DERIVED=TRUE:", "NOTE;VALUE=integer:five"],
			issues: [],
		});
	});

	test("a line break in a value that has no escape for one costs that entry alone", () => {
		const { lines, issues } = written({
			vCardProps: [
				["x-a", {}, "uri", "https://a.example/\r\nX-FORGED:1"],
				["x-b", {}, "unknown", "a\r\nX-FORGED:1"],
			],
		});
		expect(lines.slice(1)).toEqual([String.raw`X-B:a\nX-FORGED:1`]);
		expect(said(issues)).toEqual([
			// A text kept raw has no line break to give back: the two characters are what it reads as.
			{ severity: "warning", code: "export-altered", path: "/vCardProps/1" },
			{ severity: "error", code: "property-not-written", path: "/vCardProps/0" },
		]);
	});

	test("a list of one value under a property of lists reads back as it is: nothing to say", () => {
		const { lines, issues } = written({ vCardProps: [["categories", {}, "text", "a, b"]] });
		expect(lines.slice(1)).toEqual([String.raw`CATEGORIES:a\, b`]);
		expect(issues).toEqual([]);
	});

	test("rfc writes kept X-PHONETIC lines back, two of one name too: a phone alone misreads them", () => {
		const vCardProps: JCardProp[] = [
			["x-phonetic-first-name", {}, "text", "A"],
			["x-phonetic-first-name", {}, "text", "B"],
		];
		expect(written({ vCardProps }, "rfc")).toEqual({
			lines: ["FN;DERIVED=TRUE:", "X-PHONETIC-FIRST-NAME:A", "X-PHONETIC-FIRST-NAME:B"],
			issues: [],
		});
	});

	test("a phone gets no entry of an ALTID set, which 3.0 has not; rfc writes it", () => {
		const vCardProps: JCardProp[] = [
			["x-foo", { altid: "1", language: "fr" }, "unknown", "un"],
			["x-foo", { ALTID: "1", language: "en" }, "unknown", "one"],
			["x-bar", { language: "en" }, "unknown", "kept"],
		];
		expect(written({ vCardProps }, "rfc")).toEqual({
			lines: [
				"FN;DERIVED=TRUE:",
				"X-FOO;ALTID=1;LANGUAGE=fr:un",
				"X-FOO;ALTID=1;LANGUAGE=en:one",
				"X-BAR;LANGUAGE=en:kept",
			],
			issues: [],
		});
		for (const profile of ["android", "apple"] as const) {
			const { lines, issues } = written({ vCardProps }, profile);
			expect(besideName(lines)).toEqual(["X-BAR;LANGUAGE=en:kept"]);
			expect(issues).toEqual(
				[0, 1].map((index) => ({
					severity: "info",
					code: "not-exported",
					message:
						'The vCardProps entry "X-FOO" is not written: it is one of an ALTID set, which vCard 3.0 has not',
					path: `/vCardProps/${index}`,
					card: 0,
				})),
			);
		}
	});
});

describe("a kept property the import would read otherwise the second time", () => {
	test("a text kept raw that 4.0 would type as a URI is said to be a text, and stays kept", () => {
		// The PHOTO of a 2.1 card that is no base64: 4.0 would read any text there as a URI.
		const vCardProps: JCardProp[] = [["photo", { type: "mime" }, "unknown", "<<part3@host>"]];
		const { lines, issues } = written({ vCardProps }, "rfc");
		expect(lines.slice(1)).toEqual(["PHOTO;VALUE=text;TYPE=mime:<<part3@host>"]);
		expect(said(issues)).toEqual([
			{ severity: "info", code: "export-altered", path: "/vCardProps/0" },
		]);
		expect(
			importVCards(exportVCards([cardOf({ vCardProps })], { profile: "rfc" }).text).cards,
		).toEqual([cardOf({ vCardProps: [["photo", { type: "mime" }, "text", "<<part3@host>"]] })]);
	});

	test("so is one the reader would type as a text, where a text is what the property holds", () => {
		const vCardProps: JCardProp[] = [["note", {}, "unknown", String.raw`a\, b`]];
		const { lines, issues } = written({ vCardProps }, "rfc");
		expect(lines.slice(1)).toEqual([String.raw`NOTE;VALUE=text:a\, b`]);
		expect(said(issues)).toEqual([
			{ severity: "info", code: "export-altered", path: "/vCardProps/0" },
		]);
	});

	test("one a reader types only when it reads as its type is written as it is", () => {
		const vCardProps: JCardProp[] = [["bday", {}, "unknown", "soon"]];
		expect(written({ vCardProps }, "rfc")).toEqual({
			lines: ["FN;DERIVED=TRUE:", "BDAY:soon"],
			issues: [],
		});
	});

	test("a second UID, FN or N of a file is said when the Card has none of its own to stand first", () => {
		const vCardProps: JCardProp[] = [
			["uid", {}, "text", "second"],
			["n", {}, "text", ["Doe", "Jane", "", "", "", "", ""]],
			["kind", {}, "text", "no kind"],
		];
		const altered = (index: number) => ({
			severity: "info",
			code: "export-altered",
			path: `/vCardProps/${index}`,
		});
		expect(said(written({ vCardProps }, "rfc").issues)).toEqual([altered(0), altered(1)]);
		const own = {
			uid: "first",
			name: { components: [{ kind: "given", value: "A" }] },
		} as const;
		expect(
			written({ ...own, name: { components: [...own.name.components] }, vCardProps }, "rfc")
				.issues,
		).toEqual([]);
	});

	test.each<JCardProp>([
		["uid", {}, "text", "second"],
		["kind", {}, "text", "org"],
		["prodid", {}, "text", "p"],
		["created", {}, "timestamp", "2024-01-01T10:00:00Z"],
		["rev", {}, "timestamp", "2024-01-01T10:00:00Z"],
		["language", {}, "language-tag", "fr"],
		["fn", {}, "text", "Kept Name"],
		["gramgender", {}, "text", "neuter"],
		["n", {}, "text", ["Doe", "Jane", "", "", "", "", ""]],
	])("a kept %s reads back as the value of a Card that has none: said", (...entry) => {
		expect(said(written({ vCardProps: [entry] }, "rfc").issues)).toEqual([
			{ severity: "info", code: "export-altered", path: "/vCardProps/0" },
		]);
	});

	test("a kept FN is read where the FN of the Card is a derived one, which the import skips", () => {
		const vCardProps: JCardProp[] = [["fn", {}, "text", "Kept Name"]];
		const altered = { severity: "info", code: "export-altered", path: "/vCardProps/0" };
		expect(said(written({ vCardProps }, "rfc").issues)).toEqual([altered]);
		expect(written({ name: { full: "Own" }, vCardProps }, "rfc").issues).toEqual([]);
	});

	test("a kept member of an ALTID set of keywords stays one: the line of the Card is its base again", () => {
		const { cards } = importVCards(
			vcard(
				"FN:A",
				"CATEGORIES;ALTID=1:work,friends",
				"CATEGORIES;ALTID=1;LANGUAGE=fr:travail",
			),
		);
		expect(cards[0]?.vCardProps).toHaveLength(1);
		const { text, issues } = exportVCards(cards, { profile: "rfc" });
		expect(contentLines(text).slice(1)).toEqual([
			"CATEGORIES;ALTID=1:work,friends",
			"CATEGORIES;ALTID=1;LANGUAGE=fr:travail",
		]);
		expect(issues).toEqual([]);
		expect(importVCards(text).cards).toEqual(cards);
	});

	test("without a line of the Card to stand first, it reads back as a value: said", () => {
		const vCardProps: JCardProp[] = [
			["categories", { altid: "1", language: "fr" }, "text", "travail"],
		];
		expect(said(written({ vCardProps }, "rfc").issues)).toEqual([
			{ severity: "info", code: "export-altered", path: "/vCardProps/0" },
		]);
	});

	test("the kept members of one set of a group are given one base: the first MEMBER of the Card", () => {
		const { cards } = importVCards(
			vcard(
				"FN:G",
				"KIND:group",
				"MEMBER;ALTID=1:urn:uuid:a",
				"MEMBER;ALTID=1;LANGUAGE=fr:urn:uuid:x",
				"MEMBER;ALTID=1;LANGUAGE=de:urn:uuid:y",
				"MEMBER:urn:uuid:b",
			),
		);
		const { text, issues } = exportVCards(cards, { profile: "rfc" });
		expect(contentLines(text).slice(1)).toEqual([
			"KIND:group",
			"MEMBER;ALTID=1:urn:uuid:a",
			"MEMBER:urn:uuid:b",
			"MEMBER;ALTID=1;LANGUAGE=fr:urn:uuid:x",
			"MEMBER;ALTID=1;LANGUAGE=de:urn:uuid:y",
		]);
		expect(issues).toEqual([]);
		expect(importVCards(text).cards).toEqual(cards);
	});

	test("a second set finds the line of the Card taken: its member reads back as a value, said", () => {
		const { cards } = importVCards(
			vcard(
				"FN:A",
				"CATEGORIES;ALTID=1:work",
				"CATEGORIES;ALTID=1;LANGUAGE=fr:travail",
				"CATEGORIES;ALTID=2:friends",
				"CATEGORIES;ALTID=2;LANGUAGE=fr:amis",
			),
		);
		const { text, issues } = exportVCards(cards, { profile: "rfc" });
		expect(contentLines(text).slice(1)).toEqual([
			"CATEGORIES;ALTID=1:work,friends",
			"CATEGORIES;ALTID=1;LANGUAGE=fr:travail",
			"CATEGORIES;ALTID=2;LANGUAGE=fr:amis",
		]);
		expect(said(issues)).toEqual([
			{ severity: "info", code: "export-altered", path: "/vCardProps/1" },
		]);
	});

	test("the base is a line of the Card, never one that was kept: a kept line is written as it came", () => {
		// The MEMBER of a Card that is no group: the import reads none of them.
		const { cards } = importVCards(
			vcard("FN:A", "MEMBER:urn:uuid:a", "MEMBER;ALTID=1;LANGUAGE=fr:urn:uuid:b"),
		);
		const { text } = exportVCards(cards, { profile: "rfc" });
		expect(contentLines(text).slice(1)).toEqual([
			"MEMBER:urn:uuid:a",
			"MEMBER;ALTID=1;LANGUAGE=fr:urn:uuid:b",
		]);
	});

	test("the message says what the entry reads back as", () => {
		const [issue] = written({ vCardProps: [["uid", {}, "text", "second"]] }, "rfc").issues;
		expect(issue?.message).toBe(
			"The vCardProps entry UID reads back as a value of the Card, which has none of its own",
		);
	});

	test("a kept picture, sound or key goes last with those of the Card, and after them", () => {
		const vCardProps: JCardProp[] = [
			["photo", { altid: "1", language: "fr" }, "uri", "https://a.example/fr.png"],
			["x-a", {}, "unknown", "b"],
			["key", {}, "text", "no key"],
		];
		const media = {
			m1: { kind: "photo", uri: "https://a.example/en.png", vCardParams: { altid: "1" } },
		} as const;
		expect(written({ media, vCardProps }, "rfc").lines.slice(1)).toEqual([
			"X-A:b",
			"KEY;VALUE=text:no key",
			"PHOTO;ALTID=1:https://a.example/en.png",
			"PHOTO;ALTID=1;LANGUAGE=fr:https://a.example/fr.png",
		]);
		// So the one the Card took is still the first of its set, and the other still kept.
		expectRoundTrip([cardOf({ media, vCardProps })]);
	});

	test("each of them, wherever it stands among what was kept", () => {
		const vCardProps: JCardProp[] = [
			["sound", {}, "text", "no sound"],
			["logo", {}, "text", "no logo"],
			["key", {}, "text", "no key"],
			["x-a", {}, "unknown", "b"],
		];
		expect(written({ vCardProps }, "rfc")).toEqual({
			lines: [
				"FN;DERIVED=TRUE:",
				"X-A:b",
				"KEY;VALUE=text:no key",
				"LOGO;VALUE=text:no logo",
				"SOUND;VALUE=text:no sound",
			],
			issues: [],
		});
	});
});
