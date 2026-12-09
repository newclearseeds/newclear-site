/* Bombardiers social night. Shares the Set Doubles roster (localStorage "darts_players"). */
(function () {
  var SCHED = window.SocialDartsSchedule;
  var NIGHT_KEY = "bombardiers_social_night";
  var PLAYERS_KEY = "darts_players";
  var THEME_KEY = "darts_dark_mode";
  var root = document.getElementById("root");

  var modal = null;
  var copyNote = "";
  var prizeNote = "";

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function todayISO() {
    var d = new Date();
    var z = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate());
  }

  function dateLabel(iso) {
    var parts = String(iso || "").split("-").map(Number);
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return iso || "";
    var dt = new Date(parts[0], parts[1] - 1, parts[2]);
    try {
      return dt.toLocaleDateString("en-AU", {
        weekday: "short", day: "numeric", month: "short", year: "numeric"
      });
    } catch (e) {
      return iso;
    }
  }

  function loadRoster() {
    try {
      var raw = localStorage.getItem(PLAYERS_KEY);
      return SCHED.resolveRoster(raw ? JSON.parse(raw) : null);
    } catch (e) {
      return SCHED.resolveRoster(null);
    }
  }

  function clamp(n, min, max, fallback) {
    if (!isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  }

  function clampMoney(n, min, max, fallback) {
    var value = Number(n);
    if (!isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, SCHED.money(value)));
  }

  function cleanMark(mark, maxValue) {
    if (!mark || typeof mark !== "object") return null;
    var value = Math.round(Number(mark.value));
    var players = Array.isArray(mark.players)
      ? mark.players.filter(function (name) { return typeof name === "string" && name.trim(); })
      : [];
    if (!isFinite(value) || value <= 0 || value > maxValue || !players.length) return null;
    return { value: value, players: players };
  }

  function blankState(roster) {
    return {
      version: 1,
      date: todayISO(),
      roundsRequested: 10,
      scheduleMode: "rounds",
      gamesEach: 8,
      formatMode: "auto",
      boards: 2,
      selected: roster.slice(),
      guests: [],
      seed: 1,
      schedule: null,
      results: {},
      roundFocus: 0,
      entryFee: 5,
      splitMode: "percent",
      split: SCHED.defaultSplit(),
      splitChosen: false,
      unpaid: [],
      peg: null,
      highScore: null
    };
  }

  function sanitiseState(data, roster) {
    var base = blankState(roster);
    if (!data || data.version !== 1) return base;
    base.date = typeof data.date === "string" && data.date ? data.date : base.date;
    base.roundsRequested = clamp(data.roundsRequested, 1, 30, 10);
    base.scheduleMode = data.scheduleMode === "games" ? "games" : "rounds";
    base.gamesEach = clamp(data.gamesEach, 1, 30, 8);
    base.boards = clamp(data.boards, 1, 8, 2);
    if (data.formatMode === "auto" || data.formatMode === "doubles" || data.formatMode === "singles") {
      base.formatMode = data.formatMode;
    } else if (data.schedule && Array.isArray(data.schedule.rounds)) {
      /* A night saved before the switch is doubles. Keep that choice so opening
         it does not ask for a new draw just because 5–7 players now default to singles. */
      base.formatMode = data.schedule.format === "singles" ? "singles" : "doubles";
    } else {
      base.formatMode = "auto";
    }
    base.selected = Array.isArray(data.selected)
      ? data.selected.filter(function (name) { return typeof name === "string"; })
      : base.selected;
    base.guests = Array.isArray(data.guests)
      ? data.guests.filter(function (name) { return typeof name === "string" && name.trim(); }).map(function (name) { return name.trim(); })
      : [];
    base.seed = (data.seed >>> 0) || 1;
    if (data.schedule && Array.isArray(data.schedule.rounds) && Array.isArray(data.schedule.players)) {
      base.schedule = data.schedule;
    }
    base.results = data.results && typeof data.results === "object" ? data.results : {};
    base.roundFocus = clamp(data.roundFocus, 0, 40, 0);
    base.entryFee = clampMoney(data.entryFee, 0, 500, 5);
    var adopted = SCHED.adoptSavedSplit(data.splitMode, data.split, data.splitChosen === true);
    base.splitMode = adopted.splitMode;
    base.split = adopted.split;
    base.splitChosen = data.splitChosen === true || adopted.migrated;
    base._migratedSplit = adopted.migrated;
    base.unpaid = Array.isArray(data.unpaid)
      ? data.unpaid.filter(function (name) { return typeof name === "string" && name.trim(); })
      : [];
    base.peg = cleanMark(data.peg, 170);
    base.highScore = cleanMark(data.highScore, 180);
    return base;
  }

  function loadState(roster) {
    try {
      var raw = localStorage.getItem(NIGHT_KEY);
      if (!raw) return blankState(roster);
      return sanitiseState(JSON.parse(raw), roster);
    } catch (e) {
      return blankState(roster);
    }
  }

  var state = loadState(loadRoster());
  if (state._migratedSplit) {
    delete state._migratedSplit;
    try { localStorage.setItem(NIGHT_KEY, JSON.stringify(state)); } catch (e) { /* private mode */ }
  }

  function save() {
    try {
      localStorage.setItem(NIGHT_KEY, JSON.stringify(state));
    } catch (e) { /* private mode */ }
  }

  function isDark() {
    return document.documentElement.classList.contains("dark");
  }

  function presentNames() {
    var roster = loadRoster();
    var picked = {};
    state.selected.forEach(function (name) { picked[name] = 1; });
    var names = roster.filter(function (name) { return picked[name]; });
    state.guests.forEach(function (guest) {
      var exists = names.some(function (name) { return name.toLowerCase() === guest.toLowerCase(); });
      if (!exists) names.push(guest);
    });
    return names;
  }

  function formatMoney(value) {
    return "$" + SCHED.money(value).toFixed(2);
  }

  function prizeSnapshot(rows) {
    var present = presentNames();
    var unpaid = {};
    state.unpaid.forEach(function (name) { unpaid[name] = 1; });
    var paid = present.filter(function (name) { return !unpaid[name]; });
    var pool = SCHED.money(state.entryFee * paid.length);
    var split = SCHED.prizeAmounts(pool, state.splitMode, state.split);
    var places = SCHED.prizePlaces(rows || []);
    return { present: present, paid: paid, pool: pool, split: split, places: places };
  }

  function markLabel(mark) {
    if (!mark || !mark.players || !mark.players.length) return "—";
    var names = SCHED.prizeNames(mark.players);
    return names + " " + mark.value;
  }

  function prizePlain(rows) {
    var snap = prizeSnapshot(rows);
    var lines = [];
    lines.push("Prizes");
    lines.push("Entry " + formatMoney(state.entryFee) + " · " + snap.paid.length + " paid · pool " + formatMoney(snap.pool));
    if (!snap.split.ok) lines.push("Split does not add up to the pool.");
    lines.push("Winner: " + SCHED.prizeNames(snap.places.winners) + " · " + formatMoney(snap.split.amounts.winner));
    lines.push("Runner-up: " + SCHED.prizeNames(snap.places.runners) + " · " + formatMoney(snap.split.amounts.runner));
    lines.push("Highest peg: " + markLabel(state.peg) + " · " + formatMoney(snap.split.amounts.peg));
    lines.push("Highest score: " + markLabel(state.highScore) + " · " + formatMoney(snap.split.amounts.score));
    var skipped = snap.present.filter(function (name) { return snap.paid.indexOf(name) === -1; });
    if (skipped.length) lines.push("Didn't pay: " + skipped.join(", "));
    return lines.join("\n");
  }

  function sameSet(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    var seen = {};
    b.forEach(function (name) { seen[name] = 1; });
    return a.every(function (name) { return seen[name]; });
  }

  function effectiveFormat(count) {
    if (state.formatMode === "singles" || state.formatMode === "doubles") return state.formatMode;
    return SCHED.defaultFormat(count);
  }

  function drawIsStale() {
    if (!state.schedule) return false;
    if (!sameSet(presentNames(), state.schedule.players || [])) return true;
    var drawn = state.schedule.format === "singles" ? "singles" : "doubles";
    if (drawn !== effectiveFormat(presentNames().length)) return true;
    var mode = state.schedule.mode || "rounds";
    if ((state.scheduleMode || "rounds") !== mode) return true;
    if (mode === "games") {
      return (state.gamesEach | 0) !== (state.schedule.gamesEach | 0)
        || (state.boards | 0) !== (state.schedule.boards | 0);
    }
    return (state.roundsRequested | 0) !== (state.schedule.requestedRounds | 0);
  }

  function resultCount() {
    var n = 0;
    Object.keys(state.results).forEach(function (key) {
      var result = state.results[key];
      if (result && (result.winner === "home" || result.winner === "away")) n++;
    });
    return n;
  }

  function matchCount(schedule) {
    var n = 0;
    (schedule.rounds || []).forEach(function (round) { n += round.matches.length; });
    return n;
  }

  function relabel(schedule, boards) {
    var count = Math.max(1, boards | 0);
    var next = {
      players: schedule.players,
      rounds: schedule.rounds.map(function (round) {
        return {
          byes: round.byes.slice(),
          matches: round.matches.map(function (match, i) {
            return {
              home: match.home.slice(),
              away: match.away.slice(),
              board: (i % count) + 1,
              wave: Math.floor(i / count) + 1
            };
          })
        };
      }),
      requestedRounds: schedule.requestedRounds,
      mode: schedule.mode || "rounds",
      gamesEach: schedule.gamesEach,
      boards: count,
      seed: schedule.seed,
      upperBound: schedule.upperBound,
      limited: schedule.limited,
      message: schedule.message
    };
    if (schedule.format) next.format = schedule.format;
    return next;
  }

  function boardLabel(round, match) {
    var multi = round.matches.some(function (item) { return item.wave > 1; });
    var label = "Board " + match.board;
    return multi ? label + " · game " + match.wave : label;
  }

  function focusedRound() {
    if (!state.schedule || !state.schedule.rounds.length) return 0;
    var max = state.schedule.rounds.length - 1;
    var focus = state.roundFocus | 0;
    if (focus < 0 || focus > max) return 0;
    return focus;
  }

  var boardMode = /(?:^|[?&])view=board(?:&|$)/.test(location.search);

  function renderBoard() {
    var schedule = state.schedule;
    var scored = schedule ? SCHED.scoreNight(schedule, state.results) : [];
    var prog = schedule && schedule.rounds ? SCHED.progression(schedule, state.results) : [];
    var stats = {};
    scored.forEach(function (row) { stats[row.name] = row; });
    var done = schedule ? resultCount() : 0;
    var matchTotal = schedule ? matchCount(schedule) : 0;
    var roundCount = schedule && schedule.rounds ? schedule.rounds.length : 0;
    var latest = -1;
    if (schedule) {
      schedule.rounds.forEach(function (round, r) {
        var any = round.matches.some(function (_, m) {
          var result = state.results[r + ":" + m];
          return result && (result.winner === "home" || result.winner === "away");
        });
        if (any) latest = r;
      });
    }
    var players = Math.max(prog.length, 1);
    var roundHeads = "";
    for (var r = 0; r < roundCount; r++) {
      roundHeads += '<th class="rnd' + (r === latest ? " latest" : "") + '">R' + (r + 1) + "</th>";
    }
    var body = prog.map(function (row, i) {
      var info = stats[row.name] || { played: 0, wins: 0, byes: 0, ppg: null };
      var ppg = info.ppg == null ? "–" : info.ppg.toFixed(1);
      var cells = (row.cells || []).map(function (cell, c) {
        var kind = cell.text === "BYE" ? "bye" : (cell.points == null ? "pending" : "num");
        var shown = kind === "pending" ? "–" : cell.text;
        return '<td class="' + kind + (c === latest ? " latest" : "") + '">' + esc(shown) + "</td>";
      }).join("");
      return '<tr' + (i === 0 ? ' class="leader"' : "") + ">"
        + '<td class="pos">' + (i + 1) + "</td>"
        + '<th class="player">' + esc(row.name) + "</th>"
        + cells
        + '<td class="total">' + row.total + "</td>"
        + '<td class="stat">' + info.played + "</td>"
        + '<td class="stat">' + info.wins + "</td>"
        + '<td class="stat">' + info.byes + "</td>"
        + '<td class="stat ppg">' + ppg + "</td>"
        + "</tr>";
    }).join("");
    var sheet = prog.length
      ? '<div class="sheet-wrap"><table class="sheet">'
        + "<colgroup>"
        + '<col class="c-pos"><col class="c-player">'
        + roundHeads.replace(/<th class="rnd( latest)?">R\d+<\/th>/g, '<col class="c-rnd">')
        + '<col class="c-total"><col class="c-stat"><col class="c-stat"><col class="c-stat"><col class="c-ppg">'
        + "</colgroup>"
        + "<thead><tr>"
        + "<th>Pos</th><th class=\"player\">Player</th>"
        + roundHeads
        + '<th class="total">Total</th><th class="stat">P</th><th class="stat">W</th><th class="stat">Bye</th><th class="stat">/G</th>'
        + "</tr></thead><tbody>" + body + "</tbody></table></div>"
      : '<p class="tv-empty">No draw yet. Generate the night on the scoring screen.</p>';
    document.documentElement.classList.add("tv-mode");
    root.innerHTML = ''
      + '<div class="tv">'
      + '<header class="tv-head">'
      + '<div class="tv-title"><span class="tv-kicker">Bombardiers social'
      + (schedule && schedule.format === "singles" ? " · singles" : "") + "</span>"
      + "<h1>" + esc(dateLabel(state.date) || "Social night") + "</h1></div>"
      + '<div class="tv-actions">'
      + '<span class="tv-count">' + (matchTotal ? done + "/" + matchTotal + " scored" : "Waiting for a draw") + "</span>"
      + '<button type="button" data-action="fullscreen">Full screen</button>'
      + '<a href="socialdarts.html">Scoring</a>'
      + "</div></header>"
      + tvPrizeStrip(scored)
      + sheet
      + "</div>";
    var tv = root.querySelector(".tv");
    if (tv) {
      tv.style.setProperty("--players", String(players));
      tv.style.setProperty("--rounds", String(Math.max(roundCount, 1)));
    }
  }

  function tvPrizeStrip(rows) {
    var snap = prizeSnapshot(rows);
    var bits = [
      ["Pool", formatMoney(snap.pool), ""],
      ["Winner", SCHED.prizeNames(snap.places.winners), formatMoney(snap.split.amounts.winner)],
      ["Runner-up", SCHED.prizeNames(snap.places.runners), formatMoney(snap.split.amounts.runner)],
      ["Peg", markLabel(state.peg), formatMoney(snap.split.amounts.peg)],
      ["Score", markLabel(state.highScore), formatMoney(snap.split.amounts.score)]
    ];
    return '<div class="tv-prizes' + (snap.split.ok ? "" : " warn") + '">'
      + bits.map(function (bit) {
        return '<span class="tv-prize"><em>' + bit[0] + "</em> " + esc(bit[1])
          + (bit[2] ? " <b>" + bit[2] + "</b>" : "") + "</span>";
      }).join("")
      + (snap.split.ok ? "" : '<span class="tv-prize warn-text">Split doesn’t match</span>')
      + "</div>";
  }

  function render() {
    if (boardMode) {
      renderBoard();
      return;
    }
    var y = window.scrollY;
    var active = document.activeElement;
    var isField = active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName);
    var id = isField ? active.id : "";
    var start = isField ? active.selectionStart : null;
    var end = isField ? active.selectionEnd : null;
    root.innerHTML = view();
    if (id) {
      var el = document.getElementById(id);
      if (el) {
        el.focus();
        if (start != null && el.setSelectionRange) {
          try { el.setSelectionRange(start, end); } catch (e) { /* number inputs */ }
        }
      }
    }
    window.scrollTo(0, y);
  }

  function view() {
    var roster = loadRoster();
    var present = presentNames();
    var rows = state.schedule ? SCHED.scoreNight(state.schedule, state.results) : [];
    var dark = isDark();
    return ''
      + '<div class="min-h-screen bg-gray-50 p-4 md:p-8">'
      + '<div class="social-page space-y-4">'
      + header(dark)
      + rulesCard()
      + playersCard(roster, present)
      + settingsCard(present)
      + prizesCard(rows)
      + banners()
      + (state.schedule && state.schedule.rounds.length ? scoreStrip(rows) : "")
      + roundCard()
      + leaderboardCard(rows)
      + progressionCard()
      + actionsCard()
      + printSheet(rows)
      + modalView()
      + "</div></div>";
  }

  function header(dark) {
    return ''
      + '<header class="social-header">'
      + '<div class="flex flex-col md:flex-row md:items-center md:justify-between gap-3">'
      + '<div class="association-brand">'
      + '<img class="association-logo" src="assets/balmain-darts-logo.png" alt="Balmain and Districts Amateur Darts Association tiger logo">'
      + "<div>"
      + '<div class="association-name">Balmain &amp; Districts Amateur Darts Association</div>'
      + '<h1>Social Night</h1>'
      + '<p class="social-kicker">' + (effectiveFormat(presentNames().length) === "singles"
        ? "Bombardiers · 601 singles, double out"
        : "Bombardiers · 601, double out") + "</p>"
      + "</div></div>"
      + '<div class="flex flex-wrap items-center gap-2 no-print">'
      + '<a class="main-site-link px-3 py-2 rounded-2xl border" href="index.html">← Newclear</a>'
      + '<a class="main-site-link px-3 py-2 rounded-2xl border" href="setdoubles.html">Set Doubles</a>'
      + '<button type="button" class="px-3 py-2 rounded-2xl border" data-action="theme" aria-pressed="' + (dark ? "true" : "false") + '">'
      + (dark ? "☀ Light" : "☾ Dark")
      + "</button></div></div>"
      + '<a class="big-screen-btn no-print" href="socialdarts.html?view=board" target="social-board" rel="noopener">Big screen leaderboard</a>'
      + "</header>";
  }

  function rulesCard() {
    var singles = effectiveFormat(presentNames().length) === "singles";
    var lede = singles
      ? "Everyone plays singles. Each match is one player against another, and opponents change through the night. Several boards can run at once. A bye is only there so the numbers work, and it scores nothing."
      : "Everyone plays doubles. Partners rotate, and nobody pairs with the same person twice. Several boards can run at once. A bye is only there so the numbers work, and it scores nothing.";
    return ''
      + '<section class="card">'
      + '<h2>' + esc(dateLabel(state.date) || "Tonight") + "</h2>"
      + '<p class="lede">' + lede + "</p>"
      + '<div class="rules" aria-label="Scoring">'
      + '<span class="rule-chip">' + (singles ? "Singles" : "Doubles") + "</span>"
      + '<span class="rule-chip">Win 3</span>'
      + '<span class="rule-chip">Loss on a double 2</span>'
      + '<span class="rule-chip">Other loss 1</span>'
      + '<span class="rule-chip">Bye 0</span>'
      + "</div></section>";
  }

  function playersCard(roster, present) {
    var guestChips = state.guests.map(function (guest) {
      return '<button type="button" class="chip" data-action="remove-guest" data-name="' + esc(guest) + '">'
        + esc(guest) + " ×</button>";
    }).join("");
    var checks = roster.map(function (name) {
      var on = state.selected.indexOf(name) !== -1;
      return '<label class="check-row"><input type="checkbox" data-action="toggle-player" data-name="'
        + esc(name) + '"' + (on ? " checked" : "") + "> " + esc(name) + "</label>";
    }).join("");
    return ''
      + '<section class="card no-print">'
      + '<div class="row-between"><h2>Who’s here</h2><span class="count-pill">' + present.length + " tonight</span></div>"
      + '<p class="hint">Same names as Set Doubles on this device. <a href="setdoubles.html">Edit the saved list there</a>. Untick anyone who isn’t in.</p>'
      + '<div class="text-actions">'
      + '<button type="button" class="secondary" data-action="select-all">Tick all</button>'
      + '<button type="button" class="secondary" data-action="select-none">Untick all</button>'
      + "</div>"
      + '<div class="player-list">' + checks + "</div>"
      + '<form class="guest-form" data-action="add-guest">'
      + '<label class="sr-only" for="guest-name">Guest name</label>'
      + '<input id="guest-name" name="guest" maxlength="40" placeholder="Add a guest" autocomplete="off" enterkeyhint="done">'
      + '<button type="submit">Add guest</button>'
      + "</form>"
      + (guestChips ? '<div class="chips">' + guestChips + "</div>" : "")
      + "</section>";
  }

  function settingsCard(present) {
    var label = state.schedule && state.schedule.rounds.length ? "Regenerate draw" : "Generate draw";
    var gamesMode = state.scheduleMode === "games";
    var format = effectiveFormat(present.length);
    var singles = format === "singles";
    var auto = SCHED.defaultFormat(present.length);
    var minPlayers = singles ? 2 : 4;
    var lengthField = gamesMode
      ? '<div class="field"><label for="games-each">Games each</label>'
        + '<input id="games-each" type="number" inputmode="numeric" min="1" max="30" value="' + esc(state.gamesEach) + '"></div>'
      : '<div class="field"><label for="rounds">Rounds</label>'
        + '<input id="rounds" type="number" inputmode="numeric" min="1" max="30" value="' + esc(state.roundsRequested) + '"></div>';
    var hint = gamesMode
      ? (singles
        ? "Everyone plays this many games. Extra rounds cover byes and a short board count. Opponents repeat only when a fresh one isn’t free. "
        : "Everyone plays this many games. Extra rounds cover byes and a short board count. Partners still never repeat. ")
      : (singles
        ? "Default is 10 rounds. Each round is one leg of 601 per player, or a bye when the numbers are odd. "
        : "Default is 10 rounds. Each round is one leg of 601 per player, or a bye when the numbers aren’t a multiple of 4. ");
    var formatHint = format === auto
      ? "5, 6 or 7 players start as singles, so a second board isn’t left empty. 8 or more stay doubles."
      : "Switched by hand for this night. The default for " + present.length + " is " + auto + ".";
    return ''
      + '<section class="card no-print">'
      + '<h2>The night</h2>'
      + '<div class="text-actions" role="group" aria-label="Doubles or singles">'
      + '<button type="button" class="secondary' + (singles ? "" : " is-on") + '" data-action="format" data-format="doubles" aria-pressed="' + (singles ? "false" : "true") + '">Doubles</button>'
      + '<button type="button" class="secondary' + (singles ? " is-on" : "") + '" data-action="format" data-format="singles" aria-pressed="' + (singles ? "true" : "false") + '">Singles</button>'
      + "</div>"
      + '<p class="hint">' + formatHint + "</p>"
      + '<div class="text-actions" role="group" aria-label="How to build the night">'
      + '<button type="button" class="secondary' + (gamesMode ? "" : " is-on") + '" data-action="mode" data-mode="rounds" aria-pressed="' + (gamesMode ? "false" : "true") + '">By rounds</button>'
      + '<button type="button" class="secondary' + (gamesMode ? " is-on" : "") + '" data-action="mode" data-mode="games" aria-pressed="' + (gamesMode ? "true" : "false") + '">Games each</button>'
      + "</div>"
      + '<div class="fields">'
      + '<div class="field"><label for="night-date">Date</label>'
      + '<input id="night-date" type="date" value="' + esc(state.date) + '"></div>'
      + lengthField
      + '<div class="field"><label for="boards">Boards</label>'
      + '<input id="boards" type="number" inputmode="numeric" min="1" max="8" value="' + esc(state.boards) + '"></div>'
      + "</div>"
      + '<button type="button" class="primary-block" data-action="generate"' + (present.length < minPlayers ? " disabled" : "") + ">"
      + label + "</button>"
      + '<p class="hint spaced">' + hint
      + present.length + (present.length === 1 ? " player is" : " players are") + " ticked.</p>"
      + "</section>";
  }

  function prizesCard(rows) {
    var snap = prizeSnapshot(rows);
    var dollars = state.splitMode === "dollars";
    var unit = dollars ? "$" : "%";
    var fields = [
      ["winner", "Winner"],
      ["runner", "Runner-up"],
      ["peg", "Highest peg"],
      ["score", "Highest score"]
    ].map(function (item) {
      return '<div class="field"><label for="split-' + item[0] + '">' + item[1] + " (" + unit + ")</label>"
        + '<input id="split-' + item[0] + '" type="number" inputmode="decimal" min="0" step="0.01" value="'
        + esc(state.split[item[0]]) + '"></div>';
    }).join("");
    var warn = snap.split.ok ? "" : '<p class="banner" role="status">The split adds up to '
      + (dollars ? formatMoney(snap.split.sum) : SCHED.money(snap.split.sum) + "%")
      + " and needs to match " + (dollars ? formatMoney(snap.pool) : "100%") + ".</p>";
    var unpaid = snap.present.map(function (name) {
      var on = state.unpaid.indexOf(name) !== -1;
      return '<label class="unpaid"><input type="checkbox" data-action="unpaid" data-name="' + esc(name) + '"'
        + (on ? " checked" : "") + "> " + esc(name) + "</label>";
    }).join("");
    var options = snap.present.map(function (name) {
      return '<option value="' + esc(name) + '">' + esc(name) + "</option>";
    }).join("");
    return ''
      + '<section class="card" id="prizes">'
      + "<h2>Prizes</h2>"
      + '<div class="fields">'
      + '<div class="field"><label for="entry-fee">Entry fee</label>'
      + '<input id="entry-fee" type="number" inputmode="decimal" min="0" step="0.01" value="' + esc(state.entryFee) + '"></div>'
      + '<div class="field"><label>Pool</label><p class="pool-total">' + formatMoney(snap.pool) + "</p>"
      + '<p class="hint flat">' + snap.paid.length + " of " + snap.present.length + " paid</p></div>"
      + "</div>"
      + '<div class="text-actions" role="group" aria-label="How to split the pool">'
      + '<button type="button" class="secondary' + (dollars ? "" : " is-on") + '" data-action="prize-mode" data-mode="percent" aria-pressed="' + (dollars ? "false" : "true") + '">Percent</button>'
      + '<button type="button" class="secondary' + (dollars ? " is-on" : "") + '" data-action="prize-mode" data-mode="dollars" aria-pressed="' + (dollars ? "true" : "false") + '">Dollars</button>'
      + '<button type="button" class="secondary" data-action="prize-equal">Equal split</button>'
      + '<button type="button" class="secondary" data-action="prize-default">Default 40/30/15/15</button>'
      + "</div>"
      + '<div class="prize-grid">' + fields + "</div>"
      + warn
      + '<div class="prize-holders">'
      + prizeHolder("Winner", SCHED.prizeNames(snap.places.winners), snap.split.amounts.winner)
      + prizeHolder("Runner-up", SCHED.prizeNames(snap.places.runners), snap.split.amounts.runner)
      + prizeHolder("Highest peg", markLabel(state.peg), snap.split.amounts.peg)
      + prizeHolder("Highest score", markLabel(state.highScore), snap.split.amounts.score)
      + "</div>"
      + '<p class="hint">Winner and runner-up follow the leaderboard. Same points are a tie. Tick anyone who didn’t pay.</p>'
      + (unpaid ? '<div class="unpaid-list">' + unpaid + "</div>" : "")
      + markForm("peg", "Highest peg", "Checkout", state.peg, options, 170)
      + markForm("score", "Highest score", "3-dart score", state.highScore, options, 180)
      + (prizeNote ? '<p class="hint" role="status">' + esc(prizeNote) + "</p>" : "")
      + "</section>";
  }

  function prizeHolder(label, who, amount) {
    return '<div class="prize-hold"><span>' + label + '</span><strong>' + esc(who) + "</strong><b>" + formatMoney(amount) + "</b></div>";
  }

  function markForm(kind, title, fieldLabel, current, options, maxValue) {
    return ''
      + '<form class="mark-form" data-action="prize-form" data-kind="' + kind + '">'
      + '<p class="hint flat">' + title + (current ? " is " + esc(markLabel(current)) + "." : " is not set.") + " Up to " + maxValue + ".</p>"
      + '<div class="guest-form">'
      + '<input id="' + kind + '-value" type="number" inputmode="numeric" min="1" max="' + maxValue + '" step="1" placeholder="' + esc(fieldLabel) + '" aria-label="' + esc(fieldLabel) + '">'
      + '<select id="' + kind + '-player" aria-label="' + title + ' player">'
      + '<option value="">Player</option>' + options + "</select>"
      + '<button type="submit" data-replace="0">Record</button>'
      + '<button type="submit" class="secondary" data-replace="1">Replace</button>'
      + '<button type="button" class="secondary" data-action="prize-clear" data-kind="' + kind + '">Clear</button>'
      + "</div></form>";
  }

  function banners() {
    var html = "";
    if (state.schedule && state.schedule.message) {
      html += '<div class="banner" role="status">' + esc(state.schedule.message) + "</div>";
    }
    if (drawIsStale()) {
      html += '<div class="banner quiet" role="status">Who’s here, or the night settings, have changed. Regenerate to build a new draw. Scores stay until you do.</div>';
    }
    var format = effectiveFormat(presentNames().length);
    var minPlayers = format === "singles" ? 2 : 4;
    if (!state.schedule && presentNames().length < minPlayers) {
      html += format === "singles"
        ? '<div class="banner quiet">Tick at least 2 players to make a singles match.</div>'
        : '<div class="banner quiet">Tick at least 4 players to make a doubles match.</div>';
    }
    return html;
  }

  function scoreStrip(rows) {
    var schedule = state.schedule;
    var done = resultCount();
    var total = matchCount(schedule);
    var top = rows.slice(0, 3).map(function (row, i) {
      return (i + 1) + " " + row.name + " " + row.points;
    }).join(" · ");
    return ''
      + '<div class="score-strip no-print">'
      + '<button type="button" class="textish" data-action="jump" data-target="leaderboard">Board</button>'
      + '<div class="strip-scroll">' + esc(top || "No scores yet") + " · " + done + "/" + total + "</div>"
      + "</div>";
  }

  function leaderboardCard(rows) {
    var body;
    if (!state.schedule) {
      body = '<p class="hint flat">The board fills in as results go in. Byes score 0. Pts/game ignores byes, so a sit-out doesn’t bury anyone.</p>';
    } else if (!rows.length) {
      body = '<p class="hint flat">Nobody is on the draw yet.</p>';
    } else {
      var lines = rows.map(function (row, i) {
        var ppg = row.ppg == null ? "–" : row.ppg.toFixed(2);
        return "<tr" + (i === 0 ? ' class="leader"' : "") + ">"
          + "<td>" + (i + 1) + "</td>"
          + "<td>" + esc(row.name) + "</td>"
          + '<td class="pts">' + row.points + "</td>"
          + "<td>" + row.played + "</td>"
          + "<td>" + row.wins + "</td>"
          + "<td>" + row.byes + "</td>"
          + "<td>" + ppg + "</td></tr>";
      }).join("");
      body = ''
        + '<div class="board-wrap"><table class="board-table">'
        + "<thead><tr><th>#</th><th>Player</th><th>Pts</th><th>P</th><th>W</th><th>Bye</th><th>/G</th></tr></thead>"
        + "<tbody>" + lines + "</tbody></table></div>"
        + '<p class="hint spaced">Sorted by points, then wins, then name. P is games scored, not byes. A bye counts on the board once that round is fully scored, and it adds 0 points.</p>';
    }
    return '<section class="card" id="leaderboard"><h2>Leaderboard</h2>' + body + "</section>";
  }

  function progressionCard() {
    if (!state.schedule || !state.schedule.rounds.length) return "";
    var rows = SCHED.progression(state.schedule, state.results);
    var head = state.schedule.rounds.map(function (_, i) {
      return "<th>R" + (i + 1) + "</th>";
    }).join("");
    var body = rows.map(function (row) {
      var cells = row.cells.map(function (cell) {
        var cls = cell.text === "BYE" ? "bye" : (cell.text === "–" ? "pending" : "pts");
        return '<td class="' + cls + '">' + esc(cell.text) + "</td>";
      }).join("");
      return "<tr><th>" + esc(row.name) + '</th><td class="total">' + row.total + "</td>" + cells + "</tr>";
    }).join("");
    return ''
      + '<section class="card" id="progression"><h2>Points by round</h2>'
      + '<p class="hint">Each round’s points, with BYE for a sit-out (0). The total ignores games that are not scored yet.</p>'
      + '<div class="prog-wrap"><table class="prog-table"><thead><tr><th>Player</th><th>Total</th>' + head + "</tr></thead><tbody>"
      + body + "</tbody></table></div></section>";
  }

  function roundCard() {
    var schedule = state.schedule;
    if (!schedule || !schedule.rounds.length) return "";
    var index = focusedRound();
    var round = schedule.rounds[index];
    var matches = round.matches.map(function (match, m) {
      return matchCard(round, index, match, m);
    }).join("");
    var byes = round.byes.length
      ? '<div class="byes"><span>Sitting out · 0 pts</span>'
        + round.byes.map(function (name) { return '<span class="bye-chip">' + esc(name) + "</span>"; }).join("")
        + "</div>"
      : '<p class="hint flat">Everybody plays this round.</p>';
    var options = schedule.rounds.map(function (_, i) {
      return '<option value="' + i + '"' + (i === index ? " selected" : "") + ">Round " + (i + 1) + "</option>";
    }).join("");
    var nav = ''
      + '<div class="round-nav">'
      + '<button type="button" class="dock-btn" data-action="round-prev"' + (index === 0 ? " disabled" : "") + ">Prev</button>"
      + '<select id="round-jump" aria-label="Jump to round">' + options + "</select>"
      + '<button type="button" class="dock-btn" data-action="round-next"' + (index === schedule.rounds.length - 1 ? " disabled" : "") + ">Next</button>"
      + "</div>";
    return ''
      + '<section class="card no-print" id="round-live">'
      + '<div class="round-head"><h2>Round ' + (index + 1) + " of " + schedule.rounds.length + "</h2>"
      + "<span>" + round.matches.length + (round.matches.length === 1 ? " match" : " matches") + "</span></div>"
      + nav
      + matches
      + byes
      + "</section>";
  }

  function matchCard(round, rIndex, match, mIndex) {
    var key = rIndex + ":" + mIndex;
    var result = state.results[key];
    var winner = result && (result.winner === "home" || result.winner === "away") ? result.winner : "";
    var onDouble = !!(result && result.onDouble);
    var homeClass = winner === "home" ? "winner" : (winner === "away" ? "loser" : "");
    var awayClass = winner === "away" ? "winner" : (winner === "home" ? "loser" : "");
    var singles = match.home.length === 1 && match.away.length === 1;
    var losePts = winner ? (onDouble ? 2 : 1) : null;
    var note = winner
      ? (singles ? "Winner 3 · loser " + losePts : "Winners 3 · losers " + losePts)
      : (singles ? "Tap the winner" : "Tap the winning pair");
    var doubleLabel = singles
      ? (onDouble ? "Loser was on a double" : "Loser was on a double?")
      : (onDouble ? "Losers were on a double" : "Losers were on a double?");
    var toggle = winner
      ? '<button type="button" class="double-toggle' + (onDouble ? " on" : "") + '" data-action="toggle-double" data-round="' + rIndex + '" data-match="' + mIndex + '" aria-pressed="' + (onDouble ? "true" : "false") + '">'
        + doubleLabel
        + "</button>"
        + '<button type="button" class="textish" data-action="clear-result" data-round="' + rIndex + '" data-match="' + mIndex + '">Clear</button>'
      : "";
    return ''
      + '<article class="match-card">'
      + "<h3>" + esc(boardLabel(round, match)) + "</h3>"
      + '<button type="button" class="pair-btn ' + homeClass + '" data-action="winner" data-round="' + rIndex + '" data-match="' + mIndex + '" data-side="home" aria-pressed="' + (winner === "home" ? "true" : "false") + '">'
      + esc(match.home.join(" & ")) + "</button>"
      + '<div class="vs">VS</div>'
      + '<button type="button" class="pair-btn ' + awayClass + '" data-action="winner" data-round="' + rIndex + '" data-match="' + mIndex + '" data-side="away" aria-pressed="' + (winner === "away" ? "true" : "false") + '">'
      + esc(match.away.join(" & ")) + "</button>"
      + '<div class="match-foot"><span class="pts-note">' + note + "</span>" + toggle + "</div>"
      + "</article>";
  }

  function actionsCard() {
    if (!state.schedule) return "";
    return ''
      + '<section class="card no-print"><h2>Share</h2>'
      + '<div class="action-row">'
      + '<button type="button" data-action="copy">' + esc(copyNote || "Copy results") + "</button>"
      + '<button type="button" class="secondary" data-action="print">Print</button>'
      + '<button type="button" class="secondary" data-action="reset">New night</button>'
      + "</div>"
      + '<p class="hint spaced">Copy is plain text for the group chat. A refresh keeps this night on this device.</p>'
      + "</section>";
  }

  function printSheet(rows) {
    if (!state.schedule || !state.schedule.rounds.length) return "";
    var rounds = state.schedule.rounds.map(function (round, r) {
      var matches = round.matches.map(function (match, m) {
        var result = state.results[r + ":" + m];
        var text;
        if (!result || (result.winner !== "home" && result.winner !== "away")) {
          text = esc(match.home.join(" & ")) + " vs " + esc(match.away.join(" & ")) + " — not played";
        } else {
          var winners = (result.winner === "home" ? match.home : match.away).join(" & ");
          var losers = (result.winner === "home" ? match.away : match.home).join(" & ");
          var doubleNote = state.schedule.format === "singles" ? " (loser on a double)" : " (losers on a double)";
          text = esc(winners) + " beat " + esc(losers) + (result.onDouble ? doubleNote : "");
        }
        return "<p>" + esc(boardLabel(round, match)) + ": " + text + "</p>";
      }).join("");
      var byes = round.byes.length ? "<p>Byes (0 pts): " + esc(round.byes.join(", ")) + "</p>" : "";
      return '<div class="print-round"><h3>Round ' + (r + 1) + "</h3>" + matches + byes + "</div>";
    }).join("");
    return ''
      + '<section class="print-only print-sheet">'
      + "<h2>Bombardiers Social · " + esc(dateLabel(state.date)) + "</h2>"
      + "<p>" + (state.schedule.format === "singles" ? "601 singles, double out" : "601, double out")
      + ". Win 3 · loss on a double 2 · other loss 1 · bye 0.</p>"
      + '<div class="print-prizes"><h3>Prizes</h3><p>' + esc(prizePlain(rows)).replace(/\n/g, "<br>") + "</p></div>"
      + rounds
      + "</section>";
  }

  function modalView() {
    if (!modal) return "";
    var text = modal === "reset"
      ? "Start a new night? This clears the draw, the scores, guests, and tonight’s peg and high score. The entry fee and split stay."
      : "Regenerate the draw? Scores entered for this night will be cleared.";
    var ok = modal === "reset" ? "New night" : "Regenerate";
    return ''
      + '<div class="modal-back" data-action="modal-cancel">'
      + '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-text">'
      + '<p id="modal-text">' + text + "</p>"
      + '<div class="modal-actions">'
      + '<button type="button" class="secondary" data-action="modal-cancel">Cancel</button>'
      + '<button type="button" data-action="modal-ok">' + ok + "</button>"
      + "</div></div></div>";
  }

  function setRound(index) {
    if (!state.schedule) return;
    var max = state.schedule.rounds.length - 1;
    state.roundFocus = Math.min(max, Math.max(0, index));
    save();
    render();
  }

  function generate(force) {
    var present = presentNames();
    var format = effectiveFormat(present.length);
    if (present.length < (format === "singles" ? 2 : 4)) {
      render();
      return;
    }
    if (!force && state.schedule && resultCount()) {
      modal = "regen";
      render();
      return;
    }
    if (state.schedule) state.seed = ((state.seed + 1) >>> 0) || 1;
    var drawOptions = {
      boards: state.boards,
      seed: state.seed,
      timeLimitMs: 1500,
      format: format
    };
    if (state.scheduleMode === "games") drawOptions.games = state.gamesEach;
    else drawOptions.rounds = state.roundsRequested;
    state.schedule = SCHED.generateSchedule(present, drawOptions);
    state.results = {};
    state.roundFocus = 0;
    modal = null;
    save();
    render();
    var live = document.getElementById("round-live") || document.getElementById("leaderboard");
    if (live && live.scrollIntoView) live.scrollIntoView({ block: "start" });
  }

  function resetNight() {
    var roster = loadRoster();
    var keptRounds = state.roundsRequested;
    var keptBoards = state.boards;
    var keptMode = state.scheduleMode;
    var keptGames = state.gamesEach;
    var keptFee = state.entryFee;
    var keptSplitMode = state.splitMode;
    var keptSplit = state.split;
    var keptSplitChosen = state.splitChosen;
    state = blankState(roster);
    state.roundsRequested = keptRounds;
    state.boards = keptBoards;
    state.scheduleMode = keptMode;
    state.gamesEach = keptGames;
    state.entryFee = keptFee;
    state.splitMode = keptSplitMode;
    state.split = keptSplit;
    state.splitChosen = keptSplitChosen;
    prizeNote = "";
    state.date = todayISO();
    modal = null;
    save();
    render();
  }

  function onClick(event) {
    var button = event.target.closest("[data-action]");
    if (!button) return;
    var action = button.getAttribute("data-action");
    if (action === "fullscreen") {
      if (!document.fullscreenElement) {
        var enter = document.documentElement.requestFullscreen;
        if (enter) enter.call(document.documentElement);
      } else if (document.exitFullscreen) {
        document.exitFullscreen();
      }
      return;
    }
    if (action === "prize-mode") {
      var nextMode = button.getAttribute("data-mode") === "dollars" ? "dollars" : "percent";
      if (nextMode !== state.splitMode) {
        var snap = prizeSnapshot(state.schedule ? SCHED.scoreNight(state.schedule, state.results) : []);
        state.split = convertSplit(state.splitMode, nextMode, state.split, snap.pool);
        state.splitMode = nextMode;
        state.splitChosen = true;
        save();
        render();
      }
      return;
    }
    if (action === "prize-equal") {
      var poolSnap = prizeSnapshot(state.schedule ? SCHED.scoreNight(state.schedule, state.results) : []);
      state.split = SCHED.equalSplit(state.splitMode, poolSnap.pool);
      state.splitChosen = true;
      save();
      render();
      return;
    }
    if (action === "prize-default") {
      state.splitMode = "percent";
      state.split = SCHED.defaultSplit();
      state.splitChosen = true;
      save();
      render();
      return;
    }
    if (action === "prize-clear") {
      if (button.getAttribute("data-kind") === "peg") state.peg = null;
      else state.highScore = null;
      prizeNote = "";
      save();
      render();
      return;
    }
    if (action === "mode") {
      state.scheduleMode = button.getAttribute("data-mode") === "games" ? "games" : "rounds";
      save();
      render();
      return;
    }
    if (action === "format") {
      var picked = button.getAttribute("data-format") === "singles" ? "singles" : "doubles";
      var autoFormat = SCHED.defaultFormat(presentNames().length);
      state.formatMode = picked === autoFormat ? "auto" : picked;
      save();
      render();
      return;
    }
    if (action === "theme") {
      var next = !isDark();
      document.documentElement.classList.toggle("dark", next);
      try { localStorage.setItem(THEME_KEY, String(next)); } catch (e) { /* ignore */ }
      render();
      return;
    }
    if (action === "select-all") {
      state.selected = loadRoster().slice();
      save();
      render();
      return;
    }
    if (action === "select-none") {
      state.selected = [];
      save();
      render();
      return;
    }
    if (action === "remove-guest") {
      var guest = button.getAttribute("data-name");
      state.guests = state.guests.filter(function (name) { return name !== guest; });
      save();
      render();
      return;
    }
    if (action === "generate") {
      generate(false);
      return;
    }
    if (action === "reset") {
      modal = "reset";
      render();
      return;
    }
    if (action === "modal-cancel") {
      if (event.target !== button && action === "modal-cancel" && event.target.closest(".modal-card") && button.classList.contains("modal-back")) {
        return;
      }
      modal = null;
      render();
      return;
    }
    if (action === "modal-ok") {
      var which = modal;
      modal = null;
      if (which === "reset") resetNight();
      else generate(true);
      return;
    }
    if (action === "round-prev") {
      setRound(focusedRound() - 1);
      return;
    }
    if (action === "round-next") {
      setRound(focusedRound() + 1);
      return;
    }
    if (action === "winner") {
      var r = button.getAttribute("data-round");
      var m = button.getAttribute("data-match");
      var side = button.getAttribute("data-side");
      var key = r + ":" + m;
      var current = state.results[key];
      if (current && current.winner === side) delete state.results[key];
      else state.results[key] = { winner: side, onDouble: !!(current && current.onDouble) };
      save();
      render();
      return;
    }
    if (action === "toggle-double") {
      var rd = button.getAttribute("data-round");
      var md = button.getAttribute("data-match");
      var k = rd + ":" + md;
      if (!state.results[k]) return;
      state.results[k].onDouble = !state.results[k].onDouble;
      save();
      render();
      return;
    }
    if (action === "clear-result") {
      delete state.results[button.getAttribute("data-round") + ":" + button.getAttribute("data-match")];
      save();
      render();
      return;
    }
    if (action === "jump") {
      var target = document.getElementById(button.getAttribute("data-target"));
      if (target && target.scrollIntoView) target.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (action === "print") {
      window.print();
      return;
    }
    if (action === "copy") {
      var rows = state.schedule ? SCHED.scoreNight(state.schedule, state.results) : [];
      var text = SCHED.formatResultsText(state.schedule, state.results, { dateLabel: dateLabel(state.date) });
      copyText(text + "\n\n" + prizePlain(rows));
    }
  }

  function copyText(text) {
    function done(ok) {
      copyNote = ok ? "Copied" : "Copy failed";
      render();
      setTimeout(function () {
        copyNote = "";
        render();
      }, 1600);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { fallbackCopy(text, done); });
      return;
    }
    fallbackCopy(text, done);
  }

  function fallbackCopy(text, done) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.className = "copy-sink";
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    document.body.removeChild(area);
    done(ok);
  }

  function applyField(el) {
    if (el.id === "night-date") state.date = el.value || todayISO();
    if (el.id === "rounds") state.roundsRequested = clamp(parseInt(el.value, 10), 1, 30, state.roundsRequested || 10);
    if (el.id === "games-each") state.gamesEach = clamp(parseInt(el.value, 10), 1, 30, state.gamesEach || 8);
    if (el.id === "entry-fee") state.entryFee = clampMoney(el.value, 0, 500, state.entryFee);
    if (el.id && el.id.indexOf("split-") === 0) {
      var key = el.id.slice(6);
      if (state.split[key] != null) {
        state.split[key] = Math.max(0, SCHED.money(el.value));
        state.splitChosen = true;
      }
    }
    if (el.id === "boards") {
      state.boards = clamp(parseInt(el.value, 10), 1, 8, state.boards || 2);
      if (state.schedule && state.schedule.rounds && (state.schedule.mode || "rounds") !== "games") {
        state.schedule = relabel(state.schedule, state.boards);
      }
    }
  }

  function onChange(event) {
    var el = event.target;
    if (el && el.getAttribute("data-action") === "unpaid") {
      var who = el.getAttribute("data-name");
      if (el.checked) {
        if (state.unpaid.indexOf(who) === -1) state.unpaid.push(who);
      } else {
        state.unpaid = state.unpaid.filter(function (name) { return name !== who; });
      }
      save();
      render();
      return;
    }
    if (el && el.getAttribute("data-action") === "toggle-player") {
      var name = el.getAttribute("data-name");
      if (el.checked) {
        if (state.selected.indexOf(name) === -1) state.selected.push(name);
      } else {
        state.selected = state.selected.filter(function (item) { return item !== name; });
      }
      save();
      render();
      return;
    }
    if (el.id === "night-date" || el.id === "rounds" || el.id === "boards" || el.id === "games-each" || el.id === "entry-fee" || (el.id && el.id.indexOf("split-") === 0)) {
      applyField(el);
      save();
      setTimeout(render, 0);
      return;
    }
    if (el.id === "round-jump") {
      setRound(parseInt(el.value, 10) || 0);
    }
  }

  function convertSplit(from, to, split, pool) {
    if (from === to) return split;
    var amounts = SCHED.prizeAmounts(pool, from, split).amounts;
    if (to === "dollars") return amounts;
    if (!(pool > 0)) return SCHED.equalSplit("percent", 0);
    var out = {};
    ["winner", "runner", "peg", "score"].forEach(function (key) {
      out[key] = SCHED.money(amounts[key] / pool * 100);
    });
    return out;
  }

  function onSubmit(event) {
    var prizeForm = event.target.closest("[data-action='prize-form']");
    if (prizeForm) {
      event.preventDefault();
      var kind = prizeForm.getAttribute("data-kind");
      var replace = event.submitter && event.submitter.getAttribute("data-replace") === "1";
      var value = prizeForm.querySelector("input").value;
      var player = prizeForm.querySelector("select").value;
      var maxValue = kind === "peg" ? 170 : 180;
      var current = kind === "peg" ? state.peg : state.highScore;
      var outcome = SCHED.recordMark(current, player, value, replace, maxValue);
      if (kind === "peg") state.peg = outcome.record;
      else state.highScore = outcome.record;
      prizeNote = outcome.note;
      save();
      render();
      return;
    }
    var form = event.target.closest("[data-action='add-guest']");
    if (!form) return;
    event.preventDefault();
    var input = form.querySelector("input");
    var name = (input.value || "").trim().replace(/\s+/g, " ");
    if (!name) return;
    var roster = loadRoster();
    var clash = roster.concat(state.guests).some(function (existing) {
      return existing.toLowerCase() === name.toLowerCase();
    });
    if (!clash) state.guests.push(name);
    else if (roster.some(function (existing) { return existing.toLowerCase() === name.toLowerCase(); })) {
      var canonical = roster.filter(function (existing) { return existing.toLowerCase() === name.toLowerCase(); })[0];
      if (state.selected.indexOf(canonical) === -1) state.selected.push(canonical);
    }
    input.value = "";
    save();
    render();
  }

  root.addEventListener("input", function (event) {
    var el = event.target;
    if (!el || (el.id !== "night-date" && el.id !== "rounds" && el.id !== "boards" && el.id !== "games-each" && el.id !== "entry-fee" && !(el.id && el.id.indexOf("split-") === 0))) return;
    applyField(el);
    save();
  });

  root.addEventListener("click", function (event) {
    if (event.target.classList && event.target.classList.contains("modal-back")) {
      modal = null;
      render();
      return;
    }
    onClick(event);
  });
  root.addEventListener("change", onChange);
  root.addEventListener("submit", onSubmit);

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && modal) {
      modal = null;
      render();
    }
  });

  window.addEventListener("storage", function (event) {
    if (event.key === THEME_KEY) {
      document.documentElement.classList.toggle("dark", event.newValue === "true");
      render();
      return;
    }
    if (event.key === PLAYERS_KEY || event.key === NIGHT_KEY) {
      if (event.key === NIGHT_KEY && event.newValue) {
        try { state = sanitiseState(JSON.parse(event.newValue), loadRoster()); } catch (e) { /* keep */ }
      }
      render();
    }
  });

  render();
  if (boardMode) {
    var seenNight = "";
    try { seenNight = localStorage.getItem(NIGHT_KEY) || ""; } catch (e) { seenNight = ""; }
    setInterval(function () {
      var raw = "";
      try { raw = localStorage.getItem(NIGHT_KEY) || ""; } catch (e) { return; }
      if (raw === seenNight) return;
      seenNight = raw;
      if (raw) {
        try { state = sanitiseState(JSON.parse(raw), loadRoster()); } catch (e) { return; }
      }
      render();
    }, 1000);
  }
})();
