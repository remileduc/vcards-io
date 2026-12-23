import { describe, expect, test } from "vitest";
import { CARD, cardOf, convert } from "./helpers/fixtures.js";

const PHONETIC = "phonetic";
const ADR1 = "adr1";

describe("an ALTID set", () => {
	const BOSS = "TITLE;ALTID=1;LANGUAGE=en:Boss";
	const PATRON = "TITLE;ALTID=1;LANGUAGE=fr:Patron";
	const CHEF = "TITLE;ALTID=1:Chef";
	const kept = (language: string, name: string) => [
		"title",
		{ altid: "1", language },
		"text",
		name,
	];

	test("is read once: its base, with its ALTID, the others kept as they are", () => {
		expect(convert(BOSS, PATRON)).toEqual({
			card: {
				...CARD,
				titles: {
					title1: {
						name: "Boss",
						kind: "title",
						vCardParams: { altid: "1", language: "en" },
					},
				},
				vCardProps: [kept("fr", "Patron")],
			},
			issues: [
				{
					severity: "info",
					code: "not-converted",
					message:
						"TITLE says another of its ALTID set again: kept as written in vCardProps",
					line: 4,
					property: "TITLE",
				},
			],
		});
	});

	test("has for base the member without a language, wherever it stands", () => {
		const card = cardOf(BOSS, PATRON, CHEF);
		expect(card.titles).toEqual({
			title1: { name: "Chef", kind: "title", vCardParams: { altid: "1" } },
		});
		expect(card.vCardProps).toEqual([kept("en", "Boss"), kept("fr", "Patron")]);
	});

	test("else the member in the language of the card, in any case, wherever LANGUAGE stands", () => {
		const card = cardOf(BOSS, PATRON, "LANGUAGE:FR");
		expect(Object.values(card.titles ?? {})[0]?.name).toBe("Patron");
		expect(card.vCardProps).toEqual([kept("en", "Boss")]);
	});

	test("reads the language of the Card as the Card does: the first LANGUAGE that is read", () => {
		const lines = ["LANGUAGE;DERIVED=true:en", "LANGUAGE:", "LANGUAGE:fr", "LANGUAGE:en"];
		expect(
			Object.values(cardOf(BOSS, "TITLE;ALTID=1;LANGUAGE=FR:Patron", ...lines).titles ?? {}),
		).toEqual([{ name: "Patron", kind: "title", vCardParams: { altid: "1", language: "FR" } }]);
		// A LANGUAGE that is no base of its own set is not the language of the Card.
		const set = ["LANGUAGE;ALTID=2;LANGUAGE=fr:fr", "LANGUAGE;ALTID=2:en"];
		const card = cardOf(...set, PATRON, BOSS);
		expect(card.language).toBe("en");
		expect(Object.values(card.titles ?? {})[0]?.name).toBe("Boss");
	});

	test("else its first member", () => {
		const card = cardOf("LANGUAGE:de", PATRON, BOSS);
		expect(Object.values(card.titles ?? {})[0]?.name).toBe("Patron");
		expect(card.vCardProps).toEqual([kept("en", "Boss")]);
	});

	test("is made of the properties of one name that have one ALTID", () => {
		const lines = [
			BOSS,
			"ROLE;ALTID=1;LANGUAGE=fr:Chef de projet",
			"TITLE;ALTID=2;LANGUAGE=fr:Patron",
		];
		const card = cardOf(...lines, "TITLE;LANGUAGE=fr:Directeur", "TITLE;ALTID=1,2:Both");
		expect(Object.values(card.titles ?? {}).map((title) => title.name)).toEqual([
			"Boss",
			"Chef de projet",
			"Patron",
			"Directeur",
			"Both",
		]);
		expect(card.vCardProps).toBeUndefined();
	});

	test("counts no derived property, which is not read at all", () => {
		const card = cardOf("TITLE;ALTID=1;DERIVED=true:Chef", BOSS, PATRON);
		expect(Object.values(card.titles ?? {})[0]?.name).toBe("Boss");
		expect(card.vCardProps).toEqual([kept("fr", "Patron")]);
	});

	test("keeps the group of a member that is kept as it is", () => {
		const card = cardOf(`item1.${BOSS}`, `item1.${PATRON}`);
		expect(Object.values(card.titles ?? {})[0]?.vCardParams).toEqual({
			altid: "1",
			language: "en",
			group: "item1",
		});
		expect(card.vCardProps).toEqual([
			["title", { altid: "1", language: "fr", group: "item1" }, "text", "Patron"],
		]);
	});

	test("of a property that has no handler is kept whole", () => {
		expect(cardOf("X-A;ALTID=1:a", "X-A;ALTID=1;LANGUAGE=fr:b").vCardProps).toHaveLength(2);
	});
});

describe("the ALTID set of a value of the Card", () => {
	test("gives the full name its base, not the FN of the fewest parameters", () => {
		const { card, issues } = convert(
			"FN;ALTID=1;LANGUAGE=fr;X-A=1:Jean Dupont",
			"FN;ALTID=1;LANGUAGE=en:John Bridge",
			"LANGUAGE:fr",
		);
		expect(card.name).toEqual({ full: "Jean Dupont" });
		expect(card.vCardProps).toEqual([
			["fn", { altid: "1", language: "en" }, "text", "John Bridge"],
		]);
		// The base has no object to keep its own ALTID and LANGUAGE in (2026-12-03).
		expect(issues.map((issue) => issue.code)).toEqual([
			"parameter-dropped",
			"parameter-dropped",
			"parameter-dropped",
			"not-converted",
		]);
	});

	test("lets a KIND that is no base decide nothing", () => {
		const lines = ["KIND;ALTID=1;LANGUAGE=fr:group", "KIND;ALTID=1:org", "MEMBER:urn:uuid:a"];
		const card = cardOf(...lines);
		expect(card.kind).toBe("org");
		expect(card.members).toBeUndefined();
	});
});

describe("PHONETIC", () => {
	const WRITTEN = "N;ALTID=1;LANGUAGE=zh-Hant:孫;中山;文,逸仙;;";
	const SAID =
		"N;ALTID=1;PHONETIC=jyut;SCRIPT=Latn;LANGUAGE=yue:syun1;zung1saan1;man4,jat6sin1;;";
	const components = [
		{ kind: "surname", value: "孫", phonetic: "syun1" },
		{ kind: "given", value: "中山", phonetic: "zung1saan1" },
		{ kind: "given2", value: "文", phonetic: "man4" },
		{ kind: "given2", value: "逸仙", phonetic: "jat6sin1" },
	];

	test("says how the base of its set is pronounced, whichever comes first", () => {
		const name = {
			components,
			phoneticSystem: "jyut",
			phoneticScript: "Latn",
			// The ALTID tied the two lines and nothing else: the Name says it by itself.
			vCardParams: { language: "zh-Hant" },
		};
		for (const lines of [
			[WRITTEN, SAID],
			[SAID, WRITTEN],
		]) {
			const { card, issues } = convert(...lines);
			expect(card).toEqual({ ...CARD, name });
			// What the pronunciation says of itself has no place in the Name.
			expect(issues).toEqual([
				{
					severity: "info",
					code: "parameter-dropped",
					message:
						'Parameter "LANGUAGE" dropped with its value "yue": the Card holds the value of N and no parameter of it',
					line: lines[0] === SAID ? 3 : 4,
					property: "N",
				},
			]);
		}
	});

	test("leaves the ALTID of its base in the Card when the set holds a third property", () => {
		// A second pronunciation is kept as it is, with the ALTID that says what it is of.
		const { name, vCardProps } = cardOf(
			"N;ALTID=1:孫;中山;;;",
			"N;ALTID=1;PHONETIC=jyut:syun1;;;;",
			"N;ALTID=1;PHONETIC=piny:sūn;;;;",
		);
		expect(name?.phoneticSystem).toBe("jyut");
		expect(name?.vCardParams).toEqual({ altid: "1" });
		expect(vCardProps).toHaveLength(1);
	});

	test("names a system, a script, or both", () => {
		const said = (params: string) =>
			cardOf("N;ALTID=1:Smith;John;;;", `N;ALTID=1;${params}:smɪθ;;;;`);
		expect(said("PHONETIC=IPA").name).toMatchObject({ phoneticSystem: "ipa" });
		expect(said("PHONETIC=ipa").name?.phoneticScript).toBeUndefined();
		const script = said("PHONETIC=script;SCRIPT=Latn").name;
		expect(script).toMatchObject({ phoneticScript: "Latn" });
		expect(script?.phoneticSystem).toBeUndefined();
		expect(script?.components?.[0]).toEqual({
			kind: "surname",
			value: "Smith",
			phonetic: "smɪθ",
		});
	});

	test("need not say every value, and is said of the value at its own position", () => {
		const { name } = cardOf("N;ALTID=1:Smith;John,Jack;;;", "N;ALTID=1;PHONETIC=ipa:;,dʒæk;;;");
		expect(name?.components).toEqual([
			{ kind: "surname", value: "Smith" },
			{ kind: "given", value: "John" },
			{ kind: "given", value: "Jack", phonetic: "dʒæk" },
		]);
	});

	test.each([
		["names a system that is none", "PHONETIC=x-mine;SCRIPT=Latn:smɪθ;;;;"],
		["names no system and no script", "PHONETIC=script:smɪθ;;;;"],
		["says a value the name has not", "PHONETIC=ipa:smɪθ;;dʒɒn;;"],
		["says nothing", "PHONETIC=ipa:;;;;"],
		["is no structured value", "PHONETIC=ipa;VALUE=uri:http://a.example"],
	])("one that %s is kept as it is, and the name is read without it", (_what, said) => {
		const card = cardOf("N;ALTID=1:Smith;John;;;", `N;ALTID=1;${said}`);
		expect(card.name).toEqual({
			components: [
				{ kind: "surname", value: "Smith" },
				{ kind: "given", value: "John" },
			],
			vCardParams: { altid: "1" },
		});
		expect(card.vCardProps).toHaveLength(1);
	});

	test("of a value the name does not read is kept as it is, not merged in part", () => {
		// The surname is read as the secondary surname it is written as again.
		const card = cardOf("N;ALTID=1:Perez;;;;;Perez;", "N;ALTID=1;PHONETIC=ipa:pe;;;;;;");
		expect(card.name).toEqual({
			components: [{ kind: "surname2", value: "Perez" }],
			vCardParams: { altid: "1" },
		});
		expect(card.vCardProps).toHaveLength(1);
		// Said the same way, it is read the same way.
		const both = cardOf("N;ALTID=1:Perez;;;;;Perez;", "N;ALTID=1;PHONETIC=ipa:pe;;;;;pe;");
		expect(both.name?.components).toEqual([
			{ kind: "surname2", value: "Perez", phonetic: "pe" },
		]);
		expect(both.vCardProps).toBeUndefined();
	});

	test("says what it loses: a SCRIPT that is none, like its language", () => {
		const { card, issues } = convert(
			"N;ALTID=1:Sun;;;;",
			"N;ALTID=1;PHONETIC=ipa;SCRIPT=Latn,Cyrl:sʌn;;;;",
		);
		expect(card.name).toMatchObject({ phoneticSystem: "ipa" });
		expect(card.name?.phoneticScript).toBeUndefined();
		expect(issues.map((issue) => issue.message)).toEqual([
			'Parameter "SCRIPT" dropped with its value "Latn,Cyrl": the Card holds the value of N and no parameter of it',
		]);
	});

	test("of a set written in several languages is kept as it is: nothing says which it is of", () => {
		const card = cardOf("N;ALTID=1:Sun;Yat-sen;;;", WRITTEN, SAID);
		expect(card.name).toEqual({
			components: [
				{ kind: "surname", value: "Sun" },
				{ kind: "given", value: "Yat-sen" },
			],
			vCardParams: { altid: "1" },
		});
		expect(card.vCardProps).toHaveLength(2);
	});

	test("is the first of its set: a second pronunciation is kept as it is", () => {
		const card = cardOf(WRITTEN, SAID, "N;ALTID=1;PHONETIC=piny;LANGUAGE=cmn:sūn;;;;");
		expect(card.name?.phoneticSystem).toBe("jyut");
		expect(card.vCardProps).toEqual([
			[
				"n",
				{ altid: "1", phonetic: "piny", language: "cmn" },
				"text",
				["sūn", "", "", "", "", "", ""],
			],
		]);
	});

	test("is never a name by itself", () => {
		for (const lines of [[SAID], ["N;PHONETIC=ipa:smɪθ;;;;"], [SAID, SAID]]) {
			const card = cardOf(...lines);
			expect(card.name).toBeUndefined();
			expect(card.vCardProps).toHaveLength(lines.length);
		}
		// Nor the base of its set: the name is the member that is written.
		expect(cardOf(SAID, "N;ALTID=1;LANGUAGE=en:Sun;Yat-sen;;;").name?.components?.[0]).toEqual({
			kind: "surname",
			value: "Sun",
		});
	});

	test("of an N that is not the name of the Card is kept with it", () => {
		const card = cardOf("N:Doe;Jane;;;", WRITTEN, SAID);
		expect(card.name?.components).toHaveLength(2);
		expect(card.name?.phoneticSystem).toBeUndefined();
		expect(card.vCardProps?.map(([name, params]) => [name, params[PHONETIC]])).toEqual([
			["n", undefined],
			["n", "jyut"],
		]);
	});

	test("says how an address is pronounced, component by component", () => {
		const lines = [
			"ADR;ALTID=1;LANGUAGE=ja:;;永田町1-7-1;千代田区;東京都;;;;;;1-7-1;永田町;;;;;;",
			"ADR;ALTID=1;PHONETIC=script;SCRIPT=Latn:;;Nagatacho 1-7-1;Chiyoda-ku;Tokyo;;;;;;1-7-1;Nagatacho;;;;;;",
			"ADR;ALTID=2:;;1 Main St;;;;",
			"ADR;ALTID=2;PHONETIC=ipa:;;;taʊn;;;",
		];
		expect(cardOf(...lines)).toEqual({
			...CARD,
			addresses: {
				adr1: {
					// The street is said in detail: the whole of it is not read, nor its pronunciation.
					components: [
						{ kind: "number", value: "1-7-1", phonetic: "1-7-1" },
						{ kind: "name", value: "永田町", phonetic: "Nagatacho" },
						{ kind: "locality", value: "千代田区", phonetic: "Chiyoda-ku" },
						{ kind: "region", value: "東京都", phonetic: "Tokyo" },
					],
					phoneticScript: "Latn",
					vCardParams: { language: "ja" },
				},
				adr2: {
					components: [{ kind: "name", value: "1 Main St" }],
					vCardParams: { altid: "2" },
				},
			},
			vCardProps: [
				[
					"adr",
					{ altid: "2", phonetic: "ipa" },
					"text",
					["", "", "", "taʊn", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
				],
			],
		});
	});

	test("of an address names its system on the Address, and is no address by itself", () => {
		const said = "ADR;ALTID=1;PHONETIC=ipa:;;;taʊn;;;";
		expect(cardOf("ADR;ALTID=1:;;;Town;;;", said).addresses).toEqual({
			adr1: {
				components: [{ kind: "locality", value: "Town", phonetic: "taʊn" }],
				phoneticSystem: "ipa",
			},
		});
		for (const lines of [[said], ["ADR;PHONETIC=ipa:;;;taʊn;;;"]]) {
			const card = cardOf(...lines);
			expect(card.addresses).toBeUndefined();
			expect(card.vCardProps).toHaveLength(1);
		}
	});

	test("of a street the address reads in detail is kept as it is, unless detailed too", () => {
		const base = "ADR;ALTID=1:;;Main St 5;City;;;;;;;5;Main St;;;;;;";
		const whole = cardOf(base, "ADR;ALTID=1;PHONETIC=ipa:;;meɪn striːt faɪv;sɪti;;;");
		expect(whole.addresses?.[ADR1]?.phoneticSystem).toBeUndefined();
		expect(whole.vCardProps).toHaveLength(1);
		const { card, issues } = convert(
			base,
			"ADR;ALTID=1;PHONETIC=ipa:;;meɪn striːt faɪv;sɪti;;;;;;;faɪv;meɪn striːt;;;;;;",
		);
		expect(card.addresses?.[ADR1]?.components).toEqual([
			{ kind: "number", value: "5", phonetic: "faɪv" },
			{ kind: "name", value: "Main St", phonetic: "meɪn striːt" },
			{ kind: "locality", value: "City", phonetic: "sɪti" },
		]);
		// Each line says which street it drops for its details.
		expect(issues.map((issue) => [issue.code, issue.line])).toEqual([
			["component-dropped", 3],
			["component-dropped", 4],
		]);
	});

	test("on another property is a parameter like another", () => {
		const card = cardOf("TITLE;ALTID=1;PHONETIC=ipa:bɒs", "TITLE;ALTID=1;LANGUAGE=en:Boss");
		expect(card.titles).toEqual({
			title1: { name: "bɒs", kind: "title", vCardParams: { altid: "1", phonetic: "ipa" } },
		});
		expect(card.vCardProps).toHaveLength(1);
	});
});
