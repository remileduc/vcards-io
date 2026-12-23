// The values a Card holds bare, or as the keys of a set, back to their properties:
// `card-values.ts` read the other way.

import { CARD_KINDS, type Card, isListed, jsonPointer } from "@vcards-io/jscontact";
import { excerpt, LANGUAGE_TAG } from "@vcards-io/vcard";
import { type Emitter, hasText, type Place, property } from "./context.js";
import { isKey, isUri, utcTimestamp } from "./values.js";

export const uid: Emitter = {
	members: ["uid"],
	emit(card, ctx) {
		if (!hasText(card.uid, "/uid", ctx)) return;
		// A URI as in 4.0, which the writer makes a text again in 3.0; else a text, said so.
		const kind = isUri(card.uid) ? "uri" : "text";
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

/** The members of a group, each as a property of `name`: MEMBER, or the one Apple writes. */
export function membersAs(name: string): Emitter {
	return {
		members: ["members"],
		emit(card, ctx) {
			const uids = Object.keys(card.members ?? {});
			if (uids.length === 0) return;
			if (card.kind !== "group") {
				// The import reads a MEMBER of a group only: written, it would come back in `vCardProps`.
				const message =
					"The members are not written: only a Card of kind group has members";
				ctx.report("error", "not-exported", message, "/members");
				return;
			}
			for (const member of uids) {
				const path = `/members/${jsonPointer.escape(member)}`;
				if (!isKey(member, path, ctx)) continue;
				ctx.add("MEMBER", path, property(name, { kind: "uri", value: member }));
			}
		},
	};
}

export const members = membersAs("MEMBER");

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

function timestamp(member: "created" | "updated", name: Place & ("CREATED" | "REV")): Emitter {
	return {
		members: [member],
		emit(card: Card, ctx) {
			const text = card[member];
			if (text === undefined) return;
			const path = `/${member}`;
			const value = utcTimestamp(text, name, path, ctx);
			if (value === undefined) return;
			ctx.add(name, path, property(name, { kind: "timestamp", value, raw: text }));
		},
	};
}
