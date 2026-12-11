import { describe, expect, test } from "vitest";
import { tokenizer } from "../src/keys.js";

describe("tokenizer", () => {
	test("gives one short token per distinct text, the empty one included", () => {
		const tokenOf = tokenizer();
		const texts = ["", "a", "A", "a ", ":", "1", "1:", ":1", "constructor", "__proto__"];
		const tokens = texts.map(tokenOf);
		expect(new Set(tokens).size).toBe(texts.length);
		expect(texts.map(tokenOf)).toEqual(tokens);
		expect(tokens.every((token) => /^[0-9]+$/.test(token))).toBe(true);
	});

	test("tells long texts apart wherever they differ, and from a text that looks like its tail", () => {
		const tokenOf = tokenizer();
		const long = "x".repeat(20_000);
		const texts = [long, `y${long.slice(1)}`, `${long.slice(1)}y`, `${long}x`, long.slice(1)];
		const tokens = texts.map(tokenOf);
		expect(new Set(tokens).size).toBe(texts.length);
		expect(tokenOf(`${"x".repeat(8192)}${"x".repeat(11_808)}`)).toBe(tokens[0]);
		// What the last chunk is filed under, with or without a colon, is another text.
		const head = tokenOf("x".repeat(16_384));
		const tail = "x".repeat(3616);
		expect(tokenOf(`${head}${tail}`)).not.toBe(tokens[0]);
		expect(tokenOf(`${head}:${tail}`)).not.toBe(tokens[0]);
	});

	test("two tokenizers share nothing", () => {
		const [first, second] = [tokenizer(), tokenizer()];
		first("a");
		expect(second("b")).toBe(first("a"));
	});
});
