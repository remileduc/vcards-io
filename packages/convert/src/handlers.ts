import { ADDRESS_HANDLERS } from "./addresses.js";
import { ANNIVERSARY_HANDLERS } from "./anniversaries.js";
import { CARD_VALUE_HANDLERS } from "./card-values.js";
import type { Handler } from "./context.js";
import { ENTRY_HANDLERS } from "./entries.js";
import { NAME_HANDLERS } from "./names.js";

/** The handler of each property that has a JSContact form; any other is kept in `vCardProps`. */
export const HANDLERS: ReadonlyMap<string, Handler> = new Map([
	...CARD_VALUE_HANDLERS,
	...NAME_HANDLERS,
	...ENTRY_HANDLERS,
	...ADDRESS_HANDLERS,
	...ANNIVERSARY_HANDLERS,
]);
