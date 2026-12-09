/* Bombardiers social-night scheduler.
   Pure logic: doubles with unique partners, or singles with spread opponents.
   Fair byes either way. Works in the browser (window.SocialDartsSchedule) and in Node. */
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

  /* 5, 6 and 7 players cannot fill two doubles boards (a match needs 4).
     Singles puts a game on each board. 4 is one full doubles match, and 8 or
     more fill both boards, so those stay doubles unless the organiser switches. */
  function defaultFormat(playerCount) {
    var n = playerCount | 0;
    if (n >= 5 && n <= 7) return "singles";
    return "doubles";
  }

  /* One round-robin cycle. Odd counts bye one player; even counts sit nobody out.
     Every pair meets exactly once across the cycle. */
  function singlesCycle(n) {
    if (n % 2 === 1) {
      var rounds = [];
      for (var r = 0; r < n; r++) {
        var pairs = [];
        for (var k = 1; k <= (n - 1) / 2; k++) {
          pairs.push([(r + k) % n, (r + n - k) % n]);
        }
        rounds.push({ byes: [r], pairs: pairs });
      }
      return rounds;
    }
    return oneFactorization(n).map(function (pairs) {
      return { byes: [], pairs: pairs };
    });
  }

  /* Repeat the cycle until `target` rounds. A rotated, relabelled cycle keeps
     byes and repeat opponents within one of each other. */
  function singlesCircle(n, target, seed) {
    var rng = mulberry32(seed);
    var perm = shuffle(Array.from({ length: n }, function (_, i) { return i; }), rng);
    var cycle = singlesCycle(n);
    var start = Math.floor(rng() * cycle.length);
    var rounds = [];
    for (var r = 0; r < target; r++) {
      var item = cycle[(start + r) % cycle.length];
      var pairs = item.pairs.map(function (p) {
        var home = perm[p[0]];
        var away = perm[p[1]];
        return rng() < 0.5 ? [home, away] : [away, home];
      });
      rounds.push({
        byes: item.byes.map(function (id) { return perm[id]; }),
        pairs: shuffle(pairs, rng)
      });
    }
    return rounds;
  }

  /* Lowest-max matching. Ties follow `rank` so the draw stays stable for a seed. */
  function pairSingles(ids, opp, rank) {
    if (!ids.length) return [];
    var highest = 0;
    var i, j;
    for (i = 0; i < ids.length; i++) {
      for (j = i + 1; j < ids.length; j++) {
        if (opp[ids[i]][ids[j]] > highest) highest = opp[ids[i]][ids[j]];
      }
    }
    function search(limit) {
      var order = ids.slice().sort(function (a, b) { return rank[a] - rank[b]; });
      var used = {};
      var pairs = [];
      var nodes = 0;
      var budget = ids.length <= 8 ? 100000 : 20000;
      function rec() {
        if (++nodes > budget) return false;
        var a = -1;
        for (var k = 0; k < order.length; k++) {
          if (!used[order[k]]) { a = order[k]; break; }
        }
        if (a < 0) return true;
        used[a] = 1;
        var cands = [];
        for (var c = 0; c < order.length; c++) {
          var b = order[c];
          if (!used[b] && opp[a][b] <= limit) cands.push(b);
        }
        cands.sort(function (x, y) {
          if (opp[a][x] !== opp[a][y]) return opp[a][x] - opp[a][y];
          return rank[x] - rank[y];
        });
        for (c = 0; c < cands.length; c++) {
          used[cands[c]] = 1;
          pairs.push([a, cands[c]]);
          if (rec()) return true;
          pairs.pop();
          used[cands[c]] = 0;
          if (nodes > budget) break;
        }
        used[a] = 0;
        return false;
      }
      return rec() ? pairs : null;
    }
    for (var limit = 0; limit <= highest; limit++) {
      var found = search(limit);
      if (found) return found;
    }
    var left = ids.slice().sort(function (a, b) { return rank[a] - rank[b]; });
    var fallback = [];
    while (left.length) {
      var a = left.shift();
      var best = 0;
      var bestCost = Infinity;
      for (i = 0; i < left.length; i++) {
        var cost = opp[a][left[i]] * 1000 + rank[left[i]];
        if (cost < bestCost) { bestCost = cost; best = i; }
      }
      fallback.push([a, left[best]]);
      left.splice(best, 1);
    }
    return fallback;
  }

  function matchingCost(pairs, opp) {
    var max = 0;
    var sum = 0;
    for (var i = 0; i < pairs.length; i++) {
      var cost = opp[pairs[i][0]][pairs[i][1]];
      sum += cost;
      if (cost > max) max = cost;
    }
    return max * 1000 + sum;
  }

  /* Sit the players with the fewest byes, and among the fair choices pick the
     one whose game repeats the fewest opponents. */
  function chooseSinglesRound(n, playCount, byeCount, opp, rank) {
    var sitCount = n - playCount;
    var minBye = Infinity;
    var i;
    for (i = 0; i < n; i++) if (byeCount[i] < minBye) minBye = byeCount[i];
    var atMin = [];
    var atNext = [];
    for (i = 0; i < n; i++) {
      if (byeCount[i] === minBye) atMin.push(i);
      else if (byeCount[i] === minBye + 1) atNext.push(i);
    }
    var sitterSets;
    if (atMin.length >= sitCount) sitterSets = combinations(atMin, sitCount);
    else sitterSets = combinations(atNext, sitCount - atMin.length).map(function (extra) {
      return atMin.concat(extra);
    });
    if (!sitterSets.length) {
      var order = [];
      for (i = 0; i < n; i++) order.push(i);
      order.sort(function (a, b) {
        if (byeCount[a] !== byeCount[b]) return byeCount[a] - byeCount[b];
        return rank[a] - rank[b];
      });
      sitterSets = [order.slice(0, sitCount)];
    }
    if (sitterSets.length > 80) {
      sitterSets.sort(function (a, b) {
        var as = 0;
        var bs = 0;
        for (i = 0; i < a.length; i++) as += rank[a[i]];
        for (i = 0; i < b.length; i++) bs += rank[b[i]];
        return as - bs;
      });
      sitterSets = sitterSets.slice(0, 80);
    }
    var best = null;
    var bestKey = Infinity;
    for (var s = 0; s < sitterSets.length; s++) {
      var sit = sitterSets[s];
      var skip = {};
      for (i = 0; i < sit.length; i++) skip[sit[i]] = 1;
      var playing = [];
      for (i = 0; i < n; i++) if (!skip[i]) playing.push(i);
      var pairs = pairSingles(playing, opp, rank);
      if (!pairs || pairs.length * 2 !== playing.length) continue;
      var key = matchingCost(pairs, opp) * 10000;
      for (i = 0; i < sit.length; i++) key += rank[sit[i]];
      if (key < bestKey) {
        bestKey = key;
        best = { byes: sit.slice(), pairs: pairs };
      }
    }
    return best;
  }

  /* Games-each singles. One match per board. Byes stay fair, and opponents
     repeat only when every fair grouping would repeat one. */
  function buildSinglesGamesDraw(n, goal, maxMatches, seed, deadline) {
    var opp = emptyMatrix(n);
    var played = new Uint16Array(n);
    var byeCount = new Uint16Array(n);
    var rng = mulberry32(seed);
    var perm = shuffle(Array.from({ length: n }, function (_, i) { return i; }), rng);
    var rank = new Array(n);
    for (var i = 0; i < n; i++) rank[perm[i]] = i;
    var rounds = [];
    var slots = Math.min(maxMatches, Math.floor(n / 2)) * 2;
    var guard = 0;

    function minPlayed() {
      var min = Infinity;
      for (var p = 0; p < n; p++) if (played[p] < min) min = played[p];
      return min === Infinity ? 0 : min;
    }

    /* Prefer a full board that still pairs fresh opponents. A shorter round
       wins when the only way to fill another board is to sit two players who
       still need a game, or to repeat an opponent. */
    function pickRound() {
      var best = null;
      var bestKey = null;
      for (var play = 2; play <= slots; play += 2) {
        var chosen = chooseSinglesRound(n, play, byeCount, opp, rank);
        if (!chosen) continue;
        var extras = 0;
        for (var m = 0; m < chosen.pairs.length; m++) {
          if (played[chosen.pairs[m][0]] >= goal) extras++;
          if (played[chosen.pairs[m][1]] >= goal) extras++;
        }
        var key = [matchingCost(chosen.pairs, opp), extras, -play];
        if (!bestKey || key[0] < bestKey[0] || (key[0] === bestKey[0] && key[1] < bestKey[1])
          || (key[0] === bestKey[0] && key[1] === bestKey[1] && key[2] < bestKey[2])) {
          best = chosen;
          bestKey = key;
        }
      }
      return best;
    }

    while (minPlayed() < goal && guard++ < n * goal + 2) {
      if (Date.now() > deadline) break;
      var chosen = pickRound();
      if (!chosen) break;
      for (var m = 0; m < chosen.pairs.length; m++) {
        var a = chosen.pairs[m][0];
        var b = chosen.pairs[m][1];
        if ((rank[a] + rank[b] + rounds.length) % 2) chosen.pairs[m] = [b, a];
        opp[a][b]++;
        opp[b][a]++;
        played[a]++;
        played[b]++;
      }
      for (var s = 0; s < chosen.byes.length; s++) byeCount[chosen.byes[s]]++;
      rounds.push({ byes: chosen.byes, pairs: chosen.pairs });
    }
    return { rounds: rounds, minPlayed: minPlayed() };
  }

  function singlesMessage(n, requested, built) {
    if (n < 2) return "At least 2 players are needed for a singles match.";
    if (built >= requested) return null;
    return "Scheduled " + built + " of " + requested + " singles rounds.";
  }

  function generateSinglesSchedule(players, options) {
    options = options || {};
    var names = (players || []).slice();
    var n = names.length;
    var boards = Math.max(1, options.boards | 0 || 1);
    var seed = (options.seed == null ? 1 : options.seed) >>> 0;
    if (!seed) seed = 1;
    var cycle = n >= 2 ? (n % 2 === 0 ? n - 1 : n) : 0;

    if (options.games) {
      var games = Math.max(1, options.games | 0 || 1);
      var timeLimitMs = options.timeLimitMs == null ? 1200 : options.timeLimitMs;
      if (n < 2) {
        return {
          players: names,
          rounds: [],
          requestedRounds: 0,
          gamesEach: games,
          mode: "games",
          format: "singles",
          boards: boards,
          seed: seed,
          upperBound: 0,
          limited: true,
          message: singlesMessage(n, games, 0)
        };
      }
      var maxMatches = Math.min(boards, Math.floor(n / 2));
      var built = buildSinglesGamesDraw(n, games, maxMatches, seed, Date.now() + timeLimitMs);
      var minPlayed = built.minPlayed;
      var gameLimited = minPlayed < games;
      return {
        players: names,
        rounds: toNamedSingles(built.rounds, names, boards),
        requestedRounds: built.rounds.length,
        gamesEach: games,
        mode: "games",
        format: "singles",
        boards: boards,
        seed: seed,
        upperBound: Math.max(0, n - 1),
        limited: gameLimited,
        message: gameLimited
          ? games + " games each isn’t possible. The fewest anyone plays is " + minPlayed + "."
          : null
      };
    }

    var requested = Math.max(0, options.rounds | 0 || 0);
    if (n < 2 || requested === 0) {
      return {
        players: names,
        rounds: [],
        requestedRounds: requested,
        mode: "rounds",
        format: "singles",
        boards: boards,
        seed: seed,
        upperBound: cycle,
        limited: n < 2 && requested > 0,
        message: n < 2 && requested > 0 ? singlesMessage(n, requested, 0) : null
      };
    }
    var indexed = singlesCircle(n, requested, seed);
    return {
      players: names,
      rounds: toNamedSingles(indexed, names, boards),
      requestedRounds: requested,
      mode: "rounds",
      format: "singles",
      boards: boards,
      seed: seed,
      upperBound: cycle,
      limited: indexed.length < requested,
      message: singlesMessage(n, requested, indexed.length)
    };
  }

  function toNamedSingles(rounds, players, boards) {
    var boardCount = Math.max(1, boards | 0 || 1);
    return rounds.map(function (round) {
      return {
        byes: round.byes.map(function (idx) { return players[idx]; }),
        matches: round.pairs.map(function (pair, i) {
          return {
            board: (i % boardCount) + 1,
            wave: Math.floor(i / boardCount) + 1,
            home: [players[pair[0]]],
            away: [players[pair[1]]]
          };
        })
      };
    });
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

  /* Games-per-player: keep seating the players with the fewest games until everyone
     reaches the target, or partners run out. Board count caps matches in a round.
     Players who already have their games sit out. */
  function generateGamesSchedule(names, options) {
    var n = names.length;
    var boards = Math.max(1, options.boards | 0 || 1);
    var games = Math.max(1, options.games | 0 || 1);
    var seed = (options.seed == null ? 1 : options.seed) >>> 0;
    if (!seed) seed = 1;
    var timeLimitMs = options.timeLimitMs == null ? 1200 : options.timeLimitMs;
    var partnerCap = Math.max(0, n - 1);
    var goal = Math.min(games, partnerCap);
    var maxPlay = Math.min(boards * 4, n - (n % 4));

    function pack(indexed, minPlayed) {
      var named = indexed ? toNamed(indexed, names, boards) : [];
      var limited = minPlayed < games;
      var message = null;
      if (n < 4) message = "At least 4 players are needed for a doubles match.";
      else if (games > partnerCap && minPlayed >= partnerCap) {
        message = games + " games each isn’t possible for " + n + " players — each player only has "
          + partnerCap + " possible partners. Scheduled " + minPlayed + ".";
      } else if (minPlayed < goal) {
        message = games + " games each isn’t possible without repeating a partner. "
          + "The fewest anyone plays is " + minPlayed + ".";
      }
      return {
        players: names,
        rounds: named,
        requestedRounds: named.length,
        gamesEach: games,
        mode: "games",
        boards: boards,
        seed: seed,
        upperBound: partnerCap,
        limited: limited,
        message: message
      };
    }

    if (n < 4 || goal === 0 || maxPlay < 4) return pack(null, 0);

    if (maxPlay === n && goal <= partnerCap) {
      var direct = constructive(n, goal, seed);
      var directMin = direct && direct.length ? direct.length : 0;
      if (direct && directMin >= goal) return pack(direct, directMin);
    }

    var deadline = Date.now() + timeLimitMs;
    var best = null;
    var bestMin = -1;
    var restarts = options.restarts == null ? 10 : options.restarts;
    for (var k = 0; k < restarts; k++) {
      if (Date.now() > deadline && best) break;
      var built = buildGamesDraw(n, goal, maxPlay, boards, seed + k * 10007, deadline);
      var minPlayed = built.minPlayed;
      if (!best || minPlayed > bestMin || (minPlayed === bestMin && built.rounds.length < best.length)) {
        best = built.rounds;
        bestMin = minPlayed;
      }
      if (bestMin >= goal) break;
    }
    return pack(best, Math.max(0, bestMin));
  }

  function buildGamesDraw(n, goal, maxPlay, boards, seed, deadline) {
    var partner = emptyMatrix(n);
    var opp = emptyMatrix(n);
    var played = new Uint16Array(n);
    var byeCount = new Uint16Array(n);
    var rng = mulberry32(seed);
    var perm = shuffle(Array.from({ length: n }, function (_, i) { return i; }), rng);
    var rank = new Array(n);
    for (var i = 0; i < n; i++) rank[perm[i]] = i;
    var rounds = [];
    var guard = 0;
    var ceiling = n * goal + 2;

    function ordered() {
      var ids = [];
      for (var p = 0; p < n; p++) ids.push(p);
      ids.sort(function (a, b) {
        if (played[a] !== played[b]) return played[a] - played[b];
        if (byeCount[a] !== byeCount[b]) return byeCount[a] - byeCount[b];
        return rank[a] - rank[b];
      });
      return ids;
    }

    while (guard++ < ceiling) {
      if (Date.now() > deadline) break;
      var needy = 0;
      var minNow = Infinity;
      for (i = 0; i < n; i++) {
        if (played[i] < minNow) minNow = played[i];
        if (played[i] < goal) needy++;
      }
      if (!needy || minNow >= goal) break;
      var playCount = Math.min(maxPlay, needy - (needy % 4));
      var fillers = false;
      if (playCount < 4) {
        if (!needy) break;
        playCount = 4;
        fillers = true;
      }
      var pool = ordered();
      var chosen = null;
      var tries = 0;
      var seen = {};
      while (tries < 40 && !chosen) {
        tries++;
        var playing;
        if (!fillers) {
          playing = [];
          for (var s = 0; s < pool.length && playing.length < playCount; s++) {
            if (played[pool[s]] < goal) playing.push(pool[s]);
          }
          if (playing.length < playCount) break;
        } else {
          var need = [];
          var done = [];
          for (s = 0; s < pool.length; s++) {
            if (played[pool[s]] < goal) need.push(pool[s]);
            else done.push(pool[s]);
          }
          if (need.length + done.length < 4) break;
          playing = need.concat(done).slice(0, 4);
        }
        var key = playing.slice().sort(function (a, b) { return a - b; }).join(",");
        if (seen[key]) {
          if (pool.length > playCount) pool.push(pool.splice(playCount - 1, 1)[0]);
          else break;
          continue;
        }
        seen[key] = 1;
        var seatings = collectSeatings(playing, partner, opp, rng, 1, 6000);
        if (seatings.length) {
          chosen = { playing: playing, tables: seatings[0].tables };
          break;
        }
        /* Swap a marginal player with the next person on the same games and byes, so the sit-out stays fair. */
        var edge = playing[playing.length - 1];
        var swapped = false;
        for (s = playCount; s < pool.length; s++) {
          var alt = pool[s];
          if (played[alt] !== played[edge] || byeCount[alt] !== byeCount[edge]) continue;
          var tmp = pool[playCount - 1];
          pool[playCount - 1] = pool[s];
          pool[s] = tmp;
          swapped = true;
          break;
        }
        if (!swapped) break;
      }
      if (!chosen) break;
      var inGame = {};
      for (s = 0; s < chosen.playing.length; s++) inGame[chosen.playing[s]] = 1;
      var byes = [];
      for (s = 0; s < n; s++) if (!inGame[s]) byes.push(s);
      commitTables(chosen.tables, partner, opp, true);
      for (s = 0; s < chosen.playing.length; s++) played[chosen.playing[s]]++;
      for (s = 0; s < byes.length; s++) byeCount[byes[s]]++;
      rounds.push({ byes: byes, tables: chosen.tables });
    }

    var minPlayed = Infinity;
    for (i = 0; i < n; i++) if (played[i] < minPlayed) minPlayed = played[i];
    if (minPlayed === Infinity) minPlayed = 0;
    return { rounds: rounds, minPlayed: minPlayed };
  }

  function generateSchedule(players, options) {
    options = options || {};
    if (options.format === "singles") return generateSinglesSchedule(players, options);
    var names = (players || []).slice();
    if (options.games) return generateGamesSchedule(names, options);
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
        mode: "rounds",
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
      mode: "rounds",
      boards: boards,
      seed: seed,
      upperBound: bound,
      limited: built < requested,
      message: limitMessage(requested, built, bound, n)
    };
  }

  /* Round-by-round points. A bye is 0. An unscored game is not in the total yet. */
  function progression(schedule, results) {
    results = results || {};
    var players = (schedule && schedule.players) || [];
    var byName = {};
    players.forEach(function (name) {
      byName[name] = { name: name, cells: [], total: 0 };
    });
    (schedule.rounds || []).forEach(function (round, rIndex) {
      var cell = {};
      round.matches.forEach(function (match, mIndex) {
        var result = results[rIndex + ":" + mIndex];
        var scored = result && (result.winner === "home" || result.winner === "away");
        var names = match.home.concat(match.away);
        names.forEach(function (name) {
          if (!scored) {
            cell[name] = { text: "–", points: null };
            return;
          }
          var winners = result.winner === "home" ? match.home : match.away;
          var won = winners.indexOf(name) !== -1;
          var pts = won ? 3 : (result.onDouble ? 2 : 1);
          cell[name] = { text: String(pts), points: pts };
        });
      });
      (round.byes || []).forEach(function (name) {
        cell[name] = { text: "BYE", points: 0 };
      });
      players.forEach(function (name) {
        var item = cell[name] || { text: "–", points: null };
        if (!byName[name]) return;
        byName[name].cells.push(item);
        if (item.points != null) byName[name].total += item.points;
      });
    });
    var order = scoreNight(schedule, results).map(function (row) { return row.name; });
    return order.map(function (name) { return byName[name]; }).filter(Boolean);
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
    var singlesNight = schedule && schedule.format === "singles";
    lines.push("Bombardiers Social");
    var kind = singlesNight ? "601 singles, double out" : "601, double out";
    lines.push(meta.dateLabel ? meta.dateLabel + " · " + kind : kind);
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
        var note = result.onDouble
          ? (singlesNight ? " (loser on a double)" : " (losers on a double)")
          : "";
        lines.push(board + ": " + winners + " beat " + losers + note);
      });
      if (round.byes.length) lines.push("Byes: " + round.byes.join(", "));
    });
    return lines.join("\n");
  }

  function matchIndex(round, match) {
    return round.matches.indexOf(match);
  }

  var PRIZE_KEYS = ["winner", "runner", "peg", "score"];

  function money(value) {
    var n = Number(value);
    if (!isFinite(n)) return 0;
    return Math.round(n * 100) / 100;
  }

  var DEFAULT_PERCENT_SPLIT = { winner: 40, runner: 30, peg: 15, score: 15 };
  var LEGACY_EVEN_SPLIT = { winner: 25, runner: 25, peg: 25, score: 25 };

  function copySplit(split) {
    return {
      winner: money(split.winner),
      runner: money(split.runner),
      peg: money(split.peg),
      score: money(split.score)
    };
  }

  function sameSplit(a, b) {
    return PRIZE_KEYS.every(function (key) { return money(a[key]) === money(b[key]); });
  }

  function defaultSplit() {
    return copySplit(DEFAULT_PERCENT_SPLIT);
  }

  /* Old nights saved the first default, 25% each, with no splitChosen flag.
     An organiser who later picks Equal split sets splitChosen, so a reload keeps 25s. */
  function adoptSavedSplit(splitMode, split, splitChosen) {
    var mode = splitMode === "dollars" ? "dollars" : "percent";
    if (!split || typeof split !== "object") {
      return { splitMode: "percent", split: defaultSplit(), migrated: false };
    }
    var cleaned = {};
    PRIZE_KEYS.forEach(function (key) {
      var value = Number(split[key]);
      cleaned[key] = isFinite(value) && value >= 0 ? money(value) : 0;
    });
    if (splitChosen) return { splitMode: mode, split: cleaned, migrated: false };
    if (mode === "percent" && sameSplit(cleaned, LEGACY_EVEN_SPLIT)) {
      return { splitMode: "percent", split: defaultSplit(), migrated: true };
    }
    return { splitMode: mode, split: cleaned, migrated: false };
  }

  function equalSplit(mode, pool) {
    if (mode === "dollars") {
      var cents = Math.round(money(pool) * 100);
      var base = Math.floor(cents / 4);
      var extra = cents - base * 4;
      var out = {};
      PRIZE_KEYS.forEach(function (key, i) {
        out[key] = (base + (i < extra ? 1 : 0)) / 100;
      });
      return out;
    }
    return { winner: 25, runner: 25, peg: 25, score: 25 };
  }

  function prizeAmounts(pool, mode, split) {
    split = split || {};
    var sum = 0;
    PRIZE_KEYS.forEach(function (key) { sum += Number(split[key]) || 0; });
    sum = money(sum);
    var amounts = {};
    if (mode === "dollars") {
      PRIZE_KEYS.forEach(function (key) { amounts[key] = money(split[key] || 0); });
      return {
        ok: Math.abs(sum - money(pool)) < 0.02,
        sum: sum,
        target: money(pool),
        amounts: amounts,
        mode: "dollars"
      };
    }
    PRIZE_KEYS.forEach(function (key) {
      amounts[key] = money(money(pool) * (Number(split[key]) || 0) / 100);
    });
    var cents = PRIZE_KEYS.reduce(function (total, key) { return total + Math.round(amounts[key] * 100); }, 0);
    var poolCents = Math.round(money(pool) * 100);
    amounts.score = money(amounts.score + (poolCents - cents) / 100);
    return {
      ok: Math.abs(sum - 100) < 0.05,
      sum: sum,
      target: 100,
      amounts: amounts,
      mode: "percent"
    };
  }

  function prizePlaces(rows) {
    var scored = (rows || []).filter(function (row) { return row.points > 0; });
    if (!scored.length) return { winners: [], runners: [] };
    var top = scored[0].points;
    var winners = scored.filter(function (row) { return row.points === top; });
    var rest = scored.filter(function (row) { return row.points !== top; });
    var runners = [];
    if (rest.length) {
      var next = rest[0].points;
      runners = rest.filter(function (row) { return row.points === next; });
    }
    return { winners: winners, runners: runners };
  }

  function prizeNames(rows) {
    var names = (rows || []).map(function (row) { return row.name || row; });
    if (!names.length) return "—";
    if (names.length === 1) return names[0];
    return names.join(" & ") + " (tie)";
  }

  function recordMark(current, player, value, replace, maxValue) {
    var n = Math.round(Number(value));
    if (!player || !isFinite(n) || n <= 0) return { record: current || null, note: "Enter a player and a number." };
    if (maxValue && n > maxValue) return { record: current || null, note: "The highest is " + maxValue + "." };
    if (!current || replace) return { record: { value: n, players: [player] }, note: "" };
    if (n > current.value) return { record: { value: n, players: [player] }, note: "" };
    if (n === current.value) {
      var players = current.players.slice();
      if (players.indexOf(player) === -1) players.push(player);
      return { record: { value: n, players: players }, note: players.length > 1 ? "Tie for the lead." : "" };
    }
    return { record: current, note: "That's under the current " + current.value + "." };
  }

  return {
    DEFAULT_ROSTER: DEFAULT_ROSTER,
    LEGACY_ROSTERS: LEGACY_ROSTERS,
    resolveRoster: resolveRoster,
    upperBound: upperBound,
    defaultFormat: defaultFormat,
    generateSchedule: generateSchedule,
    scoreNight: scoreNight,
    progression: progression,
    formatResultsText: formatResultsText,
    money: money,
    defaultSplit: defaultSplit,
    adoptSavedSplit: adoptSavedSplit,
    equalSplit: equalSplit,
    prizeAmounts: prizeAmounts,
    prizePlaces: prizePlaces,
    prizeNames: prizeNames,
    recordMark: recordMark
  };
});
