import { type Card, diffCards } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { exportVCards, importVCards } from "../../src/index.js";
import { besideName, cardOf, said, written } from "../helpers/export.js";

/** The lines of a Card through apple but those of its name, and what is said of the Card. */
function apple(members: object) {
	const { lines, issues } = written(members as Partial<Card>, "apple");
	return { lines: besideName(lines), issues: said(issues) };
}

/** What a Card written through apple and read again differs by, to the diff. */
function changes(members: object) {
	const card = cardOf(members as Partial<Card>);
	const [again] = importVCards(exportVCards([card], { profile: "apple" }).text).cards;
	return diffCards(card, again ?? cardOf(), { ignore: [] });
}

const noPlace = (path: string) => ({ severity: "info", code: "not-exported", path });
const refused = (path: string) => ({ severity: "error", code: "not-exported", path });
const altered = (path: string) => ({ severity: "warning", code: "export-altered", path });
const noted = (path: string) => ({ severity: "info", code: "export-altered", path });

const LABEL = "remileduc.github.io:label";
const OTHER = "remileduc.github.io:other";
const MOTHER = "remileduc.github.io:mother";

describe("the name", () => {
	test("is FN and an N of five components, as android writes them", () => {
		const name = {
			full: "Dr. Jane Doe",
			components: [
				{ kind: "title", value: "Dr." },
				{ kind: "given", value: "Jane" },
				{ kind: "surname", value: "Doe" },
			],
		};
		expect(written({ name } as Partial<Card>, "apple")).toEqual({
			lines: ["FN:Dr. Jane Doe", "N:Doe;Jane;;Dr.;"],
			issues: [],
		});
		expect(changes({ name })).toEqual([]);
	});

	test("an FN is made of what names the contact, an organization too: said", () => {
		const organizations = { org1: { name: "Example" } };
		const { lines, issues } = written({ organizations }, "apple");
		expect(lines).toEqual(["FN:Example", "N:;;;;", "ORG:Example"]);
		expect(said(issues)).toEqual([noted("/name/full")]);
	});

	test("a kept FN or N is not written: a phone would read it as the name", () => {
		const vCardProps = [
			["n", {}, "text", ["Roe", "Richard", "", "", ""]],
			["fn", { language: "fr" }, "text", "Richard Roe"],
		];
		const { lines, issues } = written({ vCardProps } as Partial<Card>, "apple");
		expect(lines).toEqual(["FN:", "N:;;;;"]);
		expect(said(issues)).toEqual([0, 1].map((index) => noPlace(`/vCardProps/${index}`)));
	});
});

describe("the kind of a Card and its members", () => {
	const members = { "urn:uuid:03a0e51f-d1aa-4385-8a53-e29025acd8af": true } as const;

	test("a group is Apple's own two properties, and comes back", () => {
		const group = { kind: "group", name: { full: "Club" }, members } as const;
		expect(apple(group)).toEqual({
			lines: [
				"X-ADDRESSBOOKSERVER-KIND:group",
				"X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:03a0e51f-d1aa-4385-8a53-e29025acd8af",
			],
			issues: [],
		});
		expect(changes(group)).toEqual([]);
	});

	test("a company is X-ABShowAs, and comes back", () => {
		const company = { kind: "org", name: { full: "Example" } } as const;
		expect(apple(company)).toEqual({ lines: ["X-ABSHOWAS:COMPANY"], issues: [] });
		expect(changes(company)).toEqual([]);
	});

	test("X-ABShowAs stands where a KIND does in the order of a card: before the UID", () => {
		const company = { kind: "org", name: { full: "Example" }, uid: "urn:uuid:1" } as const;
		expect(apple(company).lines).toEqual(["X-ABSHOWAS:COMPANY", "UID:urn:uuid:1"]);
	});

	test("any other kind has no place, and the members of what is no group are not written", () => {
		expect(apple({ kind: "individual" })).toEqual({ lines: [], issues: [noPlace("/kind")] });
		expect(apple({ kind: "device", members })).toEqual({
			lines: [],
			issues: [noPlace("/kind"), refused("/members")],
		});
	});
});

describe("nicknames", () => {
	// Without a name the FN would be made of a nickname, which is said.
	const name = { full: "Jay Doe" };

	test("each is a NICKNAME; its kind and its label have no place", () => {
		const nick1 = { name: "Jay", "remileduc.github.io:kind": "short", [LABEL]: "Stage" };
		expect(apple({ name, nicknames: { nick1 } })).toEqual({
			lines: ["NICKNAME:Jay"],
			issues: [
				noPlace("/nicknames/nick1/remileduc.github.io:kind"),
				noPlace(`/nicknames/nick1/${LABEL}`),
			],
		});
	});

	test("nor have its rank and its contexts: Apple holds one name alone", () => {
		const nick1 = { name: "Jay", pref: 1, contexts: { work: true } } as const;
		expect(apple({ name, nicknames: { nick1 } })).toEqual({
			lines: ["NICKNAME:Jay"],
			issues: [noPlace("/nicknames/nick1/pref"), noPlace("/nicknames/nick1/contexts")],
		});
	});

	test("Apple holds one: a second is written, and said", () => {
		const nicknames = { nick1: { name: "Jay" }, nick2: { name: "JJ" } };
		expect(apple({ name, nicknames })).toEqual({
			lines: ["NICKNAME:Jay", "NICKNAME:JJ"],
			issues: [altered("/nicknames/nick2")],
		});
		expect(changes({ name, nicknames })).toEqual([]);
	});
});

describe("phones", () => {
	const tel = (members: object) => apple({ phones: { tel1: { number: "1", ...members } } });

	test("the type is the words Apple writes, the context first, and PREF for the first rank", () => {
		const phones = {
			tel1: { number: "1", features: { mobile: true, voice: true }, pref: 1 },
			tel2: { number: "2", contexts: { private: true }, features: { voice: true } },
			tel3: { number: "3", contexts: { work: true }, features: { fax: true } },
			tel4: { number: "4", features: { pager: true } },
			tel5: { number: "5", features: { "main-number": true } },
			tel6: { number: "6" },
		} as const;
		expect(apple({ phones })).toEqual({
			lines: [
				"TEL;TYPE=CELL;TYPE=VOICE;TYPE=PREF:1",
				"TEL;TYPE=HOME;TYPE=VOICE:2",
				"TEL;TYPE=WORK;TYPE=FAX:3",
				"TEL;TYPE=PAGER:4",
				"TEL;TYPE=MAIN:5",
				"TEL:6",
			],
			issues: [],
		});
		expect(changes({ phones })).toEqual([]);
	});

	test("the words the import kept are written back: an iPhone, a number of type Other", () => {
		const phones = {
			tel1: { number: "1", features: { mobile: true }, vCardParams: { type: "iphone" } },
			tel2: { number: "2", features: { voice: true }, vCardParams: { type: "other" } },
		} as const;
		expect(apple({ phones })).toEqual({
			lines: ["TEL;TYPE=CELL;TYPE=IPHONE:1", "TEL;TYPE=VOICE;TYPE=OTHER:2"],
			issues: [],
		});
		expect(changes({ phones })).toEqual([]);
	});

	test("a label is the X-ABLabel of a group of its own", () => {
		const phones = {
			tel1: { number: "1", label: "Boat" },
			tel2: { number: "2", label: "Chalet d'été" },
		};
		expect(apple({ phones })).toEqual({
			lines: [
				"item1.TEL:1",
				"item1.X-ABLABEL:Boat",
				"item2.TEL:2",
				"item2.X-ABLABEL:Chalet d'été",
			],
			issues: [],
		});
		expect(changes({ phones })).toEqual([]);
	});

	test("a feature Apple has no type for is written as its word, and said", () => {
		expect(tel({ features: { text: true, video: true } })).toEqual({
			lines: ["TEL;TYPE=TEXT;TYPE=VIDEO:1"],
			issues: [altered("/phones/tel1/features/text"), altered("/phones/tel1/features/video")],
		});
	});

	test("a number is written as it was typed, its spaces and its letters", () => {
		expect(tel({ number: "0800 FLOWERS ext. 12" })).toEqual({
			lines: ["TEL:0800 FLOWERS ext. 12"],
			issues: [],
		});
	});

	test("a tel: URI is written as the number it names, which is said of the entry", () => {
		expect(tel({ number: "tel:+1-555-0100;ext=12" })).toEqual({
			lines: ["TEL:+1-555-0100"],
			issues: [altered("/phones/tel1")],
		});
	});

	test("a number that is no URI is written as typed, and a feature of no word has no place", () => {
		// A space: no tel: URI, whatever it starts with.
		expect(tel({ number: "tel:+1 555 0100", features: { odd: true } })).toEqual({
			lines: ["TEL:tel:+1 555 0100"],
			issues: [noPlace("/phones/tel1/features/odd")],
		});
	});

	test("any rank but the first has no place", () => {
		expect(tel({ pref: 2 })).toEqual({
			lines: ["TEL:1"],
			issues: [noPlace("/phones/tel1/pref")],
		});
	});
});

describe("emails", () => {
	test("each says INTERNET, as Apple writes it, then its context and PREF", () => {
		const emails = {
			email1: { address: "a@example.org", contexts: { private: true }, pref: 1 },
			email2: { address: "b@example.org", contexts: { work: true } },
			email3: { address: "c@example.org" },
		} as const;
		expect(apple({ emails })).toEqual({
			lines: [
				"EMAIL;TYPE=INTERNET;TYPE=HOME;TYPE=PREF:a@example.org",
				"EMAIL;TYPE=INTERNET;TYPE=WORK:b@example.org",
				"EMAIL;TYPE=INTERNET:c@example.org",
			],
			issues: [],
		});
		expect(changes({ emails })).toEqual([]);
	});

	test("a label is the X-ABLabel of its group, and a kept other the Other of Apple's list", () => {
		const emails = {
			email1: { address: "a@example.org", label: "iCloud" },
			email2: { address: "b@example.org", vCardParams: { type: "other" } },
		};
		expect(apple({ emails })).toEqual({
			lines: [
				"item1.EMAIL;TYPE=INTERNET:a@example.org",
				"item1.X-ABLABEL:iCloud",
				"item2.EMAIL;TYPE=INTERNET:b@example.org",
				"item2.X-ABLABEL:_$!<Other>!$_",
			],
			issues: [],
		});
		expect(changes({ emails })).toEqual([]);
	});

	test("a kept other is one in any case", () => {
		const emails = { email1: { address: "a@example.org", vCardParams: { type: "OTHER" } } };
		expect(apple({ emails }).lines).toEqual([
			"item1.EMAIL;TYPE=INTERNET:a@example.org",
			"item1.X-ABLABEL:_$!<Other>!$_",
		]);
	});

	test("beside a label a kept other stays a word: a line has one label", () => {
		const emails = {
			email1: { address: "a@example.org", label: "Club", vCardParams: { type: "other" } },
		};
		expect(apple({ emails })).toEqual({
			lines: ["item1.EMAIL;TYPE=INTERNET;TYPE=OTHER:a@example.org", "item1.X-ABLABEL:Club"],
			issues: [],
		});
		expect(changes({ emails })).toEqual([]);
	});

	test("a label the import would not give back is left out, and the email written", () => {
		const emails = { email1: { address: "a@example.org", label: "_$!<Home>!$_" } };
		expect(apple({ emails })).toEqual({
			lines: ["EMAIL;TYPE=INTERNET:a@example.org"],
			issues: [refused("/emails/email1/label")],
		});
	});
});

describe("addresses", () => {
	const components = [
		{ kind: "name", value: "1 Main St" },
		{ kind: "locality", value: "Springfield" },
		{ kind: "country", value: "USA" },
	];

	test("the country code is the X-ABADR of the group of the ADR, in small letters", () => {
		const addresses = {
			adr1: { components, countryCode: "US", contexts: { private: true }, pref: 1 },
			adr2: { components, contexts: { work: true } },
		} as const;
		expect(apple({ addresses })).toEqual({
			lines: [
				"item1.ADR;TYPE=HOME;TYPE=PREF:;;1 Main St;Springfield;;;USA",
				"item1.X-ABADR:us",
				"ADR;TYPE=WORK:;;1 Main St;Springfield;;;USA",
			],
			issues: [],
		});
		expect(changes({ addresses })).toEqual([]);
	});

	test("a label is the X-ABLabel of that group, and a kept other the type Apple writes", () => {
		const addresses = {
			adr1: { components, countryCode: "US", [LABEL]: "Summer house" },
			adr2: { components, [LABEL]: "Boat" },
			adr3: { components, vCardParams: { type: "other" } },
		};
		expect(apple({ addresses })).toEqual({
			lines: [
				"item1.ADR:;;1 Main St;Springfield;;;USA",
				"item1.X-ABLABEL:Summer house",
				"item1.X-ABADR:us",
				"item2.ADR:;;1 Main St;Springfield;;;USA",
				"item2.X-ABLABEL:Boat",
				"ADR;TYPE=OTHER:;;1 Main St;Springfield;;;USA",
			],
			issues: [],
		});
		expect(changes({ addresses })).toEqual([]);
	});

	test("a country code in small letters reads back in capitals, and one that is none is left out", () => {
		expect(apple({ addresses: { adr1: { components, countryCode: "us" } } })).toEqual({
			lines: ["item1.ADR:;;1 Main St;Springfield;;;USA", "item1.X-ABADR:us"],
			issues: [noted("/addresses/adr1/countryCode")],
		});
		expect(apple({ addresses: { adr1: { components, countryCode: "USA" } } })).toEqual({
			lines: ["ADR:;;1 Main St;Springfield;;;USA"],
			issues: [refused("/addresses/adr1/countryCode")],
		});
	});

	test("an X-ABADR is read with the first ADR of its group: a second cannot say its own", () => {
		const vCardParams = { group: "item7" };
		const addresses = {
			adr1: { components, vCardParams },
			adr2: {
				components: [{ kind: "locality", value: "Paris" }],
				countryCode: "FR",
				vCardParams,
			},
		};
		expect(apple({ addresses })).toEqual({
			lines: ["item7.ADR:;;1 Main St;Springfield;;;USA", "item7.ADR:;;;Paris;;;"],
			issues: [refused("/addresses/adr2/countryCode")],
		});
	});

	test("in a group too long to be held, an address cannot say its code either", () => {
		const group = "g".repeat(300);
		const adr1 = { components, countryCode: "US", vCardParams: { group } };
		expect(apple({ addresses: { adr1 } })).toEqual({
			lines: [`${group}.ADR:;;1 Main St;Springfield;;;USA`],
			// The group itself is over what is counted: nothing is said of it.
			issues: [refused("/addresses/adr1/countryCode")],
		});
	});

	test("a group of the length of a key is held still: its first ADR says its code", () => {
		const group = "g".repeat(255);
		const addresses = {
			adr1: { components, countryCode: "US", vCardParams: { group } },
			adr2: { components: [{ kind: "locality", value: "Paris" }], vCardParams: { group } },
		};
		expect(apple({ addresses })).toEqual({
			lines: [
				`${group}.ADR:;;1 Main St;Springfield;;;USA`,
				`${group}.X-ABADR:us`,
				`${group}.ADR:;;;Paris;;;`,
			],
			issues: [],
		});
	});

	test("the first ADR of a kept group says its code, and the next is told nothing it has not", () => {
		const vCardParams = { group: "item7" };
		const addresses = {
			adr1: { components, countryCode: "US", contexts: { billing: true }, vCardParams },
			adr2: { components: [{ kind: "locality", value: "Paris" }], vCardParams },
		} as const;
		expect(apple({ addresses })).toEqual({
			lines: [
				"item7.ADR;TYPE=BILLING:;;1 Main St;Springfield;;;USA",
				"item7.X-ABADR:us",
				"item7.ADR:;;;Paris;;;",
			],
			issues: [],
		});
		expect(changes({ addresses })).toEqual([]);
	});

	test("an X-ABADR ties nothing: the group an address kept alone is said to be lost", () => {
		const adr1 = { components, countryCode: "US", vCardParams: { group: "item7" } };
		expect(apple({ addresses: { adr1 } })).toEqual({
			lines: ["item7.ADR:;;1 Main St;Springfield;;;USA", "item7.X-ABADR:us"],
			issues: [noPlace("/addresses/adr1/vCardParams/group")],
		});
		expect(apple({ addresses: { adr1: { components, countryCode: "" } } })).toEqual({
			lines: ["ADR:;;1 Main St;Springfield;;;USA"],
			issues: [noPlace("/addresses/adr1/countryCode")],
		});
	});

	test("a post office box and an extended address are written in their components, and said", () => {
		const adr1 = {
			components: [
				{ kind: "postOfficeBox", value: "PO Box 1" },
				{ kind: "apartment", value: "Apt 4" },
				{ kind: "name", value: "1 Main St" },
			],
		};
		expect(apple({ addresses: { adr1 } })).toEqual({
			lines: ["ADR:PO Box 1;Apt 4;1 Main St;;;;"],
			issues: [altered("/addresses/adr1/components")],
		});
		expect(changes({ addresses: { adr1 } })).toEqual([]);
	});

	test("the coordinates and the zone have no place, and an address in full is the street", () => {
		const adr1 = { components, coordinates: "geo:46.2,6.1", timeZone: "Europe/Zurich" };
		expect(apple({ addresses: { adr1 } })).toEqual({
			lines: ["ADR:;;1 Main St;Springfield;;;USA"],
			issues: [noPlace("/addresses/adr1/coordinates"), noPlace("/addresses/adr1/timeZone")],
		});
		expect(apple({ addresses: { adr1: { full: "1 Main St, Springfield" } } })).toEqual({
			lines: ["ADR:;;1 Main St\\, Springfield;;;;"],
			issues: [altered("/addresses/adr1")],
		});
	});
});

describe("links", () => {
	test("each is a URL, with its context, PREF and label; a kept other is Apple's Other", () => {
		const links = {
			link1: { uri: "http://homepage.example", pref: 1 },
			link2: { uri: "http://home.example", contexts: { private: true } },
			link3: { uri: "http://other.example", vCardParams: { type: "other" } },
			link4: { uri: "http://custom.example", label: "Custom" },
		} as const;
		expect(apple({ links })).toEqual({
			lines: [
				"URL;TYPE=PREF:http://homepage.example",
				"URL;TYPE=HOME:http://home.example",
				"item1.URL:http://other.example",
				"item1.X-ABLABEL:_$!<Other>!$_",
				"item2.URL:http://custom.example",
				"item2.X-ABLABEL:Custom",
			],
			issues: [],
		});
		expect(changes({ links })).toEqual([]);
	});

	test("beside a label a kept other stays a word, as on an email", () => {
		const link1 = { uri: "http://a.example", label: "Club", vCardParams: { type: "other" } };
		expect(apple({ links: { link1 } })).toEqual({
			lines: ["item1.URL;TYPE=OTHER:http://a.example", "item1.X-ABLABEL:Club"],
			issues: [],
		});
		expect(changes({ links: { link1 } })).toEqual([]);
	});

	test("the kind and the media type of a link have no place", () => {
		const link1 = { uri: "http://a.example", kind: "contact", mediaType: "text/html" };
		expect(apple({ links: { link1 } })).toEqual({
			lines: ["URL:http://a.example"],
			issues: [noPlace("/links/link1/kind"), noPlace("/links/link1/mediaType")],
		});
	});
});

describe("accounts", () => {
	const impp = (members: object) =>
		apple({ onlineServices: { os1: { vCardName: "impp", uri: "xmpp:jay", ...members } } });

	test("an IMPP says its service as X-SERVICE-TYPE, in a group labelled by the service", () => {
		const onlineServices = {
			os1: { vCardName: "impp", service: "Skype", uri: "skype:jay", pref: 1 },
			os2: { vCardName: "impp", service: "Jabber", uri: "xmpp:jay" },
		} as const;
		expect(apple({ onlineServices })).toEqual({
			lines: [
				"item1.IMPP;X-SERVICE-TYPE=Skype;TYPE=PREF:skype:jay",
				"item1.X-ABLABEL:Skype",
				"item2.IMPP;X-SERVICE-TYPE=Jabber:xmpp:jay",
				"item2.X-ABLABEL:Jabber",
			],
			issues: [],
		});
		expect(changes({ onlineServices })).toEqual([]);
	});

	test("beside a place the service is no label: Apple's files label a line of no type", () => {
		const onlineServices = {
			os1: { vCardName: "impp", service: "AIM", uri: "aim:jay", contexts: { private: true } },
			os2: {
				vCardName: "impp",
				service: "AIM",
				uri: "aim:joe",
				vCardParams: { type: "other" },
			},
		} as const;
		expect(apple({ onlineServices })).toEqual({
			lines: [
				"IMPP;X-SERVICE-TYPE=AIM;TYPE=HOME:aim:jay",
				"IMPP;X-SERVICE-TYPE=AIM;TYPE=OTHER:aim:joe",
			],
			issues: [],
		});
		expect(changes({ onlineServices })).toEqual([]);
	});

	test("a label of the account is the label of its group, in the place of the service", () => {
		const os1 = { vCardName: "impp", service: "Customim", uri: "x-apple:jay", label: "Skype" };
		expect(apple({ onlineServices: { os1 } })).toEqual({
			lines: ["item1.IMPP;X-SERVICE-TYPE=Customim:x-apple:jay", "item1.X-ABLABEL:Skype"],
			issues: [],
		});
		expect(changes({ onlineServices: { os1 } })).toEqual([]);
	});

	test("a label that says the service again reads back as none: said", () => {
		expect(impp({ service: "Jabber", label: "jabber" })).toEqual({
			lines: ["item1.IMPP;X-SERVICE-TYPE=Jabber:xmpp:jay", "item1.X-ABLABEL:Jabber"],
			issues: [altered("/onlineServices/os1/label")],
		});
	});

	test("one that names no service is an IMPP alone, and its user name has no place", () => {
		expect(impp({ user: "jay" })).toEqual({
			lines: ["IMPP:xmpp:jay"],
			issues: [noPlace("/onlineServices/os1/user")],
		});
		expect(
			changes({ onlineServices: { os1: { vCardName: "impp", uri: "xmpp:jay" } } }),
		).toEqual([]);
	});

	test("a service the import would not drop as a label is said by its parameter alone", () => {
		expect(impp({ service: " Jabber" }).lines).toEqual([
			'IMPP;X-SERVICE-TYPE=" Jabber":xmpp:jay',
		]);
		expect(impp({ service: "_$!<Home>!$_" }).lines).toEqual([
			"IMPP;X-SERVICE-TYPE=_$!<Home>!$_:xmpp:jay",
		]);
	});

	test("a service a parameter cannot hold is no label either", () => {
		const { lines, issues } = impp({ service: 'a"b' });
		expect(lines).toEqual(["IMPP:xmpp:jay"]);
		expect(issues).toEqual([
			{ severity: "warning", code: "param-value-not-in-30", path: "/onlineServices/os1" },
		]);
	});

	test("an account said to be an IMPP that has a user name and no address is a profile", () => {
		const os1 = { vCardName: "impp", user: "jay", service: "" };
		expect(apple({ onlineServices: { os1 } })).toEqual({
			lines: ["X-SOCIALPROFILE;VALUE=text:jay"],
			issues: [
				noPlace("/onlineServices/os1/service"),
				noPlace("/onlineServices/os1/vCardName"),
			],
		});
		expect(apple({ onlineServices: { os1: { user: "" } } })).toEqual({
			lines: [],
			issues: [noPlace("/onlineServices/os1/user"), refused("/onlineServices/os1")],
		});
	});

	test("any other is an X-SOCIALPROFILE: its service a word of TYPE, its user X-USER", () => {
		const onlineServices = {
			os1: { service: "Twitter", uri: "http://twitter.com/jay", user: "jay" },
			os2: { service: "LinkedIn", uri: "http://www.linkedin.com/in/jay", user: "jay" },
			os3: { service: "Sina Weibo", uri: "http://weibo.com/n/jay", contexts: { work: true } },
			os4: { service: "Mastodon", uri: "https://example.social/@jay", label: "Fediverse" },
			os5: { uri: "https://example.org/~jay" },
		} as const;
		expect(apple({ onlineServices })).toEqual({
			lines: [
				"X-SOCIALPROFILE;X-USER=jay;TYPE=twitter:http://twitter.com/jay",
				"X-SOCIALPROFILE;X-USER=jay;TYPE=linkedin:http://www.linkedin.com/in/jay",
				"X-SOCIALPROFILE;TYPE=sinaweibo;TYPE=work:http://weibo.com/n/jay",
				"item1.X-SOCIALPROFILE;TYPE=Mastodon:https://example.social/@jay",
				"item1.X-ABLABEL:Fediverse",
				"X-SOCIALPROFILE:https://example.org/~jay",
			],
			issues: [],
		});
		expect(changes({ onlineServices })).toEqual([]);
	});

	test("a user name alone is the text of the profile", () => {
		const os1 = { service: "Twitter", user: "jay" };
		expect(apple({ onlineServices: { os1 } })).toEqual({
			lines: ["X-SOCIALPROFILE;VALUE=text;TYPE=twitter:jay"],
			issues: [],
		});
		expect(changes({ onlineServices: { os1 } })).toEqual([]);
	});

	test("a space at an end of a service is not read: said", () => {
		const os1 = { service: " a", uri: "https://example.org/jay" };
		expect(apple({ onlineServices: { os1 } }).issues).toEqual([
			noted("/onlineServices/os1/service"),
		]);
		expect(changes({ onlineServices: { os1 } })).toEqual([
			{ op: "replace", path: "/onlineServices/os1/service", before: " a", after: "A" },
		]);
	});

	test("a service Apple has no word for is written as held, and comes back", () => {
		const onlineServices = {
			os1: { service: "GitHub", uri: "https://github.com/jay" },
			os2: { service: "Customsocial", uri: "x-apple:jay" },
		};
		expect(apple({ onlineServices })).toEqual({
			lines: [
				"X-SOCIALPROFILE;TYPE=GitHub:https://github.com/jay",
				"X-SOCIALPROFILE;TYPE=Customsocial:x-apple:jay",
			],
			issues: [],
		});
		expect(changes({ onlineServices })).toEqual([]);
	});

	test("a service all in one case reads back as a name: said", () => {
		const os1 = { service: "mastodon", uri: "https://example.social/@jay" };
		expect(apple({ onlineServices: { os1 } })).toEqual({
			lines: ["X-SOCIALPROFILE;TYPE=mastodon:https://example.social/@jay"],
			issues: [noted("/onlineServices/os1/service")],
		});
		expect(changes({ onlineServices: { os1 } })).toEqual([
			{
				op: "replace",
				path: "/onlineServices/os1/service",
				before: "mastodon",
				after: "Mastodon",
			},
		]);
	});

	test("the import tells an address from a user name by its scheme: one that reads otherwise is said", () => {
		const onlineServices = {
			os1: { service: "Twitter", uri: "someuser" },
			os2: { service: "Twitter", user: "user:name" },
		};
		expect(apple({ onlineServices })).toEqual({
			lines: [
				"X-SOCIALPROFILE;TYPE=twitter:someuser",
				"X-SOCIALPROFILE;VALUE=text;TYPE=twitter:user:name",
			],
			issues: [altered("/onlineServices/os1"), altered("/onlineServices/os2")],
		});
	});

	test("a kept word of TYPE reads back as the service of a profile that names none: said", () => {
		const os1 = { uri: "https://example.org/jay", vCardParams: { type: "cell" } };
		expect(apple({ onlineServices: { os1 } })).toEqual({
			lines: ["X-SOCIALPROFILE;TYPE=cell:https://example.org/jay"],
			issues: [noted("/onlineServices/os1")],
		});
		const named = { ...os1, service: "Twitter" };
		expect(apple({ onlineServices: { os1: named } }).issues).toEqual([]);
		expect(changes({ onlineServices: { os1: named } })).toEqual([]);
	});

	test("a kept word that says a place is no service: nothing is said of it", () => {
		const os1 = { uri: "https://example.org/jay", vCardParams: { type: "other" } };
		expect(apple({ onlineServices: { os1 } })).toEqual({
			lines: ["X-SOCIALPROFILE;TYPE=other:https://example.org/jay"],
			issues: [],
		});
		expect(changes({ onlineServices: { os1 } })).toEqual([]);
	});

	test.each(["Home", "PREF", "a,b", " "])(
		"the service %j is one no word of TYPE says: left out",
		(service) => {
			const os1 = { service, uri: "https://example.org/jay" };
			expect(apple({ onlineServices: { os1 } })).toEqual({
				lines: ["X-SOCIALPROFILE:https://example.org/jay"],
				issues: [refused("/onlineServices/os1/service")],
			});
		},
	);

	test("an account of no address and no user is left out", () => {
		expect(apple({ onlineServices: { os1: { service: "Twitter" } } })).toEqual({
			lines: [],
			issues: [refused("/onlineServices/os1")],
		});
	});
});

describe("dates", () => {
	const date = (year: number | undefined, month: number, day: number) =>
		year === undefined ? { month, day } : { year, month, day };

	test("the first birth is the BDAY, and every other date a labelled X-ABDATE", () => {
		const anniversaries = {
			date1: { kind: "wedding", date: date(2013, 3, 12) },
			date2: { kind: "birth", date: date(1985, 4, 12) },
			date3: { kind: OTHER, date: date(2012, 3, 12) },
			date4: { kind: OTHER, date: date(2006, 3, 12), [LABEL]: "Graduation" },
		};
		expect(apple({ anniversaries })).toEqual({
			lines: [
				"item1.X-ABDATE:2013-03-12",
				"item1.X-ABLABEL:_$!<Anniversary>!$_",
				"BDAY:1985-04-12",
				"item2.X-ABDATE:2012-03-12",
				"item2.X-ABLABEL:_$!<Other>!$_",
				"item3.X-ABDATE:2006-03-12",
				"item3.X-ABLABEL:Graduation",
			],
			issues: [],
		});
		expect(changes({ anniversaries })).toEqual([]);
	});

	test("a date of no year is written in the year 1604, with Apple's flag", () => {
		const anniversaries = {
			date1: { kind: "birth", date: date(undefined, 4, 15) },
			date2: { kind: "wedding", date: date(undefined, 6, 20) },
			date3: { kind: "birth", date: date(undefined, 2, 29) },
		};
		expect(apple({ anniversaries }).lines).toEqual([
			"BDAY;X-APPLE-OMIT-YEAR=1604:1604-04-15",
			"item1.X-ABDATE;X-APPLE-OMIT-YEAR=1604:1604-06-20",
			"item1.X-ABLABEL:_$!<Anniversary>!$_",
			"item2.X-ABDATE;X-APPLE-OMIT-YEAR=1604:1604-02-29",
			"item2.X-ABLABEL:Birthday",
		]);
	});

	test("Apple holds one birthday: a later one is a date labelled Birthday, which is said", () => {
		const anniversaries = {
			date1: { kind: "birth", date: date(1985, 4, 12) },
			date2: { kind: "birth", date: date(1986, 5, 13) },
		};
		expect(apple({ anniversaries })).toEqual({
			lines: ["BDAY:1985-04-12", "item1.X-ABDATE:1986-05-13", "item1.X-ABLABEL:Birthday"],
			issues: [altered("/anniversaries/date2")],
		});
		expect(changes({ anniversaries })).toEqual([
			{ op: "remove", path: "/anniversaries/date2", before: anniversaries.date2 },
			{
				op: "add",
				path: "/anniversaries/date3",
				after: { kind: OTHER, date: date(1986, 5, 13), [LABEL]: "Birthday" },
			},
		]);
	});

	test("the label of a later birth has no place: the date is labelled Birthday all the same", () => {
		const anniversaries = {
			date1: { kind: "birth", date: date(1985, 4, 12) },
			date2: { kind: "birth", date: date(1986, 5, 13), [LABEL]: "Baptism" },
		};
		expect(apple({ anniversaries })).toEqual({
			lines: ["BDAY:1985-04-12", "item1.X-ABDATE:1986-05-13", "item1.X-ABLABEL:Birthday"],
			issues: [altered("/anniversaries/date2"), noPlace(`/anniversaries/date2/${LABEL}`)],
		});
	});

	test("a first birth whose date cannot be written leaves the BDAY to the next", () => {
		const anniversaries = {
			date1: { kind: "birth", date: date(1990, 13, 1) },
			date2: { kind: "birth", date: date(1991, 2, 2) },
			date3: { kind: "birth", date: date(1992, 3, 3) },
		};
		expect(apple({ anniversaries })).toEqual({
			lines: ["BDAY:1991-02-02", "item1.X-ABDATE:1992-03-03", "item1.X-ABLABEL:Birthday"],
			issues: [refused("/anniversaries/date1"), altered("/anniversaries/date3")],
		});
	});

	test("a kept word x-... reads back as the label where the import drops Apple's own: said", () => {
		const vCardParams = { type: "x-boat" };
		const anniversaries = {
			date1: { kind: "wedding", date: date(2013, 3, 12), vCardParams },
			date2: { kind: OTHER, date: date(2012, 3, 12), [LABEL]: "Graduation", vCardParams },
		};
		expect(apple({ anniversaries })).toEqual({
			lines: [
				"item1.X-ABDATE;TYPE=x-boat:2013-03-12",
				"item1.X-ABLABEL:_$!<Anniversary>!$_",
				"item2.X-ABDATE;TYPE=x-boat:2012-03-12",
				"item2.X-ABLABEL:Graduation",
			],
			// Beside a label the import gives back, the word stays a word.
			issues: [noted("/anniversaries/date1")],
		});
		expect(changes({ anniversaries: { date2: anniversaries.date2 } })).toEqual([]);
	});

	test("a calendar the Card states is said on either property, and what a date holds besides is not", () => {
		const scaled = { calendarScale: "gregorian" };
		const anniversaries = {
			date1: { kind: "birth", date: { ...date(1985, 4, 12), ...scaled, "example.com:x": 1 } },
			date2: { kind: "wedding", date: { ...date(2013, 3, 12), ...scaled } },
		};
		expect(apple({ anniversaries })).toEqual({
			lines: [
				"BDAY;CALSCALE=gregorian:1985-04-12",
				"item1.X-ABDATE;CALSCALE=gregorian:2013-03-12",
				"item1.X-ABLABEL:_$!<Anniversary>!$_",
			],
			issues: [noPlace("/anniversaries/date1/date/example.com:x")],
		});
	});

	test("a point in time that is none is left out, and aborts nothing", () => {
		const date1 = { kind: "birth", date: { "@type": "Timestamp", utc: "x" } };
		expect(apple({ anniversaries: { date1 } })).toEqual({
			lines: [],
			issues: [refused("/anniversaries/date1/date/utc"), refused("/anniversaries/date1")],
		});
		const date2 = {
			kind: "birth",
			date: { "@type": "Timestamp", utc: "1985-04-12T10:00:00Z" },
		};
		const held = { ...date2.date, "example.com:x": 1 };
		expect(apple({ anniversaries: { date2: { ...date2, date: held } } }).issues).toEqual([
			altered("/anniversaries/date2"),
			noPlace("/anniversaries/date2/date/example.com:x"),
		]);
	});

	test("a label the import gives back bars a kept word x-...: nothing is said of it", () => {
		const vCardParams = { type: "x-boat" };
		const anniversaries = {
			date1: { kind: "birth", date: date(1985, 4, 12) },
			date2: { kind: "birth", date: date(1986, 5, 13), vCardParams },
		};
		expect(apple({ anniversaries }).issues).toEqual([altered("/anniversaries/date2")]);
		const relatedTo = { Ann: { relation: { colleague: true }, vCardParams } };
		expect(apple({ relatedTo }).issues).toEqual([altered("/relatedTo/Ann")]);
	});

	test("the year 1604 reads back as none, and a date of no day may not be read: both said", () => {
		const anniversaries = {
			date1: { kind: "birth", date: date(1604, 4, 15) },
			date2: { kind: OTHER, date: { year: 1985 } },
			date3: { kind: OTHER, date: { year: 1985, month: 4 } },
		};
		expect(apple({ anniversaries })).toEqual({
			lines: [
				"BDAY:1604-04-15",
				"item1.X-ABDATE:1985",
				"item1.X-ABLABEL:_$!<Other>!$_",
				"item2.X-ABDATE:1985-04",
				"item2.X-ABLABEL:_$!<Other>!$_",
			],
			issues: [
				altered("/anniversaries/date1"),
				altered("/anniversaries/date2"),
				altered("/anniversaries/date3"),
			],
		});
	});

	test("a death, the place of a date and the label of a birth or a wedding have no place", () => {
		const anniversaries = {
			date1: { kind: "death", date: date(2020, 1, 2) },
			date2: { kind: "birth", date: date(1985, 4, 12), place: { full: "Geneva" } },
			date3: { kind: "wedding", date: date(2013, 3, 12), [LABEL]: "Ours" },
		};
		expect(apple({ anniversaries })).toEqual({
			lines: [
				"BDAY:1985-04-12",
				"item1.X-ABDATE:2013-03-12",
				"item1.X-ABLABEL:_$!<Anniversary>!$_",
			],
			issues: [
				noPlace("/anniversaries/date1"),
				noPlace("/anniversaries/date2/place"),
				noPlace(`/anniversaries/date3/${LABEL}`),
			],
		});
	});

	test("a point in time is written as its day, and a date no calendar has is left out", () => {
		const anniversaries = {
			date1: { kind: "birth", date: { "@type": "Timestamp", utc: "1985-04-12T10:00:00Z" } },
			date2: { kind: "wedding", date: date(2013, 2, 30) },
		};
		expect(apple({ anniversaries })).toEqual({
			lines: ["BDAY:1985-04-12"],
			issues: [altered("/anniversaries/date1"), refused("/anniversaries/date2")],
		});
	});

	test("the parameters a date kept are written back, on an X-ABDATE too", () => {
		const anniversaries = {
			date1: { kind: "wedding", date: date(2013, 3, 12), vCardParams: { pref: "1" } },
		};
		expect(apple({ anniversaries }).lines).toEqual([
			"item1.X-ABDATE;TYPE=PREF:2013-03-12",
			"item1.X-ABLABEL:_$!<Anniversary>!$_",
		]);
		expect(changes({ anniversaries })).toEqual([]);
	});
});

describe("relations", () => {
	const related = (relation: object) => apple({ relatedTo: { Ann: relation } });

	test("a kind of Apple's list is its own label, and one of Google's the word it reads", () => {
		const relatedTo = {
			Ann: { relation: { [MOTHER]: true }, vCardParams: { pref: "1" } },
			Bob: { relation: { friend: true } },
			Cy: { relation: { kin: true } },
			Di: { relation: { "remileduc.github.io:referred-by": true } },
		};
		expect(apple({ relatedTo })).toEqual({
			lines: [
				"item1.X-ABRELATEDNAMES;TYPE=PREF:Ann",
				"item1.X-ABLABEL:_$!<Mother>!$_",
				"item2.X-ABRELATEDNAMES:Bob",
				"item2.X-ABLABEL:_$!<Friend>!$_",
				"item3.X-ABRELATEDNAMES:Cy",
				"item3.X-ABLABEL:Relative",
				"item4.X-ABRELATEDNAMES:Di",
				"item4.X-ABLABEL:Referred By",
			],
			issues: [],
		});
		expect(changes({ relatedTo })).toEqual([]);
	});

	test("a relation of several kinds is a line for each, and comes back as one", () => {
		const relatedTo = { Ann: { relation: { [MOTHER]: true, friend: true } } };
		expect(apple({ relatedTo })).toEqual({
			lines: [
				"item1.X-ABRELATEDNAMES:Ann",
				"item1.X-ABLABEL:_$!<Mother>!$_",
				"item2.X-ABRELATEDNAMES:Ann",
				"item2.X-ABLABEL:_$!<Friend>!$_",
			],
			issues: [],
		});
		expect(changes({ relatedTo })).toEqual([]);
	});

	test("the lines of a relation stand together, before those of the next", () => {
		const relatedTo = {
			Ann: { relation: { [MOTHER]: true, friend: true } },
			Bob: { relation: { friend: true } },
		};
		expect(apple({ relatedTo }).lines).toEqual([
			"item1.X-ABRELATEDNAMES:Ann",
			"item1.X-ABLABEL:_$!<Mother>!$_",
			"item2.X-ABRELATEDNAMES:Ann",
			"item2.X-ABLABEL:_$!<Friend>!$_",
			"item3.X-ABRELATEDNAMES:Bob",
			"item3.X-ABLABEL:_$!<Friend>!$_",
		]);
	});

	test("of no kind it is Apple's Other, and with a label that label", () => {
		const relatedTo = { Ann: {}, Bob: { [LABEL]: "Godmother" } };
		expect(apple({ relatedTo })).toEqual({
			lines: [
				"item1.X-ABRELATEDNAMES:Ann",
				"item1.X-ABLABEL:_$!<Other>!$_",
				"item2.X-ABRELATEDNAMES:Bob",
				"item2.X-ABLABEL:Godmother",
			],
			issues: [],
		});
		expect(changes({ relatedTo })).toEqual([]);
	});

	test("a kind Apple has no label for is written as its word, and reads back as a label", () => {
		expect(related({ relation: { colleague: true, emergency: true } })).toEqual({
			lines: ["item1.X-ABRELATEDNAMES:Ann", "item1.X-ABLABEL:colleague\\, emergency"],
			issues: [altered("/relatedTo/Ann"), altered("/relatedTo/Ann")],
		});
		expect(related({ relation: { colleague: true }, [LABEL]: "Boss" })).toEqual({
			lines: ["item1.X-ABRELATEDNAMES:Ann", "item1.X-ABLABEL:Boss"],
			issues: [altered("/relatedTo/Ann/relation/colleague")],
		});
	});

	test("a label beside a kind Apple has a label for is a line of its own, the first", () => {
		// What Apple writes for one person who is a friend, a mother and a godmother.
		const relatedTo = {
			Ann: { relation: { friend: true, [MOTHER]: true }, [LABEL]: "Godmother" },
		};
		expect(apple({ relatedTo })).toEqual({
			lines: [
				"item1.X-ABRELATEDNAMES:Ann",
				"item1.X-ABLABEL:Godmother",
				"item2.X-ABRELATEDNAMES:Ann",
				"item2.X-ABLABEL:_$!<Friend>!$_",
				"item3.X-ABRELATEDNAMES:Ann",
				"item3.X-ABLABEL:_$!<Mother>!$_",
			],
			issues: [],
		});
		expect(changes({ relatedTo })).toEqual([]);
	});

	test("beside such a kind, one Apple has no label for is the custom line too: said", () => {
		const relation = { friend: true, colleague: true };
		expect(related({ relation })).toEqual({
			lines: [
				"item1.X-ABRELATEDNAMES:Ann",
				"item1.X-ABLABEL:colleague",
				"item2.X-ABRELATEDNAMES:Ann",
				"item2.X-ABLABEL:_$!<Friend>!$_",
			],
			issues: [altered("/relatedTo/Ann")],
		});
		expect(changes({ relatedTo: { Ann: { relation } } })).toEqual([
			{ op: "remove", path: "/relatedTo/Ann/relation/colleague", before: true },
			{ op: "add", path: `/relatedTo/Ann/${LABEL}`, after: "colleague" },
		]);
		expect(related({ relation, [LABEL]: "Boss" })).toEqual({
			lines: [
				"item1.X-ABRELATEDNAMES:Ann",
				"item1.X-ABLABEL:Boss",
				"item2.X-ABRELATEDNAMES:Ann",
				"item2.X-ABLABEL:_$!<Friend>!$_",
			],
			issues: [altered("/relatedTo/Ann/relation/colleague")],
		});
	});

	test("a label the import reads a kind from comes back as that kind: said of the entry", () => {
		expect(related({ [LABEL]: "Mother" })).toEqual({
			lines: ["item1.X-ABRELATEDNAMES:Ann", "item1.X-ABLABEL:Mother"],
			issues: [noted("/relatedTo/Ann")],
		});
		expect(changes({ relatedTo: { Ann: { [LABEL]: "Mother" } } })).toEqual([
			{ op: "add", path: `/relatedTo/Ann/relation/${MOTHER}`, after: true },
			{ op: "remove", path: `/relatedTo/Ann/${LABEL}`, before: "Mother" },
		]);
	});

	test("a label that is refused leaves the custom line to the words of the kinds", () => {
		expect(related({ relation: { colleague: true }, [LABEL]: " " })).toEqual({
			lines: ["item1.X-ABRELATEDNAMES:Ann", "item1.X-ABLABEL:colleague"],
			issues: [
				altered("/relatedTo/Ann/relation/colleague"),
				refused(`/relatedTo/Ann/${LABEL}`),
			],
		});
		// An empty one is no label: the entry gains one, which is said of the entry.
		expect(related({ relation: { colleague: true }, [LABEL]: "" }).issues).toEqual([
			altered("/relatedTo/Ann"),
			noPlace(`/relatedTo/Ann/${LABEL}`),
		]);
	});

	test("a key the import would not read as one is left out", () => {
		const long = "k".repeat(300);
		expect(apple({ relatedTo: { "": {}, [long]: {} } })).toEqual({
			lines: [],
			issues: [noPlace("/relatedTo/"), refused(`/relatedTo/${long}`)],
		});
	});

	test("a relation to a card has no place: Apple names a person", () => {
		const relatedTo = { "urn:uuid:03a0e51f-d1aa-4385-8a53-e29025acd8af": {} };
		expect(apple({ relatedTo })).toEqual({
			lines: [],
			issues: [noPlace("/relatedTo/urn:uuid:03a0e51f-d1aa-4385-8a53-e29025acd8af")],
		});
	});
});

describe("what Apple holds one of", () => {
	test("a second organization, job title, note or photo is written, and said", () => {
		const png = "data:image/png;base64,iVBORw0KGgo=";
		const card = {
			organizations: { org1: { name: "One" }, org2: { name: "Two" } },
			titles: {
				title1: { name: "Head", organizationId: "org1" },
				title2: { name: "Chair", organizationId: "org2" },
			},
			notes: { note1: { note: "First" }, note2: { note: "Second" } },
			media: { media1: { kind: "photo", uri: png }, media2: { kind: "photo", uri: png } },
		};
		const { lines, issues } = written(card as Partial<Card>, "apple");
		expect(lines).toEqual([
			"FN:One",
			"N:;;;;",
			"ORG:One",
			"TITLE:Head",
			"ORG:Two",
			"TITLE:Chair",
			"NOTE:First",
			"NOTE:Second",
			"PHOTO;ENCODING=b;TYPE=PNG:iVBORw0KGgo=",
			"PHOTO;ENCODING=b;TYPE=PNG:iVBORw0KGgo=",
		]);
		expect(said(issues).filter(({ severity }) => severity === "warning")).toEqual([
			altered("/organizations/org2"),
			altered("/titles/title2"),
			altered("/notes/note2"),
			altered("/media/media2"),
		]);
	});

	test("a photo says its format and no more: its rank and what it kept have no place", () => {
		const media1 = {
			kind: "photo",
			uri: "data:image/png;base64,iVBORw0KGgo=",
			pref: 1,
			vCardParams: { "x-foo": "bar", type: "home" },
		};
		expect(apple({ media: { media1 } })).toEqual({
			lines: ["PHOTO;ENCODING=b;TYPE=PNG:iVBORw0KGgo="],
			issues: [noPlace("/media/media1/vCardParams"), noPlace("/media/media1/pref")],
		});
	});

	test("a photo keeps the square Apple crops it to, which Apple writes itself", () => {
		const crop = "ABClipRect_1&0&0&10&10&abc==";
		const media1 = {
			kind: "photo",
			uri: "data:image/png;base64,iVBORw0KGgo=",
			vCardParams: { "x-abcrop-rectangle": crop },
		};
		const line = `PHOTO;ENCODING=b;X-ABCROP-RECTANGLE=${crop};TYPE=PNG:iVBORw0KGgo=`;
		expect(apple({ media: { media1 } })).toEqual({ lines: [line], issues: [] });
		expect(changes({ media: { media1 } })).toEqual([]);
		// Beside another parameter, which is left out and said.
		const both = { ...media1, vCardParams: { ...media1.vCardParams, "x-foo": "bar" } };
		expect(apple({ media: { media1: both } })).toEqual({
			lines: [line],
			issues: [noPlace("/media/media1/vCardParams")],
		});
	});

	test("a kept PHOTO, which stands with those of the Card, is not counted either", () => {
		const png = "data:image/png;base64,iVBORw0KGgo=";
		const card = {
			media: { media1: { kind: "photo", uri: png } },
			vCardProps: [
				["photo", { "x-abcrop-rectangle": "ABClipRect_1&0&0&1&1&a==" }, "uri", png],
			],
		};
		expect(apple(card)).toEqual({
			lines: [
				"PHOTO;ENCODING=b;TYPE=PNG:iVBORw0KGgo=",
				"PHOTO;ENCODING=b;X-ABCROP-RECTANGLE=ABClipRect_1&0&0&1&1&a==;TYPE=PNG:iVBORw0KGgo=",
			],
			issues: [],
		});
	});

	test("a kept PHOTO of a parameter Apple does not write is left out: iOS hides its card", () => {
		const vCardProps = [["photo", { "x-a": "1" }, "uri", "data:image/png;base64,iVBORw0KGgo="]];
		expect(apple({ vCardProps })).toEqual({ lines: [], issues: [noPlace("/vCardProps/0")] });
		const { lines } = written({ vCardProps } as Partial<Card>, "android");
		expect(besideName(lines)).toEqual(["PHOTO;ENCODING=b;X-A=1;TYPE=PNG:iVBORw0KGgo="]);
	});

	test("what a Card kept as it came is not counted: it is written back as it was", () => {
		const vCardProps = [["note", { language: "fr" }, "text", "Kept"]];
		const card = { name: { full: "Jay" }, notes: { note1: { note: "First" } }, vCardProps };
		expect(apple(card)).toEqual({ lines: ["NOTE:First", "NOTE;LANGUAGE=fr:Kept"], issues: [] });
	});
});

describe("a label that is a word of Apple's own list", () => {
	const WORD = "remileduc.github.io:builtinLabel";
	const own = (word: string) => ({ [LABEL]: word, [WORD]: word });

	test("is written in Apple's form on every kind of entry, and comes back", () => {
		const school = { label: "School", [WORD]: "School" };
		const card = {
			name: { full: "Ann" },
			phones: { tel1: { number: "1", ...school } },
			emails: { email1: { address: "a@b.example", ...school } },
			addresses: {
				adr1: {
					components: [{ kind: "locality", value: "Paris" }],
					countryCode: "FR",
					...own("School"),
				},
			},
			links: { link1: { uri: "http://a.example", ...school } },
			onlineServices: {
				os1: { vCardName: "impp", service: "Jabber", uri: "xmpp:u", ...school },
				os2: {
					vCardName: "impp",
					service: "AIM",
					uri: "aim:u",
					label: "AIM",
					[WORD]: "AIM",
				},
			},
			anniversaries: {
				date1: {
					kind: OTHER,
					date: { year: 2020, month: 1, day: 2 },
					...own("Graduation"),
				},
			},
			relatedTo: {
				Bob: own("Son"),
				Cy: { relation: { friend: true }, ...own("Daughter") },
			},
		};
		expect(apple(card)).toEqual({
			lines: [
				"item1.TEL:1",
				"item1.X-ABLABEL:_$!<School>!$_",
				"item2.EMAIL;TYPE=INTERNET:a@b.example",
				"item2.X-ABLABEL:_$!<School>!$_",
				"item3.ADR:;;;Paris;;;",
				"item3.X-ABLABEL:_$!<School>!$_",
				"item3.X-ABADR:fr",
				"item4.URL:http://a.example",
				"item4.X-ABLABEL:_$!<School>!$_",
				"item5.IMPP;X-SERVICE-TYPE=Jabber:xmpp:u",
				"item5.X-ABLABEL:_$!<School>!$_",
				// In Apple's form it is no text that says the service again.
				"item6.IMPP;X-SERVICE-TYPE=AIM:aim:u",
				"item6.X-ABLABEL:_$!<AIM>!$_",
				"item7.X-ABDATE:2020-01-02",
				"item7.X-ABLABEL:_$!<Graduation>!$_",
				"item8.X-ABRELATEDNAMES:Bob",
				"item8.X-ABLABEL:_$!<Son>!$_",
				"item9.X-ABRELATEDNAMES:Cy",
				"item9.X-ABLABEL:_$!<Daughter>!$_",
				"item10.X-ABRELATEDNAMES:Cy",
				"item10.X-ABLABEL:_$!<Friend>!$_",
			],
			issues: [],
		});
		expect(changes(card)).toEqual([]);
	});

	test("where a label has no place, nor has the word beside it", () => {
		const nick1 = { name: "Jay", ...own("Stage") };
		expect(apple({ name: { full: "Jay Doe" }, nicknames: { nick1 } }).issues).toEqual([
			noPlace(`/nicknames/nick1/${LABEL}`),
			noPlace(`/nicknames/nick1/${WORD}`),
		]);
	});
});

describe("what a Card kept", () => {
	test("is written back after the lines of the Card, Apple's own properties too", () => {
		const vCardProps = [
			["x-abuid", {}, "text", "7EC63789:ABPerson"],
			["x-activity-alert", {}, "text", "type=text,snd=<none>"],
		];
		expect(apple({ vCardProps })).toEqual({
			lines: ["X-ABUID:7EC63789:ABPerson", "X-ACTIVITY-ALERT:type=text\\,snd=<none>"],
			issues: [],
		});
		expect(changes({ vCardProps })).toEqual([]);
	});

	test("a kept word x-... reads back as the label beside one the emitter gives: said", () => {
		// Other on an email, the service of an IMPP, Other on a date, the first kind of a relation.
		const vCardParams = { type: "x-boat" };
		const card = {
			name: { full: "Jay" },
			emails: {
				email1: { address: "a@b.example", vCardParams: { type: ["other", "x-boat"] } },
			},
			onlineServices: {
				os1: { vCardName: "impp", service: "Skype", uri: "skype:jay", vCardParams },
			},
			anniversaries: {
				date1: { kind: OTHER, date: { year: 2012, month: 3, day: 12 }, vCardParams },
			},
			relatedTo: { Ann: { relation: { friend: true }, vCardParams } },
		};
		expect(apple(card)).toEqual({
			lines: [
				"item1.EMAIL;TYPE=INTERNET;TYPE=x-boat:a@b.example",
				"item1.X-ABLABEL:_$!<Other>!$_",
				"item2.IMPP;X-SERVICE-TYPE=Skype;TYPE=x-boat:skype:jay",
				"item2.X-ABLABEL:Skype",
				"item3.X-ABDATE;TYPE=x-boat:2012-03-12",
				"item3.X-ABLABEL:_$!<Other>!$_",
				"item4.X-ABRELATEDNAMES;TYPE=x-boat:Ann",
				"item4.X-ABLABEL:_$!<Friend>!$_",
			],
			issues: [
				noted("/emails/email1"),
				noted("/onlineServices/os1"),
				noted("/anniversaries/date1"),
				noted("/relatedTo/Ann"),
			],
		});
	});

	test("what a phone has no place for is said, member by member", () => {
		const card = { created: "2026-12-22T00:00:00Z", language: "fr", speakToAs: {} };
		expect(apple(card).issues).toEqual([
			noPlace("/created"),
			noPlace("/language"),
			noPlace("/speakToAs"),
		]);
	});
});
