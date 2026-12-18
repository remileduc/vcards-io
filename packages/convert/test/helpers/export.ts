import { type Card, diffCards, jsonEqual, jsonPointer } from "@vcards-io/jscontact";
import type { VCard } from "@vcards-io/vcard";
import { expect } from "vitest";
import {
	type ConvertIssue,
	type ExportOptions,
	type ExportProfile,
	exportVCards,
	importVCards,
	jscontactToVCard,
} from "../../src/index.js";
import { CARD } from "./fixtures.js";

/** A Card of the members given. */
export function cardOf(members: Partial<Card> = {}): Card {
	return { ...CARD, ...members };
}

/** The vCard of a Card its profile writes; throws for one the profile leaves out whole. */
export function vcardOf(
	card: Card,
	options: ExportOptions,
): { card: VCard; issues: ConvertIssue[] } {
	const { card: vcard, issues } = jscontactToVCard(card, options);
	if (vcard === undefined) throw new Error("the profile left the Card out");
	return { card: vcard, issues };
}

/** The lines of a card but those of its name, FN and N, which every card has. */
export function besideName(lines: readonly string[]): string[] {
	return lines.filter((line) => !/^(?:FN|N)[;:]/.test(line));
}

/** The content lines of a file, unfolded, without the BEGIN, VERSION and END of its cards. */
export function contentLines(text: string): string[] {
	return text
		.replace(/\r\n[ \t]/g, "")
		.split("\r\n")
		.filter((line) => !/^(?:BEGIN:VCARD|VERSION:[34]\.0|END:VCARD|)$/.test(line));
}

/** What a Card of the members given is written as, and what is said of it. */
export function written(
	members: Partial<Card>,
	profile: ExportProfile = "rfc",
): { lines: string[]; issues: ConvertIssue[] } {
	const { text, issues } = exportVCards([cardOf(members)], { profile });
	return { lines: contentLines(text), issues };
}

/** An issue without its message: what a test of a rule holds, the wording being held once. */
export function said(issues: readonly ConvertIssue[]) {
	return issues.map(({ severity, code, path }) => ({ severity, code, path }));
}

/** The pointers an export says something of: the `ignore` of a round trip. */
export function pointers(issues: readonly ConvertIssue[], card: number): string[] {
	return issues.flatMap((issue) =>
		issue.card === card && issue.path !== undefined ? [issue.path] : [],
	);
}

type Members = Record<string, unknown>;

function isRecord(value: unknown): value is Members {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The pointers under `base` where one JSON value differs from another: the members of two
 * objects one by one, any other value whole. No object is an empty one, as the diff has it.
 */
function differences(a: unknown, b: unknown, base: string): string[] {
	const [before, after] = [a ?? (isRecord(b) ? {} : a), b ?? (isRecord(a) ? {} : b)];
	if (!isRecord(before) || !isRecord(after)) return jsonEqual(before, after) ? [] : [base];
	const members = new Set([...Object.keys(before), ...Object.keys(after)]);
	return [...members]
		.filter((member) => member !== "@type")
		.flatMap((member) =>
			differences(before[member], after[member], `${base}/${jsonPointer.escape(member)}`),
		);
}

const mapOf = (path: string) => path.slice(0, path.lastIndexOf("/"));

/**
 * A Card written through rfc and read again: no change but under the pointers the export said
 * something of, each of which names a value the Card has, so that it hides no other change.
 */
export function expectRoundTrip(cards: readonly Card[]): void {
	const { text, issues } = exportVCards(cards, { profile: "rfc" });
	const again = importVCards(text).cards;
	expect(again).toHaveLength(cards.length);
	for (const [index, card] of cards.entries()) {
		const ignore = pointers(issues, index);
		expect(
			ignore.filter((path) => jsonPointer.get(card, path) === undefined),
			`card ${index}: pointers to nothing`,
		).toEqual([]);
		const isSaid = (path: string) =>
			ignore.some((pointer) => path === pointer || path.startsWith(`${pointer}/`));
		const changes = diffCards(card, again[index] ?? { ...card }, { ignore: [] });
		const removed = changes.filter(({ op }) => op === "remove");
		const unsaid = new Set(changes.filter(({ path }) => !isSaid(path)));
		for (const added of [...unsaid].filter(({ op }) => op === "add")) {
			const at = removed.findIndex(
				({ path, before }) =>
					mapOf(path) === mapOf(added.path) &&
					differences(before, added.after, path).every(isSaid),
			);
			const [gone] = at === -1 ? [] : removed.splice(at, 1);
			if (gone === undefined) continue;
			unsaid.delete(added);
			unsaid.delete(gone);
		}
		expect([...unsaid], `card ${index}`).toEqual([]);
	}
}
