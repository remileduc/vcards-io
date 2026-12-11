import { type Card, diffCards } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { importVCards } from "../src/index.js";
import { readFigures, vcard } from "./helpers/fixtures.js";

const figures = readFigures();
const names = Object.keys(figures);

/**
 * What this converter makes of a figure where a decision departs from RFC 9555: the fixture
 * keeps the Card the RFC prints, this is the one the test expects.
 */
const OWN: Record<string, Card> = {
	// A group of one property ties nothing together: its name is not kept.
	"figure-01": {
		"@type": "Card",
		version: "2.0",
		phones: { tel1: { number: "tel:+1-555-555-5555" } },
	},
	// An ALTID set makes no `localizations` (2026-12-02): its base is read, with the ALTID and
	// the LANGUAGE it has, and the other language is kept as it is. No `language` is made up.
	"figure-03": {
		"@type": "Card",
		version: "2.0",
		name: { full: "John Doe" },
		titles: {
			title1: { name: "Boss", kind: "title", vCardParams: { altid: "1", language: "EN" } },
		},
		vCardProps: [["title", { altid: "1", language: "fr" }, "text", "Patron"]],
	},
	"figure-04": {
		"@type": "Card",
		version: "2.0",
		name: { full: "John Doe" },
		titles: { title1: { name: "Boss", kind: "title", vCardParams: { altid: "1" } } },
		vCardProps: [["title", { altid: "1", language: "fr" }, "text", "Patron"]],
	},
	// The pronunciation is that of the name itself, not a patch of another language.
	"figure-05": {
		"@type": "Card",
		version: "2.0",
		language: "zh-Hant",
		name: {
			components: [
				{ kind: "surname", value: "孫", phonetic: "syun1" },
				{ kind: "given", value: "中山", phonetic: "zung1saan1" },
				{ kind: "given2", value: "文", phonetic: "man4" },
				{ kind: "given2", value: "逸仙", phonetic: "jat6sin1" },
			],
			phoneticSystem: "jyut",
			phoneticScript: "Latn",
			vCardParams: { altid: "1", language: "zh-Hant" },
		},
	},
	// A PROP-ID is no Id here: it stays a parameter (2026-12-02).
	"figure-06": {
		"@type": "Card",
		version: "2.0",
		phones: {
			tel1: {
				contexts: { private: true },
				features: { voice: true },
				number: "tel:+1-555-555-5555;ext=5555",
				pref: 1,
				vCardParams: { "prop-id": "PHONE-A" },
			},
			tel2: {
				contexts: { private: true },
				number: "tel:+33-01-23-45-67",
				vCardParams: { "prop-id": "PHONE-B" },
			},
		},
	},
	// The lines of the figure have no UID, and a library never makes one up.
	"figure-24": {
		"@type": "Card",
		version: "2.0",
		kind: "group",
		name: { full: "The Doe family" },
		members: {
			"urn:uuid:03a0e51f-d1aa-4385-8a53-e29025acd8af": true,
			"urn:uuid:b8767877-b4a1-4c70-9acc-505d3819e519": true,
		},
	},
	// A relation of no kind has no `relation`: the empty one the RFC prints is the default.
	"figure-26": {
		"@type": "Card",
		version: "2.0",
		relatedTo: {
			"urn:uuid:f81d4fae-7dec-11d0-a765-00a0c91e6bf6": { relation: { friend: true } },
			"https://example.com/directory/john.vcf": { relation: { contact: true } },
			"Please contact my deputy John for any inquiries.": {},
		},
	},
	// A JSPROP is a patch another converter wrote for itself: kept, not applied (2026-12-02).
	"figure-48": {
		"@type": "Card",
		version: "2.0",
		vCardProps: [["jsprop", { jsptr: "someUnknownProperty" }, "text", "true"]],
	},
	"figure-49": {
		"@type": "Card",
		version: "2.0",
		vCardProps: [["jsprop", { jsptr: "example.com:foo" }, "text", '{"bar":1234}']],
	},
	"figure-50": {
		"@type": "Card",
		version: "2.0",
		phones: { tel1: { number: "tel:+33-01-23-45-67" } },
		vCardProps: [
			["jsprop", { jsptr: "phones/phone1/example.com:foo~1bar" }, "text", '"tux hux"'],
		],
	},
	// JSCOMPS is not read (2026-12-02): the components come in the order of the value, without
	// `isOrdered` or a separator, and the parameter stays one.
	"figure-51": {
		"@type": "Card",
		version: "2.0",
		name: {
			components: [
				{ kind: "surname", value: "Doe" },
				{ kind: "given", value: "Jane" },
			],
			vCardParams: { jscomps: ";1;0" },
		},
	},
	"figure-52": {
		"@type": "Card",
		version: "2.0",
		name: {
			components: [
				{ kind: "surname", value: "Stevenson" },
				{ kind: "given", value: "John" },
				{ kind: "given2", value: "Philip" },
				{ kind: "given2", value: "Paul" },
				{ kind: "credential", value: "M.D." },
				{ kind: "generation", value: "Jr." },
			],
			vCardParams: { jscomps: ";1;2;2,1;0;6;4,1" },
		},
	},
	"figure-53": {
		"@type": "Card",
		version: "2.0",
		addresses: {
			adr1: {
				components: [
					{ kind: "number", value: "54321" },
					{ kind: "name", value: "Oak St" },
					{ kind: "locality", value: "Reston" },
				],
				vCardParams: { jscomps: "s,\\, ;10;s, ;11;3" },
			},
		},
	},
};

describe("RFC 9555 figures", () => {
	test("the fixture holds the 53 figures, each with its lines and its Card", () => {
		expect(names).toEqual(
			Array.from(
				{ length: 53 },
				(_, index) => `figure-${String(index + 1).padStart(2, "0")}`,
			),
		);
		for (const figure of Object.values(figures)) {
			expect(figure.title).not.toBe("");
			expect(figure.vcard.length).toBeGreaterThan(0);
			expect(figure.card).toMatchObject({ "@type": "Card", version: "2.0" });
		}
		expect(Object.keys(OWN).filter((name) => !names.includes(name))).toEqual([]);
	});

	// The RFC names the Ids as it likes (`p1`, `PHONE-A`, `ENTRY-1`) and the converter numbers
	// each map in file order: the diff pairs the entries by what they hold.
	test.each(Object.entries(figures))("%s", (name, figure) => {
		const { cards, issues } = importVCards(vcard(...figure.vcard));
		expect(issues.filter((issue) => issue.severity === "error")).toEqual([]);
		expect(cards).toHaveLength(1);
		const [card] = cards;
		if (card === undefined) return;
		expect(diffCards(OWN[name] ?? figure.card, card, { ignore: [] })).toEqual([]);
		// Where this converter departs from the RFC, the Ids are its own and are compared too.
		if (Object.hasOwn(OWN, name)) expect(card).toEqual(OWN[name]);
	});

	test("two figures do differ, and figure 27 has the Ids the converter gives", () => {
		const figure = figures["figure-27"];
		const other = figures["figure-11"];
		if (figure === undefined || other === undefined) throw new Error("a figure is missing");
		expect(diffCards(figure.card, other.card, { ignore: [] })).not.toEqual([]);
		expect(importVCards(vcard(...figure.vcard)).cards[0]).toMatchObject({
			titles: {
				title1: { kind: "title", name: "Research Scientist" },
				title2: { kind: "role", name: "Project Leader", organizationId: "org1" },
			},
			organizations: { org1: { name: "ABC, Inc." } },
		});
	});
});
