import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Card, JCardProp } from "@vcards-io/jscontact";
import { importVCards } from "../../src/index.js";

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

/** Content lines as one 4.0 card. */
export function vcard(...lines: string[]): string {
	return ["BEGIN:VCARD", "VERSION:4.0", ...lines, "END:VCARD", ""].join("\r\n");
}

/** What the whole chain keeps in `vCardProps` of content lines read as one 4.0 card. */
export function vCardPropsOf(...lines: string[]): JCardProp[] {
	return importVCards(vcard(...lines)).cards[0]?.vCardProps ?? [];
}
