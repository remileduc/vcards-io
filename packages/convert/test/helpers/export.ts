import type { Card } from "@vcards-io/jscontact";
import { type ConvertIssue, type ExportProfile, exportVCards } from "../../src/index.js";
import { CARD } from "./fixtures.js";

/** A Card of the members given. */
export function cardOf(members: Partial<Card> = {}): Card {
	return { ...CARD, ...members };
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
