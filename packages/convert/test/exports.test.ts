import { expect, test } from "vitest";
import * as api from "../src/index.js";

// The runtime exports, pinned by hand: a new one is a decision, not a side effect.
const STABLE = [
	"VERSION",
	"importVCards",
	"vcardToJSContact",
	"exportVCards",
	"jscontactToVCard",
	"EXPORT_PROFILES",
	"PROFILE_VERSIONS",
	"CONVERT_ISSUE_CODES",
];

test("the package exports the pinned names, and nothing else", () => {
	expect(Object.keys(api).sort()).toEqual([...STABLE].sort());
});
