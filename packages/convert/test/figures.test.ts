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
};

/** The figures no handler converts yet. A checkpoint of M4 ends with its own taken off. */
const PENDING = new Set(
	names.filter((name) => !["figure-02", "figure-45", "figure-48", "figure-49"].includes(name)),
);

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
