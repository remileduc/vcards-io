import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
	COMMON_ISSUE_CODES,
	PARSE_ISSUE_CODES,
	SERIALIZE_ISSUE_CODES,
	UPGRADE_ISSUE_CODES,
} from "@vcards-io/vcard";
import { describe, expect, test } from "vitest";
import { CONVERT_ISSUE_CODES } from "../src/index.js";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const sources = readdirSync(SRC, { recursive: true, encoding: "utf-8" })
	.filter((file) => file.endsWith(".ts"))
	.map((file) => readFileSync(`${SRC}${file}`, "utf-8"))
	.join("\n");

/** A call of a reporting helper with the code as its first argument, or second after a severity. */
function raised(code: string): boolean {
	const call = String.raw`\b(?:info|warn|error|report)\(\s*(?:[^,()]*,\s*)?`;
	return new RegExp(`${call}"${code}"`).test(sources);
}

describe("issue code list", () => {
	test("a code is listed once and is none of the codes of @vcards-io/vcard", () => {
		const theirs: readonly string[] = [
			...COMMON_ISSUE_CODES,
			...PARSE_ISSUE_CODES,
			...UPGRADE_ISSUE_CODES,
			...SERIALIZE_ISSUE_CODES,
		];
		expect(new Set(CONVERT_ISSUE_CODES).size).toBe(CONVERT_ISSUE_CODES.length);
		expect(CONVERT_ISSUE_CODES.filter((code) => theirs.includes(code))).toEqual([]);
	});

	// The helpers of the context reject a code that is not listed; this is the other direction.
	test("every listed code is raised", () => {
		expect(CONVERT_ISSUE_CODES.filter((code) => !raised(code))).toEqual([]);
	});
});
