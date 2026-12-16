import type { Card } from "@vcards-io/jscontact";
import { IssueCollector, serializeVCards, type VCard } from "@vcards-io/vcard";
import type { ConvertCode, ConvertIssue } from "../issues.js";
import { type ExportOptions, emitCard, profileOf } from "./to-vcard.js";

export interface ExportResult {
	/** The file: one vCard per Card, in their order, in the version of the profile. */
	text: string;
	/** Those of each Card in turn, then the writer's; `card` is the index in `cards`. */
	issues: ConvertIssue[];
}

/**
 * Writes valid Cards as vCards a profile's reader takes: the converter on each Card, then the
 * writer. Never throws on a value; RangeError for options that make no sense.
 */
export function exportVCards(cards: readonly Card[], options: ExportOptions): ExportResult {
	const profile = profileOf(options);
	// One cap for the whole file, as on import: each stage only caps what it is given.
	const issues = new IssueCollector<ConvertCode>();
	const paths: string[][] = [];
	const vcards = cards.map((card, index): VCard => {
		const emitted = emitCard(card, profile, options);
		for (const found of emitted.issues) issues.push({ ...found, card: index });
		paths.push(emitted.paths);
		return { version: "4.0", properties: emitted.properties };
	});
	const written = serializeVCards(vcards, { version: profile.version });
	for (const { propertyIndex, ...found } of written.issues) {
		// The index is into a model the caller never sees: the pointer says the same of the Card.
		const filed: ConvertIssue = found;
		const path =
			propertyIndex === undefined ? undefined : paths[found.card ?? -1]?.[propertyIndex];
		if (path !== undefined) filed.path = path;
		issues.push(filed);
	}
	return { text: written.text, issues: issues.issues };
}
