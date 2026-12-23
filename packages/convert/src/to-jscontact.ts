import { type Card, validateCard } from "@vcards-io/jscontact";
import type { VCard, VProperty } from "@vcards-io/vcard";
import { joinLocations } from "./addresses.js";
import { ConvertContext } from "./context.js";
import { HANDLERS } from "./handlers.js";
import type { ConvertIssue } from "./issues.js";
import { keepInVCardProps } from "./jcard.js";
import { joinPhoneticNames } from "./names.js";
import { isDerived } from "./params.js";
import { isEmptyValue } from "./values.js";

/** What a conversion of one card gives: a Card on import, a vCard on export. */
export interface ConvertResult<T = Card> {
	card: T;
	issues: ConvertIssue[];
}

/** The code of the validator for a Card that holds more than one may: no fault of the converter. */
const TOO_LARGE = "card-too-large";

/**
 * Converts one 4.0 vCard, so after `upgradeTo40`, to a Card, cut with an error when it makes
 * more than a Card holds. Throws a RangeError for another version or a date out of range.
 */
export function vcardToJSContact(card: VCard): ConvertResult {
	if (card.version !== "4.0") {
		throw new RangeError(
			`vcardToJSContact reads 4.0 cards only, got ${card.version}: call upgradeTo40 first`,
		);
	}
	const total = card.properties.length;
	const whole = convert(card, total);
	if (whole.refusal === undefined) return { card: whole.ctx.card, issues: whole.ctx.issues };
	// The longest run of its first properties that makes a Card: `fits` of them do, `over` do not.
	let { ctx } = convert(card, 0);
	let fits = 0;
	let over = total;
	while (over - fits > 1) {
		const middle = fits + Math.floor((over - fits) / 2);
		const tried = convert(card, middle);
		if (tried.refusal === undefined) [ctx, fits] = [tried.ctx, middle];
		else over = middle;
	}
	const first = card.properties[fits];
	const message = `The card is too large for one Card (${whole.refusal}): the last ${total - fits} of its ${total} properties are dropped`;
	if (first !== undefined) ctx.error("card-truncated", message, first);
	return { card: ctx.card, issues: ctx.issues };
}

/** The Card of the first `count` properties, and what the validator says when it is too large. */
function convert(source: VCard, count: number): { ctx: ConvertContext; refusal?: string } {
	const card = { ...source, properties: source.properties.slice(0, count) };
	const ctx = new ConvertContext(card);
	for (const p of card.properties) {
		if (isEmptyDelimiter(p)) {
			ctx.info("begin-end-dropped", `${p.name} is no property of a card: dropped`, p);
			continue;
		}
		if (isDerived(p)) {
			ctx.info(
				"derived-skipped",
				`${p.name} says it is derived from the rest: not converted`,
				p,
			);
			continue;
		}
		if (isNoName(p)) {
			ctx.info("empty-name-dropped", `${p.name} is empty and names nobody: dropped`, p);
			continue;
		}
		const handler = HANDLERS.get(p.name);
		// What says the base of an ALTID set again in another language is kept, not read twice.
		const isAlternative = ctx.alternatives.isAlternative(p);
		if (handler !== undefined && !isAlternative && handler(p, ctx)) continue;
		keepInVCardProps(p, ctx);
		// Of a property the Card has no place for, or of an empty one, nothing is missing.
		if (handler !== undefined && !isEmptyValue(p)) reportKept(p, isAlternative, ctx);
	}
	joinLocations(ctx);
	joinPhoneticNames(ctx);
	ctx.links.close(ctx.card);
	// It checks types only; any other refusal is a fault of this converter, said rather than hidden.
	const refused = validateCard(ctx.card).issues;
	const tooLarge = refused.find((found) => found.code === TOO_LARGE);
	if (tooLarge !== undefined) return { ctx, refusal: tooLarge.message };
	for (const found of refused) {
		const message = `The converted Card is not valid (${found.code}): ${found.message}`;
		ctx.report(found.severity, "card-invalid", message, found.path);
	}
	return { ctx };
}

/** Says that a property the Card has a place for is in `vCardProps` instead. */
function reportKept(p: VProperty, isAlternative: boolean, ctx: ConvertContext): void {
	const kept = "kept as written in vCardProps";
	if (isAlternative) {
		ctx.info("not-converted", `${p.name} says another of its ALTID set again: ${kept}`, p);
		return;
	}
	ctx.warn("not-converted", `${p.name} could not be converted: ${kept}`, p);
}

/**
 * The `FN:` and `N:;;;;` a phone writes for a contact it has no name for, 3.0 wanting both: no
 * name, and nothing to keep. One that says more, by a parameter or a group, is kept as it is.
 */
export function isNoName(p: VProperty): boolean {
	// Compared, and asked of no Set: a name is input, and V8 pays for a long text it is asked for.
	const isName = p.name === "FN" || p.name === "N";
	return isName && p.group === null && p.params.size === 0 && isEmptyValue(p);
}

/** A stray `BEGIN:` or `END:` the reader kept as a property: it holds no data of the contact. */
function isEmptyDelimiter(p: VProperty): boolean {
	const isDelimiter = p.name === "BEGIN" || p.name === "END";
	return isDelimiter && p.value.kind === "unknown" && p.value.raw === "";
}
