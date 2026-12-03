import type { VProperty } from "@vcards-io/vcard";
import { describe, expect, test } from "vitest";
import {
	defined,
	flags,
	isDerived,
	nonEmpty,
	ParamReader,
	positiveInteger,
	readContexts,
	readContextsAndPref,
	readPref,
} from "../src/params.js";

function property(params: Record<string, string[]>): VProperty {
	return {
		group: null,
		name: "TEL",
		params: new Map(Object.entries(params)),
		value: { kind: "text", value: "1" },
	};
}

function reader(params: Record<string, string[]>): ParamReader {
	return new ParamReader(property(params));
}

const rest = (params: ParamReader) => Object.fromEntries(params.rest);

describe("ParamReader", () => {
	test("leaves every parameter but VALUE until a handler takes it", () => {
		const params = reader({ VALUE: ["uri"], TYPE: ["home"], "X-A": ["1", "2"] });
		expect(rest(params)).toEqual({ TYPE: ["home"], "X-A": ["1", "2"] });
	});

	test("takes a parameter of one value when it is read, and leaves it when it is not", () => {
		const params = reader({ A: ["1"], B: ["x"], C: ["1", "2"] });
		const digit = (value: string) => (/^\d$/.test(value) ? Number(value) : undefined);
		expect(params.take("A", digit)).toBe(1);
		expect(params.take("B", digit)).toBeUndefined();
		expect(params.take("C", digit)).toBeUndefined();
		expect(params.take("D", digit)).toBeUndefined();
		expect(rest(params)).toEqual({ B: ["x"], C: ["1", "2"] });
	});

	test("takes a list whole or not at all", () => {
		const params = reader({ A: ["1", "2"], B: ["1", "x"] });
		const sum = (values: readonly string[]) =>
			values.every((value) => /^\d$/.test(value)) ? values.length : undefined;
		expect(params.takeList("A", sum)).toBe(2);
		expect(params.takeList("B", sum)).toBeUndefined();
		expect(params.takeList("C", sum)).toBeUndefined();
		expect(rest(params)).toEqual({ B: ["1", "x"] });
	});

	test("takes the values it reads one by one and leaves the others in their order", () => {
		const params = reader({ TYPE: ["a", "HOME", "b", "work"], A: ["home"] });
		const upper = (value: string) => (value === "a" || value === "b" ? undefined : value);
		expect(params.takeEach("TYPE", upper)).toEqual(["HOME", "work"]);
		expect(rest(params)).toEqual({ TYPE: ["a", "b"], A: ["home"] });
		expect(params.takeEach("A", upper)).toEqual(["home"]);
		expect(params.takeEach("MISSING", upper)).toEqual([]);
		expect(rest(params)).toEqual({ TYPE: ["a", "b"] });
	});

	test("never changes the property it reads", () => {
		const source = property({ VALUE: ["uri"], TYPE: ["home", "x"], PREF: ["1"] });
		const before = structuredClone(source);
		const params = new ParamReader(source);
		readContextsAndPref(params);
		expect(source).toEqual(before);
		expect(params.source).toBe(source);
	});
});

describe("the parameters every handler shares", () => {
	test("PREF is a preference from 1 to 100, and stays a parameter otherwise", () => {
		for (const [value, pref] of [
			["1", 1],
			["100", 100],
			["007", 7],
		] as const) {
			expect(readPref(reader({ PREF: [value] })), value).toBe(pref);
		}
		for (const value of ["0", "101", "1000", "-1", "1.5", "one", "", " 1"]) {
			const params = reader({ PREF: [value] });
			expect(readPref(params), value).toBeUndefined();
			expect(rest(params)).toEqual({ PREF: [value] });
		}
		expect(readPref(reader({ PREF: ["1", "2"] }))).toBeUndefined();
	});

	test("home and work of TYPE are the contexts, whatever their case", () => {
		const params = reader({ TYPE: ["HOME", "x-a", "Work", "home", "other"] });
		expect(readContexts(params)).toEqual({ private: true, work: true });
		expect(rest(params)).toEqual({ TYPE: ["x-a", "other"] });
		expect(readContexts(reader({ TYPE: ["cell"] }))).toBeUndefined();
		expect(readContexts(reader({}))).toBeUndefined();
	});

	test("contexts and pref are there only when their parameter gives them", () => {
		expect(readContextsAndPref(reader({ TYPE: ["work"], PREF: ["2"] }))).toEqual({
			contexts: { work: true },
			pref: 2,
		});
		expect(Object.keys(readContextsAndPref(reader({ PREF: ["x"] })))).toEqual([]);
	});

	test("DERIVED counts when it is true, alone", () => {
		expect(isDerived(property({ DERIVED: ["TRUE"] }))).toBe(true);
		expect(isDerived(property({ DERIVED: ["true"] }))).toBe(true);
		for (const values of [["false"], ["true", "true"], ["1"], [""], []]) {
			expect(isDerived(property({ DERIVED: values })), values.join()).toBe(false);
		}
		expect(isDerived(property({}))).toBe(false);
	});
});

describe("small readers", () => {
	test("defined leaves out what is undefined, and nothing else", () => {
		const object = defined({ a: 1, b: undefined, c: "", d: 0, e: null });
		expect(object).toEqual({ a: 1, c: "", d: 0, e: null });
		expect(Object.hasOwn(object, "b")).toBe(false);
	});

	test("flags is a set, or nothing when it has no key", () => {
		expect(flags(["a", "b", "a"])).toEqual({ a: true, b: true });
		expect(flags([])).toBeUndefined();
	});

	test("nonEmpty and positiveInteger read what they name", () => {
		expect([nonEmpty("a"), nonEmpty(""), nonEmpty(" ")]).toEqual(["a", undefined, " "]);
		expect(["1", "42", "999999999"].map(positiveInteger)).toEqual([1, 42, 999_999_999]);
		for (const value of ["0", "01", "-1", "1.0", "1e3", "", "1234567890"]) {
			expect(positiveInteger(value), value).toBeUndefined();
		}
	});
});
