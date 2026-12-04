import type { Card } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { ID_PREFIXES, type IdCollection } from "../src/context.js";
import { importVCards } from "../src/index.js";
import { type Figure, readFigures, vcard } from "./helpers/fixtures.js";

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

/** The figures no handler converts yet. A checkpoint of M4 ends with its own taken off. */
const PENDING = new Set([
	// Checkpoint 4: X-ABLabel.
	"figure-40",
]);

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function member(value: unknown, key: string): unknown {
	return isObject(value) ? value[key] : undefined;
}

const ORGANIZATION_ID = "organizationId";

/**
 * The Card of a figure with the Ids the converter gives: the RFC names them as it likes
 * (`p1`, `PHONE-A`, `ENTRY-1`), the converter numbers each collection in file order.
 */
function renumbered(card: Card): Card {
	const copy: Json = { ...structuredClone(card) };
	const organizations = new Map<unknown, string>();
	for (const collection of Object.keys(ID_PREFIXES) as IdCollection[]) {
		const holder = collection === "pronouns" ? member(copy, "speakToAs") : copy;
		const map = member(holder, collection);
		if (!isObject(holder) || !isObject(map)) continue;
		const entries = Object.entries(map).map(
			([id, entry], index) => [id, `${ID_PREFIXES[collection]}${index + 1}`, entry] as const,
		);
		holder[collection] = Object.fromEntries(entries.map(([, id, entry]) => [id, entry]));
		if (collection === "organizations")
			for (const [old, id] of entries) organizations.set(old, id);
	}
	const titles = member(copy, "titles");
	for (const title of isObject(titles) ? Object.values(titles) : []) {
		const id = organizations.get(member(title, ORGANIZATION_ID));
		if (isObject(title) && id !== undefined) title[ORGANIZATION_ID] = id;
	}
	return copy as unknown as Card;
}

function expected(name: string, figure: Figure): Card {
	return OWN[name] ?? renumbered(figure.card);
}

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

	test.each(Object.entries(figures))("%s", (name, figure) => {
		const { cards, issues } = importVCards(vcard(...figure.vcard));
		expect(issues.filter((issue) => issue.severity === "error")).toEqual([]);
		expect(cards).toHaveLength(1);
		if (PENDING.has(name)) {
			// Green before its time: the figure leaves the list, or the list lies.
			expect(cards[0], `${name} converts: take it off PENDING`).not.toEqual(
				expected(name, figure),
			);
		} else {
			expect(cards[0]).toEqual(expected(name, figure));
		}
	});

	test("the Ids of a figure are renumbered as the converter numbers them", () => {
		const figure = figures["figure-27"];
		expect(figure === undefined ? undefined : renumbered(figure.card)).toMatchObject({
			titles: {
				title1: { kind: "title", name: "Research Scientist" },
				title2: { kind: "role", name: "Project Leader", organizationId: "org1" },
			},
			organizations: { org1: { name: "ABC, Inc." } },
		});
		const pronouns = figures["figure-11"];
		expect(pronouns === undefined ? undefined : renumbered(pronouns.card)).toMatchObject({
			speakToAs: { pronouns: { pron1: { pronouns: "they/them" }, pron2: { pref: 1 } } },
		});
	});
});
