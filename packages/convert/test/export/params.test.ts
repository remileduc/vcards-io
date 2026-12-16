import { describe, expect, test } from "vitest";
import { fromJCardParams } from "../../src/export/params.js";

describe("vCardParams back to parameters", () => {
	test("no parameter is none, and no group", () => {
		expect(fromJCardParams({})).toEqual({ group: null, params: new Map() });
	});

	test("a name goes in capitals, one value or several as a list, in the order held", () => {
		const { group, params } = fromJCardParams({
			type: ["cell", "x-Boat"],
			pid: "1.1",
			"x-custom": "a;b",
		});
		expect(group).toBeNull();
		expect([...params]).toEqual([
			["TYPE", ["cell", "x-Boat"]],
			["PID", ["1.1"]],
			["X-CUSTOM", ["a;b"]],
		]);
	});

	test("the group is no parameter: it is the group of the property, in lowercase", () => {
		expect(fromJCardParams({ type: "work", group: "Item1" })).toEqual({
			group: "item1",
			params: new Map([["TYPE", ["work"]]]),
		});
	});

	test("the list of a parameter is a copy: the property does not share it with the Card", () => {
		const type = ["cell"];
		const { params } = fromJCardParams({ type });
		params.get("TYPE")?.push("voice");
		expect(type).toEqual(["cell"]);
	});

	test("two names that differ by their case are one parameter", () => {
		const { params } = fromJCardParams({ type: "home", TYPE: ["work", "pref"] });
		expect([...params]).toEqual([["TYPE", ["home", "work", "pref"]]]);
	});

	test("a list is no group: it makes a name no line holds, for the writer to refuse", () => {
		expect(fromJCardParams({ group: ["item1", "item2"] }).group).toBe("item1,item2");
	});
});
