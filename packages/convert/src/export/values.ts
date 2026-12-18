import { excerpt, parseTimestamp, type Timestamp, URI_SCHEME } from "@vcards-io/vcard";
import { isUnsafeKey, MAX_KEY_LENGTH } from "../keys.js";
import { type ExportContext, hasText } from "./context.js";

/** Whether a value the Card holds as a string is written as a URI: a scheme, and no space. */
export function isUri(text: string): boolean {
	return URI_SCHEME.test(text) && !/\s/.test(text);
}

/** Whether a key of a set or of a map is one the import reads back as a key: else said. */
export function isKey(key: string, path: string, ctx: ExportContext): boolean {
	if (!hasText(key, path, ctx)) return false;
	if (!isUnsafeKey(key)) return true;
	// Written, it would cost the whole line: the import keeps a property of such a key as it is.
	const message = `The key ${excerpt(key)} is not written: the import reads no key over ${MAX_KEY_LENGTH} characters`;
	ctx.report("error", "not-exported", message, path);
	return false;
}

/** A UTCDateTime (RFC 9553 1.4.5): the date and time apart from the fraction of a second. */
const UTC_DATE_TIME = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?Z$/;

/**
 * A UTCDateTime as vCard writes one, to the second; `name` is the property or the parameter
 * it is written as. Undefined, and said, for what is no date and time of the calendar.
 */
export function utcTimestamp(
	text: string,
	name: string,
	path: string,
	ctx: ExportContext,
): Timestamp | undefined {
	const [, seconds, fraction] = UTC_DATE_TIME.exec(text) ?? [];
	const value = seconds === undefined ? null : parseTimestamp(`${seconds}Z`);
	if (value === null) {
		const message = `${excerpt(text)} is not written as ${name}: it is no date and time in UTC`;
		ctx.report("error", "not-exported", message, path);
		return undefined;
	}
	if (fraction !== undefined) {
		const message = `${name} is written to the second: vCard has no fraction of one`;
		ctx.report("warning", "export-altered", message, path);
	}
	if (value.second === 60) {
		const message = `${name} is a leap second: the import reads it as the second after`;
		ctx.report("warning", "export-altered", message, path);
	}
	return value;
}
