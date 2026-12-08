const test = require("node:test");
const assert = require("node:assert/strict");
const {
  generateSchedule,
  upperBound,
  scoreNight,
  progression,
  resolveRoster,
  DEFAULT_ROSTER,
  LEGACY_ROSTERS,
  equalSplit,
  defaultSplit,
  adoptSavedSplit,
  prizeAmounts,
  prizePlaces,
  prizeNames,
  recordMark
} = require("../assets/socialdarts-schedule.js");

function names(n) {
  return Array.from({ length: n }, (_, i) => "P" + String(i + 1).padStart(2, "0"));
}

function partnerMap(schedule) {
  const seen = new Map();
  for (const round of schedule.rounds) {
    for (const match of round.matches) {
      for (const pair of [match.home, match.away]) {
        const key = pair.slice().sort().join("|");
        seen.set(key, (seen.get(key) || 0) + 1);
      }
    }
  }
  return seen;
}

function replayByes(schedule, players) {
  const count = new Map(players.map((p) => [p, 0]));
  schedule.rounds.forEach((round, index) => {
    const min = Math.min(...players.map((p) => count.get(p)));
    const atMin = players.filter((p) => count.get(p) === min);
    if (atMin.length >= round.byes.length) {
      for (const bye of round.byes) {
        assert.equal(count.get(bye), min, `round ${index + 1} byed ${bye} who was not on the minimum`);
      }
    } else {
      for (const waiting of atMin) {
        assert.ok(round.byes.includes(waiting), `round ${index + 1} skipped ${waiting} who still had fewer byes`);
      }
      for (const bye of round.byes) {
        assert.ok(count.get(bye) === min || count.get(bye) === min + 1);
      }
    }
    const playing = new Set();
    for (const match of round.matches) {
      for (const name of [...match.home, ...match.away]) {
        assert.equal(playing.has(name), false, `${name} is in two matches in round ${index + 1}`);
        playing.add(name);
        assert.equal(round.byes.includes(name), false, `${name} is playing and sitting`);
      }
      assert.equal(new Set([...match.home, ...match.away]).size, 4);
    }
    assert.equal(playing.size + round.byes.length, players.length);
    assert.equal(round.byes.length, players.length % 4);
    for (const bye of round.byes) count.set(bye, count.get(bye) + 1);
    const max = Math.max(...players.map((p) => count.get(p)));
    const minNow = Math.min(...players.map((p) => count.get(p)));
    assert.ok(max - minNow <= 1, `bye counts drifted in round ${index + 1}: ${minNow}..${max}`);
  });
  return count;
}

function opponentSpread(schedule, players) {
  const opp = new Map();
  const played = new Map(players.map((p) => [p, 0]));
  for (const round of schedule.rounds) {
    for (const match of round.matches) {
      for (const name of [...match.home, ...match.away]) played.set(name, played.get(name) + 1);
      for (const a of match.home) {
        for (const b of match.away) {
          const key = [a, b].sort().join("|");
          opp.set(key, (opp.get(key) || 0) + 1);
        }
      }
    }
  }
  let worst = 0;
  let worstPair = "";
  for (const [key, n] of opp) {
    if (n > worst) {
      worst = n;
      worstPair = key;
    }
  }
  return { worst, worstPair, played };
}

const LIMITS = {
  timeLimitMs: 4000,
  restarts: 20,
  assignmentsPerBye: 8,
  nodesPerSeating: 40000,
  maxByeSets: 200
};

test("roster resolver matches Set Doubles defaults and legacy lists", () => {
  assert.deepEqual(resolveRoster(null), DEFAULT_ROSTER);
  assert.deepEqual(resolveRoster([]), DEFAULT_ROSTER);
  assert.deepEqual(resolveRoster(["not", "an", "array"].join(",")), DEFAULT_ROSTER);
  for (const old of LEGACY_ROSTERS) {
    assert.deepEqual(resolveRoster(old), DEFAULT_ROSTER);
  }
  const custom = ["Ada", "Bea", "Cal"];
  assert.deepEqual(resolveRoster(custom), custom);
  assert.notEqual(resolveRoster(custom), custom);
});

test("scoring: 3 for a win, 2 on a double, 1 otherwise, bye 0", () => {
  const schedule = {
    players: ["A", "B", "C", "D", "E"],
    rounds: [
      {
        byes: ["E"],
        matches: [{ home: ["A", "B"], away: ["C", "D"], board: 1, wave: 1 }]
      },
      {
        byes: ["A"],
        matches: [{ home: ["B", "C"], away: ["D", "E"], board: 1, wave: 1 }]
      }
    ]
  };
  const results = {
    "0:0": { winner: "home", onDouble: true },
    "1:0": { winner: "away", onDouble: false }
  };
  const rows = scoreNight(schedule, results);
  const byName = Object.fromEntries(rows.map((row) => [row.name, row]));
  assert.equal(byName.A.points, 3);
  assert.equal(byName.B.points, 3 + 1);
  assert.equal(byName.C.points, 2 + 1);
  assert.equal(byName.D.points, 2 + 3);
  assert.equal(byName.E.points, 3);
  assert.equal(byName.E.byes, 1);
  assert.equal(byName.A.byes, 1);
  assert.equal(byName.A.played, 1);
  assert.equal(byName.A.wins, 1);
  assert.equal(byName.E.played, 1);
  assert.equal(byName.B.played, 2);
  assert.ok(Math.abs(byName.B.ppg - 2) < 1e-9);
  assert.deepEqual(rows.map((row) => row.name), ["D", "B", "A", "E", "C"]);
});

test("an unfinished round does not hand out byes yet", () => {
  const schedule = {
    players: ["A", "B", "C", "D", "E"],
    rounds: [{
      byes: ["E"],
      matches: [{ home: ["A", "B"], away: ["C", "D"], board: 1, wave: 1 }]
    }]
  };
  const rows = scoreNight(schedule, {});
  assert.equal(rows.every((row) => row.byes === 0 && row.points === 0), true);
});

for (const count of [7, 8, 9, 10, 11, 12]) {
  test(`${count} players: unique partners, fair byes, full night`, () => {
    const players = names(count);
    const bound = upperBound(count);
    const expected = Math.min(10, bound);
    const started = Date.now();
    const schedule = generateSchedule(players, { rounds: 10, boards: 2, seed: 3, ...LIMITS });
    const ms = Date.now() - started;
    assert.equal(schedule.rounds.length, expected, `built ${schedule.rounds.length}, message: ${schedule.message} (${ms}ms)`);
    assert.ok(ms < 4000, `schedule took ${ms}ms`);
    const partners = partnerMap(schedule);
    for (const [pair, times] of partners) {
      assert.equal(times, 1, `${pair} partnered ${times} times`);
    }
    replayByes(schedule, players);
    const spread = opponentSpread(schedule, players);
    for (const player of players) {
      const games = spread.played.get(player);
      if (games >= 4 && count >= 8) {
        let worstForPlayer = 0;
        for (const [pair, times] of partners) void pair;
        for (const [pair, times] of opponentEntries(schedule, player)) {
          if (times > worstForPlayer) worstForPlayer = times;
        }
        assert.ok(worstForPlayer < games, `${player} faced one opponent in every game (${worstForPlayer}/${games})`);
      }
    }
    if (expected < 10) {
      assert.equal(schedule.limited, true);
      assert.match(schedule.message, /isn’t possible|isn't possible|Scheduled/);
    } else {
      assert.equal(schedule.message, null);
    }
    const boards = new Set();
    for (const round of schedule.rounds) {
      assert.ok(round.matches.length >= 1);
      for (const match of round.matches) {
        assert.ok(match.board >= 1 && match.board <= 2);
        boards.add(match.board);
        if (round.matches.length > 2) assert.ok(match.wave >= 1);
      }
    }
    assert.ok(boards.has(1));
  });
}

function opponentEntries(schedule, player) {
  const counts = new Map();
  for (const round of schedule.rounds) {
    for (const match of round.matches) {
      const home = match.home.includes(player);
      const away = match.away.includes(player);
      if (!home && !away) continue;
      const foes = home ? match.away : match.home;
      for (const foe of foes) counts.set(foe, (counts.get(foe) || 0) + 1);
    }
  }
  return counts;
}

test("several seeds stay valid for 7, 10 and 12 players", () => {
  for (const count of [7, 10, 12]) {
    for (const seed of [1, 2, 5, 11, 42]) {
      const players = names(count);
      const expected = Math.min(10, upperBound(count));
      const schedule = generateSchedule(players, { rounds: 10, boards: 3, seed, ...LIMITS });
      assert.equal(schedule.rounds.length, expected, `${count} players seed ${seed}: ${schedule.message}`);
      for (const [pair, times] of partnerMap(schedule)) assert.equal(times, 1, pair);
      replayByes(schedule, players);
    }
  }
});

test("default Bombardiers list of 15 can schedule 10 rounds", () => {
  const started = Date.now();
  const schedule = generateSchedule(DEFAULT_ROSTER, { rounds: 10, boards: 2, seed: 1, ...LIMITS });
  const ms = Date.now() - started;
  assert.equal(schedule.rounds.length, 10, schedule.message);
  assert.ok(ms < 4000, `15 players took ${ms}ms`);
  for (const [pair, times] of partnerMap(schedule)) assert.equal(times, 1, pair);
  replayByes(schedule, DEFAULT_ROSTER);
});

test("fewer than 4 players does not invent a match", () => {
  const schedule = generateSchedule(["A", "B", "C"], { rounds: 10, boards: 2, seed: 1 });
  assert.equal(schedule.rounds.length, 0);
  assert.match(schedule.message, /4 players/);
});

test("regenerate with a new seed can change the draw", () => {
  const players = names(8);
  const a = generateSchedule(players, { rounds: 7, boards: 2, seed: 1 });
  const b = generateSchedule(players, { rounds: 7, boards: 2, seed: 2 });
  assert.notEqual(JSON.stringify(a.rounds), JSON.stringify(b.rounds));
});

test("results text is ready to paste into a group chat", () => {
  const real = {
    players: ["Amy", "Bea", "Cal", "Dee"],
    rounds: [{
      byes: [],
      matches: [{ board: 1, wave: 1, home: ["Amy", "Bea"], away: ["Cal", "Dee"] }]
    }]
  };
  const { formatResultsText } = require("../assets/socialdarts-schedule.js");
  const text = formatResultsText(real, { "0:0": { winner: "home", onDouble: true } }, { dateLabel: "Wed 9 Dec 2026" });
  assert.match(text, /Bombardiers Social/);
  assert.match(text, /Wed 9 Dec 2026/);
  assert.match(text, /bye 0/);
  assert.match(text, /Amy & Bea beat Cal & Dee \(losers on a double\)/);
  assert.match(text, /pts\/game/);
});

function gamesOf(schedule) {
  const games = new Map(schedule.players.map((name) => [name, 0]));
  for (const round of schedule.rounds) {
    const playing = new Set();
    for (const match of round.matches) {
      assert.equal(new Set([...match.home, ...match.away]).size, 4);
      for (const name of [...match.home, ...match.away]) {
        assert.equal(playing.has(name), false);
        playing.add(name);
        assert.equal(round.byes.includes(name), false);
        games.set(name, games.get(name) + 1);
      }
    }
    assert.equal(playing.size + round.byes.length, schedule.players.length);
  }
  return games;
}

function assertFairSitOuts(schedule) {
  const players = schedule.players;
  const count = new Map(players.map((name) => [name, 0]));
  schedule.rounds.forEach((round, index) => {
    const min = Math.min(...players.map((name) => count.get(name)));
    const atMin = players.filter((name) => count.get(name) === min);
    if (atMin.length >= round.byes.length) {
      for (const bye of round.byes) {
        assert.equal(count.get(bye), min, `round ${index + 1} sat ${bye} ahead of someone with fewer byes`);
      }
    } else {
      for (const waiting of atMin) {
        assert.ok(round.byes.includes(waiting), `round ${index + 1} skipped ${waiting}`);
      }
      for (const bye of round.byes) {
        assert.ok(count.get(bye) === min || count.get(bye) === min + 1);
      }
    }
    for (const bye of round.byes) count.set(bye, count.get(bye) + 1);
    const max = Math.max(...players.map((name) => count.get(name)));
    const minNow = Math.min(...players.map((name) => count.get(name)));
    assert.ok(max - minNow <= 1, `bye spread ${minNow}..${max} after round ${index + 1}`);
  });
}

test("games each: 16, 17, 18 and 19 players on 4 boards", () => {
  const limits = { timeLimitMs: 4000, restarts: 8 };
  const cases = [
    { players: 16, rounds: 8, lastMatches: 4, byes: 0 },
    { players: 17, rounds: 9, lastMatches: 2, byes: 9 },
    { players: 18, rounds: 9, lastMatches: 4, byes: 2 },
    { players: 19, rounds: 10, lastMatches: 2, byes: 11 }
  ];
  for (const item of cases) {
    const players = names(item.players);
    const started = Date.now();
    const schedule = generateSchedule(players, { games: 8, boards: 4, seed: 2, ...limits });
    const ms = Date.now() - started;
    assert.equal(schedule.limited, false, `${item.players}: ${schedule.message}`);
    assert.equal(schedule.rounds.length, item.rounds, `${item.players} rounds`);
    assert.ok(ms < 4000, `${item.players} took ${ms}ms`);
    for (const [pair, times] of partnerMap(schedule)) assert.equal(times, 1, pair);
    const games = gamesOf(schedule);
    for (const player of players) assert.equal(games.get(player), 8, player);
    assertFairSitOuts(schedule);
    for (const round of schedule.rounds) {
      assert.ok(round.matches.length <= 4);
      assert.ok(round.matches.every((match) => match.board >= 1 && match.board <= 4 && match.wave === 1));
    }
    const last = schedule.rounds[schedule.rounds.length - 1];
    assert.equal(last.matches.length, item.lastMatches, `${item.players} last round`);
    assert.equal(last.byes.length, item.byes, `${item.players} last byes`);
  }
});

test("a short board count still gets everyone to the games target", () => {
  const players = names(16);
  const schedule = generateSchedule(players, { games: 4, boards: 2, seed: 1, timeLimitMs: 4000 });
  assert.equal(schedule.limited, false, schedule.message);
  assert.equal(schedule.rounds.length, 8);
  const games = gamesOf(schedule);
  for (const player of players) assert.equal(games.get(player), 4, player);
  for (const round of schedule.rounds) {
    assert.equal(round.matches.length, 2);
    assert.equal(round.byes.length, 8);
  }
  assertFairSitOuts(schedule);
  for (const [pair, times] of partnerMap(schedule)) assert.equal(times, 1, pair);
});

test("games beyond the partner cap are reported and capped", () => {
  const schedule = generateSchedule(names(5), { games: 5, boards: 2, seed: 1, timeLimitMs: 3000 });
  const games = gamesOf(schedule);
  for (const [, count] of games) assert.equal(count, 4);
  assert.equal(schedule.limited, true);
  assert.match(schedule.message, /isn.t possible/);
  assertFairSitOuts(schedule);
});

test("round-by-round points show a bye as BYE and keep a running total", () => {
  const schedule = {
    players: ["Amy", "Bea", "Cal", "Dee", "Eve"],
    rounds: [
      { byes: ["Eve"], matches: [{ home: ["Amy", "Bea"], away: ["Cal", "Dee"], board: 1, wave: 1 }] },
      { byes: ["Amy"], matches: [{ home: ["Bea", "Cal"], away: ["Dee", "Eve"], board: 1, wave: 1 }] }
    ]
  };
  const rows = progression(schedule, {
    "0:0": { winner: "home", onDouble: false }
  });
  const byName = Object.fromEntries(rows.map((row) => [row.name, row]));
  assert.equal(byName.Eve.cells[0].text, "BYE");
  assert.equal(byName.Eve.cells[0].points, 0);
  assert.equal(byName.Amy.cells[0].text, "3");
  assert.equal(byName.Cal.cells[0].text, "1");
  assert.equal(byName.Amy.cells[1].text, "BYE");
  assert.equal(byName.Bea.cells[1].text, "–");
  assert.equal(byName.Amy.total, 3);
  assert.equal(byName.Eve.total, 0);
  assert.equal(byName.Bea.total, 3);
  assert.deepEqual(rows.map((row) => row.name).slice(0, 2), ["Amy", "Bea"]);
});

test("default prize split is 40/30/15/15 and the old 25s migrate", () => {
  assert.deepEqual(defaultSplit(), { winner: 40, runner: 30, peg: 15, score: 15 });
  const amounts = prizeAmounts(100, "percent", defaultSplit());
  assert.equal(amounts.ok, true);
  assert.deepEqual(amounts.amounts, { winner: 40, runner: 30, peg: 15, score: 15 });
  const migrated = adoptSavedSplit("percent", { winner: 25, runner: 25, peg: 25, score: 25 }, false);
  assert.equal(migrated.migrated, true);
  assert.deepEqual(migrated.split, defaultSplit());
  const custom = adoptSavedSplit("percent", { winner: 50, runner: 20, peg: 20, score: 10 }, false);
  assert.equal(custom.migrated, false);
  assert.deepEqual(custom.split, { winner: 50, runner: 20, peg: 20, score: 10 });
  const chosenEven = adoptSavedSplit("percent", equalSplit("percent"), true);
  assert.equal(chosenEven.migrated, false);
  assert.deepEqual(chosenEven.split, { winner: 25, runner: 25, peg: 25, score: 25 });
  const dollarEven = adoptSavedSplit("dollars", { winner: 25, runner: 25, peg: 25, score: 25 }, false);
  assert.equal(dollarEven.splitMode, "dollars");
  assert.equal(dollarEven.migrated, false);
  assert.deepEqual(dollarEven.split, { winner: 25, runner: 25, peg: 25, score: 25 });
});

test("prize pool splits equally and warns when it does not add up", () => {
  const even = equalSplit("percent");
  assert.deepEqual(even, { winner: 25, runner: 25, peg: 25, score: 25 });
  const percents = prizeAmounts(80, "percent", even);
  assert.equal(percents.ok, true);
  assert.equal(percents.amounts.winner, 20);
  assert.equal(percents.amounts.winner + percents.amounts.runner + percents.amounts.peg + percents.amounts.score, 80);
  const odd = prizeAmounts(10, "dollars", equalSplit("dollars", 10));
  assert.equal(odd.ok, true);
  assert.equal(odd.amounts.winner + odd.amounts.runner + odd.amounts.peg + odd.amounts.score, 10);
  const bad = prizeAmounts(80, "percent", { winner: 50, runner: 50, peg: 50, score: 50 });
  assert.equal(bad.ok, false);
});

test("winner and runner-up ties, and only the highest peg is kept", () => {
  const places = prizePlaces([
    { name: "Ada", points: 10 },
    { name: "Bea", points: 10 },
    { name: "Cal", points: 6 },
    { name: "Dee", points: 6 }
  ]);
  assert.equal(prizeNames(places.winners), "Ada & Bea (tie)");
  assert.equal(prizeNames(places.runners), "Cal & Dee (tie)");
  assert.deepEqual(prizePlaces([{ name: "Ada", points: 0 }]), { winners: [], runners: [] });
  let mark = recordMark(null, "Hal", 100, false, 170).record;
  mark = recordMark(mark, "Bea", 80, false, 170).record;
  assert.deepEqual(mark, { value: 100, players: ["Hal"] });
  mark = recordMark(mark, "Gil", 100, false, 170).record;
  assert.deepEqual(mark.players, ["Hal", "Gil"]);
  const replaced = recordMark(mark, "Ada", 40, true, 170).record;
  assert.deepEqual(replaced, { value: 40, players: ["Ada"] });
  assert.match(recordMark(mark, "Ada", 200, false, 170).note, /170/);
});

test("tie break is points, then wins, then name", () => {
  const clean = {
    players: ["Mia", "Noah", "Amy", "Bea"],
    rounds: [
      { byes: [], matches: [{ home: ["Amy", "Bea"], away: ["Mia", "Noah"], board: 1, wave: 1 }] },
      { byes: [], matches: [{ home: ["Amy", "Bea"], away: ["Mia", "Noah"], board: 1, wave: 1 }] }
    ]
  };
  const results = {
    "0:0": { winner: "home", onDouble: false },
    "1:0": { winner: "away", onDouble: true }
  };
  /* Amy & Bea win the first (3 each). Mia & Noah win the second, and Amy & Bea were on a double (2 each).
     Amy 5 / 1 win, Bea 5 / 1 win, Mia 4 / 1 win, Noah 4 / 1 win.
     Same points and wins sort by name. */
  const rows = scoreNight(clean, results);
  assert.deepEqual(rows.map((row) => [row.name, row.points, row.wins]), [
    ["Amy", 5, 1],
    ["Bea", 5, 1],
    ["Mia", 4, 1],
    ["Noah", 4, 1]
  ]);
});
