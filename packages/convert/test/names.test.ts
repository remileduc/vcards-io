import { describe, expect, test } from "vitest";
import { cardOf, convert } from "./helpers/fixtures.js";

const CARD = { "@type": "Card", version: "2.0" } as const;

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
			vCardProps: [
				["n", {}, "text", ["", "", "", "", "", "", ""]],
				["n", {}, "text", ["Roe", "Richard", "", "", "", "", ""]],
			],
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

describe("a card of many names", () => {
	// A scan of the long one for each of the others would be a thousand million steps.
	test("is read in one pass, whatever stands in it", () => {
		const names = Array.from({ length: 20_000 }, (_, i) => `N;ALTID=${i % 7}:Doe${i};;;;`);
		const card = cardOf(`N:${"a,".repeat(50_000)}a;;;;`, ...names);
		expect(card.name?.components).toHaveLength(50_001);
		expect(card.vCardProps).toHaveLength(20_000);
	});
});
