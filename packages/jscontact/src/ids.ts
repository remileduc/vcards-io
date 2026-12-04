// Ids and uids. An Id is never random: the same input gives the same Card, see
// docs/decisions.md, "Ids are deterministic".

import type { Id } from "./types.js";

const ID = /^[A-Za-z0-9_-]{1,255}$/;

/** Whether a string is an Id: 1 to 255 characters of `A-Za-z0-9`, `-` and `_` (section 1.4.1). */
export function isId(value: string): boolean {
	return ID.test(value);
}

// Short enough that the number never takes the Id past its 255 characters. No digit first:
// an object lists its digit-only keys in numeric order, before the others.
const ID_PREFIX = /^[A-Za-z_-][A-Za-z0-9_-]{0,199}$/;

/** The smallest unused `<prefix><n>` of a map, counting from 1: `p1`, `p2`, as RFC 9553 writes. */
export function nextId(map: Readonly<Record<string, unknown>> | undefined, prefix: string): Id {
	if (!ID_PREFIX.test(prefix)) {
		throw new RangeError(`nextId: ${JSON.stringify(prefix)} cannot start an Id`);
	}
	let n = 1;
	while (map !== undefined && Object.hasOwn(map, `${prefix}${n}`)) n++;
	return `${prefix}${n}`;
}

/**
 * The Id maps of a Card, each with the prefix of the Ids generated for it: `tel1`, `tel2`.
 * `pronouns` is the one of `speakToAs`. An Id says nothing of its map: never read one back.
 */
export const ID_PREFIXES = {
	addresses: "adr",
	anniversaries: "date",
	calendars: "cal",
	cryptoKeys: "key",
	directories: "dir",
	emails: "email",
	links: "link",
	media: "media",
	nicknames: "nick",
	notes: "note",
	onlineServices: "os",
	organizations: "org",
	personalInfo: "info",
	phones: "tel",
	preferredLanguages: "lang",
	pronouns: "pron",
	schedulingAddresses: "sched",
	titles: "title",
} as const;
export type IdCollection = keyof typeof ID_PREFIXES;

/** A new `urn:uuid:` uid. Only the app calls it: a library never invents a uid (RFC 9982). */
export function newUid(): string {
	return `urn:uuid:${crypto.randomUUID()}`;
}
