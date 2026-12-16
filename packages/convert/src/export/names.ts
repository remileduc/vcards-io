// The Name of a Card back to its properties: `FN` for now, `N` with checkpoint 2 of M5.

import { type Card, jsonPointer } from "@vcards-io/jscontact";
import { excerpt, type VParams } from "@vcards-io/vcard";
import { type Emitter, hasText, property } from "./context.js";

const FULL = "/name/full";

/**
 * `FN` is `name.full`. Without one it is what `derive` makes of the Card, said in the file
 * when `isMarked` (`DERIVED=TRUE`, which 4.0 has) and by an issue when not.
 */
export function fullName(derive: (card: Card) => string | undefined, isMarked: boolean): Emitter {
	return {
		members: ["name"],
		emit(card, ctx) {
			// Until the emitter of N is written: what a Name holds besides `full`.
			for (const member of Object.keys(card.name ?? {})) {
				if (member === "full" || member === "@type") continue;
				const path = `/name/${jsonPointer.escape(member)}`;
				ctx.noPlace(`${excerpt(member)} of the name`, path);
			}
			const full = card.name?.full;
			if (hasText(full, FULL, ctx)) {
				ctx.add("FN", FULL, property("FN", { kind: "text", value: full }));
				return;
			}
			const derived = derive(card) ?? "";
			const params: VParams = new Map();
			if (isMarked) params.set("DERIVED", ["TRUE"]);
			else if (derived !== "") {
				const message = `FN is made of the rest of the Card, ${excerpt(derived)}: the file reads back with it as the full name`;
				ctx.report("info", "export-altered", message, FULL);
			}
			// Both versions want an FN, and a phone with no name to show reads an empty one.
			if (derived === "") ctx.wroteEmpty("FN");
			ctx.add("FN", FULL, property("FN", { kind: "text", value: derived }, params));
		},
	};
}
