import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { voteFull, votePicksFull, voteStuffed } from "../site/larryLines.js";
import {
  ballotDate,
  ballotPayload,
  berlinDate,
  canAcceptVote,
  countVotes,
  EGAL_ID,
  emptyMine,
  isValidNick,
  lastVoteDate,
  MAX_PICKS,
  MAX_VOTERS,
  mineFromRecord,
  mineHasPick,
  nextMineForPick,
  normalizeNick,
  deriveRoundKey,
  generateRoundCode,
  loadRoundKeyCache,
  nicksFor,
  roundKeyFor,
  saveRoundCode,
  saveRoundKeyCache,
  stuffedBallots,
  normalizeRoundCode,
  type VoteRecord,
  ROUND_ALPHABET,
  staleVoteDays,
  lockLine,
  minutesUntilReveal,
  roundNicks,
  votePhase,
  voteTargetIds,
  votesPath,
  winnerOf,
  heuteDabeiLine,
  setNowOverride,
  clearNowOverride,
} from "../site/vote.js";
import { berlinAt, demoVotes, isDevHost, readDevQuery } from "../site/devPreview.js";
import { parseHTML } from "linkedom";

describe("berlinDate", () => {
  it("returns an ISO calendar date in Europe/Berlin", () => {
    expect(berlinDate(new Date("2026-09-04T22:30:00Z"))).toBe("2026-09-05");
    expect(berlinDate(new Date("2026-09-04T10:00:00Z"))).toBe("2026-09-04");
  });
});

describe("lastVoteDate", () => {
  it("keeps the Berlin weekday", () => {
    expect(lastVoteDate(new Date("2026-09-04T12:00:00+02:00"))).toBe("2026-09-04");
  });

  it("rewinds the weekend to Friday", () => {
    expect(lastVoteDate(new Date("2026-09-05T12:00:00+02:00"))).toBe("2026-09-04");
    expect(lastVoteDate(new Date("2026-09-06T12:00:00+02:00"))).toBe("2026-09-04");
  });
});

describe("ballotDate", () => {
  it("uses Berlin today on a vote day", () => {
    expect(ballotDate(new Date("2026-09-04T12:00:00+02:00"))).toBe("2026-09-04");
  });

  it("is closed on the weekend", () => {
    expect(ballotDate(new Date("2026-09-05T12:00:00+02:00"))).toBe(null);
    expect(ballotDate(new Date("2026-09-06T12:00:00+02:00"))).toBe(null);
  });
});

describe("countVotes", () => {
  it("ignores unknown canteens and counts the rest", () => {
    expect(
      countVotes({
        a: { canteen: "sodexo" },
        b: { canteen: "sodexo" },
        c: { canteen: "stmuv" },
        d: { canteen: "pizza" },
      }),
    ).toEqual({ stmuv: 1, sodexo: 2, bella23: 0, wochenmarkt: 0 });
  });

  it("counts a second pick and skips egal", () => {
    expect(
      countVotes({
        a: { canteen: "stmuv", second: "sodexo" },
        b: { canteen: EGAL_ID },
        c: { canteen: "bella23" },
      }),
    ).toEqual({ stmuv: 1, sodexo: 1, bella23: 1, wochenmarkt: 0 });
  });

  it("keeps only the first ballot per uid so stuffed slots do not swing the tally", () => {
    expect(
      countVotes({
        0: { uid: "x", nick: "Alex", canteen: "stmuv" },
        1: { uid: "x", nick: "Alex", canteen: "sodexo" },
        2: { uid: "x", nick: "Alex", canteen: "bella23" },
      }),
    ).toEqual({ stmuv: 1, sodexo: 0, bella23: 0, wochenmarkt: 0 });
  });
});

describe("winnerOf", () => {
  const names = { stmuv: "StMUV", sodexo: "Dave B", bella23: "Bella 23" };

  it("names a unique leader", () => {
    expect(winnerOf({ stmuv: 1, sodexo: 4, bella23: 2 }, names)).toEqual({
      status: "lead",
      id: "sodexo",
      name: "Dave B",
    });
  });

  it("calls a tie when the top score is shared", () => {
    expect(winnerOf({ stmuv: 2, sodexo: 2, bella23: 0 }, names)).toEqual({
      status: "tie",
    });
  });

  it("has an empty state", () => {
    expect(winnerOf({ stmuv: 0, sodexo: 0, bella23: 0 }, names)).toEqual({
      status: "empty",
    });
  });
});

describe("heuteDabeiLine", () => {
  it("keeps the round names before noon and the destination after", () => {
    const nicks = ["Sven", "Ada"];
    expect(heuteDabeiLine({ status: "lead", id: "sodexo", name: "Dave B" }, nicks, false)).toBe(
      "Heute dabei · Sven · Ada",
    );
    expect(heuteDabeiLine({ status: "lead", id: "sodexo", name: "Dave B" }, nicks, true)).toBe(
      "Heute Dave B · Sven · Ada",
    );
    expect(heuteDabeiLine({ status: "tie" }, nicks, true)).toBe("Heute unentschieden · Sven · Ada");
    expect(heuteDabeiLine({ status: "empty" }, nicks, true)).toBe("Heute dabei · Sven · Ada");
    expect(heuteDabeiLine({ status: "lead", id: "sodexo", name: "Dave B" }, [], true)).toBe(
      "Heute Dave B",
    );
  });
});

describe("nicksFor", () => {
  it("lists names for one canteen", () => {
    expect(
      nicksFor(
        {
          0: { uid: "a", nick: "Sven", canteen: "stmuv" },
          1: { uid: "b", nick: "Alex", canteen: "sodexo" },
          2: { uid: "c", nick: "Mira", canteen: "stmuv" },
        },
        "stmuv",
      ),
    ).toEqual(["Sven", "Mira"]);
  });

  it("lists a nick on both picked slips, not on egal", () => {
    expect(
      nicksFor(
        {
          0: { uid: "a", nick: "Sven", canteen: "stmuv", second: "sodexo" },
          1: { uid: "b", nick: "Alex", canteen: EGAL_ID },
        },
        "sodexo",
      ),
    ).toEqual(["Sven"]);
    expect(
      nicksFor(
        { 1: { uid: "b", nick: "Alex", canteen: EGAL_ID } },
        "stmuv",
      ),
    ).toEqual([]);
  });
});

describe("two picks and egal", () => {
  it("adds a second tick then replaces the oldest on a third", () => {
    const one = nextMineForPick(emptyMine(), "stmuv");
    const two = nextMineForPick(one, "sodexo");
    expect(two.picks).toEqual(["stmuv", "sodexo"]);
    expect(nextMineForPick(two, "bella23")).toEqual({
      picks: ["sodexo", "bella23"],
      egal: false,
    });
    expect(MAX_PICKS).toBe(2);
  });

  it("drops a leftover market pick when the market is not on the board", () => {
    setNowOverride(new Date("2026-10-19T10:00:00+02:00"));
    const leftover = mineFromRecord({ canteen: "stmuv", second: "wochenmarkt" });
    expect(leftover.picks).toEqual(["stmuv"]);
    expect(nextMineForPick(leftover, "sodexo").picks).toEqual(["stmuv", "sodexo"]);
    expect(mineFromRecord({ canteen: "stmuv", egal: true })).toEqual({
      picks: [],
      egal: true,
    });
    clearNowOverride();
  });

  it("writes egal without a second pick", () => {
    expect(ballotPayload("u", "Sven", { picks: [], egal: true }, 1)).toEqual({
      uid: "u",
      nick: "Sven",
      canteen: EGAL_ID,
      at: 1,
    });
    expect(
      mineFromRecord({ canteen: "stmuv", second: "bella23" }).picks,
    ).toEqual(["stmuv", "bella23"]);
    expect(mineHasPick(mineFromRecord({ canteen: EGAL_ID }), "stmuv")).toBe(false);
    expect(mineFromRecord({ canteen: EGAL_ID, second: "sodexo" })).toEqual({
      picks: [],
      egal: true,
    });
    expect(nextMineForPick({ picks: [], egal: true }, "stmuv")).toEqual({
      picks: ["stmuv"],
      egal: false,
    });
  });

  it("keeps the picks-full line without a seat count", () => {
    expect(votePicksFull().line).toMatch(/Haken/);
    expect(votePicksFull().line).not.toMatch(/\d/);
  });

  it("names a uid that stuffed more than two ticks", () => {
    expect(
      stuffedBallots({
        0: { uid: "x", nick: "Alex", canteen: "stmuv", second: "sodexo" },
        1: { uid: "x", nick: "Alex", canteen: "bella23" },
      }),
    ).toEqual([{ uid: "x", nick: "Alex", picks: 3 }]);
    expect(
      stuffedBallots({
        0: { uid: "x", nick: "Alex", canteen: "stmuv", second: "sodexo" },
      }),
    ).toEqual([]);
    expect(voteStuffed("Alex").line).toMatch(/^Alex hat/);
    expect(voteStuffed("Alex").line).not.toMatch(/\d/);
  });
});

describe("normalizeNick", () => {
  it("trims and strips digits", () => {
    expect(normalizeNick("  Sven  ")).toBe("Sven");
    expect(normalizeNick("sven2")).toBe("sven");
  });

  it("caps overall length and long words", () => {
    expect(normalizeNick("x".repeat(40)).length).toBe(12);
    expect(normalizeNick("Wabbelwackelarmigerwindhosekamer")).toBe(
      "Wabbelwackel",
    );
  });
});

describe("isValidNick", () => {
  it("requires a letter and rejects filler-only names", () => {
    expect(isValidNick("Sven")).toBe(true);
    expect(isValidNick("Mary-Jane")).toBe(true);
    expect(isValidNick("---")).toBe(false);
    expect(isValidNick("   ")).toBe(false);
    expect(isValidNick("sven2")).toBe(true);
    expect(isValidNick("")).toBe(false);
  });
});

describe("round slug", () => {
  it("meets AI-Team and ai-team in one slug", () => {
    expect(normalizeRoundCode("AI-Team")).toBe("ai-team");
    expect(normalizeRoundCode("AI Team")).toBe("ai-team");
    expect(normalizeRoundCode("ai-team")).toBe("ai-team");
    expect(normalizeRoundCode("kantine")).toBe("kantine");
    expect(normalizeRoundCode("mittags4")).toBe("mittags4");
  });

  it("rejects a date, a single character, and firebase punctuation", () => {
    expect(normalizeRoundCode("2026-09-22")).toBe("");
    expect(normalizeRoundCode("a")).toBe("");
    expect(normalizeRoundCode("foo.bar")).toBe("foobar");
    expect(normalizeRoundCode("a$b#c")).toBe("abc");
    expect(normalizeRoundCode("abcdefgh")).toBe("abcdefgh");
    expect(normalizeRoundCode("abcdefghi")).toBe("abcdefghi");
    expect(normalizeRoundCode("a".repeat(15))).toBe("");
  });

  it("rolls ten characters without 0, O, 1, or l", () => {
    expect(ROUND_ALPHABET).not.toMatch(/[01lo]/);
    expect(generateRoundCode(() => 0)).toBe("aaaaaaaaaa");
    expect(generateRoundCode(() => 0.999)).toHaveLength(10);
    expect(generateRoundCode(() => 0.999)).toMatch(
      new RegExp(`^[${ROUND_ALPHABET}]{10}$`),
    );
  });
});

describe("votesPath", () => {
  it("never falls back to the bare day", () => {
    expect(votesPath("2026-09-04")).toBe("");
    expect(votesPath("2026-09-04", "")).toBe("");
    expect(votesPath("2026-09-22", "2026-09-22")).toBe("");
  });

  it("nests under a derived round key, never plaintext", () => {
    const thursday = new Date("2026-09-03T12:00:00+02:00");
    expect(ballotDate(thursday)).toBe("2026-09-03");
    const key = "ab".repeat(32);
    expect(votesPath("2026-09-04", key)).toBe(`votes/${key}/2026-09-04`);
    expect(votesPath("2026-09-04", "ai-team")).toBe("");
  });
});

describe("thursday market", () => {
  it("offers the market only on Thursday", () => {
    expect(voteTargetIds("thursday")).toEqual([
      "stmuv",
      "sodexo",
      "bella23",
      "wochenmarkt",
    ]);
    for (const day of ["monday", "tuesday", "wednesday", "friday"]) {
      expect(voteTargetIds(day)).toEqual(["stmuv", "sodexo", "bella23"]);
    }
  });

  it("can crown the market instead of falling back to a canteen", () => {
    const names = {
      stmuv: "StMUV",
      sodexo: "Dave B",
      bella23: "Bella 23",
      wochenmarkt: "Wochenmarkt",
    };
    expect(
      countVotes({
        a: { canteen: "wochenmarkt" },
        b: { canteen: "wochenmarkt" },
        c: { canteen: "stmuv" },
      }),
    ).toMatchObject({ wochenmarkt: 2, stmuv: 1 });
    expect(
      winnerOf({ stmuv: 1, sodexo: 0, bella23: 0, wochenmarkt: 3 }, names),
    ).toEqual({ status: "lead", id: "wochenmarkt", name: "Wochenmarkt" });
    expect(
      winnerOf({ stmuv: 2, sodexo: 0, bella23: 0, wochenmarkt: 2 }, names),
    ).toEqual({ status: "tie" });
  });

  it("keeps the mark beside the Thursday banner, not inside the link", () => {
    const { document } = parseHTML(readFileSync("site/index.html", "utf8"));
    const mark = document.querySelector("#market-vote");
    expect(mark?.getAttribute("data-vote")).toBe("wochenmarkt");
    expect(mark?.closest("a")).toBeNull();
    expect(mark?.closest("#market-row")).toBeTruthy();
    const rules = JSON.parse(readFileSync("database.rules.json", "utf8")).rules;
    expect(rules.votes.$key.$child.$slot[".validate"]).toMatch(/wochenmarkt/);
    const client = readFileSync("site/voteClient.js", "utf8");
    expect(client).toMatch(/voteTargetIds\(berlinWeekday\(\)\)/);
  });
});

describe("round key", () => {
  function memoryStorage() {
    const map = new Map<string, string>();
    return {
      getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
      setItem: (key: string, value: string) => {
        map.set(key, String(value));
      },
      removeItem: (key: string) => {
        map.delete(key);
      },
    };
  }

  it("derives the same key for the same word and a different key for another word", async () => {
    const word = "aiteam";
    const first = await deriveRoundKey(word);
    const second = await deriveRoundKey(word);
    expect(first === second).toBe(true);
    expect(/^[a-f0-9]{64}$/.test(first)).toBe(true);
    expect(first === (await deriveRoundKey("otherword"))).toBe(false);
  });

  it("drops a stale cached key when the same word is saved again", async () => {
    const previous = globalThis.localStorage;
    globalThis.localStorage = memoryStorage() as unknown as Storage;
    try {
      const stale = "ab".repeat(32);
      saveRoundKeyCache("otherword", stale);
      expect(loadRoundKeyCache("otherword")).toBe(stale);
      saveRoundCode("aiteam");
      expect(loadRoundKeyCache("otherword")).toBe("");
      expect(loadRoundKeyCache("aiteam")).toBe("");
      const key = await roundKeyFor("aiteam");
      expect(key === (await deriveRoundKey("aiteam"))).toBe(true);
      expect(key === (await roundKeyFor("aiteam"))).toBe(true);
      expect(key === stale).toBe(false);
      expect(votesPath("2026-12-07", "aiteam")).toBe("");
    } finally {
      globalThis.localStorage = previous;
    }
  });
});

describe("round rules", () => {
  const rules = JSON.parse(readFileSync("database.rules.json", "utf8")).rules;

  it("rejects a plaintext round word on present and votes", () => {
    const present = rules.present.$code;
    const votes = rules.votes.$key;
    for (const rule of [
      present[".validate"],
      present.$day[".read"],
      present.$day[".write"],
      present.$day.$uid[".write"],
      votes[".validate"],
      votes.$child.$slot[".write"],
    ]) {
      expect(rule).toMatch(/\[a-f0-9\]\{64\}/);
      expect(rule).not.toMatch(/\[a-z0-9-\]\{0,22\}/);
    }
    expect(votesPath("2026-12-07", "aiteam")).toBe("");
  });

  it("writes ballots only under a round key, never on a bare date", () => {
    expect(rules.votes[".read"]).toBeUndefined();
    const key = rules.votes.$key;
    expect(key.$child.$slot[".write"]).toMatch(/a-f0-9/);
    expect(key.$child.$slot[".write"]).toMatch(/2\[0-3\]/);
    expect(key.$child.$slot[".write"]).toMatch(/auth\.uid/);
    expect(key.$child.$slot[".write"]).toMatch(/calendar/);
    expect(key.$child[".write"]).not.toMatch(/\$key == root\.child\('meta\/voteDay'\)/);
    expect(key[".write"]).toBeUndefined();
    expect(key.$child[".write"]).toMatch(/\$child < root\.child\('meta\/voteDay'\)/);
  });
});

describe("staleVoteDays", () => {
  it("keeps only the active day and drops older ISO keys", () => {
    expect(
      staleVoteDays(["2026-09-05", "2026-09-04", "2026-09-01", "meta"], "2026-09-05"),
    ).toEqual(["2026-09-04", "2026-09-01"]);
  });

  it("does not keep Friday as the weekend purge day", () => {
    const sunday = new Date("2026-09-06T12:00:00+02:00");
    expect(lastVoteDate(sunday)).toBe("2026-09-04");
    expect(berlinDate(sunday)).toBe("2026-09-06");
  });

  it("treats Friday as stale when keep-day is Sunday", () => {
    const sunday = "2026-09-06";
    expect(berlinDate(new Date("2026-09-06T12:00:00+02:00"))).toBe(sunday);
    expect(staleVoteDays(["2026-09-06", "2026-09-04", "2026-09-01"], sunday)).toEqual([
      "2026-09-04",
      "2026-09-01",
    ]);
  });
});

describe("canAcceptVote", () => {
  const full = Object.fromEntries(
    Array.from({ length: MAX_VOTERS }, (_, i) => [
      String(i),
      { uid: `uid${i}`, nick: `n${i}`, canteen: "sodexo", at: 1 },
    ]),
  );

  it("lets an existing voter change or withdraw", () => {
    expect(canAcceptVote(full, "uid0")).toBe(true);
  });

  it("blocks a new person when all seats are taken", () => {
    expect(canAcceptVote(full, "uid99")).toBe(false);
    expect(canAcceptVote(full, null)).toBe(false);
  });

  it("accepts a new ballot while seats remain", () => {
    const open = Object.fromEntries(Object.entries(full).slice(0, MAX_VOTERS - 1));
    expect(canAcceptVote(open, "uid99")).toBe(true);
  });

  it("ignores empty firebase array holes so a sparse 24-slot node is not full", () => {
    const holes: Array<VoteRecord | null> = Array.from(
      { length: MAX_VOTERS },
      () => null,
    );
    holes[0] = { uid: "a", nick: "Sven", canteen: "stmuv", at: 1 };
    expect(canAcceptVote(holes, "uid99")).toBe(true);
  });

  it("keeps Larry's full line without advertising a seat count", () => {
    expect(MAX_VOTERS).toBe(24);
    expect(voteFull().line).toMatch(/voll/);
    expect(voteFull().line).not.toMatch(/\d/);
  });
});

describe("votePhase", () => {
  const at = (clock: string) => new Date(`2026-09-22T${clock}:00+02:00`);

  it("stays open until 11:55, then reveals", () => {
    expect(votePhase(at("11:54"))).toBe("open");
    expect(votePhase(at("11:55"))).toBe("reveal");
    expect(votePhase(at("12:00"))).toBe("reveal");
  });

  it("closes on the weekend", () => {
    expect(votePhase(new Date("2026-09-26T11:00:00+02:00"))).toBe("closed");
  });

  it("counts down to noon in whole minutes", () => {
    expect(minutesUntilReveal(at("11:56"))).toBe(4);
    expect(lockLine(4)).toBe("Noch 4 Minuten.");
    expect(lockLine(1)).toBe("Noch eine Minute.");
  });

  it("lets a localhost preview freeze the berlin clock", () => {
    setNowOverride(at("12:00"));
    expect(votePhase()).toBe("reveal");
    clearNowOverride();
    expect(votePhase(at("11:54"))).toBe("open");
  });
});

describe("roundNicks", () => {
  it("lists nicknames without their canteen", () => {
    expect(
      roundNicks({
        0: { nick: "Sven", canteen: "stmuv" },
        1: { nick: "Alex", canteen: "sodexo" },
        2: { nick: "Sven", canteen: "bella23" },
      }),
    ).toEqual(["Sven", "Alex"]);
  });
});

describe("dev preview helpers", () => {
  it("gates the panel to localhost and ?dev=", () => {
    expect(isDevHost("localhost")).toBe(true);
    expect(isDevHost("lunchtime-larry.web.app")).toBe(false);
    expect(readDevQuery("?dev=1")).toBe("1");
    expect(readDevQuery("?dev=reveal")).toBe("reveal");
    expect(readDevQuery("?dev=0")).toBe(null);
    expect(readDevQuery("")).toBe(null);
  });

  it("builds a berlin noon and seeds a lead ballot", () => {
    const noon = berlinAt(12, 0, new Date("2026-09-23T08:00:00+02:00"));
    expect(votePhase(noon)).toBe("reveal");
    const lead = demoVotes("lead");
    expect(winnerOf(lead.counts, { stmuv: "StMUV", sodexo: "Dave B", bella23: "Bella 23", wochenmarkt: "Wochenmarkt" })).toMatchObject({
      status: "lead",
      id: "stmuv",
    });
    expect(demoVotes("tie").counts.stmuv).toBe(demoVotes("tie").counts.sodexo);
  });
});
