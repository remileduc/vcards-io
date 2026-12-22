import type { Card, JCardProp, Name } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { type ExportProfile, exportVCards, importVCards } from "../../src/index.js";
import { cardOf, contentLines, expectRoundTrip, said, written } from "../helpers/export.js";
import { vcard } from "../helpers/fixtures.js";

const ALL: readonly ExportProfile[] = ["android", "apple", "rfc"];

/** The FN of a Card, the first line of every card, and what is said of its full name. */
function fullName(members: Partial<Card>, profile: ExportProfile) {
	const { lines, issues } = written(members, profile);
	return { line: lines[0], issues: said(issues).filter(({ path }) => path === "/name/full") };
}

const derived = { severity: "info", code: "export-altered", path: "/name/full" };

const JOHN: Card["name"] = {
	components: [
		{ kind: "surname", value: "Smith" },
		{ kind: "given", value: "John" },
		{ kind: "title", value: "Dr." },
	],
};

describe("FN", () => {
	test("is the full name of the Card, in every profile, without a word", () => {
		for (const profile of ALL) {
			expect(fullName({ name: { full: "Dr. John Q. Public, Esq." } }, profile)).toEqual({
				line: String.raw`FN:Dr. John Q. Public\, Esq.`,
				issues: [],
			});
		}
	});

	test("is the full name as held, even when the components would read otherwise", () => {
		for (const profile of ALL) {
			expect(fullName({ name: { ...JOHN, full: "Johnny" } }, profile).line).toBe("FN:Johnny");
		}
	});

	describe("without a full name, rfc derives one and says so in the file", () => {
		test("from the components, in reading order", () => {
			expect(fullName({ name: JOHN }, "rfc")).toEqual({
				line: "FN;DERIVED=TRUE:Dr. John Smith",
				issues: [],
			});
		});

		test("else from what a contact list would show", () => {
			const organizations = { org1: { name: "ABC, Inc." } };
			const phones = { tel1: { number: "+1 555 0100" } };
			expect(fullName({ organizations, phones }, "rfc").line).toBe(
				String.raw`FN;DERIVED=TRUE:ABC\, Inc.`,
			);
			expect(fullName({ phones }, "rfc").line).toBe("FN;DERIVED=TRUE:+1 555 0100");
			// Not the placeholder a contact list shows: the file would say it as a name.
			expect(fullName({}, "rfc").line).toBe("FN;DERIVED=TRUE:");
			expect(fullName({ notes: { n1: { note: "x" } } }, "rfc").line).toBe("FN;DERIVED=TRUE:");
		});
	});

	describe("without a full name, android derives one from the components and nothing else", () => {
		test("which is said: 3.0 has no DERIVED, and the file reads back with a full name", () => {
			const { line, issues } = fullName({ name: JOHN }, "android");
			expect(line).toBe("FN:Dr. John Smith");
			expect(issues).toEqual([derived]);
		});

		test("a contact of no name gets an empty FN, not its organization or its number", () => {
			const members: Partial<Card> = {
				organizations: { org1: { name: "ABC, Inc." } },
				nicknames: { nick1: { name: "Abby" } },
				phones: { tel1: { number: "+1 555 0100" } },
			};
			expect(fullName(members, "android")).toEqual({ line: "FN:", issues: [] });
			const blank: Card["name"] = { components: [{ kind: "given", value: "  " }] };
			expect(fullName({ ...members, name: blank }, "android").line).toBe("FN:");
		});
	});

	describe("without a full name, apple derives one from what names the contact", () => {
		test("the components first, and it is said", () => {
			expect(fullName({ name: JOHN }, "apple")).toEqual({
				line: "FN:Dr. John Smith",
				issues: [derived],
			});
		});

		test("else a nickname, the organization, a job title: never a number", () => {
			const phones = { tel1: { number: "+1 555 0100" } };
			const titles = { title1: { name: "Director" } };
			const organizations = { org1: { name: "ABC, Inc." } };
			const nicknames = { nick1: { name: "Abby" } };
			expect(fullName({ phones, titles, organizations, nicknames }, "apple").line).toBe(
				"FN:Abby",
			);
			expect(fullName({ phones, titles, organizations }, "apple")).toEqual({
				line: String.raw`FN:ABC\, Inc.`,
				issues: [derived],
			});
			expect(fullName({ phones, titles }, "apple").line).toBe("FN:Director");
			expect(fullName({ phones }, "apple")).toEqual({ line: "FN:", issues: [] });
		});
	});

	test("an empty full name is none: said, and one is derived as without", () => {
		const empty = { severity: "info", code: "not-exported", path: "/name/full" };
		expect(fullName({ name: { ...JOHN, full: "" } }, "rfc")).toEqual({
			line: "FN;DERIVED=TRUE:Dr. John Smith",
			issues: [empty],
		});
		expect(fullName({ name: { ...JOHN, full: "" } }, "android")).toEqual({
			line: "FN:Dr. John Smith",
			issues: [empty, derived],
		});
	});

	test("the type a Name states of itself is no data: nothing is said of it", () => {
		for (const profile of ALL) {
			const { lines, issues } = written({ name: { "@type": "Name", full: "A" } }, profile);
			expect(lines).toEqual(profile === "rfc" ? ["FN:A"] : ["FN:A", "N:;;;;"]);
			expect(issues).toEqual([]);
		}
	});

	describe("the empty FN and N a phone gets for a contact of no name", () => {
		test("come back as no name: the Card is the same, and so is the file written again", () => {
			const card = cardOf({ uid: "urn:uuid:1" });
			const { text, issues } = exportVCards([card], { profile: "android" });
			expect(contentLines(text)).toEqual(["FN:", "N:;;;;", "UID:urn:uuid:1"]);
			expect(issues).toEqual([]);
			const again = importVCards(text).cards;
			expect(again).toEqual([card]);
			expect(exportVCards(again, { profile: "android" }).text).toBe(text);
		});

		test("a kept one, which no import makes, is not written a second time: said", () => {
			const vCardProps: JCardProp[] = [
				["fn", {}, "text", ""],
				["n", {}, "text", ["", "", "", "", ""]],
				["fn", { language: "en" }, "text", ""],
			];
			for (const profile of ALL) {
				const { lines, issues } = written({ vCardProps }, profile);
				expect(lines.filter((line) => /^(?:FN|N):/.test(line))).toEqual(
					profile === "rfc" ? [] : ["FN:", "N:;;;;"],
				);
				// One that says more, by a parameter, is kept by the import: rfc writes it back. A
				// phone gets no kept FN or N at all: it would take the last one for the name.
				const kept = profile === "rfc" ? ["FN;LANGUAGE=en:"] : [];
				expect(lines.filter((line) => line.startsWith("FN;LANGUAGE"))).toEqual(kept);
				const paths = ["/vCardProps/0", "/vCardProps/1", "/vCardProps/2"];
				expect(said(issues)).toEqual(
					paths.slice(0, profile === "rfc" ? 2 : 3).map((path) => ({
						severity: "info",
						code: "not-exported",
						path,
					})),
				);
			}
		});
	});

	test("a full name of spaces is one, written as held", () => {
		expect(fullName({ name: { full: " " } }, "rfc").line).toBe("FN: ");
	});

	test("the message of a derived FN quotes it", () => {
		const [issue] = written({ name: JOHN }, "apple").issues.filter(
			({ code }) => code === "export-altered",
		);
		expect(issue?.message).toBe(
			'FN is made of the rest of the Card, "Dr. John Smith": the file reads back with it as the full name',
		);
	});
});

/** N and what follows it of the name, and what is said of the name but of its full form. */
function nameOf(name: Name) {
	const { lines, issues } = written({ name }, "rfc");
	return {
		lines: lines.filter((line) => /^(?:[^:;]*\.)?N[;:]/.test(line)),
		issues: said(issues).filter(({ path }) => path !== "/name/full"),
	};
}

const info = (code: string, path: string) => ({ severity: "info", code, path });

describe("a derived FN is not read back", () => {
	test("so nothing is said of what the writer rewrites in it", () => {
		const emails = { e1: { address: "a\rb@x.example" } };
		const { lines, issues } = written({ emails }, "rfc");
		expect(lines[0]).toBe(String.raw`FN;DERIVED=TRUE:a\nb@x.example`);
		expect(said(issues)).toEqual([
			{ severity: "warning", code: "export-altered", path: "/emails/e1" },
		]);
	});
});

describe("N", () => {
	test("holds the components by kind, in the seven places of RFC 9554", () => {
		const components: Name["components"] = [
			{ kind: "surname", value: "Stevenson" },
			{ kind: "given", value: "John" },
			{ kind: "given2", value: "Philip" },
			{ kind: "given2", value: "Paul" },
			{ kind: "title", value: "Dr." },
			{ kind: "credential", value: "M.D." },
			{ kind: "credential", value: "A.C.P." },
		];
		expect(nameOf({ components })).toEqual({
			lines: ["N:Stevenson;John;Philip,Paul;Dr.;M.D.,A.C.P."],
			issues: [],
		});
	});

	test("says a secondary surname among the surnames too, and a generation among the suffixes", () => {
		const components: Name["components"] = [
			{ kind: "surname", value: "Gómez" },
			{ kind: "given", value: "Pablo" },
			{ kind: "credential", value: "PhD" },
			{ kind: "surname2", value: "Rodríguez" },
			{ kind: "generation", value: "Jr." },
		];
		expect(nameOf({ components })).toEqual({
			lines: ["N:Gómez,Rodríguez;Pablo;;;PhD,Jr.;Rodríguez;Jr."],
			issues: [],
		});
	});

	test("a surname that is also a secondary surname reads back once: said", () => {
		const components: Name["components"] = [
			{ kind: "surname", value: "Pérez" },
			{ kind: "surname2", value: "Pérez" },
		];
		expect(nameOf({ components }).issues).toEqual([
			{ severity: "warning", code: "export-altered", path: "/name/components" },
		]);
	});

	test("a surname as long as a key can be is one the import compares: said too", () => {
		const long = "x".repeat(255);
		const components: Name["components"] = [
			{ kind: "surname", value: long },
			{ kind: "surname2", value: long },
		];
		expect(nameOf({ components }).issues).toEqual([
			{ severity: "warning", code: "export-altered", path: "/name/components" },
		]);
	});

	test("a pronunciation that is also the one of the secondary surname reads back once: said", () => {
		const components: Name["components"] = [
			{ kind: "surname", value: "Gómez", phonetic: "go" },
			{ kind: "surname2", value: "Ruiz", phonetic: "go" },
		];
		expect(nameOf({ components, phoneticSystem: "ipa" }).issues).toEqual([
			{ severity: "warning", code: "export-altered", path: "/name/components" },
		]);
	});

	test("the type a component states of itself is no data: nothing is said of it", () => {
		const components: Name["components"] = [
			{ "@type": "NameComponent", kind: "given", value: "A" },
		];
		expect(nameOf({ components })).toEqual({ lines: ["N:;A;;;"], issues: [] });
	});

	test("is not written for a Name of no component", () => {
		expect(nameOf({ full: "Jane" })).toEqual({ lines: [], issues: [] });
	});

	test("has no place for a separator, an order or a kind of a vendor: each is said", () => {
		const name = {
			components: [
				{ kind: "given", value: "Jean" },
				{ kind: "separator", value: "-" },
				{ kind: "given", value: "Luc" },
				{ kind: "example.com:clan", value: "X" },
				{ kind: "surname", value: "" },
			],
			isOrdered: true,
			defaultSeparator: " ",
		};
		expect(nameOf(name as Name)).toEqual({
			lines: ["N:;Jean,Luc;;;"],
			issues: [
				info("not-exported", "/name/components"),
				info("not-exported", "/name/isOrdered"),
				info("not-exported", "/name/defaultSeparator"),
			],
		});
	});

	test("gives the components back in its own order: said of a Name that states one", () => {
		const components: Name["components"] = [
			{ kind: "given", value: "John" },
			{ kind: "surname", value: "Smith" },
		];
		// Without a stated order the components are a set: nothing is lost, nothing said.
		expect(nameOf({ components })).toEqual({ lines: ["N:Smith;John;;;"], issues: [] });
		expectRoundTrip([cardOf({ name: { components } })]);
		expect(nameOf({ components, isOrdered: true }).issues).toEqual([
			info("export-altered", "/name/components"),
			info("not-exported", "/name/isOrdered"),
		]);
		// In the order N reads them, the order stated is the one that comes back.
		const inOrder: Name["components"] = [
			{ kind: "given", value: "John" },
			{ kind: "given2", value: "Quincy" },
		];
		expect(nameOf({ components: inOrder, isOrdered: true }).issues).toEqual([
			info("not-exported", "/name/isOrdered"),
		]);
	});

	test("says what a component holds besides its kind, its value and its pronunciation", () => {
		const components = [
			{ kind: "given", value: "A", vCardParams: { "x-a": "b" }, "example.com:x": 1 },
		];
		expect(nameOf({ components } as Name).issues).toEqual([
			info("not-exported", "/name/components/0/vCardParams"),
			info("not-exported", "/name/components/0/example.com:x"),
		]);
	});

	describe("SORT-AS", () => {
		const components: Name["components"] = [
			{ kind: "surname", value: "van Harten" },
			{ kind: "given", value: "Rene" },
		];

		test("holds the sort keys, each at the place of its kind", () => {
			expect(
				nameOf({ components, sortAs: { surname: "Harten", given: "Rene" } }).lines,
			).toEqual(['N;SORT-AS="Harten,Rene":van Harten;Rene;;;']);
			expect(nameOf({ components, sortAs: { given: "Rene" } }).lines).toEqual([
				'N;SORT-AS=",Rene":van Harten;Rene;;;',
			]);
		});

		test("a key of no component, of a vendor kind, or one the parameter cannot hold is said", () => {
			const sortAs = { given2: "x", "example.com:clan": "y", surname: "a,b" };
			expect(nameOf({ components, sortAs } as Name)).toEqual({
				lines: ["N:van Harten;Rene;;;"],
				issues: [
					{ severity: "error", code: "not-exported", path: "/name/sortAs/given2" },
					info("not-exported", "/name/sortAs/example.com:clan"),
					{ severity: "error", code: "not-exported", path: "/name/sortAs/surname" },
				],
			});
		});
	});

	describe("a pronunciation", () => {
		const components: Name["components"] = [
			{ kind: "surname", value: "孫", phonetic: "syun1" },
			{ kind: "given", value: "中山", phonetic: "zung1saan1" },
			{ kind: "given2", value: "文" },
			{ kind: "given2", value: "逸仙", phonetic: "jat6sin1" },
		];

		test("is a second N of an ALTID set, each value at the place of the one it says", () => {
			const name = { components, phoneticSystem: "jyut", phoneticScript: "Latn" } as const;
			expect(nameOf(name)).toEqual({
				lines: [
					"N;ALTID=1:孫;中山;文,逸仙;;",
					"N;ALTID=1;PHONETIC=jyut;SCRIPT=Latn:syun1;zung1saan1;,jat6sin1;;",
				],
				issues: [],
			});
		});

		test("ends each component at its last pronunciation: no empty value closes a list", () => {
			const said: Name["components"] = [
				{ kind: "given2", value: "文", phonetic: "man4" },
				{ kind: "given2", value: "逸仙" },
			];
			expect(nameOf({ components: said, phoneticSystem: "jyut" }).lines).toEqual([
				"N;ALTID=1:;;文,逸仙;;",
				"N;ALTID=1;PHONETIC=jyut:;;man4;;",
			]);
		});

		test("stands right after the N it says, before what follows the name", () => {
			const name = { components, phoneticSystem: "jyut" } as const;
			const { lines } = written({ name, nicknames: { n1: { name: "Sun" } } });
			expect(lines.slice(1)).toEqual([
				"N;ALTID=1:孫;中山;文,逸仙;;",
				"N;ALTID=1;PHONETIC=jyut:syun1;zung1saan1;,jat6sin1;;",
				"NICKNAME:Sun",
			]);
		});

		test("of a script alone is PHONETIC=script", () => {
			expect(nameOf({ components, phoneticScript: "Latn" }).lines[1]).toBe(
				"N;ALTID=1;PHONETIC=script;SCRIPT=Latn:syun1;zung1saan1;,jat6sin1;;",
			);
		});

		test("does not take the ALTID the Name kept, which is said", () => {
			// A Name keeps an ALTID its set had more members for: with it, the two would be no pair.
			const kept = {
				components,
				phoneticSystem: "jyut",
				vCardParams: { altid: "1" },
			} as const;
			const parts = ["Soleil", "", "", "", "", "", ""];
			const other: JCardProp = ["n", { altid: "1", language: "fr" }, "text", parts];
			const { lines, issues } = written({ name: kept, vCardProps: [other] });
			expect(lines.filter((line) => line.startsWith("N;"))).toEqual([
				"N;ALTID=2:孫;中山;文,逸仙;;",
				"N;ALTID=2;PHONETIC=jyut:syun1;zung1saan1;,jat6sin1;;",
				"N;ALTID=1;LANGUAGE=fr:Soleil;;;;;;",
			]);
			expect(said(issues)).toContainEqual(info("not-exported", "/name/vCardParams/altid"));
			expectRoundTrip([cardOf({ name: kept, vCardProps: [other] })]);
		});

		test("takes an ALTID that a kept one of any property is not", () => {
			const name = { components, phoneticSystem: "jyut" } as const;
			const titles = {
				t1: { name: "Boss", kind: "title", vCardParams: { altid: "1" } },
			} as const;
			const { lines } = written({
				name,
				titles,
				vCardProps: [["x-a", { altid: "2" }, "text", "b"]],
			});
			expect(lines.filter((line) => line.startsWith("N;"))).toEqual([
				"N;ALTID=3:孫;中山;文,逸仙;;",
				"N;ALTID=3;PHONETIC=jyut:syun1;zung1saan1;,jat6sin1;;",
			]);
		});

		test("that nothing says the system or the script of is not written: said", () => {
			expect(nameOf({ components })).toEqual({
				lines: ["N:孫;中山;文,逸仙;;"],
				issues: [{ severity: "error", code: "not-exported", path: "/name/components" }],
			});
		});

		test("of a system no list has is written by its script, and the system has no place", () => {
			const name = { components, phoneticSystem: "example.com:x", phoneticScript: "Latn" };
			expect(nameOf(name as Name)).toEqual({
				lines: [
					"N;ALTID=1:孫;中山;文,逸仙;;",
					"N;ALTID=1;PHONETIC=script;SCRIPT=Latn:syun1;zung1saan1;,jat6sin1;;",
				],
				issues: [info("not-exported", "/name/phoneticSystem")],
			});
		});

		test("a system and a script of no pronunciation have no place", () => {
			const name: Name = {
				components: [{ kind: "given", value: "A" }],
				phoneticSystem: "ipa",
				phoneticScript: "Latn",
			};
			expect(nameOf(name)).toEqual({
				lines: ["N:;A;;;"],
				issues: [
					info("not-exported", "/name/phoneticSystem"),
					info("not-exported", "/name/phoneticScript"),
				],
			});
		});
	});

	test("a Name the import made comes back as it was, pronunciation and sort keys included", () => {
		const text = vcard(
			"FN:Sun Yat-sen",
			'N;ALTID=1;SORT-AS="Sun,Yat-sen":孫;中山;文,逸仙;;',
			"N;ALTID=1;PHONETIC=jyut;SCRIPT=Latn:syun1;zung1saan1;man4,jat6sin1;;;;",
		);
		const { cards } = importVCards(text);
		expect(cards[0]?.name?.vCardParams).toBeUndefined();
		expect(importVCards(exportVCards(cards, { profile: "rfc" }).text).cards).toEqual(cards);
	});
});
