/* Bombardiers social-night scheduler.
   Pure logic: unique partners, fair byes, opponent spread.
   Works in the browser (window.SocialDartsSchedule) and in Node. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SocialDartsSchedule = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var DEFAULT_ROSTER = [
    "BurwoodSpare", "Darren", "Dean", "Debby", "Elton", "Gabor", "Grant",
    "James Covell", "Kailen", "Liam", "Mark", "Neil", "Nick", "Paul", "Wayne"
  ];

  /* Old lists Set Doubles still recognises and replaces with the current default. */
  var LEGACY_ROSTERS = [
    ["BurwoodSpare", "Darren", "Dean", "Debby", "Elton", "Gabor", "Grant", "James Covell", "Kalien", "Liam", "Mark", "Neil", "Nick", "Paul", "Wayne"],
    ["BurwoodSpare", "Darren", "Dean", "Debby", "Elton", "Gabor", "Grant", "Kalien", "Liam", "Mark", "Neil", "Nick", "Paul", "Wayne"],
    ["BurwoodSpare", "Darren", "Dean", "Debby", "Elton", "Gabor", "Grant", "Kalien", "Liam", "Mark", "Neil", "Nick", "Wayne"],
    ["Ben", "BurwoodSpare", "Darren", "Dean", "Debby", "Elton", "Gabor", "Grant", "Kalien", "Liam", "Mark", "Neil", "Patrick", "Wayne"],
    ["Ben", "BurwoodSpare", "Darren", "Dean", "Debby", "Elton", "Gabor", "Grant", "Kalien", "Liam", "Mark", "Neil", "Nick Foulds", "Patrick", "Wayne"],
    ["Ben", "BurwoodSpare", "Darren", "Dean", "Debby", "Elton", "Gabor", "Grant", "Kalien", "Liam", "Mark", "Neil", "Nick", "Patrick", "Wayne"]
  ];

  function resolveRoster(stored) {
    if (!Array.isArray(stored) || !stored.length) return DEFAULT_ROSTER.slice();
    if (!stored.every(function (x) { return typeof x === "string"; })) return DEFAULT_ROSTER.slice();
    var key = JSON.stringify(stored);
    for (var i = 0; i < LEGACY_ROSTERS.length; i++) {
      if (JSON.stringify(LEGACY_ROSTERS[i]) === key) return DEFAULT_ROSTER.slice();
    }
    return stored.slice();
  }

  function upperBound(n) {
    if (n < 4) return 0;
    var playing = n - (n % 4);
    if (playing < 4) return 0;
    return Math.floor((n * (n - 1)) / playing);
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(list, rng) {
    var arr = list.slice();
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function combinations(arr, k) {
    var out = [];
    if (k === 0) return [[]];
    if (k > arr.length) return out;
    var chosen = [];
    function rec(start) {
      if (chosen.length === k) {
        out.push(chosen.slice());
        return;
      }
      for (var i = start; i <= arr.length - (k - chosen.length); i++) {
        chosen.push(arr[i]);
        rec(i + 1);
        chosen.pop();
      }
    }
    rec(0);
    return out;
  }

  function emptyMatrix(n) {
    var m = new Array(n);
    for (var i = 0; i < n; i++) m[i] = new Uint8Array(n);
    return m;
  }

  function crossCost(a, b, c, d, opp) {
    return opp[a][c] + opp[a][d] + opp[b][c] + opp[b][d];
  }

  function addCross(a, b, c, d, opp, delta) {
    opp[a][c] += delta; opp[c][a] += delta;
    opp[a][d] += delta; opp[d][a] += delta;
    opp[b][c] += delta; opp[c][b] += delta;
    opp[b][d] += delta; opp[d][b] += delta;
  }

  function markPair(partner, a, b, bit) {
    partner[a][b] = bit;
    partner[b][a] = bit;
  }

  /* Bye sets that never give someone an extra sit-out while a less-used player is still waiting. */
  function fairByeSets(n, byeCount, byeSize) {
    if (byeSize === 0) return [[]];
    var min = Infinity;
    var i;
    for (i = 0; i < n; i++) if (byeCount[i] < min) min = byeCount[i];
    var mins = [];
    var next = [];
    for (i = 0; i < n; i++) {
      if (byeCount[i] === min) mins.push(i);
      else if (byeCount[i] === min + 1) next.push(i);
    }
    if (mins.length >= byeSize) return combinations(mins, byeSize);
    var need = byeSize - mins.length;
    return combinations(next, need).map(function (extra) { return mins.concat(extra); });
  }

  function byePreference(combo, lastBye, order) {
    var score = 0;
    for (var i = 0; i < combo.length; i++) {
      var p = combo[i];
      var recent = lastBye[p] < 0 ? -100 : lastBye[p];
      score += recent * 20 + order[p];
    }
    return score;
  }

  /* First low-cost way to seat `playing` into doubles without reusing a partner. */
  function collectSeatings(playing, partner, opp, rng, limit, nodeBudget) {
    var found = [];
    var nodes = 0;
    var anchorOrder = playing.slice();
    function rec(left, acc, cost) {
      if (found.length >= limit || nodes > nodeBudget) return;
      nodes++;
      if (!left.length) {
        found.push({ tables: acc.map(function (t) { return t.slice(); }), cost: cost });
        return;
      }
      var anchor = left[0];
      var mates = [];
      for (var i = 1; i < left.length; i++) {
        if (!partner[anchor][left[i]]) mates.push(left[i]);
      }
      var mateKey = new Map();
      for (i = 0; i < mates.length; i++) mateKey.set(mates[i], rng());
      mates.sort(function (a, b) { return mateKey.get(a) - mateKey.get(b); });
      for (var m = 0; m < mates.length; m++) {
        if (found.length >= limit || nodes > nodeBudget) return;
        var mate = mates[m];
        var rest = [];
        for (i = 1; i < left.length; i++) if (left[i] !== mate) rest.push(left[i]);
        var opps = [];
        for (var a = 0; a < rest.length; a++) {
          for (var b = a + 1; b < rest.length; b++) {
            if (partner[rest[a]][rest[b]]) continue;
            opps.push([rest[a], rest[b], crossCost(anchor, mate, rest[a], rest[b], opp)]);
          }
        }
        var oppKey = new Map();
        for (i = 0; i < opps.length; i++) oppKey.set(opps[i][0] + "," + opps[i][1], rng());
        opps.sort(function (p, q) {
          return p[2] - q[2] || oppKey.get(p[0] + "," + p[1]) - oppKey.get(q[0] + "," + q[1]);
        });
        for (var o = 0; o < opps.length; o++) {
          if (found.length >= limit || nodes > nodeBudget) return;
          var o1 = opps[o][0];
          var o2 = opps[o][1];
          var next = [];
          for (i = 0; i < rest.length; i++) if (rest[i] !== o1 && rest[i] !== o2) next.push(rest[i]);
          next.sort(function (x, y) { return x - y; });
          acc.push([anchor, mate, o1, o2]);
          rec(next, acc, cost + opps[o][2]);
          acc.pop();
        }
      }
    }
    var start = anchorOrder.slice().sort(function (a, b) { return a - b; });
    rec(start, [], 0);
    found.sort(function (a, b) { return a.cost - b.cost; });
    return found;
  }

  function commitTables(tables, partner, opp, on) {
    var bit = on ? 1 : 0;
    var delta = on ? 1 : -1;
    for (var i = 0; i < tables.length; i++) {
      var t = tables[i];
      markPair(partner, t[0], t[1], bit);
      markPair(partner, t[2], t[3], bit);
      addCross(t[0], t[1], t[2], t[3], opp, delta);
    }
  }

  function searchSchedule(n, target, seed, limits) {
    var byeSize = n % 4;
    var partner = emptyMatrix(n);
    var opp = emptyMatrix(n);
    var byeCount = new Uint16Array(n);
    var lastBye = new Int16Array(n);
    for (var i = 0; i < n; i++) lastBye[i] = -1;
    var rng = mulberry32(seed);
    var order = shuffle(Array.from({ length: n }, function (_, idx) { return idx; }), rng);
    var rank = new Array(n);
    for (i = 0; i < n; i++) rank[order[i]] = i;
    var rounds = [];
    var nodes = { n: 0 };
    var deadline = Date.now() + (limits.timeLimitMs || 800);

    function search(r) {
      if (r === target) return true;
      if (Date.now() > deadline) return false;
      var sets = fairByeSets(n, byeCount, byeSize);
      sets.sort(function (a, b) {
        return byePreference(a, lastBye, rank) - byePreference(b, lastBye, rank);
      });
      var cap = limits.maxByeSets || sets.length;
      if (sets.length > cap) sets = sets.slice(0, cap);
      for (var s = 0; s < sets.length; s++) {
        if (Date.now() > deadline) return false;
        var byes = sets[s];
        var playing = [];
        var skip = new Uint8Array(n);
        for (i = 0; i < byes.length; i++) skip[byes[i]] = 1;
        for (i = 0; i < n; i++) if (!skip[i]) playing.push(i);
        var seatings = collectSeatings(
          playing, partner, opp, rng,
          limits.assignmentsPerBye || 4,
          limits.nodesPerSeating || 20000
        );
        nodes.n += 1;
        for (var a = 0; a < seatings.length; a++) {
          var tables = seatings[a].tables;
          commitTables(tables, partner, opp, true);
          for (i = 0; i < byes.length; i++) {
            byeCount[byes[i]]++;
            lastBye[byes[i]] = r;
          }
          rounds.push({ byes: byes.slice(), tables: tables });
          if (search(r + 1)) return true;
          rounds.pop();
          for (i = 0; i < byes.length; i++) {
            byeCount[byes[i]]--;
            /* lastBye is only a heuristic; restoring exactly is unnecessary for correctness
               of the fair-bye rule, which uses byeCount. Restore a cheap approximation. */
          }
          restoreLastBye(lastBye, rounds, n);
          commitTables(tables, partner, opp, false);
          if (Date.now() > deadline) return false;
        }
      }
      return false;
    }

    var ok = search(0);
    return ok ? rounds : null;
  }

  function restoreLastBye(lastBye, rounds, n) {
    for (var i = 0; i < n; i++) lastBye[i] = -1;
    for (var r = 0; r < rounds.length; r++) {
      var byes = rounds[r].byes;
      for (var b = 0; b < byes.length; b++) lastBye[byes[b]] = r;
    }
  }

  /* Even-player 1-factorization. n must be even. Each pair meets as partners at most once. */
  function oneFactorization(n) {
    var rounds = [];
    var m = n - 1;
    for (var r = 0; r < m; r++) {
      var pairs = [[m, r]];
      for (var k = 1; k < n / 2; k++) {
        var a = (r + k) % m;
        var b = (r - k + m) % m;
        pairs.push([a, b]);
      }
      rounds.push(pairs);
    }
    return rounds;
  }

  /* Odd-player near-1-factorization: one bye each round, every pair partners exactly once. */
  function nearOneFactorization(n) {
    var rounds = [];
    for (var r = 0; r < n; r++) {
      var pairs = [];
      for (var k = 1; k <= (n - 1) / 2; k++) {
        pairs.push([(r + k) % n, (r + n - k) % n]);
      }
      rounds.push({ bye: r, pairs: pairs });
    }
    return rounds;
  }

  function bestGrouping(pairs, opp, rng) {
    var best = null;
    var bestKey = Infinity;
    function rec(remaining, acc, cost, maxCost) {
      if (!remaining.length) {
        var key = maxCost * 1000 + cost + rng();
        if (key < bestKey) {
          bestKey = key;
          best = acc.map(function (t) { return t.slice(); });
        }
        return;
      }
      var a = remaining[0];
      for (var i = 1; i < remaining.length; i++) {
        var b = remaining[i];
        var c = crossCost(a[0], a[1], b[0], b[1], opp);
        var next = [];
        for (var j = 1; j < remaining.length; j++) if (j !== i) next.push(remaining[j]);
        acc.push([a, b]);
        rec(next, acc, cost + c, Math.max(maxCost, c));
        acc.pop();
      }
    }
    rec(pairs, [], 0, 0);
    return best;
  }

  function applyGrouping(grouped, opp) {
    for (var i = 0; i < grouped.length; i++) {
      var a = grouped[i][0];
      var b = grouped[i][1];
      addCross(a[0], a[1], b[0], b[1], opp, 1);
    }
  }

  function constructive(n, target, seed) {
    var rng = mulberry32(seed);
    var perm = shuffle(Array.from({ length: n }, function (_, i) { return i; }), rng);
    var opp = emptyMatrix(n);
    var rounds = [];

    if (n % 4 === 0) {
      var factors = oneFactorization(n);
      var start = Math.floor(rng() * factors.length);
      var ordered = factors.slice(start).concat(factors.slice(0, start));
      var use = Math.min(target, ordered.length);
      for (var r = 0; r < use; r++) {
        var pairs = ordered[r].map(function (p) { return [perm[p[0]], perm[p[1]]]; });
        /* Shuffle pair order so tie-breaks vary, then group for opponent spread. */
        pairs = shuffle(pairs, rng);
        var grouped = bestGrouping(pairs, opp, rng);
        applyGrouping(grouped, opp);
        rounds.push({
          byes: [],
          tables: grouped.map(function (g) { return [g[0][0], g[0][1], g[1][0], g[1][1]]; })
        });
      }
      return rounds;
    }

    if (n % 4 === 1) {
      var near = nearOneFactorization(n);
      var startN = Math.floor(rng() * near.length);
      var orderedN = near.slice(startN).concat(near.slice(0, startN));
      var useN = Math.min(target, orderedN.length);
      for (var r2 = 0; r2 < useN; r2++) {
        var item = orderedN[r2];
        var pairsN = shuffle(item.pairs.map(function (p) { return [perm[p[0]], perm[p[1]]]; }), rng);
        var groupedN = bestGrouping(pairsN, opp, rng);
        applyGrouping(groupedN, opp);
        rounds.push({
          byes: [perm[item.bye]],
          tables: groupedN.map(function (g) { return [g[0][0], g[0][1], g[1][0], g[1][1]]; })
        });
      }
      return rounds;
    }

    return null;
  }

  /* n = 4k+2 or 4k+3: pad with ghost players up to a multiple of 4 and read real tables off a 1-factorization.
     Ghost partners (and, when one ghost remains, one real pair chosen to sit with them) are the byes.
     This is instant and hits every requested length up to the construction length. */
  function ghostSchedule(n, target, seed) {
    var byeSize = n % 4;
    if (byeSize === 0 || byeSize === 1) return null;
    var ghosts = 4 - byeSize; /* 2 when byeSize is 2, 1 when byeSize is 3 */
    var N = n + ghosts;
    var rng = mulberry32(seed ^ 0x9e3779b9);
    var factors = oneFactorization(N);
    var start = Math.floor(rng() * factors.length);
    var ordered = factors.slice(start).concat(factors.slice(0, start));
    var perm = shuffle(Array.from({ length: n }, function (_, i) { return i; }), rng);

    /* Map factorization ids: 0..n-1 are real (through perm), n..N-1 are ghosts. */
    function isGhost(id) { return id >= n; }
    function realOf(id) { return perm[id]; }

    var byeCount = new Uint16Array(n);
    var lastBye = new Int16Array(n);
    for (var i = 0; i < n; i++) lastBye[i] = -1;
    var rank = new Array(n);
    for (i = 0; i < n; i++) rank[perm[i]] = i;
    var opp = emptyMatrix(n);
    var partnerUsed = emptyMatrix(n);
    var rounds = [];
    var unused = ordered.slice();

    function fair(byes) {
      if (byes.length !== byeSize) return false;
      var min = Infinity;
      for (var p = 0; p < n; p++) if (byeCount[p] < min) min = byeCount[p];
      var atMin = 0;
      for (p = 0; p < n; p++) if (byeCount[p] === min) atMin++;
      var fromMin = 0;
      var seen = {};
      for (var b = 0; b < byes.length; b++) {
        if (seen[byes[b]]) return false;
        seen[byes[b]] = 1;
        if (byeCount[byes[b]] === min) fromMin++;
        else if (byeCount[byes[b]] !== min + 1) return false;
      }
      if (atMin >= byeSize) return fromMin === byeSize;
      return fromMin === atMin;
    }

    while (rounds.length < target && unused.length) {
      var best = null;
      var bestScore = Infinity;
      var bestIdx = -1;
      for (var f = 0; f < unused.length; f++) {
        var parsed = parseGhostRound(unused[f], n, ghosts, realOf, isGhost);
        if (!parsed) continue;
        /* Choose which real pair sits out when one ghost needs company. */
        var byeOptions = byeChoices(parsed, byeSize);
        for (var c = 0; c < byeOptions.length; c++) {
          var choice = byeOptions[c];
          if (!partnersFree(choice.play, partnerUsed)) continue;
          if (!fair(choice.byes)) continue;
          var score = byePreference(choice.byes, lastBye, rank) * 10 + choice.byes.length;
          /* Prefer using a round sooner if its byes are the waiting players. */
          score += f * 0.001;
          if (score < bestScore) {
            bestScore = score;
            best = { pairs: parsed.pairs, byes: choice.byes, play: choice.play };
            bestIdx = f;
          }
        }
      }
      if (!best) break;
      unused.splice(bestIdx, 1);
      var playPairs = shuffle(best.play, rng);
      var grouped = bestGrouping(playPairs, opp, rng);
      applyGrouping(grouped, opp);
      for (var t = 0; t < grouped.length; t++) {
        markPair(partnerUsed, grouped[t][0][0], grouped[t][0][1], 1);
        markPair(partnerUsed, grouped[t][1][0], grouped[t][1][1], 1);
      }
      var roundIndex = rounds.length;
      for (var b = 0; b < best.byes.length; b++) {
        byeCount[best.byes[b]]++;
        lastBye[best.byes[b]] = roundIndex;
      }
      rounds.push({
        byes: best.byes.slice(),
        tables: grouped.map(function (g) { return [g[0][0], g[0][1], g[1][0], g[1][1]]; })
      });
    }
    return rounds.length ? rounds : null;
  }

  function partnersFree(pairs, partnerUsed) {
    for (var i = 0; i < pairs.length; i++) {
      if (partnerUsed[pairs[i][0]][pairs[i][1]]) return false;
    }
    return true;
  }

  function parseGhostRound(pairs, n, ghosts, realOf, isGhost) {
    var realPairs = [];
    var ghostReals = [];
    var ghostGhost = 0;
    for (var i = 0; i < pairs.length; i++) {
      var a = pairs[i][0];
      var b = pairs[i][1];
      var ga = isGhost(a);
      var gb = isGhost(b);
      if (ga && gb) ghostGhost++;
      else if (ga && !gb) ghostReals.push(realOf(b));
      else if (gb && !ga) ghostReals.push(realOf(a));
      else realPairs.push([realOf(a), realOf(b)]);
    }
    if (ghosts === 2) {
      if (ghostGhost) return null; /* the two ghosts sat together; no use */
      if (ghostReals.length !== 2) return null;
      return { pairs: realPairs, forced: ghostReals };
    }
    /* one ghost */
    if (ghostReals.length !== 1) return null;
    return { pairs: realPairs, forced: ghostReals };
  }

  function byeChoices(parsed, byeSize) {
    if (byeSize === 2) {
      return [{ byes: parsed.forced.slice(), play: parsed.pairs.slice() }];
    }
    /* byeSize 3: forced real, plus one real pair that sits the ghost's table out. */
    var out = [];
    for (var i = 0; i < parsed.pairs.length; i++) {
      var sit = parsed.pairs[i];
      var byes = parsed.forced.concat(sit);
      var play = [];
      for (var j = 0; j < parsed.pairs.length; j++) if (j !== i) play.push(parsed.pairs[j]);
      out.push({ byes: byes, play: play });
    }
    return out;
  }

  function toNamed(rounds, players, boards) {
    var boardCount = Math.max(1, boards | 0 || 1);
    return rounds.map(function (round) {
      var matches = round.tables.map(function (t, i) {
        return {
          board: (i % boardCount) + 1,
          wave: Math.floor(i / boardCount) + 1,
          home: [players[t[0]], players[t[1]]],
          away: [players[t[2]], players[t[3]]]
        };
      });
      return {
        byes: round.byes.map(function (idx) { return players[idx]; }),
        matches: matches
      };
    });
  }

  function limitMessage(requested, built, bound, n) {
    if (n < 4) return "At least 4 players are needed for a doubles match.";
    if (built >= requested) return null;
    if (built >= bound && bound < requested) {
      return requested + " rounds isn’t possible for " + n + " players if nobody partners the same person twice. "
        + "Scheduled " + built + " — the most this group allows.";
    }
    if (built < requested) {
      return "Scheduled " + built + " of " + requested + " rounds without repeating a partner. "
        + "Regenerate to try another draw, or shorten the night.";
    }
    return null;
  }

  function generateSchedule(players, options) {
    options = options || {};
    var names = (players || []).slice();
    var requested = Math.max(0, options.rounds | 0 || 0);
    var boards = Math.max(1, options.boards | 0 || 1);
    var seed = (options.seed == null ? 1 : options.seed) >>> 0;
    if (!seed) seed = 1;
    var n = names.length;
    var bound = upperBound(n);
    var target = Math.min(requested, bound);

    if (n < 4 || target === 0) {
      return {
        players: names,
        rounds: [],
        requestedRounds: requested,
        boards: boards,
        seed: seed,
        upperBound: bound,
        limited: requested > bound,
        message: limitMessage(requested, 0, bound, n)
      };
    }

    var limits = {
      timeLimitMs: options.timeLimitMs == null ? 700 : options.timeLimitMs,
      assignmentsPerBye: options.assignmentsPerBye || 6,
      nodesPerSeating: options.nodesPerSeating || 25000,
      maxByeSets: options.maxByeSets || 80,
      restarts: options.restarts == null ? 12 : options.restarts
    };

    var indexed = null;
    if (n % 4 === 0 || n % 4 === 1) {
      indexed = constructive(n, target, seed);
    } else {
      indexed = ghostSchedule(n, target, seed);
      if (!indexed || indexed.length < target) {
        var best = indexed;
        var restarts = limits.restarts;
        for (var k = 0; k < restarts; k++) {
          var found = searchSchedule(n, target, seed + k * 10007, limits);
          if (found && (!best || found.length > best.length)) best = found;
          if (best && best.length >= target) break;
        }
        indexed = best;
      }
    }

    var built = indexed ? indexed.length : 0;
    var named = indexed ? toNamed(indexed, names, boards) : [];
    return {
      players: names,
      rounds: named,
      requestedRounds: requested,
      boards: boards,
      seed: seed,
      upperBound: bound,
      limited: built < requested,
      message: limitMessage(requested, built, bound, n)
    };
  }

  /* Points: win 3, loss on a double 2, other loss 1, bye 0.
     Byes count once every match in that round has a result. */
  function scoreNight(schedule, results) {
    results = results || {};
    var players = (schedule && schedule.players) || [];
    var stats = {};
    players.forEach(function (name) {
      stats[name] = { name: name, points: 0, played: 0, wins: 0, byes: 0 };
    });

    function resultFor(round, index) {
      var key = roundKey(schedule.rounds.indexOf(round), index);
      return results[key];
    }

    (schedule.rounds || []).forEach(function (round, rIndex) {
      round.matches.forEach(function (match, mIndex) {
        var result = results[rIndex + ":" + mIndex];
        if (!result || (result.winner !== "home" && result.winner !== "away")) return;
        var winners = result.winner === "home" ? match.home : match.away;
        var losers = result.winner === "home" ? match.away : match.home;
        var losePts = result.onDouble ? 2 : 1;
        winners.forEach(function (name) {
          if (!stats[name]) return;
          stats[name].points += 3;
          stats[name].played += 1;
          stats[name].wins += 1;
        });
        losers.forEach(function (name) {
          if (!stats[name]) return;
          stats[name].points += losePts;
          stats[name].played += 1;
        });
      });
      var done = round.matches.every(function (match, mIndex) {
        var result = results[rIndex + ":" + mIndex];
        return result && (result.winner === "home" || result.winner === "away");
      });
      if (done) {
        round.byes.forEach(function (name) {
          if (stats[name]) stats[name].byes += 1;
        });
      }
    });

    return Object.keys(stats).map(function (name) {
      var row = stats[name];
      row.ppg = row.played ? row.points / row.played : null;
      return row;
    }).sort(function (a, b) {
      if (b.points !== a.points) return b.points - a.points;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return a.name.localeCompare(b.name);
    });
  }

  function roundKey(r, m) { return r + ":" + m; }

  function formatResultsText(schedule, results, meta) {
    meta = meta || {};
    var lines = [];
    lines.push("Bombardiers Social");
    if (meta.dateLabel) lines.push(meta.dateLabel + " · 601, double out");
    else lines.push("601, double out");
    lines.push("Win 3 · loss on a double 2 · other loss 1 · bye 0");
    lines.push("");
    var rows = scoreNight(schedule, results);
    if (!rows.length) {
      lines.push("No players.");
    } else {
      rows.forEach(function (row, i) {
        var ppg = row.ppg == null ? "–" : row.ppg.toFixed(2);
        lines.push(
          (i + 1) + ". " + row.name + " — " + row.points + " pts · "
          + row.played + " played · " + row.wins + " wins · "
          + row.byes + (row.byes === 1 ? " bye" : " byes")
          + " · " + ppg + " pts/game"
        );
      });
    }
    (schedule.rounds || []).forEach(function (round, r) {
      lines.push("");
      lines.push("Round " + (r + 1));
      round.matches.forEach(function (match) {
        var result = (results || {})[r + ":" + matchIndex(round, match)];
        var board = "Board " + match.board + (match.wave > 1 ? " (game " + match.wave + ")" : "");
        var home = match.home.join(" & ");
        var away = match.away.join(" & ");
        if (!result || (result.winner !== "home" && result.winner !== "away")) {
          lines.push(board + ": " + home + " vs " + away + " — not played");
          return;
        }
        var winners = (result.winner === "home" ? match.home : match.away).join(" & ");
        var losers = (result.winner === "home" ? match.away : match.home).join(" & ");
        var note = result.onDouble ? " (losers on a double)" : "";
        lines.push(board + ": " + winners + " beat " + losers + note);
      });
      if (round.byes.length) lines.push("Byes: " + round.byes.join(", "));
    });
    return lines.join("\n");
  }

  function matchIndex(round, match) {
    return round.matches.indexOf(match);
  }

  return {
    DEFAULT_ROSTER: DEFAULT_ROSTER,
    LEGACY_ROSTERS: LEGACY_ROSTERS,
    resolveRoster: resolveRoster,
    upperBound: upperBound,
    generateSchedule: generateSchedule,
    scoreNight: scoreNight,
    formatResultsText: formatResultsText
  };
});
