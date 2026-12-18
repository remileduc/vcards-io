import type { SerializeIssueCode } from "../issue-codes.js";
import { firstParam } from "../model.js";
import { nearestValueKind, sameValueKind } from "../registry.js";
import type { VParams, VProperty, VValue } from "../types.js";
import type { DateFormatOptions } from "../values/date.js";

/** Reports one loss the version forced on the property being written; the engine files it. */
export type Warn = (code: SerializeIssueCode, message: string) => void;

/** What a property looks like in one version, before the engine formats and folds it. */
export interface Prepared {
	params: VParams;
	value: VValue;
}

/** CHARSET and ENCODING describe transport bytes; the writer owns both and never emits them. */
export const TRANSPORT_PARAMS: ReadonlySet<string> = new Set(["CHARSET", "ENCODING"]);

/**
 * One vCard version's syntax. The engine is version-agnostic: it formats values, derives the
 * VALUE parameter, assembles and folds lines; the table says what the version can carry and
 * how it spells parameters.
 */
export interface SyntaxTable {
	readonly version: "3.0" | "4.0";
	/** Basic (4.0) or extended (3.0) ISO forms for dates, times and offsets. */
	readonly dateFormat: DateFormatOptions;
	/** The parameters this version carries and the value shape it needs; `p` is the engine's copy. */
	prepare(p: VProperty, warn: Warn): Prepared;
	/** The VALUE token naming a value's kind, undefined when the version has no word for it. */
	valueToken(value: VValue): string | undefined;
	/** A multi-valued parameter written once per value rather than as one comma list. */
	repeats(name: string): boolean;
	/** One parameter value, encoded and quoted; undefined, after `warn`, when the version has no form. */
	encodeParamValue(name: string, value: string, warn: Warn): string | undefined;
}

/**
 * The VALUE parameter to write, derived from the value so that the output is canonical: none
 * for the property's default kind. A property the registry does not know has no default kind.
 */
export function valueParam(table: SyntaxTable, p: VProperty, value: VValue): string | undefined {
	if (value.kind === "unknown") return firstParam(p, "VALUE");
	const known = nearestValueKind(p.name, table.version);
	if (value.kind === "binary") {
		// ENCODING says it, but on a text property a reader takes base64 for a transfer encoding.
		return known === undefined || known === "binary" ? undefined : table.valueToken(value);
	}
	const isDefault = known !== undefined && sameValueKind(value.kind, known);
	return isDefault ? undefined : table.valueToken(value);
}

/** True for a C0 control (tab excepted) or DEL: a parameter value has no encoding for them. */
export function hasControlChar(text: string): boolean {
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		if ((code < 0x20 && code !== 0x09) || code === 0x7f) return true;
	}
	return false;
}

/** RFC 2426 / 6350: a value holding `;` `:` or `,` must be quoted; readers trim an unquoted one. */
export function quoteIfNeeded(value: string): string {
	return /[;:,]|^\s|\s$/.test(value) ? `"${value}"` : value;
}
