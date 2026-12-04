// The properties that become an entry of a map of the Card, each an object that keeps what
// its property has no JSContact word for: RFC 9555 sections 2.4.3 and 2.5.4 to 2.13.

import {
	isListed,
	NICKNAME_KIND,
	NICKNAME_KINDS,
	type Nickname,
	type OnlineService,
	type Organization,
	PERSONAL_INFO_LEVELS,
	type PersonalInfoKind,
	type PersonalInfoLevel,
	type PhoneFeature,
	RELATION_TYPES,
	type RelationType,
	type Resource,
	type TitleKind,
	VENDOR_LABEL,
	VENDOR_PREFIX,
	VENDOR_RELATIONS,
	type VendorKey,
	type VendorRelation,
} from "@vcards-io/jscontact";
import { parseTimestamp } from "@vcards-io/vcard";
import type { Entries, Handler } from "./context.js";
import { isUnsafeKey } from "./keys.js";
import {
	defined,
	flags,
	nonEmpty,
	ParamReader,
	positiveInteger,
	readContexts,
	readContextsAndPref,
	sortKeys,
} from "./params.js";
import { listOf, stringOf, utcDateTime } from "./values.js";

/** Most copies of a parameter value one line may cost: its names times what each must keep. */
const MAX_PARAMETER_COPIES = 10_000;

type NicknameKindAndLabel = Pick<Nickname, typeof NICKNAME_KIND | typeof VENDOR_LABEL>;

/** `X-KIND` is the normaliser's: the type of an Android nickname, `custom:` before its label. */
function readNicknameKind(params: ParamReader): NicknameKindAndLabel | undefined {
	return params.take("X-KIND", (value) => {
		const [kind = "", ...label] = value.split(":");
		if (!isListed(NICKNAME_KINDS, kind) || (label.length > 0 && kind !== "custom")) {
			return undefined;
		}
		return defined({ [NICKNAME_KIND]: kind, [VENDOR_LABEL]: nonEmpty(label.join(":")) });
	});
}

const nickname: Handler = (p, ctx) => {
	const names = listOf(p);
	if (names.length === 0) return false;
	const params = new ParamReader(p);
	const shared = readContextsAndPref(params);
	// Kept as one line instead: a thousand names of a thousand parameter values are a million copies.
	const kept = params.rest.values().reduce((count, values) => count + values.length, 0);
	if (names.length * kept > MAX_PARAMETER_COPIES) return false;
	// Read after the count, which it is part of; its strings are shared, never copied.
	const kind = readNicknameKind(params);
	// One Nickname per value of the list, each with its own copy of what the line says of all.
	for (const name of names) {
		ctx.file("nicknames", { name, ...structuredClone(shared), ...kind }, params);
	}
	return true;
};

const organization: Handler = (p, ctx) => {
	if (p.value.kind !== "structured") return false;
	const parts = p.value.components.map((component) => component.join(","));
	if (parts.every((part) => part === "")) return false;
	const params = new ParamReader(p);
	// Taken only when each key has its component: a key of nothing would be lost.
	const keys = params.takeList("SORT-AS", (values) => {
		const items = sortKeys(values);
		if (items.every((item) => item === "")) return undefined;
		return items.every((item, i) => item === "" || (parts[i] ?? "") !== "") ? items : undefined;
	});
	const [name, ...units] = parts.map((part, i) =>
		defined({ name: nonEmpty(part), sortAs: nonEmpty(keys?.[i] ?? "") }),
	);
	const entry: Organization = { ...name, ...defined({ contexts: readContexts(params) }) };
	const named = units.flatMap((unit) =>
		unit.name === undefined ? [] : [{ ...unit, name: unit.name }],
	);
	if (named.length > 0) entry.units = named;
	ctx.file("organizations", entry, params);
	return true;
};

function title(kind: TitleKind): Handler {
	return (p, ctx) => {
		const name = stringOf(p, "text");
		if (name === undefined) return false;
		ctx.file("titles", { name, kind }, new ParamReader(p));
		return true;
	};
}

const email: Handler = (p, ctx) => {
	const address = stringOf(p, "text");
	if (address === undefined) return false;
	const params = new ParamReader(p);
	ctx.file("emails", { address, ...readContextsAndPref(params) }, params);
	return true;
};

/** RFC 9555 table 3, and `main`, the word Apple writes for a main number. */
const FEATURE_OF_TYPE: ReadonlyMap<string, PhoneFeature> = new Map([
	["cell", "mobile"],
	["fax", "fax"],
	["main-number", "main-number"],
	["main", "main-number"],
	["pager", "pager"],
	["text", "text"],
	["textphone", "textphone"],
	["video", "video"],
	["voice", "voice"],
]);

const phone: Handler = (p, ctx) => {
	const number = stringOf(p, "text", "uri");
	if (number === undefined) return false;
	const params = new ParamReader(p);
	const features = flags(
		params.takeEach("TYPE", (type) => FEATURE_OF_TYPE.get(type.toLowerCase())),
	);
	const entry = { number, ...defined({ features }), ...readContextsAndPref(params) };
	ctx.file("phones", entry, params);
	return true;
};

/** IMPP is told apart by `vCardName`; SOCIALPROFILE is what an OnlineService is without one. */
function onlineService(vCardName?: "impp"): Handler {
	return (p, ctx) => {
		const uri = stringOf(p, "uri");
		const user = vCardName === undefined ? stringOf(p, "text") : undefined;
		if (uri === undefined && user === undefined) return false;
		const params = new ParamReader(p);
		const entry: OnlineService = defined({
			service: params.take("SERVICE-TYPE", nonEmpty),
			uri,
			// A profile given as text is the user name itself: its USERNAME then stays a parameter.
			user: user ?? params.take("USERNAME", nonEmpty),
			...readContextsAndPref(params),
			vCardName,
		});
		ctx.file("onlineServices", entry, params);
		return true;
	};
}

const language: Handler = (p, ctx) => {
	const tag = stringOf(p, "language-tag");
	if (tag === undefined) return false;
	const params = new ParamReader(p);
	ctx.file("preferredLanguages", { language: tag, ...readContextsAndPref(params) }, params);
	return true;
};

type ResourceCollection = "calendars" | "cryptoKeys" | "directories" | "links" | "media";

/** A URI with the parameters every resource has; the kind is what tells two properties apart. */
function resource<C extends ResourceCollection>(collection: C, kind?: Entries[C]["kind"]): Handler {
	return (p, ctx) => {
		const uri = stringOf(p, "uri");
		if (uri === undefined) return false;
		const params = new ParamReader(p);
		const entry: Resource & { listAs?: number } = {
			...defined({ kind }),
			uri,
			...defined({ mediaType: params.take("MEDIATYPE", nonEmpty) }),
			...readContextsAndPref(params),
		};
		// INDEX orders the directories only (RFC 9555 2.3.10).
		const listAs =
			collection === "directories" ? params.take("INDEX", positiveInteger) : undefined;
		if (listAs !== undefined) entry.listAs = listAs;
		ctx.file<ResourceCollection>(collection, entry as Entries[C], params);
		return true;
	};
}

const schedulingAddress: Handler = (p, ctx) => {
	const uri = stringOf(p, "uri");
	if (uri === undefined) return false;
	const params = new ParamReader(p);
	ctx.file("schedulingAddresses", { uri, ...readContextsAndPref(params) }, params);
	return true;
};

const note: Handler = (p, ctx) => {
	const text = stringOf(p, "text");
	if (text === undefined) return false;
	const params = new ParamReader(p);
	const created = params.take("CREATED", (value) => {
		const timestamp = parseTimestamp(value);
		if (timestamp === null) return undefined;
		return utcDateTime(timestamp, "The CREATED parameter of NOTE", p, ctx);
	});
	const author = defined({
		name: params.take("AUTHOR-NAME", nonEmpty),
		uri: params.take("AUTHOR", nonEmpty),
	});
	const hasAuthor = Object.keys(author).length > 0;
	const entry = { note: text, ...defined({ created, author: hasAuthor ? author : undefined }) };
	ctx.file("notes", entry, params);
	return true;
};

/** The word the normaliser writes for a relation the phone has no name for: its label says it. */
const CUSTOM_RELATION = "x-custom";

/**
 * The kind a word of TYPE says: one of RFC 9553, or one of the phones under the vendor key
 * (`x-mother`). Null for the custom relation, which is of no kind.
 */
function relationOf(type: string): RelationType | VendorKey<VendorRelation> | null | undefined {
	const word = type.toLowerCase();
	if (isListed(RELATION_TYPES, word)) return word;
	if (word === CUSTOM_RELATION) return null;
	const name = word.startsWith("x-") ? word.slice(2) : undefined;
	return isListed(VENDOR_RELATIONS, name) ? `${VENDOR_PREFIX}${name}` : undefined;
}

const related: Handler = (p, ctx) => {
	const key = stringOf(p, "text", "uri");
	if (key === undefined || isUnsafeKey(key)) return false;
	ctx.card.relatedTo ??= {};
	const params = new ParamReader(p);
	// No kind is the default, an empty `relation`, which the backup would not write either.
	const kinds = params.takeEach("TYPE", relationOf).filter((kind) => kind !== null);
	const relation = flags(kinds);
	const known = Object.hasOwn(ctx.card.relatedTo, key) ? ctx.card.relatedTo[key] : undefined;
	if (known === undefined) {
		ctx.card.relatedTo[key] = ctx.attach(defined({ relation }), params, VENDOR_LABEL);
		return true;
	}
	// The value is the key: a second line to it adds its kinds, when that is all it says.
	if (params.rest.size > 0 || ctx.isTied(p)) return false;
	if (relation !== undefined) known.relation = { ...known.relation, ...relation };
	ctx.attach(known, params);
	return true;
};

/** RFC 9555 2.3.13: the words RFC 6715 gives EXPERTISE alone. */
const EXPERTISE_LEVELS: ReadonlyMap<string, PersonalInfoLevel> = new Map([
	["beginner", "low"],
	["average", "medium"],
	["expert", "high"],
]);

function personalInfo(kind: PersonalInfoKind): Handler {
	const levelOf = (value: string): PersonalInfoLevel | undefined => {
		const word = value.toLowerCase();
		const level = kind === "expertise" ? (EXPERTISE_LEVELS.get(word) ?? word) : word;
		return isListed(PERSONAL_INFO_LEVELS, level) ? level : undefined;
	};
	return (p, ctx) => {
		const value = stringOf(p, "text");
		if (value === undefined) return false;
		const params = new ParamReader(p);
		const level = params.take("LEVEL", levelOf);
		const listAs = params.take("INDEX", positiveInteger);
		ctx.file("personalInfo", { kind, value, ...defined({ level, listAs }) }, params);
		return true;
	};
}

const pronouns: Handler = (p, ctx) => {
	const text = stringOf(p, "text");
	if (text === undefined) return false;
	const params = new ParamReader(p);
	ctx.file("pronouns", { pronouns: text, ...readContextsAndPref(params) }, params);
	return true;
};

export const ENTRY_HANDLERS: readonly (readonly [string, Handler])[] = [
	["SOURCE", resource("directories", "entry")],
	["PRONOUNS", pronouns],
	["NICKNAME", nickname],
	["PHOTO", resource("media", "photo")],
	["EMAIL", email],
	["IMPP", onlineService("impp")],
	["LANG", language],
	["SOCIALPROFILE", onlineService()],
	["TEL", phone],
	["CONTACT-URI", resource("links", "contact")],
	["LOGO", resource("media", "logo")],
	["ORG", organization],
	["RELATED", related],
	["TITLE", title("title")],
	["ROLE", title("role")],
	["EXPERTISE", personalInfo("expertise")],
	["HOBBY", personalInfo("hobby")],
	["INTEREST", personalInfo("interest")],
	["ORG-DIRECTORY", resource("directories", "directory")],
	["NOTE", note],
	["SOUND", resource("media", "sound")],
	["URL", resource("links")],
	["KEY", resource("cryptoKeys")],
	["CALADRURI", schedulingAddress],
	["CALURI", resource("calendars", "calendar")],
	["FBURL", resource("calendars", "freeBusy")],
];
