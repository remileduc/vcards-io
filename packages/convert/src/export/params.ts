import type { VCardParams } from "@vcards-io/jscontact";
import type { VParams } from "@vcards-io/vcard";
import { GROUP } from "../jcard.js";

/** `vCardParams`, or the parameters of a jCard property, as the model holds them. */
export interface ModelParams {
	/** What jCard keeps under `group`; null without one. */
	group: string | null;
	params: VParams;
}

/**
 * Parameters as jCard writes them, back to those of a property: names in capitals, each with
 * the list of its values, and the group apart. No name is checked: the writer does that.
 */
export function fromJCardParams(source: VCardParams): ModelParams {
	const params: VParams = new Map();
	let group: string | null = null;
	for (const [key, value] of Object.entries(source)) {
		const values = typeof value === "string" ? [value] : value;
		if (key === GROUP) {
			// A list is no group: joined, it is a name the writer refuses, and says.
			group = values.join(",").toLowerCase();
			continue;
		}
		const name = key.toUpperCase();
		const held = params.get(name);
		if (held === undefined) params.set(name, [...values]);
		// `type` and `TYPE` of a Card written by hand are one parameter.
		else for (const item of values) held.push(item);
	}
	return { group, params };
}
