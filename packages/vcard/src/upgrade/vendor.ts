import { excerpt } from "../issues.js";
import { firstParam, textOf } from "../model.js";
import { isTableName, type LegacyImProperty } from "../registry.js";
import type { VCard, VProperty, VValue } from "../types.js";
import { formatDateAndOrTime, parseDateAndOrTime } from "../values/date.js";
import { URI_SCHEME } from "../values/uri.js";
import {
	addType,
	derive,
	drop,
	findProperty,
	groupAllocator,
	groupIndex,
	groupOf,
	hasProperty,
	type Rule,
	removeTypes,
	rewrite,
	tokenizer,
	type UpgradeContext,
} from "./context.js";
import {
	CUSTOM_RELATION_TYPE,
	relationMappingForAndroid,
	relationMappingForLabel,
} from "./relations.js";

/** What the MIME type of every `X-ANDROID-CUSTOM` row this package reads starts with. */
export const ANDROID_MIME = "vnd.android.cursor.item/";
/** A label of Apple's own list, `_$!<Mother>!$_`: the word is what a custom label would say. */
export const APPLE_BUILTIN_LABEL = /^_\$!<(.*)>!\$_$/;
/** A word as a label of Apple's own list: what `APPLE_BUILTIN_LABEL` reads the word of. */
export const appleBuiltinLabel = (word: string) => `_$!<${word}>!$_`;
/** The parameter of a NICKNAME that says the type of an Android nickname. */
export const NICKNAME_KIND_PARAM = "X-KIND";
/** The TYPE of the TEL an X-SKYPE-PSTNNUMBER becomes: a word of the normaliser, no label. */
export const SKYPE_NUMBER_TYPE = "x-skype";
const APPLE_PLACEHOLDER_YEAR = 1604;
// RFC 3986 pchar plus `/`: what a handle may contain verbatim in the path of its IMPP URI.
const HANDLE_SAFE = /^[A-Za-z0-9\-._~!$&'()*+,;=:@/]$/;

/**
 * `vnd.android.cursor.item/nickname` type numbers and the vendor Nickname kind each means;
 * null for the default, a nickname of no kind.
 */
export const ANDROID_NICKNAME_KINDS: ReadonlyMap<number, string | null> = new Map([
	[0, "custom"],
	[1, null],
	[2, "other"],
	[3, "maiden"],
	[4, "short"],
	[5, "initials"],
]);

/** `vnd.android.cursor.item/contact_event` type numbers; a custom event is told by its label. */
export const ANDROID_EVENT_TYPES = { custom: 0, anniversary: 1, other: 2, birthday: 3 } as const;

/** The property each event type becomes: "other" and custom take Apple's shape. */
const ANDROID_EVENT_TARGETS: ReadonlyMap<number, string> = new Map([
	[ANDROID_EVENT_TYPES.custom, "X-ABDATE"],
	[ANDROID_EVENT_TYPES.anniversary, "ANNIVERSARY"],
	[ANDROID_EVENT_TYPES.other, "X-ABDATE"],
	[ANDROID_EVENT_TYPES.birthday, "BDAY"],
]);

export interface LegacyIm {
	readonly scheme: string;
	readonly service?: string;
}

/** Legacy IM properties: the URI scheme and SERVICE-TYPE each becomes; X-SIP's scheme says it all. */
export const LEGACY_IM: ReadonlyMap<string, LegacyIm> = new Map<LegacyImProperty, LegacyIm>([
	["X-SIP", { scheme: "sip" }],
	["X-AIM", { service: "AIM", scheme: "aim" }],
	["X-MSN", { service: "MSN", scheme: "msnim" }],
	["X-YAHOO", { service: "Yahoo", scheme: "ymsgr" }],
	["X-ICQ", { service: "ICQ", scheme: "icq" }],
	["X-JABBER", { service: "Jabber", scheme: "xmpp" }],
	["X-SKYPE", { service: "Skype", scheme: "skype" }],
	["X-SKYPE-USERNAME", { service: "Skype", scheme: "skype" }],
	["X-GOOGLE-TALK", { service: "GoogleTalk", scheme: "xmpp" }],
	["X-GTALK", { service: "GoogleTalk", scheme: "xmpp" }],
	["X-GOOGLE TALK", { service: "GoogleTalk", scheme: "xmpp" }],
	["X-QQ", { service: "QQ", scheme: "qq" }],
	["X-NETMEETING", { service: "NetMeeting", scheme: "callto" }],
]);

/**
 * The `X-SOCIALPROFILE;type=` words Apple writes for the services it knows, in small letters,
 * and the SERVICE-TYPE of each. Any other service it writes as the user typed it.
 */
export const SOCIAL_SERVICES: ReadonlyMap<string, string> = new Map([
	["twitter", "Twitter"],
	["facebook", "Facebook"],
	["flickr", "Flickr"],
	["linkedin", "LinkedIn"],
	["myspace", "Myspace"],
	["sinaweibo", "Sina Weibo"],
]);

/** TYPE words that say where, not which service, so they are never a SERVICE-TYPE. */
const PLACE_TYPES: ReadonlySet<string> = new Set(["home", "work", "other"]);

// Apple built-in labels that mean a TYPE; HomePage carries nothing a TYPE can say. Other is the
// `type=OTHER` Apple writes on TEL and ADR, so both spellings end up as one.
const APPLE_LABEL_TYPES: ReadonlyMap<string, string | null> = new Map([
	["home", "home"],
	["work", "work"],
	["mobile", "cell"],
	["main", "main"],
	["other", "other"],
	["homepage", null],
]);

/** Properties Apple writes with the 1604 placeholder year; REV and the like are left alone. */
const PLACEHOLDER_DATE_PROPERTIES: ReadonlySet<string> = new Set([
	"BDAY",
	"ANNIVERSARY",
	"DEATHDATE",
	"X-ABDATE",
	"X-ALTBDAY",
]);

/** What an X-ABDATE is, before and after the date rule: a label these share is theirs alone. */
const APPLE_DATE_NAMES: ReadonlySet<string> = new Set(["X-ABDATE", "ANNIVERSARY"]);

/** X-WAB-GENDER (Windows Address Book) numbers and X-GENDER words, to RFC 6350 sex codes. */
const GENDER_CODES: ReadonlyMap<string, string> = new Map([
	["1", "F"],
	["2", "M"],
	["female", "F"],
	["f", "F"],
	["male", "M"],
	["m", "M"],
	["other", "O"],
	["o", "O"],
	["none", "N"],
	["n", "N"],
	["unknown", "U"],
	["u", "U"],
]);

function component(p: VProperty, index: number): string {
	return p.value.kind === "structured" ? (p.value.components[index]?.join(",") ?? "") : "";
}

/** `data2` of an X-ANDROID-CUSTOM row; Android writes a number, an empty slot means the default. */
function androidType(p: VProperty, fallback: number): number | undefined {
	const text = component(p, 2).trim();
	if (text === "") return fallback;
	return /^\d{1,3}$/.test(text) ? Number(text) : undefined;
}

function dateValue(text: string): VValue | undefined {
	const trimmed = text.trim();
	const date = parseDateAndOrTime(trimmed);
	return date === null ? undefined : { kind: "date-and-or-time", value: date, raw: trimmed };
}

/** Android reads the label of a custom row only: on another it is said in the issue, not kept. */
function unusedLabel(label: string, isCustom: boolean): string {
	return isCustom || label.trim() === "" ? "" : `, its unused label ${excerpt(label)} dropped`;
}

/** A custom label in Apple's shape, a group and its X-ABLabel: the converter looks in one place. */
function labelOf(labelled: VProperty, label: string, nextGroup: () => string): VProperty {
	// Never the group of the source: the label would name what else that group holds.
	labelled.group = nextGroup();
	return derive(labelled, "X-ABLABEL", { kind: "text", value: label }, new Map());
}

function builtinLabel(label: VProperty | undefined): string | undefined {
	const text = label === undefined ? undefined : textOf(label);
	return text === undefined ? undefined : APPLE_BUILTIN_LABEL.exec(text)?.[1];
}

// `X-ANDROID-CUSTOM:<mime>;data1;...;data15` rows (docs/interop.md): nickname, contact_event and
// relation have a 4.0 property or Apple's X- one; other MIME types stay raw.
const androidCustom: Rule = (card, ctx) => {
	const nextGroup = groupAllocator(card.properties.map((p) => p.group));
	rewrite(card, (p) => {
		if (p.name !== "X-ANDROID-CUSTOM" || p.value.kind !== "structured") return undefined;
		const mime = component(p, 0).trim().toLowerCase();
		if (!mime.startsWith(ANDROID_MIME)) return undefined;
		switch (mime.slice(ANDROID_MIME.length)) {
			case "nickname":
				return androidNickname(p, nextGroup, ctx);
			case "contact_event":
				return androidEvent(p, nextGroup, ctx);
			case "relation":
				return androidRelation(p, nextGroup, ctx);
			default:
				return undefined;
		}
	});
};

function androidNickname(
	p: VProperty,
	nextGroup: () => string,
	ctx: UpgradeContext,
): VProperty[] | undefined {
	const name = component(p, 1);
	if (name.trim() === "") return undefined;
	const type = androidType(p, 1);
	const kind = type === undefined ? undefined : ANDROID_NICKNAME_KINDS.get(type);
	if (kind === undefined) {
		ctx.warn(
			"android-custom-unknown-type",
			`Unknown nickname type ${excerpt(component(p, 2))}, kept as written`,
			p,
		);
		return undefined;
	}
	const nickname = derive(p, "NICKNAME", { kind: "text-list", values: [name] });
	const out = [nickname];
	if (kind !== null) nickname.params.set(NICKNAME_KIND_PARAM, [kind]);
	const label = component(p, 3);
	if (type === 0 && label.trim() !== "") out.push(labelOf(nickname, label, nextGroup));
	const said = kind === null ? "" : `;${NICKNAME_KIND_PARAM}=${excerpt(kind)}`;
	const lost = unusedLabel(label, type === 0);
	ctx.info("android-nickname", `Android nickname rewritten as NICKNAME${said}${lost}`, p);
	return out;
}

function androidEvent(
	p: VProperty,
	nextGroup: () => string,
	ctx: UpgradeContext,
): VProperty[] | undefined {
	const type = androidType(p, 2);
	const target = type === undefined ? undefined : ANDROID_EVENT_TARGETS.get(type);
	if (target === undefined) {
		ctx.warn(
			"android-custom-unknown-type",
			`Unknown event type ${excerpt(component(p, 2))}, kept as written`,
			p,
		);
		return undefined;
	}
	const value = dateValue(component(p, 1));
	if (value === undefined) {
		ctx.warn(
			"vendor-date-invalid",
			`Event date ${excerpt(component(p, 1))} is not a date, kept as written`,
			p,
		);
		return undefined;
	}
	// Every row is a property: a card holds any number of dates, whatever vCard says of BDAY.
	const event = derive(p, target, value);
	const out = [event];
	const label = component(p, 3);
	if (type === 0 && label.trim() !== "") out.push(labelOf(event, label, nextGroup));
	const lost = unusedLabel(label, type === 0);
	ctx.info("android-event", `Android event rewritten as ${target}${lost}`, p);
	return out;
}

function androidRelation(
	p: VProperty,
	nextGroup: () => string,
	ctx: UpgradeContext,
): VProperty[] | undefined {
	const name = component(p, 1);
	if (name.trim() === "") return undefined;
	const type = androidType(p, 0);
	const relation = type === undefined ? undefined : relationMappingForAndroid(type);
	if (relation === undefined) {
		ctx.warn(
			"android-custom-unknown-type",
			`Unknown relation type ${excerpt(component(p, 2))}, kept as written`,
			p,
		);
		return undefined;
	}
	const related = derive(p, "RELATED", { kind: "text", value: name });
	addType(related, relation.type);
	const out = [related];
	const label = component(p, 3);
	if (relation.android === 0 && label.trim() !== "") {
		out.push(labelOf(related, label, nextGroup));
	}
	const lost = unusedLabel(label, relation.android === 0);
	ctx.info(
		"android-relation",
		`Android relation rewritten as RELATED;TYPE=${relation.type}${lost}`,
		p,
	);
	return out;
}

/**
 * `X-OTHER` on an ADR is how Android writes its Other type, the word Apple's Other label
 * becomes. On any other property Android writes no such word: there it is a label like another.
 */
const androidOtherType: Rule = (card, ctx) => {
	for (const p of card.properties) {
		if (p.name !== "ADR") continue;
		if (removeTypes(p, (type) => type.toLowerCase() === "x-other").length === 0) continue;
		addType(p, "other");
		ctx.info("android-other-type", "TYPE=X-OTHER rewritten as TYPE=other", p);
	}
};

/**
 * AOSP writes the company and the department of a 2.1 ORG as one text, and escapes the `;`
 * between them like one of a name: the first is read as the separator the phone holds. It
 * trims both, so a `;` beside a space is one of a name.
 */
const androidOrganization: Rule = (card, ctx) => {
	if (card.version !== "2.1") return;
	for (const p of card.properties) {
		if (p.name !== "ORG" || p.value.kind !== "structured") continue;
		const [[name = ""] = [], ...units] = p.value.components;
		// AOSP writes the separator between two texts only: a company, then a department.
		if (units.length > 0 || !/^[^;]*[^;\s];\S/.test(name)) continue;
		const at = name.indexOf(";");
		p.value = { kind: "structured", components: [[name.slice(0, at)], [name.slice(at + 1)]] };
		const message = "ORG with an escaped semicolon read as Android's company and department";
		ctx.info("android-org-separator", message, p);
	}
};

/**
 * The URI of a handle of a legacy IM property; undefined for a lone surrogate, which has no
 * UTF-8 form. The handle is literal text: `#`, `?` and `%` are encoded, so the URI decodes back.
 */
export function handleToUri(scheme: string, handle: string): string | undefined {
	const trimmed = handle.trim();
	if (trimmed.toLowerCase().startsWith(`${scheme}:`)) return trimmed;
	try {
		let path = "";
		for (const ch of trimmed) path += HANDLE_SAFE.test(ch) ? ch : encodeURIComponent(ch);
		return `${scheme}:${path}`;
	} catch {
		return undefined;
	}
}

/** The non-empty handle of a legacy IM property, trimmed. */
function handleOf(p: VProperty): string | undefined {
	const handle = textOf(p)?.trim();
	return handle === undefined || handle === "" ? undefined : handle;
}

function twitterToSocialProfile(p: VProperty, ctx: UpgradeContext): VProperty | undefined {
	const handle = handleOf(p);
	if (handle === undefined) return undefined;
	const social = derive(p, "SOCIALPROFILE", { kind: "text", value: handle });
	social.params.set("SERVICE-TYPE", ["Twitter"]);
	ctx.info(
		"legacy-im-to-socialprofile",
		"X-TWITTER rewritten as SOCIALPROFILE;SERVICE-TYPE=Twitter",
		p,
	);
	return social;
}

function skypeNumberToTel(p: VProperty, ctx: UpgradeContext): VProperty | undefined {
	const handle = handleOf(p);
	if (handle === undefined) return undefined;
	const tel = derive(p, "TEL", { kind: "text", value: handle });
	addType(tel, SKYPE_NUMBER_TYPE);
	const message = `X-SKYPE-PSTNNUMBER rewritten as TEL;TYPE=${SKYPE_NUMBER_TYPE}`;
	ctx.info("legacy-im-to-tel", message, p);
	return tel;
}

/** `service handle`, folded: what makes a legacy IM property and an IMPP the same account. */
function accountKey(service: string, uri: string): string {
	let handle = uri.slice(uri.indexOf(":") + 1);
	try {
		handle = decodeURIComponent(handle);
	} catch {
		// Not percent-encoding: compared as written.
	}
	return `${service} ${handle}`.toLowerCase();
}

/** The card's IMPP lines by account: by service, or by scheme when none is named. */
function imppAccounts(card: VCard): (key: string) => VProperty | undefined {
	// An account is input, and may be long: the Map is keyed by its token.
	const tokenOf = tokenizer();
	const accounts = new Map<string, VProperty>();
	for (const p of card.properties) {
		if (p.name !== "IMPP" || p.value.kind !== "uri") continue;
		const uri = p.value.value;
		const service =
			firstParam(p, "SERVICE-TYPE") ??
			firstParam(p, "X-SERVICE-TYPE") ??
			uri.split(":", 1)[0];
		const key = tokenOf(accountKey(service ?? "", uri));
		if (!accounts.has(key)) accounts.set(key, p);
	}
	return (key) => accounts.get(tokenOf(key));
}

/** What a dropped legacy line says of the account goes to the IMPP that stays. */
function mergeInto(impp: VProperty, legacy: VProperty): void {
	for (const type of legacy.params.get("TYPE") ?? []) addType(impp, type);
	const pref = legacy.params.get("PREF");
	if (pref !== undefined && !impp.params.has("PREF")) impp.params.set("PREF", [...pref]);
}

// X-AIM and friends become IMPP, X-TWITTER a SOCIALPROFILE, X-SKYPE-PSTNNUMBER a TEL. Apple
// writes an account both ways (with `aim:` for ICQ): the IMPP stays, the legacy line goes.
const legacyIm: Rule = (card, ctx) => {
	const accountOf = imppAccounts(card);
	const index = groupIndex(card);
	const orphaned = new Set<VProperty>();
	rewrite(card, (p) => {
		if (p.name === "X-TWITTER") return twitterToSocialProfile(p, ctx);
		if (p.name === "X-SKYPE-PSTNNUMBER") return skypeNumberToTel(p, ctx);
		const im = LEGACY_IM.get(p.name);
		if (im === undefined) return undefined;
		const handle = handleOf(p);
		if (handle === undefined) return undefined;
		const uri = handleToUri(im.scheme, handle);
		if (uri === undefined) {
			ctx.warn("impp-handle-invalid", `${p.name} handle cannot be a URI, kept as written`, p);
			return undefined;
		}
		const kept =
			accountOf(accountKey(im.service ?? im.scheme, uri)) ??
			accountOf(accountKey(im.scheme, uri));
		if (kept !== undefined) {
			mergeInto(kept, p);
			const group = groupOf(index, p);
			const label = group?.members.length === 1 ? group.label : undefined;
			if (label !== undefined) orphaned.add(label);
			ctx.info(
				"legacy-im-duplicate",
				`${p.name} repeats an IMPP of the card, dropped${
					label === undefined ? "" : ` with its X-ABLabel ${excerpt(textOf(label) ?? "")}`
				}`,
				p,
			);
			return [];
		}
		const impp = derive(p, "IMPP", { kind: "uri", value: uri });
		if (im.service !== undefined) impp.params.set("SERVICE-TYPE", [im.service]);
		ctx.info("legacy-im-to-impp", `${p.name} rewritten as IMPP ${im.scheme}: URI`, p);
		return impp;
	});
	drop(card, orphaned);
};

/** Apple's X-SERVICE-TYPE on IMPP is RFC 9554's SERVICE-TYPE. */
const appleServiceType: Rule = (card, ctx) => {
	for (const p of card.properties) {
		const service = p.params.get("X-SERVICE-TYPE");
		if (p.name !== "IMPP" || service === undefined) continue;
		if (!p.params.has("SERVICE-TYPE")) p.params.set("SERVICE-TYPE", service);
		p.params.delete("X-SERVICE-TYPE");
		ctx.info("x-service-type", "X-SERVICE-TYPE rewritten as SERVICE-TYPE", p);
	}
};

/** Apple stores a yearless date in year 1604, flagged by X-APPLE-OMIT-YEAR on recent iOS. */
const appleOmitYear: Rule = (card, ctx) => {
	for (const p of card.properties) {
		if (!PLACEHOLDER_DATE_PROPERTIES.has(p.name) || p.value.kind !== "date-and-or-time")
			continue;
		const omit = firstParam(p, "X-APPLE-OMIT-YEAR");
		const { year, month } = p.value.value;
		const placeholder = omit === undefined ? APPLE_PLACEHOLDER_YEAR : Number(omit);
		if (year !== placeholder || month === undefined) continue;
		const { year: _dropped, ...rest } = p.value.value;
		let raw: string;
		try {
			raw = formatDateAndOrTime(rest);
		} catch {
			// Only a hand-built model gets here: the parser never yields a date with no vCard form.
			ctx.warn("omit-year-invalid", "Date has no form without its year, kept as written", p);
			continue;
		}
		p.value = { kind: "date-and-or-time", value: rest, raw };
		p.params.delete("X-APPLE-OMIT-YEAR");
		ctx.info("omit-year", `Placeholder year ${placeholder} dropped, date is ${raw}`, p);
	}
};

/**
 * Every `itemN.X-ABDATE` labelled Anniversary is an ANNIVERSARY. Another date has no 4.0
 * property and stays one, with its label: Other says what an X-ABDATE without a label does.
 */
const appleDates: Rule = (card, ctx) => {
	if (!hasProperty(card, "X-ABDATE")) return;
	const index = groupIndex(card);
	const doomed = new Set<VProperty>();
	for (const p of card.properties) {
		if (p.name !== "X-ABDATE" || p.value.kind !== "date-and-or-time") continue;
		const group = groupOf(index, p);
		const label = group?.label;
		const builtin = builtinLabel(label)?.toLowerCase();
		if (label === undefined || (builtin !== "anniversary" && builtin !== "other")) continue;
		// Beside a property that is no date, the label is that one's as well: it stays for it.
		const isShared = group?.members.some((m) => !APPLE_DATE_NAMES.has(m.name)) ?? false;
		if (builtin === "other") {
			if (isShared || doomed.has(label)) continue;
			doomed.add(label);
			ctx.info(
				"ablabel-dropped",
				"X-ABLabel Other of an X-ABDATE dropped, it is the default",
				label,
			);
			continue;
		}
		p.name = "ANNIVERSARY";
		if (!isShared) doomed.add(label);
		ctx.info(
			"abdate-to-anniversary",
			"X-ABDATE labelled Anniversary rewritten as ANNIVERSARY",
			p,
		);
	}
	drop(card, doomed);
};

/** `itemN.X-ABRELATEDNAMES` with its label becomes RELATED;VALUE=text with the mapped TYPE. */
const appleRelatedNames: Rule = (card, ctx) => {
	if (!hasProperty(card, "X-ABRELATEDNAMES")) return;
	const index = groupIndex(card);
	const doomed = new Set<VProperty>();
	for (const p of card.properties) {
		if (p.name !== "X-ABRELATEDNAMES") continue;
		const name = textOf(p);
		if (name === undefined || p.value.kind === "unknown") continue;
		const label = groupOf(index, p)?.label;
		const text = label === undefined ? undefined : textOf(label);
		const builtin = builtinLabel(label);
		const relation = text === undefined ? undefined : relationMappingForLabel(builtin ?? text);
		p.name = "RELATED";
		p.value = { kind: "text", value: name };
		let type: string | undefined;
		if (relation !== undefined) {
			type = relation.type;
			if (label !== undefined) doomed.add(label);
		} else if (builtin?.toLowerCase() === "other") {
			if (label !== undefined) doomed.add(label);
		} else if (text !== undefined) {
			type = CUSTOM_RELATION_TYPE;
		}
		if (type !== undefined) addType(p, type);
		ctx.info(
			"abrelatednames-to-related",
			`X-ABRELATEDNAMES rewritten as RELATED${type === undefined ? "" : `;TYPE=${type}`}`,
			p,
		);
	}
	drop(card, doomed);
};

/** `X-SOCIALPROFILE;type=twitter;x-user=u:url` is RFC 9554's SOCIALPROFILE;SERVICE-TYPE;USERNAME. */
const appleSocialProfile: Rule = (card, ctx) => {
	for (const p of card.properties) {
		if (p.name !== "X-SOCIALPROFILE") continue;
		const text = textOf(p);
		if (text === undefined) continue;
		p.name = "SOCIALPROFILE";
		p.value = URI_SCHEME.test(text)
			? { kind: "uri", value: text }
			: { kind: "text", value: text };
		const type = (p.params.get("TYPE") ?? []).find((t) => socialService(t) !== undefined);
		const service = type === undefined ? undefined : socialService(type);
		if (service !== undefined && !p.params.has("SERVICE-TYPE")) {
			removeTypes(p, (t) => t === type);
			p.params.set("SERVICE-TYPE", [service]);
		}
		const user = p.params.get("X-USER");
		if (user !== undefined) {
			if (!p.params.has("USERNAME")) p.params.set("USERNAME", user);
			p.params.delete("X-USER");
		}
		ctx.info("x-socialprofile", "X-SOCIALPROFILE rewritten as SOCIALPROFILE", p);
	}
};

/**
 * The service an `X-SOCIALPROFILE;type=` word names; undefined for a word that says where. A
 * word in capitals and small letters is a name as it was typed; one in a single case is a
 * word some writer put in that case, and reads as a name.
 */
export function socialService(type: string): string | undefined {
	const lower = type.toLowerCase();
	// A long word is in neither table, and is not asked for: it reads as a name.
	const isAsked = isTableName(lower);
	if (isAsked && PLACE_TYPES.has(lower)) return undefined;
	const known = isAsked ? SOCIAL_SERVICES.get(lower) : undefined;
	if (known !== undefined) return known;
	const isTyped = type !== lower && type !== type.toUpperCase();
	return isTyped ? type : lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** `itemN.X-ABADR:fr` is the country code of the ADR in the group (RFC 8605 CC). */
const appleCountryCode: Rule = (card, ctx) => {
	if (!hasProperty(card, "X-ABADR")) return;
	const index = groupIndex(card);
	const doomed = new Set<VProperty>();
	for (const p of card.properties) {
		if (p.name !== "X-ABADR" || p.group === null) continue;
		const code = textOf(p)?.trim() ?? "";
		if (!/^[A-Za-z]{2}$/.test(code)) {
			ctx.warn(
				"abadr-invalid",
				`X-ABADR ${excerpt(code)} is not a country code, kept as written`,
				p,
			);
			continue;
		}
		const adr = groupOf(index, p)?.adr;
		if (adr === undefined) continue;
		if (!adr.params.has("CC")) adr.params.set("CC", [code.toUpperCase()]);
		doomed.add(p);
		ctx.info("abadr-to-cc", `X-ABADR rewritten as CC=${code.toUpperCase()} on the ADR`, p);
	}
	drop(card, doomed);
};

/** `X-ABShowAs:COMPANY` is KIND:org. */
const appleShowAs: Rule = (card, ctx) => {
	const show = findProperty(card, "X-ABSHOWAS");
	if (show === undefined || textOf(show)?.trim().toUpperCase() !== "COMPANY") return;
	const kind = findProperty(card, "KIND");
	if (kind === undefined) {
		const org = derive(show, "KIND", { kind: "text", value: "org" }, new Map());
		card.properties.splice(card.properties.indexOf(show), 1, org);
		ctx.info("abshowas-to-kind", "X-ABShowAs:COMPANY rewritten as KIND:org", show);
	} else if (textOf(kind)?.toLowerCase() === "org") {
		drop(card, new Set([show]));
		ctx.info("abshowas-to-kind", "X-ABShowAs:COMPANY dropped, KIND:org already present", show);
	}
};

/** Apple group cards: `X-ADDRESSBOOKSERVER-KIND:group` and `-MEMBER:urn:uuid:…` are KIND and MEMBER. */
const addressBookServer: Rule = (card, ctx) => {
	let hasKind = hasProperty(card, "KIND");
	rewrite(card, (p) => {
		if (p.name === "X-ADDRESSBOOKSERVER-KIND") {
			const text = textOf(p);
			if (text === undefined || hasKind) return undefined;
			hasKind = true;
			ctx.info("x-addressbookserver", "X-ADDRESSBOOKSERVER-KIND rewritten as KIND", p);
			return derive(p, "KIND", { kind: "text", value: text.trim().toLowerCase() });
		}
		if (p.name === "X-ADDRESSBOOKSERVER-MEMBER") {
			const text = textOf(p);
			if (text === undefined || p.value.kind === "unknown") return undefined;
			ctx.info("x-addressbookserver", "X-ADDRESSBOOKSERVER-MEMBER rewritten as MEMBER", p);
			return derive(p, "MEMBER", { kind: "uri", value: text.trim() });
		}
		return undefined;
	});
};

/** Outlook's X-WAB-GENDER (1 female, 2 male) and X-GENDER words become GENDER. */
const legacyGender: Rule = (card, ctx) => {
	let hasGender = hasProperty(card, "GENDER");
	rewrite(card, (p) => {
		if ((p.name !== "X-WAB-GENDER" && p.name !== "X-GENDER") || hasGender) return undefined;
		const text = textOf(p)?.trim() ?? "";
		const code = GENDER_CODES.get(text.toLowerCase());
		if (code === undefined) {
			if (text !== "0" && text !== "") {
				ctx.warn(
					"x-gender-invalid",
					`${p.name} ${excerpt(text)} is not a known gender, kept as written`,
					p,
				);
			}
			return undefined;
		}
		hasGender = true;
		ctx.info("x-gender-to-gender", `${p.name} rewritten as GENDER:${code}`, p);
		return derive(p, "GENDER", { kind: "structured", components: [[code]] });
	});
};

// Apple labels, last: built-ins that mean a TYPE move onto the grouped property, HomePage /
// empty / IMPP-service labels say nothing and go, custom text stays for the converter.
const appleLabels: Rule = (card, ctx) => {
	if (!hasProperty(card, "X-ABLABEL")) return;
	const index = groupIndex(card);
	const doomed = new Set<VProperty>();
	for (const label of card.properties) {
		if (label.name !== "X-ABLABEL") continue;
		const text = textOf(label)?.trim();
		if (text === undefined) continue;
		if (text === "") {
			doomed.add(label);
			ctx.info("ablabel-dropped", "Empty X-ABLabel dropped", label);
			continue;
		}
		const group = groupOf(index, label);
		// One of several labels in its group: which one is meant is a guess, so all stay.
		if (group !== undefined && group.label !== label) continue;
		const members = group?.members ?? [];
		if (members.length === 0) {
			ctx.warn(
				"ablabel-orphan",
				`X-ABLabel ${excerpt(text)} has no property in its group, kept`,
				label,
			);
			continue;
		}
		// A label on a property kept raw (an unknown X-) is re-emitted with it, and the custom
		// label of an X-ABDATE is the converter's to read.
		if (members.every((m) => m.name.startsWith("X-"))) continue;
		const builtin = APPLE_BUILTIN_LABEL.exec(text)?.[1];
		if (builtin === undefined) {
			const service = members.find(
				(m) =>
					m.name === "IMPP" &&
					firstParam(m, "SERVICE-TYPE")?.toLowerCase() === text.toLowerCase(),
			);
			if (service !== undefined) {
				doomed.add(label);
				ctx.info(
					"ablabel-dropped",
					`X-ABLabel ${excerpt(text)} repeats the IMPP service, dropped`,
					label,
				);
			}
			continue;
		}
		const type = APPLE_LABEL_TYPES.get(builtin.toLowerCase());
		if (type === undefined) continue;
		doomed.add(label);
		if (type === null) {
			ctx.info(
				"ablabel-dropped",
				`X-ABLabel ${excerpt(text)} dropped, it has no TYPE equivalent`,
				label,
			);
			continue;
		}
		for (const member of members) addType(member, type);
		ctx.info("ablabel-to-type", `X-ABLabel ${excerpt(text)} rewritten as TYPE=${type}`, label);
	}
	drop(card, doomed);
};

/** Vendor rules in the order they run; `appleLabels` must stay last. */
export const VENDOR_RULES: readonly Rule[] = [
	androidCustom,
	androidOtherType,
	androidOrganization,
	legacyIm,
	appleServiceType,
	appleOmitYear,
	appleDates,
	appleRelatedNames,
	appleSocialProfile,
	appleCountryCode,
	appleShowAs,
	addressBookServer,
	legacyGender,
	appleLabels,
];
