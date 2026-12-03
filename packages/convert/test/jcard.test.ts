import type { VCard, VValue } from "@vcards-io/vcard";
import { describe, expect, test } from "vitest";
import { vcardToJSContact } from "../src/index.js";
import { vCardPropsOf } from "./helpers/fixtures.js";

/** The jCard form of one hand-built value: what no file gives after `upgradeTo40`. */
function jCardOf(value: VValue) {
	const card: VCard = {
		version: "4.0",
		properties: [{ group: null, name: "X-TEST", params: new Map(), value }],
	};
	return vcardToJSContact(card).card.vCardProps;
}

describe("values", () => {
	test.each([
		["text, unescaped once", String.raw`NOTE:a\, b\nc\\n`, ["note", {}, "text", "a, b\nc\\n"]],
		[
			"a list as several values",
			"NICKNAME:Bob,Bobby",
			["nickname", {}, "text", "Bob", "Bobby"],
		],
		["an empty list as one empty value", "NICKNAME:", ["nickname", {}, "text", ""]],
		[
			"a structured value as an array, a component of several values as a list",
			"N:Stevenson;John;Philip,Paul;;Jr.,M.D.;;Jr.",
			[
				"n",
				{},
				"text",
				["Stevenson", "John", ["Philip", "Paul"], "", ["Jr.", "M.D."], "", "Jr."],
			],
		],
		[
			"a structured value of one component as an array still",
			"ORG:ABC\\, Inc.",
			["org", {}, "text", ["ABC, Inc."]],
		],
		["a URI", "URL:https://example.com/a,b;c", ["url", {}, "uri", "https://example.com/a,b;c"]],
		["a language tag", "LANG:fr-CA", ["lang", {}, "language-tag", "fr-CA"]],
		["an integer as a number", "X-N;VALUE=integer:-42", ["x-n", {}, "integer", -42]],
		["a float as a number", "X-N;VALUE=float:1.5", ["x-n", {}, "float", 1.5]],
		["a boolean as a boolean", "X-N;VALUE=boolean:TRUE", ["x-n", {}, "boolean", true]],
		[
			"a date in extended form",
			"BDAY:19960415",
			["bday", {}, "date-and-or-time", "1996-04-15"],
		],
		["a date without a year", "BDAY:--0415", ["bday", {}, "date-and-or-time", "--04-15"]],
		[
			"a date-time",
			"BDAY:19961022T140000-0500",
			["bday", {}, "date-and-or-time", "1996-10-22T14:00:00-05:00"],
		],
		[
			"a time alone, after a T",
			"BDAY:T102200Z",
			["bday", {}, "date-and-or-time", "T10:22:00Z"],
		],
		["an hour alone", "BDAY:T10", ["bday", {}, "date-and-or-time", "T10"]],
		[
			"a truncated time in the basic form, the only one it has",
			"BDAY:T-2050+0530",
			["bday", {}, "date-and-or-time", "T-2050+0530"],
		],
		["a timestamp", "REV:19951031T222710Z", ["rev", {}, "timestamp", "1995-10-31T22:27:10Z"]],
		["a UTC offset", "TZ;VALUE=utc-offset:-0500", ["tz", {}, "utc-offset", "-05:00"]],
		[
			"an unknown property as written, escapes kept",
			String.raw`X-COFFEE-DATA:Stenophylla;Guinea\,Africa`,
			["x-coffee-data", {}, "unknown", String.raw`Stenophylla;Guinea\,Africa`],
		],
		[
			"a value its type does not read, under the type it states",
			"BDAY;VALUE=date-and-or-time:circa 1800",
			["bday", {}, "date-and-or-time", "circa 1800"],
		],
		[
			"a value stated as text the reader left raw, never under the type text",
			String.raw`NOTE;ENCODING=b;VALUE=text:hello\, world!`,
			["note", {}, "unknown", String.raw`hello\, world!`],
		],
		[
			"a value its default type does not read",
			"BDAY:102200",
			["bday", {}, "unknown", "102200"],
		],
	])("%s", (_what, line, expected) => {
		expect(vCardPropsOf(line)).toEqual([expected]);
	});

	test("inline binary, which 4.0 does not have, as the data: URI the normaliser makes", () => {
		const data = new Uint8Array([0xff, 0xd8, 0xff]);
		expect(jCardOf({ kind: "binary", data, mediaType: "image/jpeg" })).toEqual([
			["x-test", {}, "uri", "data:image/jpeg;base64,/9j/"],
		]);
	});

	test("a structured value without a component as an empty array", () => {
		expect(jCardOf({ kind: "structured", components: [[], ["a"]] })).toEqual([
			["x-test", {}, "text", ["", "a"]],
		]);
	});

	test("a date out of its range is a fault of the caller's model", () => {
		const value = { kind: "date-and-or-time", value: { month: 13 }, raw: "--13" } as const;
		expect(() => jCardOf(value)).toThrow(RangeError);
	});
});

describe("parameters", () => {
	test("names in lowercase, one value as a string, several as a list", () => {
		expect(vCardPropsOf('X-FOO;X-BAR=Hello;TYPE=a,b;PREF=1;SORT-AS="x,y":World!')).toEqual([
			[
				"x-foo",
				{ "x-bar": "Hello", type: ["a", "b"], pref: "1", "sort-as": "x,y" },
				"unknown",
				"World!",
			],
		]);
	});

	test("VALUE is the type and no parameter", () => {
		expect(vCardPropsOf("TEL;VALUE=uri;TYPE=home:tel:+33-01-23-45-67")).toEqual([
			["tel", { type: "home" }, "uri", "tel:+33-01-23-45-67"],
		]);
		expect(vCardPropsOf("X-FOO;VALUE=X-THING:abc")).toEqual([["x-foo", {}, "x-thing", "abc"]]);
	});

	test("the group is the last parameter, in lowercase", () => {
		expect(vCardPropsOf("ITEM1.X-FOO;X-BAR=Hello:World!")).toEqual([
			["x-foo", { "x-bar": "Hello", group: "item1" }, "unknown", "World!"],
		]);
	});
});
