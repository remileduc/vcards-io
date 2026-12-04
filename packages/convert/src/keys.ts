import { jsonPointer } from "@vcards-io/jscontact";

/**
 * Longest key taken from the input, as a path writes it (`~` and `/` take two characters):
 * two such keys then fit the path cap of `validateCard` together.
 */
export const MAX_KEY_LENGTH = 255;

/** Whether a key taken from the input cannot be one: assigning `__proto__` sets no own key. */
export function isUnsafeKey(key: string): boolean {
	if (key === "__proto__" || key.length > MAX_KEY_LENGTH) return true;
	return key.length * 2 > MAX_KEY_LENGTH && jsonPointer.escape(key).length > MAX_KEY_LENGTH;
}
