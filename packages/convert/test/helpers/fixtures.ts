import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Card, JCardProp } from "@vcards-io/jscontact";
import { parseVCards, upgradeTo40, type VCard } from "@vcards-io/vcard";
import { ConvertContext } from "../../src/context.js";
import { type ConvertIssue, type ConvertResult, vcardToJSContact } from "../../src/index.js";
import { keepInVCardProps } from "../../src/jcard.js";

export const fixtureRoot = fileURLToPath(new URL("../../../../fixtures/", import.meta.url));

// Every .vcf present, so an untracked local export is tested too without being named here.
export const vcardFixtures = readdirSync(fixtureRoot, { withFileTypes: true })
	.filter((entry) => entry.isDirectory())
	.flatMap((dir) => readdirSync(`${fixtureRoot}${dir.name}`).map((f) => `${dir.name}/${f}`))
	.filter((f) => f.endsWith(".vcf"))
	.sort();

/** One figure of RFC 9555: the content lines it prints, unfolded, and the Card it prints. */
export interface Figure {
	title: string;
	vcard: string[];
	card: Card;
}

export function readFigures(): Record<string, Figure> {
	const text = readFileSync(`${fixtureRoot}jscontact/rfc9555-figures.json`, "utf-8");
	return JSON.parse(text) as Record<string, Figure>;
}

/** What every Card has: the one an empty vCard makes. */
export const CARD = { "@type": "Card", version: "2.0" } as const;

/** Content lines as one 4.0 card. */
export function vcard(...lines: string[]): string {
	return ["BEGIN:VCARD", "VERSION:4.0", ...lines, "END:VCARD", ""].join("\r\n");
}

/** Content lines read as one 4.0 card and normalised: what the converter is given. */
export function sourceOf(...lines: string[]): VCard {
	const [card] = parseVCards(vcard(...lines)).cards;
	if (card === undefined) throw new Error("the card did not parse");
	return upgradeTo40(card).card;
}

/** What the converter makes of content lines, with what it says of them. */
export function convert(...lines: string[]): ConvertResult {
	return vcardToJSContact(sourceOf(...lines));
}

/** What the converter says of a property its handler did not read; `line` counts from BEGIN. */
export function declined(property: string, line: number): ConvertIssue {
	const message = `${property} could not be converted: kept as written in vCardProps`;
	return { severity: "warning", code: "not-converted", message, line, property };
}

/** The Card of `convert`, as a record: a test reads any property of it. */
export function cardOf(...lines: string[]): Card {
	return convert(...lines).card;
}

/** The jCard form of content lines, each kept as `vCardProps` keeps one, handler or not. */
export function vCardPropsOf(...lines: string[]): JCardProp[] {
	const source = sourceOf(...lines);
	const ctx = new ConvertContext(source);
	for (const p of source.properties) keepInVCardProps(p, ctx);
	return ctx.card.vCardProps ?? [];
}
