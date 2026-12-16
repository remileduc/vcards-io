// The values a Card holds bare, or as the keys of a set, back to their properties:
// `card-values.ts` read the other way.

import { CARD_KINDS, type Card, isListed, jsonPointer } from "@vcards-io/jscontact";
import { excerpt, LANGUAGE_TAG, parseTimestamp, URI_SCHEME } from "@vcards-io/vcard";
import { isUnsafeKey, MAX_KEY_LENGTH } from "../keys.js";
import { type Emitter, type ExportContext, hasText, type Place, property } from "./context.js";

/** Whether a key of a set is one the import reads back as a key: else left out, and said. */
function isKey(key: string, path: string, ctx: ExportContext): boolean {
	if (!hasText(key, path, ctx)) return false;
	if (!isUnsafeKey(key)) return true;
	// Written, it would cost the whole line: the import keeps a CATEGORIES of such a key as it is.
	const message = `The key ${excerpt(key)} is not written: the import reads no key over ${MAX_KEY_LENGTH} characters`;
	ctx.report("error", "not-exported", message, path);
	return false;
}

export const uid: Emitter = {
	members: ["uid"],
	emit(card, ctx) {
		if (!hasText(card.uid, "/uid", ctx)) return;
		// A URI as in 4.0, which the writer makes a text again in 3.0; else a text, said so.
		const kind = URI_SCHEME.test(card.uid) ? "uri" : "text";
		ctx.add("UID", "/uid", property("UID", { kind, value: card.uid }));
	},
};

export const kind: Emitter = {
	members: ["kind"],
	emit(card, ctx) {
		if (card.kind === undefined) return;
		if (isListed(CARD_KINDS, card.kind)) {
			ctx.add("KIND", "/kind", property("KIND", { kind: "text", value: card.kind }));
		} else {
			ctx.noPlace(`The kind ${excerpt(card.kind)}, which vCard has not,`, "/kind");
		}
	},
};

export const members: Emitter = {
	members: ["members"],
	emit(card, ctx) {
		const uids = Object.keys(card.members ?? {});
		if (uids.length === 0) return;
		if (card.kind !== "group") {
			// The import reads a MEMBER of a group only: written, it would come back in `vCardProps`.
			const message = "The members are not written: only a Card of kind group has members";
			ctx.report("error", "not-exported", message, "/members");
			return;
		}
		for (const member of uids) {
			const path = `/members/${jsonPointer.escape(member)}`;
			if (!isKey(member, path, ctx)) continue;
			ctx.add("MEMBER", path, property("MEMBER", { kind: "uri", value: member }));
		}
	},
};

export const keywords: Emitter = {
	members: ["keywords"],
	emit(card, ctx) {
		const words = Object.keys(card.keywords ?? {}).filter((word) =>
			isKey(word, `/keywords/${jsonPointer.escape(word)}`, ctx),
		);
		if (words.length === 0) return;
		ctx.add(
			"CATEGORIES",
			"/keywords",
			property("CATEGORIES", { kind: "text-list", values: words }),
		);
	},
};

export const language: Emitter = {
	members: ["language"],
	emit(card, ctx) {
		if (card.language === undefined) return;
		if (!LANGUAGE_TAG.test(card.language)) {
			const message = `The language ${excerpt(card.language)} is not written: it is no language tag`;
			ctx.report("error", "not-exported", message, "/language");
			return;
		}
		const value = { kind: "language-tag", value: card.language } as const;
		ctx.add("LANGUAGE", "/language", property("LANGUAGE", value));
	},
};

export const prodId: Emitter = {
	members: ["prodId"],
	emit(card, ctx) {
		// What the caller asked for replaces the Card's own without a word, an empty one too.
		const own = () => (hasText(card.prodId, "/prodId", ctx) ? card.prodId : undefined);
		const value = ctx.prodId ?? own();
		if (value === undefined) return;
		ctx.add("PRODID", "/prodId", property("PRODID", { kind: "text", value }));
	},
};

export const created = timestamp("created", "CREATED");
export const updated = timestamp("updated", "REV");

/** A UTCDateTime (RFC 9553 1.4.5): the date and time apart from the fraction of a second. */
const UTC_DATE_TIME = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?Z$/;

function timestamp(member: "created" | "updated", name: Place & ("CREATED" | "REV")): Emitter {
	return {
		members: [member],
		emit(card: Card, ctx) {
			const text = card[member];
			if (text === undefined) return;
			const path = `/${member}`;
			const [, seconds, fraction] = UTC_DATE_TIME.exec(text) ?? [];
			const value = seconds === undefined ? null : parseTimestamp(`${seconds}Z`);
			if (value === null) {
				const message = `${excerpt(text)} is not written as ${name}: it is no date and time in UTC`;
				ctx.report("error", "not-exported", message, path);
				return;
			}
			if (fraction !== undefined) {
				const message = `${name} is written to the second: vCard has no fraction of one`;
				ctx.report("warning", "export-altered", message, path);
			}
			if (value.second === 60) {
				const message = `${name} is a leap second: the import reads it as the second after`;
				ctx.report("warning", "export-altered", message, path);
			}
			ctx.add(name, path, property(name, { kind: "timestamp", value, raw: text }));
		},
	};
}
