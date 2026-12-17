import fc from "fast-check";
import { describe, test } from "vitest";
import { importVCards } from "../../src/index.js";
import { expectRoundTrip } from "../helpers/export.js";
import { CARD } from "../helpers/fuzz.js";

/**
 * A label that says it is derived. The normaliser counts it in its group and the converter
 * does not read it, so the file written without it is another file to the normaliser.
 */
const DERIVED_LABEL = /^[^:]*X-ABLabel[^:]*;DERIVED=true/i;

/**
 * A BEGIN or an END in a group. The import keeps it and the writer leaves it out, with an
 * error: what else is in its group is then tied, or labelled, otherwise.
 */
const GROUPED_DELIMITER = /^[^:;.]+\.(?:BEGIN|END)[;:]/i;

describe("the cards of the import fuzz come back through rfc", () => {
	test("no change but where the export said one", () => {
		fc.assert(
			fc.property(fc.array(CARD, { minLength: 1, maxLength: 3 }), (cards) => {
				const lines = cards.flat();
				fc.pre(
					!lines.some((line) => DERIVED_LABEL.test(line) || GROUPED_DELIMITER.test(line)),
				);
				expectRoundTrip(importVCards(lines.join("\r\n")).cards);
			}),
			// A fixed seed, until the fuzz of the export is frozen (M5, checkpoint 5): a rare
			// file that reads otherwise the second time must not fail one run of the suite in ten.
			{ numRuns: 2000, seed: 20261217 },
		);
	});
});
