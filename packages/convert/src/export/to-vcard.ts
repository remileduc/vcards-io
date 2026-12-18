import { type Card, isListed, jsonPointer } from "@vcards-io/jscontact";
import { excerpt, type VCard } from "@vcards-io/vcard";
import type { ConvertIssue } from "../issues.js";
import type { ConvertResult } from "../to-jscontact.js";
import { type Emitted, ExportContext } from "./context.js";
import { EXPORT_PROFILES, type ExportProfile, PROFILES, type Profile } from "./profiles.js";

export interface ExportOptions {
	/** Who the file is for: a phone, or any reader of RFC 6350. */
	profile: ExportProfile;
	/** Written as PRODID in the place of the Card's own. Not empty. */
	prodId?: string;
}

/** What a Card says of itself and not of the contact: no property is made of it. */
const NOT_DATA: readonly string[] = ["@type", "version"];

/** The version of the Cards an import makes: a file says none. */
const READ_AS = "2.0";

/**
 * A valid Card as a vCard of 4.0 semantics, what is left out an issue with its `path`; no
 * vCard for a Card left out whole, said at the path `""`. RangeError for options of no sense.
 */
export function jscontactToVCard(
	card: Card,
	options: ExportOptions,
): ConvertResult<VCard | undefined> {
	const { emitted, issues } = emitCard(card, profileOf(options), options);
	const vcard: VCard | undefined =
		emitted === undefined ? undefined : { version: "4.0", properties: emitted.properties };
	return { card: vcard, issues };
}

/** The profile the options name. Throws a RangeError: they come from settings at runtime. */
export function profileOf(options: ExportOptions): Profile {
	if (!isListed(EXPORT_PROFILES, options.profile)) {
		throw new RangeError(`Unknown export profile ${excerpt(String(options.profile))}`);
	}
	if (options.prodId === "") throw new RangeError("prodId must not be empty");
	return PROFILES[options.profile];
}

/**
 * The properties of one Card, with the pointer of each for the issues of the writer; none for
 * a Card an emitter leaves out whole.
 */
export function emitCard(
	card: Card,
	profile: Profile,
	options: ExportOptions,
): { emitted: Emitted | undefined; issues: ConvertIssue[] } {
	const ctx = new ExportContext(card, options.profile, options.prodId, profile.version);
	if (card.version !== READ_AS) {
		const message = `The version ${excerpt(card.version)} of the Card is not written: a file is read as a Card of version ${READ_AS}`;
		ctx.report("info", "not-exported", message, "/version");
	}
	const written = new Set(NOT_DATA);
	for (const emitter of profile.emitters) {
		emitter.emit(card, ctx);
		if (ctx.isLeftOut) return { emitted: undefined, issues: ctx.issues };
		for (const member of emitter.members) written.add(member);
	}
	// What no emitter of the profile names: a part it has no place for, a vendor property.
	for (const member of Object.keys(card)) {
		if (!written.has(member)) ctx.noPlace(excerpt(member), `/${jsonPointer.escape(member)}`);
	}
	return { emitted: ctx.close(), issues: ctx.issues };
}
