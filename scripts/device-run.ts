// The device run of docs/plan.md (M5): the contacts of fixtures/jscontact/device-run.json
// written for a phone, and what the phone gave back of them. Usage: docs/interop.md.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { EXPORT_PROFILES, exportVCards, importVCards } from "@vcards-io/convert";
import {
	type Card,
	cardDisplayName,
	diffCardSets,
	isListed,
	parseCards,
} from "@vcards-io/jscontact";

const CHECKS = fileURLToPath(new URL("../fixtures/jscontact/device-run.json", import.meta.url));

const print = (line: string) => process.stdout.write(`${line}\n`);

/** What a contact list shows for the card at an index. */
function nameOf(cards: readonly Card[], index: number): string {
	const card = cards[index];
	return card === undefined ? `card ${index}` : cardDisplayName(card);
}

/** The contacts of the checklist, each named after what to look at on the phone. */
function checks(): Card[] {
	const byCheck = JSON.parse(readFileSync(CHECKS, "utf-8")) as Record<string, unknown>;
	const { cards, issues } = parseCards(Object.values(byCheck));
	if (issues.length > 0) throw new Error(`${CHECKS} holds a Card that is not valid`);
	return cards;
}

/** Plain contacts, each of its own name and number: a file as large as an address book. */
function many(count: number): Card[] {
	return Array.from({ length: count }, (_, index): Card => {
		const rank = String(index + 1).padStart(5, "0");
		return {
			"@type": "Card",
			version: "2.0",
			name: {
				full: `Bulk ${rank}`,
				components: [
					{ kind: "given", value: "Bulk" },
					{ kind: "surname", value: rank },
				],
			},
			// No space: the phone formats a number its own way, and would give another back.
			phones: { tel1: { number: `+4122556${rank}`, features: { mobile: true } } },
		};
	});
}

function write(profile: string, out: string, count?: string): void {
	if (!isListed(EXPORT_PROFILES, profile)) throw new Error(`Unknown profile ${profile}`);
	const size = Number(count);
	if (count !== undefined && !(Number.isInteger(size) && size > 0)) {
		throw new Error(`The count must be a whole number of contacts, got ${count}`);
	}
	const cards = count === undefined ? checks() : many(size);
	const { text, issues } = exportVCards(cards, { profile });
	writeFileSync(out, text);
	print(`${out}: ${cards.length} contacts through ${profile}`);
	for (const { severity, card = -1, path, message } of issues) {
		print(`  ${severity}, ${nameOf(cards, card)}, ${path}: ${message}`);
	}
}

/** A value of a Card as one short line. */
function shown(value: unknown): string {
	const text = JSON.stringify(value) ?? "nothing";
	return text.length > 100 ? `${text.slice(0, 100)}…` : text;
}

function diff(sent: string, back: string): void {
	const a = importVCards(readFileSync(sent)).cards;
	const b = importVCards(readFileSync(back)).cards;
	const { pairs, onlyA, onlyB, ambiguous } = diffCardSets(a, b);
	for (const pair of pairs) {
		if (pair.changes.length === 0) continue;
		print(`${nameOf(a, pair.a)} (paired by ${pair.by})`);
		for (const change of pair.changes) {
			print(
				`  ${change.op} ${change.path}: ${shown(change.before)} -> ${shown(change.after)}`,
			);
		}
	}
	for (const index of onlyA) print(`not given back: ${nameOf(a, index)}`);
	for (const index of onlyB) print(`given back, not sent: ${nameOf(b, index)}`);
	for (const group of ambiguous) print(`may be one another: ${shown(group)}`);
	const same = pairs.filter((pair) => pair.changes.length === 0).length;
	print(`${a.length} sent, ${b.length} given back, ${same} the same`);
}

const [command, first, second, third] = process.argv.slice(2);
if (command === "write" && first !== undefined && second !== undefined) write(first, second, third);
else if (command === "diff" && first !== undefined && second !== undefined) diff(first, second);
else {
	print("usage: device-run.ts write <profile> <out.vcf> [count] | diff <sent.vcf> <back.vcf>");
	process.exitCode = 1;
}
