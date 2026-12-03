// The properties whose value the Card holds bare, or as the key of a set: RFC 9555 sections
// 2.4.2, 2.5.2, 2.5.4, 2.7.4, 2.9.3 and 2.11.

import {
	CARD_KINDS,
	type Card,
	type CardKind,
	GRAMMATICAL_GENDERS,
	isListed,
	type UTCDateTime,
} from "@vcards-io/jscontact";
import { excerpt, type VProperty } from "@vcards-io/vcard";
import type { ConvertContext, Handler } from "./context.js";
import { isUnsafeKey } from "./keys.js";
import { ParamReader } from "./params.js";
import { listOf, stringOf, utcDateTime } from "./values.js";

/** A bare value has no object to keep the parameters of its property in: says which are lost. */
function loseParams(p: VProperty, ctx: ConvertContext): void {
	if (ctx.isTied(p)) {
		const message = `Group ${excerpt(p.group ?? "")} of ${p.name} dropped: the Card holds the value of ${p.name} and no group of it`;
		ctx.info("parameter-dropped", message, p);
	}
	for (const [name, values] of new ParamReader(p).rest) {
		const message = `Parameter ${excerpt(name)} dropped with its value ${excerpt(values.join(","))}: the Card holds the value of ${p.name} and no parameter of it`;
		ctx.info("parameter-dropped", message, p);
	}
}

type CardValue = "uid" | "prodId" | "language" | "created" | "updated";

/** One value of the Card: the first property that gives it wins, a later one is kept as it is. */
function single<K extends CardValue>(
	key: K,
	read: (p: VProperty, ctx: ConvertContext) => Card[K] | undefined,
): Handler {
	return (p, ctx) => {
		if (ctx.card[key] !== undefined) return false;
		const value = read(p, ctx);
		if (value === undefined) return false;
		ctx.card[key] = value;
		loseParams(p, ctx);
		return true;
	};
}

function timestampOf(p: VProperty, ctx: ConvertContext): UTCDateTime | undefined {
	const { value } = p;
	if (value.kind !== "timestamp" && value.kind !== "date-and-or-time") return undefined;
	return utcDateTime(value.value, p.name, p, ctx);
}

function kindOf(p: VProperty | undefined): CardKind | undefined {
	const word = p === undefined ? undefined : stringOf(p, "text")?.toLowerCase();
	return isListed(CARD_KINDS, word) ? word : undefined;
}

/** The first KIND that names a kind is the Card's. */
function pickKind(candidates: VProperty[]): VProperty | undefined {
	return candidates.find((p) => kindOf(p) !== undefined);
}

const kind: Handler = (p, ctx) => {
	const value = kindOf(p);
	if (value === undefined || p !== ctx.pick("KIND", pickKind)) return false;
	ctx.card.kind = value;
	loseParams(p, ctx);
	return true;
};

/** RFC 9555 2.5.2: of several FN, the one with the fewest parameters, the first of those. */
function pickFullName(candidates: VProperty[]): VProperty | undefined {
	let best: VProperty | undefined;
	for (const p of candidates) {
		if (stringOf(p, "text") === undefined) continue;
		if (best === undefined || p.params.size < best.params.size) best = p;
	}
	return best;
}

const fullName: Handler = (p, ctx) => {
	const full = stringOf(p, "text");
	if (full === undefined || p !== ctx.pick("FN", pickFullName)) return false;
	ctx.card.name = { ...ctx.card.name, full };
	loseParams(p, ctx);
	return true;
};

const grammaticalGender: Handler = (p, ctx) => {
	const word = stringOf(p, "text")?.toLowerCase();
	if (!isListed(GRAMMATICAL_GENDERS, word)) return false;
	if (ctx.card.speakToAs?.grammaticalGender !== undefined) return false;
	ctx.card.speakToAs ??= {};
	ctx.card.speakToAs.grammaticalGender = word;
	// SpeakToAs is the object of GRAMGENDER: each PRONOUNS has its own.
	ctx.attach(ctx.card.speakToAs, new ParamReader(p));
	return true;
};

const categories: Handler = (p, ctx) => {
	const words = listOf(p);
	if (words.length === 0 || words.some(isUnsafeKey)) return false;
	ctx.card.keywords ??= {};
	for (const word of words) ctx.card.keywords[word] = true;
	loseParams(p, ctx);
	return true;
};

const member: Handler = (p, ctx) => {
	const uid = stringOf(p, "uri");
	if (uid === undefined || isUnsafeKey(uid)) return false;
	// RFC 9553 2.1.6: only a group has members, and its KIND may come after them.
	if (kindOf(ctx.pick("KIND", pickKind)) !== "group") return false;
	ctx.card.members ??= {};
	ctx.card.members[uid] = true;
	loseParams(p, ctx);
	return true;
};

export const CARD_VALUE_HANDLERS: readonly (readonly [string, Handler])[] = [
	["UID", single("uid", (p) => stringOf(p, "text", "uri"))],
	["KIND", kind],
	["PRODID", single("prodId", (p) => stringOf(p, "text"))],
	["CREATED", single("created", timestampOf)],
	["REV", single("updated", timestampOf)],
	["LANGUAGE", single("language", (p) => stringOf(p, "language-tag"))],
	["FN", fullName],
	["GRAMGENDER", grammaticalGender],
	["CATEGORIES", categories],
	["MEMBER", member],
];
