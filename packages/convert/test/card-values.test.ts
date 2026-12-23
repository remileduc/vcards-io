import { describe, expect, test } from "vitest";
import { CARD, cardOf, convert, declined } from "./helpers/fixtures.js";

describe("one value of the Card", () => {
	test.each([
		[
			"UID, a URI",
			"UID:urn:uuid:f81d4fae-7dec-11d0-a765-00a0c91e6bf6",
			"uid",
			"urn:uuid:f81d4fae-7dec-11d0-a765-00a0c91e6bf6",
		],
		["UID, a text as written", "UID;VALUE=text:a,b", "uid", "a,b"],
		[
			"PRODID",
			"PRODID:-//ONLINE DIRECTORY//NONSGML Version 1//EN",
			"prodId",
			"-//ONLINE DIRECTORY//NONSGML Version 1//EN",
		],
		["LANGUAGE", "LANGUAGE:de-AT", "language", "de-AT"],
		["KIND, in lowercase", "KIND:Org", "kind", "org"],
		["CREATED", "CREATED:20220705T093412Z", "created", "2022-07-05T09:34:12Z"],
		[
			"CREATED, its offset converted",
			"CREATED;VALUE=timestamp:20211022T140000-05",
			"created",
			"2021-10-22T19:00:00Z",
		],
		["REV", "REV:19951031T222710Z", "updated", "1995-10-31T22:27:10Z"],
	])("%s", (_what, line, key, value) => {
		expect(convert(line)).toEqual({ card: { ...CARD, [key]: value }, issues: [] });
	});

	test("the first that reads wins, and a later one is kept as it is", () => {
		const lines = [
			"UID:",
			"UID:a",
			"UID:b",
			"KIND:thing",
			"KIND:group",
			"KIND:org",
			"REV:x",
			"REV:19951031T222710Z",
		];
		expect(convert(...lines)).toEqual({
			card: {
				...CARD,
				uid: "a",
				kind: "group",
				updated: "1995-10-31T22:27:10Z",
				vCardProps: [
					["uid", {}, "uri", ""],
					["uid", {}, "uri", "b"],
					["kind", {}, "text", "thing"],
					["kind", {}, "text", "org"],
					["rev", {}, "unknown", "x"],
				],
			},
			// The empty one is no value the Card misses: kept, and nothing is said of it.
			issues: [
				declined("UID", 5),
				declined("KIND", 6),
				declined("KIND", 8),
				declined("REV", 9),
			],
		});
	});

	test("REV without a zone, or of a date alone, is read as UTC with a warning", () => {
		const floating = convert("REV:19951031T222710");
		expect(floating.card.updated).toBe("1995-10-31T22:27:10Z");
		expect(floating.issues).toMatchObject([
			{
				severity: "warning",
				code: "utc-assumed",
				message: "REV has no time zone: read as UTC",
			},
		]);
		const date = convert("REV:1995-10-31");
		expect(date.card.updated).toBe("1995-10-31T00:00:00Z");
		expect(date.issues.map((issue) => issue.message)).toEqual([
			"REV is a date without a time: read as midnight UTC",
		]);
	});

	test("a second REV is not read: the one warning says so, none that it has no zone", () => {
		const { issues } = convert("REV:19951031T222710Z", "REV:19961031T222710");
		expect(issues).toEqual([declined("REV", 4)]);
	});

	test("a parameter has no object to stay in: the value is kept and the loss is said", () => {
		const { card, issues } = convert("item1.UID;X-A=1;PID=1.1,2.1:urn:uuid:1");
		expect(card).toEqual({ ...CARD, uid: "urn:uuid:1" });
		expect(issues).toEqual([
			{
				severity: "info",
				code: "parameter-dropped",
				message:
					'Parameter "X-A" dropped with its value "1": the Card holds the value of UID and no parameter of it',
				line: 3,
				property: "item1.UID",
			},
			{
				severity: "info",
				code: "parameter-dropped",
				message:
					'Parameter "PID" dropped with its value "1.1,2.1": the Card holds the value of UID and no parameter of it',
				line: 3,
				property: "item1.UID",
			},
		]);
	});

	test("VALUE is no loss", () => {
		expect(convert("UID;VALUE=text:abc").issues).toEqual([]);
	});
});

describe("FN", () => {
	test("is the full name", () => {
		expect(cardOf("FN:John Q. Public\\, Esq.").name).toEqual({ full: "John Q. Public, Esq." });
	});

	test("of several, the one with the fewest parameters is the name, the first of those", () => {
		const { card, issues } = convert(
			"FN;LANGUAGE=en;PID=1.1:A",
			"FN;LANGUAGE=fr:B",
			"FN:",
			"FN;X-A=1:C",
		);
		expect(card).toEqual({
			...CARD,
			name: { full: "B" },
			vCardProps: [
				["fn", { language: "en", pid: "1.1" }, "text", "A"],
				["fn", { "x-a": "1" }, "text", "C"],
			],
		});
		expect(issues.map((issue) => issue.message)).toEqual([
			declined("FN", 3).message,
			'Parameter "LANGUAGE" dropped with its value "fr": the Card holds the value of FN and no parameter of it',
			"FN is empty and names nobody: dropped",
			declined("FN", 6).message,
		]);
	});

	test("a derived one is no candidate", () => {
		expect(cardOf("FN;X-A=1;X-B=2:Jane", "FN;DERIVED=TRUE:J. Doe").name).toEqual({
			full: "Jane",
		});
	});
});

describe("GRAMGENDER", () => {
	test("is the grammatical gender, in lowercase, with its parameters on SpeakToAs", () => {
		expect(cardOf("GRAMGENDER;LANGUAGE=de:Feminine").speakToAs).toEqual({
			grammaticalGender: "feminine",
			vCardParams: { language: "de" },
		});
	});

	test("an unknown word and a second one are kept as they are", () => {
		expect(cardOf("GRAMGENDER:fluid", "GRAMGENDER:NEUTER", "GRAMGENDER:common")).toEqual({
			...CARD,
			speakToAs: { grammaticalGender: "neuter" },
			vCardProps: [
				["gramgender", {}, "text", "fluid"],
				["gramgender", {}, "text", "common"],
			],
		});
	});
});

describe("CATEGORIES", () => {
	test("each value of each line is a keyword, once", () => {
		expect(cardOf("CATEGORIES:a,B,,a", "CATEGORIES:c,B").keywords).toEqual({
			a: true,
			B: true,
			c: true,
		});
	});

	test("a line of no value, or with a value that cannot be a key, is kept whole", () => {
		const long = "k".repeat(256);
		expect(
			cardOf(
				"CATEGORIES:",
				"CATEGORIES:ok,__proto__",
				`CATEGORIES:${long}`,
				"CATEGORIES:constructor",
			),
		).toEqual({
			...CARD,
			keywords: { constructor: true },
			vCardProps: [
				["categories", {}, "text", ""],
				["categories", {}, "text", "ok", "__proto__"],
				["categories", {}, "text", long],
			],
		});
	});

	test("a parameter is lost, and said", () => {
		expect(convert("CATEGORIES;PREF=1:a").issues).toMatchObject([
			{ severity: "info", code: "parameter-dropped", property: "CATEGORIES" },
		]);
	});

	test("a group that ties it to another property is lost, and said", () => {
		const { card, issues } = convert("item1.CATEGORIES:a", "item1.X-ABLABEL:foo");
		expect(card.keywords).toEqual({ a: true });
		expect(issues).toEqual([
			{
				severity: "info",
				code: "parameter-dropped",
				message:
					'Group "item1" of CATEGORIES dropped: the Card holds the value of CATEGORIES and no group of it',
				line: 3,
				property: "item1.CATEGORIES",
			},
		]);
		// Alone in its group, it loses nothing.
		expect(convert("item1.CATEGORIES:a").issues).toEqual([]);
	});
});

describe("MEMBER", () => {
	const member = "urn:uuid:03a0e51f-d1aa-4385-8a53-e29025acd8af";

	test("is a member of a group, whose KIND may come after it", () => {
		expect(
			cardOf(
				`MEMBER:${member}`,
				"MEMBER:mailto:a@b.example",
				`MEMBER:${member}`,
				"KIND:group",
			),
		).toEqual({
			...CARD,
			kind: "group",
			members: { [member]: true, "mailto:a@b.example": true },
		});
	});

	test("is kept as it is in a Card that is no group", () => {
		const kept = [["member", {}, "uri", member]];
		expect(cardOf(`MEMBER:${member}`)).toEqual({ ...CARD, vCardProps: kept });
		expect(cardOf("KIND:org", `MEMBER:${member}`, "KIND:group")).toEqual({
			...CARD,
			kind: "org",
			vCardProps: [...kept, ["kind", {}, "text", "group"]],
		});
		// A derived KIND is not read, so the Card is no group.
		expect(cardOf("KIND;DERIVED=TRUE:group", `MEMBER:${member}`).members).toBeUndefined();
	});

	test("a value that cannot be a key, or is none, is kept as it is", () => {
		expect(cardOf("KIND:group", "MEMBER:__proto__", "MEMBER:", "MEMBER;VALUE=text:a")).toEqual({
			...CARD,
			kind: "group",
			vCardProps: [
				["member", {}, "uri", "__proto__"],
				["member", {}, "uri", ""],
				["member", {}, "text", "a"],
			],
		});
	});
});
