import { type Card, validateCard } from "@vcards-io/jscontact";
import type { VCard, VProperty } from "@vcards-io/vcard";
import { joinLocations } from "./addresses.js";
import { ConvertContext } from "./context.js";
import { HANDLERS } from "./handlers.js";
import type { ConvertIssue } from "./issues.js";
import { keepInVCardProps } from "./jcard.js";
import { isDerived } from "./params.js";

export interface ConvertResult {
	card: Card;
	issues: ConvertIssue[];
}

/**
 * Converts one vCard of 4.0 semantics, so after `upgradeTo40`, to a JSContact Card.
 * Throws a RangeError for another version, or a date out of range in a model built in code.
 */
export function vcardToJSContact(card: VCard): ConvertResult {
	if (card.version !== "4.0") {
		throw new RangeError(
			`vcardToJSContact reads 4.0 cards only, got ${card.version}: call upgradeTo40 first`,
		);
	}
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
		// What says the base of an ALTID set again in another language is kept, not read twice.
		const handler = ctx.alternatives.isAlternative(p) ? undefined : HANDLERS.get(p.name);
		const isConverted = handler?.(p, ctx) ?? false;
		if (!isConverted) keepInVCardProps(p, ctx);
	}
	joinLocations(ctx);
	ctx.closeGroups();
	// It checks types only; a refusal is a fault of this converter, said rather than hidden.
	for (const found of validateCard(ctx.card).issues) {
		const message = `The converted Card is not valid (${found.code}): ${found.message}`;
		ctx.report(found.severity, "card-invalid", message, found.path);
	}
	return { card: ctx.card, issues: ctx.issues };
}

/** A stray `BEGIN:` or `END:` the reader kept as a property: it holds no data of the contact. */
function isEmptyDelimiter(p: VProperty): boolean {
	const isDelimiter = p.name === "BEGIN" || p.name === "END";
	return isDelimiter && p.value.kind === "unknown" && p.value.raw === "";
}
