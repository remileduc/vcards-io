import { describe, expect, test } from "vitest";
import { CARD, cardOf, convert } from "./helpers/fixtures.js";

describe("N", () => {
	test("makes a component of each value, in the order of the line, the empty ones left out", () => {
		expect(convert("N:Stevenson;John;Philip,Paul;Dr.;M.D.,A.C.P.;Smith;III")).toEqual({
			card: {
				...CARD,
				name: {
					components: [
						{ kind: "surname", value: "Stevenson" },
						{ kind: "given", value: "John" },
						{ kind: "given2", value: "Philip" },
						{ kind: "given2", value: "Paul" },
						{ kind: "title", value: "Dr." },
						{ kind: "credential", value: "M.D." },
						{ kind: "credential", value: "A.C.P." },
						{ kind: "surname2", value: "Smith" },
						{ kind: "generation", value: "III" },
					],
				},
			},
			issues: [],
		});
		expect(cardOf("N:;Yanis;;;").name).toEqual({
			components: [{ kind: "given", value: "Yanis" }],
		});
	});

	test("reads the five components of an older card as it reads seven", () => {
		const { name } = cardOf("N:Public;John;Quinlan;Mr.;Esq.");
		expect(name?.components?.map((component) => component.kind)).toEqual([
			"surname",
			"given",
			"given2",
			"title",
			"credential",
		]);
	});

	test("reads once a value written again in the component RFC 9554 added for it", () => {
		const { name } = cardOf("N:Garcia,Lopez,Garcia;Ana;;;Jr.,PhD,III;Lopez;Jr.,III");
		expect(name?.components).toEqual([
			{ kind: "surname", value: "Garcia" },
			{ kind: "surname", value: "Garcia" },
			{ kind: "given", value: "Ana" },
			{ kind: "credential", value: "PhD" },
			{ kind: "surname2", value: "Lopez" },
			{ kind: "generation", value: "Jr." },
			{ kind: "generation", value: "III" },
		]);
	});

	test("never says the components are ordered, and keeps JSCOMPS as a parameter", () => {
		const { name } = cardOf('N;JSCOMPS=";1;0":Doe;Jane;;;;;');
		expect(name).toEqual({
			components: [
				{ kind: "surname", value: "Doe" },
				{ kind: "given", value: "Jane" },
			],
			vCardParams: { jscomps: ";1;0" },
		});
	});

	test("joins the Name of FN, whichever comes first", () => {
		const name = { components: [{ kind: "surname", value: "Doe" }], full: "Jane Doe" };
		expect(cardOf("FN:Jane Doe", "N:Doe;;;;").name).toEqual(name);
		expect(cardOf("N:Doe;;;;", "FN:Jane Doe").name).toEqual(name);
	});

	test("keeps on the Name the parameters of N, and its group while it ties something", () => {
		expect(cardOf("item1.N;X-A=1:Doe;;;;", "FN:Jane Doe", "item1.X-FOO:1").name).toEqual({
			components: [{ kind: "surname", value: "Doe" }],
			full: "Jane Doe",
			vCardParams: { "x-a": "1", group: "item1" },
		});
		expect(cardOf("item1.N:Doe;;;;").name).toEqual({
			components: [{ kind: "surname", value: "Doe" }],
		});
		// The Name the group knows is the one FN writes to, not a copy of it.
		expect(cardOf("item1.N:Doe;;;;", "FN:Jane Doe", "item1.X-FOO:1").name).toEqual({
			components: [{ kind: "surname", value: "Doe" }],
			full: "Jane Doe",
			vCardParams: { group: "item1" },
		});
	});

	test("a Card has one name: the first N that holds one, a later one kept as it is", () => {
		expect(cardOf("N:;;;;", "N:Doe;Jane;;;", "N:Roe;Richard;;;")).toEqual({
			...CARD,
			name: {
				components: [
					{ kind: "surname", value: "Doe" },
					{ kind: "given", value: "Jane" },
				],
			},
			// The empty one names nobody: it is not kept.
			vCardProps: [["n", {}, "text", ["Roe", "Richard", "", "", "", "", ""]]],
		});
	});

	test("an N that is no name is kept as it is", () => {
		// A text where a structured value is expected, and more components than N has.
		for (const line of ["N;VALUE=uri:http://a.example", "N:a;b;c;d;e;f;g;h"]) {
			const card = cardOf(line);
			expect(card.name, line).toBeUndefined();
			expect(card.vCardProps, line).toHaveLength(1);
		}
		// Empty components past the seventh are no more than padding.
		expect(cardOf("N:Doe;;;;;;;;").name).toEqual({
			components: [{ kind: "surname", value: "Doe" }],
		});
	});
});

describe("SORT-AS on N", () => {
	test("gives the key of each kind, by its position, however it is quoted", () => {
		const sortAs = { surname: "Harten", given: "Rene" };
		const value = "van der Harten;Rene,J.;Sir;R.D.O.N.";
		expect(cardOf(`N;SORT-AS="Harten,Rene":${value}`).name?.sortAs).toEqual(sortAs);
		expect(cardOf(`N;SORT-AS=Harten,Rene:${value}`).name?.sortAs).toEqual(sortAs);
		expect(cardOf('N;SORT-AS=",Rene":van der Harten;Rene;;;').name?.sortAs).toEqual({
			given: "Rene",
		});
	});

	test("stays a parameter when a key has no component of its kind", () => {
		for (const keys of ["Harten,Rene", ",,,,,,,x", ","]) {
			const { name } = cardOf(`N;SORT-AS="${keys}":van der Harten;;;;`);
			expect(name?.sortAs, keys).toBeUndefined();
			expect(name?.vCardParams, keys).toEqual({ "sort-as": keys });
		}
	});

	test("is the SORT-STRING of an older card, the space after its comma no part of a key", () => {
		const { name } = cardOf("N:van der Harten;Rene;;;", "SORT-STRING:Harten");
		expect(name?.sortAs).toEqual({ surname: "Harten" });
		const both = cardOf("N:van der Harten;Rene;;;", "SORT-STRING:Harten, Rene");
		expect(both.name?.sortAs).toEqual({ surname: "Harten", given: "Rene" });
		expect(cardOf('N;SORT-AS=" , Rene ":van der Harten;Rene;;;').name?.sortAs).toEqual({
			given: "Rene",
		});
	});
});

describe("the X-PHONETIC lines of the phones", () => {
	const JANE = "N:Doe;Jane;Ann;Dr.;";
	const read = (...lines: string[]) => convert(JANE, ...lines);

	test("each is the pronunciation of the one component of its kind, in the script of the letters", () => {
		const { card, issues } = read(
			"X-PHONETIC-FIRST-NAME:Jeyn",
			"X-PHONETIC-MIDDLE-NAME:An",
			"X-PHONETIC-LAST-NAME:Doh",
		);
		expect(card).toEqual({
			...CARD,
			name: {
				components: [
					{ kind: "surname", value: "Doe", phonetic: "Doh" },
					{ kind: "given", value: "Jane", phonetic: "Jeyn" },
					{ kind: "given2", value: "Ann", phonetic: "An" },
					{ kind: "title", value: "Dr." },
				],
				phoneticScript: "Latn",
			},
		});
		expect(issues).toEqual([]);
	});

	test("one line alone is read, before its N or after, and an empty one says nothing", () => {
		const name = {
			components: [
				{ kind: "surname", value: "Doe", phonetic: "Doh" },
				{ kind: "given", value: "Jane" },
			],
			phoneticScript: "Latn",
		};
		expect(cardOf("X-PHONETIC-LAST-NAME:Doh", "N:Doe;Jane;;;").name).toEqual(name);
		const card = cardOf("N:Doe;Jane;;;", "X-PHONETIC-LAST-NAME:Doh", "X-PHONETIC-FIRST-NAME:");
		expect(card.name).toEqual(name);
		expect(card.vCardProps).toEqual([["x-phonetic-first-name", {}, "text", ""]]);
	});

	test.each([
		["Kana", "ヤマダ", "タロー"],
		["Hira", "やまだ", "たろう"],
		["Hang", "김", "민준"],
		["Cyrl", "Иванов", "Иван"],
		["Latn", "Yamada-san", "O'Taro 2"],
	])(
		"the script is %s: what has no script, a space, a digit or a mark, counts for none",
		(script, last, first) => {
			const { name } = cardOf(
				"N:山田;太郎;;;",
				`X-PHONETIC-LAST-NAME:${last}`,
				`X-PHONETIC-FIRST-NAME:${first}`,
			);
			expect(name?.phoneticScript).toBe(script);
			expect(name?.components?.map((component) => component.phonetic)).toEqual([last, first]);
		},
	);

	test.each([
		["Bopo", "ㄓㄣ"],
		["Grek", "Τζέιν"],
		["Arab", "جين"],
		["Hebr", "ג׳יין"],
		["Deva", "जेन"],
		["Thai", "เจน"],
		["Hani", "珍"],
		// The long vowel mark is of both kana scripts: the first of the list is taken.
		["Kana", "ー"],
	])("a line of script %s is read", (script, text) => {
		const { name } = cardOf("N:Doe;Jane;;;", `X-PHONETIC-FIRST-NAME:${text}`);
		expect(name?.phoneticScript).toBe(script);
	});

	test.each([
		["letters of two scripts", ["X-PHONETIC-LAST-NAME:ヤマダ", "X-PHONETIC-FIRST-NAME:Taro"]],
		["a script the list has not", ["X-PHONETIC-LAST-NAME:Սմիթ"]],
		[
			"a kind the name has no component of",
			["X-PHONETIC-MIDDLE-NAME:An", "X-PHONETIC-LAST-NAME:Doh"],
		],
		["two lines of one name", ["X-PHONETIC-LAST-NAME:Doh", "X-PHONETIC-LAST-NAME:Dough"]],
	])("with %s all stay in vCardProps, and each is said", (_what, lines) => {
		const { card, issues } = convert("N:Doe;Jane;;;", "X-PHONETIC-FIRST-NAME:Jeyn", ...lines);
		expect(card.name).toEqual({
			components: [
				{ kind: "surname", value: "Doe" },
				{ kind: "given", value: "Jane" },
			],
		});
		expect(card.vCardProps?.map(([name]) => name)).toEqual([
			"x-phonetic-first-name",
			...lines.map((line) => line.slice(0, line.indexOf(":")).toLowerCase()),
		]);
		expect(issues.map((issue) => issue.code)).toEqual(
			card.vCardProps?.map(() => "not-converted"),
		);
	});

	test("lines of no letter say no script, and stay as they came", () => {
		const card = cardOf("N:Doe;Jane;;;", "X-PHONETIC-LAST-NAME:123");
		expect(card.name?.phoneticScript).toBeUndefined();
		expect(card.vCardProps).toEqual([["x-phonetic-last-name", {}, "text", "123"]]);
	});

	test("a kind the name has two components of is no place for one pronunciation", () => {
		const card = cardOf("N:Doe;Jane,Mary;;;", "X-PHONETIC-FIRST-NAME:Jeyn");
		expect(card.name?.phoneticScript).toBeUndefined();
		expect(card.vCardProps).toHaveLength(1);
	});

	test("without a name, or beside one that says its pronunciation itself, they stay as they came", () => {
		expect(cardOf("X-PHONETIC-FIRST-NAME:Jeyn").vCardProps).toHaveLength(1);
		const card = cardOf(
			"N;ALTID=1:Doe;Jane;;;",
			"N;ALTID=1;PHONETIC=ipa:/doʊ/;/dʒeɪn/;;;",
			"X-PHONETIC-FIRST-NAME:Jeyn",
		);
		expect(card.name).toEqual({
			components: [
				{ kind: "surname", value: "Doe", phonetic: "/doʊ/" },
				{ kind: "given", value: "Jane", phonetic: "/dʒeɪn/" },
			],
			phoneticSystem: "ipa",
		});
		expect(card.vCardProps).toEqual([["x-phonetic-first-name", {}, "text", "Jeyn"]]);
	});

	test("what a line says besides has no place, and is said to be dropped", () => {
		const { card, issues } = convert("N:Doe;Jane;;;", "item1.X-PHONETIC-FIRST-NAME;X-A=1:Jeyn");
		expect(card.name?.components?.[1]).toEqual({
			kind: "given",
			value: "Jane",
			phonetic: "Jeyn",
		});
		expect(card.vCardProps).toBeUndefined();
		expect(issues.map(({ severity, code }) => ({ severity, code }))).toEqual([
			{ severity: "info", code: "parameter-dropped" },
		]);
	});

	test("a long line is read in one pass for each script", () => {
		const long = "ア".repeat(200_000);
		const { name } = cardOf("N:山田;太郎;;;", `X-PHONETIC-LAST-NAME:${long}`);
		expect(name?.phoneticScript).toBe("Kana");
	});
});

describe("a card of many names", () => {
	// As many as one Card holds: a scan of the long one for each of the others would show.
	test("is read in one pass, whatever stands in it", () => {
		const names = Array.from({ length: 4000 }, (_, i) => `N;ALTID=${i % 7}:Doe${i};;;;`);
		const card = cardOf(`N:${"a,".repeat(15_000)}a;;;;`, ...names);
		expect(card.name?.components).toHaveLength(15_001);
		expect(card.vCardProps).toHaveLength(4000);
	});
});
