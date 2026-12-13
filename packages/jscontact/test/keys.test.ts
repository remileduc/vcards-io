import { describe, expect, test } from "vitest";
import { pairFirst, tokenizer } from "../src/keys.js";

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

describe("pairFirst", () => {
	const keyOf = (item: string): string | undefined => item.at(0)?.toLowerCase();

	test("pairs the items of one key first with first, and leaves the rest in their order", () => {
		const result = pairFirst(
			["a1", "b1", "a2", "c1", "a3"],
			["A1", "d1", "A2", "B1", "B2"],
			keyOf,
		);
		expect(result).toEqual({
			pairs: [
				["a1", "A1"],
				["b1", "B1"],
				["a2", "A2"],
			],
			onlyA: ["c1", "a3"],
			onlyB: ["d1", "B2"],
		});
	});

	test("an item without a key pairs with none, and one held twice is two items", () => {
		expect(pairFirst(["", "x", "x"], ["", "x", "x", "x"], keyOf)).toEqual({
			pairs: [
				["x", "x"],
				["x", "x"],
			],
			onlyA: [""],
			onlyB: ["", "x"],
		});
	});

	test("tells long keys of one length apart", () => {
		const long = (tail: string) => `${"x".repeat(20_000)}${tail}`;
		const result = pairFirst([long("1"), long("2")], [long("2"), long("3")], (item) => item);
		expect(result).toEqual({
			pairs: [[long("2"), long("2")]],
			onlyA: [long("1")],
			onlyB: [long("3")],
		});
	});

	test("asks no key when a list is empty", () => {
		const never = (): string => {
			throw new Error("asked");
		};
		expect(pairFirst([], ["a"], never)).toEqual({ pairs: [], onlyA: [], onlyB: ["a"] });
		expect(pairFirst(["a"], [], never)).toEqual({ pairs: [], onlyA: ["a"], onlyB: [] });
	});
});
