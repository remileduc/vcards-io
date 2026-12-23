import { ID_PREFIXES, type IdCollection, nextId } from "@vcards-io/jscontact";
import { parseVCards, type VProperty } from "@vcards-io/vcard";
import { describe, expect, test } from "vitest";
import { ConvertContext } from "../src/context.js";
import { isUnsafeKey } from "../src/keys.js";
import { vcard } from "./helpers/fixtures.js";

const collections = Object.keys(ID_PREFIXES) as IdCollection[];

function contextOf(...lines: string[]): ConvertContext {
	const [card] = parseVCards(vcard(...lines)).cards;
	if (card === undefined) throw new Error("the card did not parse");
	return new ConvertContext(card);
}

describe("Ids", () => {
	test("each collection counts on its own, from 1 and forward only", () => {
		const ctx = contextOf();
		expect([ctx.nextId("phones"), ctx.nextId("phones"), ctx.nextId("emails")]).toEqual([
			"tel1",
			"tel2",
			"email1",
		]);
		expect(ctx.nextId("phones")).toBe("tel3");
	});

	test("the first Id of a collection is the one nextId gives a Card without it", () => {
		for (const collection of collections) {
			const first = new ConvertContext({ version: "4.0", properties: [] }).nextId(collection);
			// What the editor and the merge give an entry added to an empty map: the same Id.
			expect(nextId({ "@type": "Card", version: "2.0" }, collection)).toBe(first);
		}
	});

	test("a card of 200 000 phones is numbered without a scan", () => {
		const ctx = contextOf();
		let last = "";
		for (let i = 0; i < 200_000; i++) last = ctx.nextId("phones");
		expect(last).toBe("tel200000");
	});
});

describe("groups", () => {
	test("the members of a group are found by its name, with its label", () => {
		const ctx = contextOf(
			"item1.TEL:1",
			"item1.X-ABLabel:Boat",
			"item2.EMAIL:a@b.example",
			"TEL:2",
		);
		expect(ctx.groups.get("item2")?.members.map((p) => p.name)).toEqual(["EMAIL"]);
		expect(ctx.groups.get("item3")).toBeUndefined();
		expect(ctx.groups.get("item1")?.members.map((p) => p.name)).toEqual(["TEL"]);
		expect(ctx.groups.get("item1")?.label?.value).toEqual({ kind: "text", value: "Boat" });
	});
});

describe("pick", () => {
	test("chooses once among the properties of a name that are read", () => {
		const ctx = contextOf(
			"X-A;DERIVED=true:0",
			"X-A;ALTID=1;LANGUAGE=fr:1",
			"X-A;ALTID=1:2",
			"X-B:3",
			"X-A:4",
		);
		const seen: VProperty[][] = [];
		const last = (candidates: VProperty[]) => {
			seen.push(candidates);
			return candidates.at(-1);
		};
		expect(ctx.pick("X-A", last)).toBe(ctx.pick("X-A", last));
		// Neither the derived one nor the member of an ALTID set that is not its base.
		expect(seen.map((candidates) => candidates.map((p) => p.value))).toEqual([
			[
				{ kind: "unknown", raw: "2" },
				{ kind: "unknown", raw: "4" },
			],
		]);
	});

	test("keeps the choice of one name apart from that of another", () => {
		const ctx = contextOf("X-A:1", "X-B:2");
		const first = <T>(candidates: T[]) => candidates[0];
		expect(ctx.pick("X-A", first)?.name).toBe("X-A");
		expect(ctx.pick("X-B", first)?.name).toBe("X-B");
		expect(ctx.pick("X-C", first)).toBeUndefined();
	});
});

describe("keys that come from the input", () => {
	test("__proto__ and a key over 255 characters are the keys no Card can hold", () => {
		expect(isUnsafeKey("__proto__")).toBe(true);
		expect(isUnsafeKey("a".repeat(256))).toBe(true);
		for (const key of ["constructor", "toString", "__PROTO__", "", "proto", "a".repeat(255)]) {
			expect(isUnsafeKey(key), key).toBe(false);
		}
	});

	test("the length is the one a path gives the key: ~ and / count twice", () => {
		expect(isUnsafeKey("~".repeat(127))).toBe(false);
		expect(isUnsafeKey(`${"/".repeat(127)}a`)).toBe(false);
		expect(isUnsafeKey("~".repeat(128))).toBe(true);
		expect(isUnsafeKey(`${"a".repeat(254)}/`)).toBe(true);
	});
});
