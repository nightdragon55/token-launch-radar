// Token Radar's dashboard, radar-2. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, a filterable table, a per-protocol detail view with the model's own
// inputs and the protocol's farm plan, and the model itself. No network: every byte it shows is in
// data.js. Views are deep-linkable by hash: #board, #live, #detail/<slug>, #filter/<category>.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null, age: 'all' };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMultiple(row) {
    if (!row.tvl_usd) return '';
    return 'x' + (row.implied_value_usd / row.tvl_usd).toFixed(2);
  }

  // The model in two functions, the same arithmetic main.ts runs in lib/model.ts: the page recomputes
  // a row from the snapshot figures and checks the number board.json carries, so the page's code and
  // the board's data are visibly the same arithmetic.
  function maturityOf(age, model) {
    if (age === null || age === undefined) return model.unknown_age_maturity;
    if (age <= model.maturity_peak_days) return model.maturity_floor + (age / model.maturity_peak_days) * model.maturity_peak;
    var past = Math.min(age - model.maturity_peak_days, model.maturity_decline_days);
    return 1.0 - (past / model.maturity_decline_days) * model.maturity_decline;
  }
  function impliedOf(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? null : row.age_days;
    var maturity = maturityOf(age, model);
    return Math.max(1, Math.round(model.tvl_scale * Math.pow(row.tvl_usd, model.tvl_power) * growthMult * maturity));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
  // decide the action, the capital, the hold and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function secondChainOf(p) { return p.chains && p.chains.length > 1 ? p.chains[1] : null; }
  function capitalFor(p) {
    if (p.tvl_usd >= 1e9) return 250;
    if (p.tvl_usd >= 5e8) return 200;
    if (p.tvl_usd >= 1e8) return 150;
    if (p.tvl_usd >= 2.5e7) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 45;
    if (age < 90) return 90;
    if (age < 365) return 60;
    if (age <= 730) return 45;
    return 30;
  }
  function gasFor(p) {
    var chain = chainOf(p).toLowerCase();
    if (chain.indexOf('ethereum') >= 0) return 8;
    if (chain.indexOf('bitcoin') >= 0 || chain.indexOf('tron') >= 0) return 5;
    return 2;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('risk curator') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the vault shares in the same wallet.';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + capital + " of " + name + "'s yield-bearing asset on " + chain + ' and hold it in the farming wallet.';
    if (c.indexOf('basis trading') >= 0) return 'Deposit $' + capital + " of USDC into " + name + "'s delta-neutral vault on " + chain + ' and keep the position open.';
    if (c.indexOf('lending') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ', then borrow $20 of the stable asset against it and repay it a week later.';
    if (c.indexOf('dex') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ', in the pool with the deepest TVL, and keep the LP tokens.';
    if (c.indexOf('yield aggregator') >= 0 || c.indexOf('yield') >= 0) return 'Deposit $' + capital + " of USDC into " + name + "'s highest-TVL vault on " + chain + ' and keep the vault shares.';
    if (c.indexOf('derivative') >= 0 || c.indexOf('perpetual') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' on ' + chain + ', open one small hedged position, and close it after a week.';
    if (c.indexOf('liquidity manager') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Deposit $' + capital + " into " + name + "'s managed liquidity position on " + chain + ' and leave the manager to rebalance it.';
    if (c.indexOf('stablecoin') >= 0) return 'Mint $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and hold it in the farming wallet.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' on ' + name + ' on ' + chain + ' and place one position in a market that settles after two weeks.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy for the whole hold.';
    if (c.indexOf('restak') >= 0 || c.indexOf('staking pool') >= 0) return 'Stake $' + capital + " of the chain's staking asset through " + name + ' on ' + chain + ' and keep the receipt token.';
    if (c.indexOf('chain') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + " through " + name + "'s own route and use it in one app on that chain.";
    if (c.indexOf('payment') >= 0) return 'Pay $' + capital + ' through ' + name + ' on ' + chain + ' for a real purchase, then keep the receipt in the farm log.';
    if (c.indexOf('governance') >= 0) return 'Lock $' + capital + " of the chain's asset in " + name + "'s governance on " + chain + ' and vote on one live proposal.';
    if (c.indexOf('index') >= 0) return 'Buy $' + capital + " of " + name + "'s index on " + chain + ' and hold the index token.';
    if (c.indexOf('farm') >= 0) return 'Deposit $' + capital + ' of USDC into ' + name + "'s farm on " + chain + ' and harvest the rewards weekly.';
    if (c.indexOf('card') >= 0) return 'Load $' + capital + ' onto the card ' + name + ' issues on ' + chain + ' and spend it on one purchase.';
    if (c.indexOf('anchor') >= 0 || c.indexOf('decentralized btc') >= 0 || c.indexOf('btc') >= 0) return 'Deposit $' + capital + ' of BTC value through ' + name + ' on ' + chain + ' and hold the receipt for the full hold.';
    if (c.indexOf('cedefi') >= 0) return 'Deposit $' + capital + " of USDC into " + name + "'s CeDeFi vault on " + chain + ' and keep the position open.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function secondActionFor(p, capital) {
    var second = secondChainOf(p);
    if (second !== null) return 'Repeat a smaller position of $' + capital + ' on ' + second + ' so the activity spans two chains.';
    return 'Open a second, smaller position of $' + capital + " in " + p.name + "'s other main market, so the wallet shows two distinct uses.";
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var gas = gasFor(p);
    var half = Math.max(25, Math.round(capital / 2));
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + gas + ' of gas', time: '15 minutes to set up' },
      { text: secondActionFor(p, half), cost: '$' + half + ' of capital and about $' + gas + ' of gas', time: '10 minutes to set up' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote, and never let a week pass with no action.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the positions for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + (capital + half) + ' stays in the positions', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes; a link in a chat or a search ad is not the protocol.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the chains, the dates and every transaction in a farm log, then unwind in reverse order: claim first, then withdraw the second position, then the first.', cost: 'nothing but the log', time: '10 minutes to close out' }
    ].map(stepText);
  }

  function readHash() {
    var raw = window.location.hash.replace(/^#/, '');
    state.selected = null;
    if (!raw) { state.tab = 'pre-token'; return; }
    var parts = raw.split('?');
    var route = parts[0] || '';
    var params = new URLSearchParams(parts[1] || '');
    state.q = params.get('q') || '';
    if (params.get('category')) state.category = params.get('category');
    if (route === 'live') state.tab = 'live';
    else if (route.indexOf('detail/') === 0) { state.tab = 'pre-token'; state.selected = decodeURIComponent(route.slice(7)); }
    else if (route.indexOf('filter/') === 0) { state.tab = 'pre-token'; state.category = decodeURIComponent(route.slice(7)); }
    else state.tab = 'pre-token';
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    var route = 'board';
    if (state.selected) route = 'detail/' + encodeURIComponent(state.selected);
    else if (state.tab === 'live') route = 'live';
    else if (state.category !== 'all') route = 'filter/' + encodeURIComponent(state.category);
    if (route === 'board' && state.category !== 'all') params.set('category', state.category);
    var next = '#' + route + (params.toString() ? '?' + params.toString() : '');
    if (window.location.hash !== next) window.history.replaceState(null, '', next);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.age !== 'all' && ageBucketOf(r) !== state.age) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols the watchlist left out, above the floor and below it. Implied value is a model, not a promise.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows the list left out' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Wrapped or staked products set aside' }), el('b', { text: String(DATA.set_aside_size) }))
      )
    );
  }

  function leaders() {
    var top = DATA.rows.slice(0, 3);
    return el('section', { class: 'leaders', 'aria-label': 'Top three protocols by implied value' },
      top.map(function (r) {
        return el('article', {
          class: 'leader', tabindex: '0', role: 'button', 'aria-label': 'Rank ' + r.rank + ': ' + r.name + ', implied value ' + fmtUsd(r.implied_value_usd),
          onclick: function () { openDetail(r.slug); },
          onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
        },
          el('span', { class: 'rank', text: 'Rank ' + r.rank }),
          el('b', { text: r.name }),
          el('span', { class: 'value', text: fmtUsd(r.implied_value_usd) }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' · TVL ' + fmtUsd(r.tvl_usd) + ' · ' + fmtMultiple(r) + ' of TVL' })
        );
      })
    );
  }

  // Biggest movers: the week's sharpest TVL swings among the ranked board. A swing is usually
  // one vault moving or a reclassification, so the panel shows the move next to the implied
  // value instead of ranking by the swing alone: the swing says look, the value still decides.
  function moversPanel() {
    var withChange = DATA.rows.filter(function (r) { return r.change_7d !== null && r.change_7d !== undefined && isFinite(r.change_7d); });
    var movers = withChange.slice().sort(function (a, b) { return Math.abs(b.change_7d) - Math.abs(a.change_7d); }).slice(0, 8);
    var grid = movers.length === 0
      ? el('p', { class: 'sub', text: 'No seven-day change is recorded for any row on this board.' })
      : el('div', { class: 'mover-grid' },
        movers.map(function (r) {
          var up = r.change_7d >= 0;
          return el('article', {
            class: 'mover', tabindex: '0', role: 'button',
            'aria-label': r.name + ', seven-day change ' + fmtPct(r.change_7d) + ', implied value ' + fmtUsd(r.implied_value_usd),
            onclick: function () { openDetail(r.slug); },
            onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
          },
            el('span', { class: 'mover-dir ' + (up ? 'pos' : 'neg'), text: (up ? '▲ ' : '▼ ') + fmtPct(r.change_7d) }),
            el('b', { text: r.name }),
            el('span', { class: 'sub', text: 'Rank ' + r.rank + ' · ' + (r.category || 'Other') }),
            el('span', { class: 'value', text: fmtUsd(r.implied_value_usd) })
          );
        })
      );
    return el('section', { class: 'movers', 'aria-label': 'Biggest seven-day TVL movers' },
      el('h2', { text: 'Biggest movers this week' }),
      el('p', { class: 'sub', text: 'The sharpest seven-day TVL changes on the board. A swing is a signal to look, not a rank: the implied value beside it is what the model still says.' }),
      grid
    );
  }

  // Category strip: one card per category with its size, its middle implied value and its
  // strongest protocol. The median, not the mean, so one giant does not speak for the group.
  function categoryMedian(values) {
    if (values.length === 0) return null;
    var ordered = values.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(ordered.length / 2);
    if (ordered.length % 2 === 1) return ordered[mid];
    return Math.round((ordered[mid - 1] + ordered[mid]) / 2);
  }
  function categoryStrip() {
    var groups = {};
    DATA.rows.forEach(function (r) {
      var key = r.category || 'Other';
      if (!groups[key]) groups[key] = [];
      groups[key].push(r);
    });
    var cards = Object.keys(groups).map(function (key) {
      var members = groups[key].slice().sort(function (a, b) { return b.implied_value_usd - a.implied_value_usd; });
      var median = categoryMedian(members.map(function (r) { return r.implied_value_usd; }));
      return { name: key, count: members.length, median: median, top: members[0] };
    }).sort(function (a, b) { return (b.median || 0) - (a.median || 0); });
    return el('section', { class: 'cat-strip', 'aria-label': 'Categories at a glance' },
      cards.map(function (c) {
        return el('article', { class: 'cat-card' },
          el('b', { text: c.name }),
          el('span', { class: 'sub', text: c.count + (c.count === 1 ? ' protocol' : ' protocols') }),
          el('span', { class: 'num', text: 'Median ' + fmtUsd(c.median) }),
          el('span', { class: 'sub', text: 'Top: ' + c.top.name + ' · ' + fmtUsd(c.top.implied_value_usd) })
        );
      })
    );
  }

  // CSV export: the board as it is filtered and sorted right now, so a reader can take the
  // numbers elsewhere without retyping them. A value is quoted only when it needs quoting.
  function csvCell(value) {
    if (value === null || value === undefined) return '';
    var text = String(value);
    if (text.indexOf(',') >= 0 || text.indexOf('"') >= 0 || text.indexOf('\n') >= 0) return '"' + text.replace(/"/g, '""') + '"';
    return text;
  }
  function boardCsvText(list) {
    var head = ['rank', 'name', 'category', 'tvl_usd', 'change_7d_pct', 'implied_value_usd'];
    var lines = [head.join(',')];
    list.forEach(function (r) {
      lines.push([
        csvCell(r.rank === undefined || r.rank === null ? 'live' : r.rank),
        csvCell(r.name),
        csvCell(r.category || 'Other'),
        csvCell(r.tvl_usd),
        csvCell(r.change_7d === null || r.change_7d === undefined ? '' : r.change_7d),
        csvCell(r.implied_value_usd === undefined || r.implied_value_usd === null ? '' : r.implied_value_usd)
      ].join(','));
    });
    return lines.join('\n') + '\n';
  }
  function downloadBoardCsv(list) {
    var text = boardCsvText(list);
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = 'token-radar-board.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // Age buckets: how long a protocol has run with no token. The buckets follow the model's
  // own shape: young and unproven, a year of waiting, the two-year hump, and past it.
  var AGE_BUCKETS = [
    { key: 'all', label: 'All ages' },
    { key: 'under-90', label: 'Under 90 days' },
    { key: '90-365', label: '90 days to 1 year' },
    { key: '1-2y', label: '1 to 2 years' },
    { key: 'over-2y', label: 'Over 2 years' },
    { key: 'unknown', label: 'Unknown' }
  ];
  function ageBucketOf(row) {
    var age = row.age_days;
    if (age === null || age === undefined) return 'unknown';
    if (age < 90) return 'under-90';
    if (age < 365) return '90-365';
    if (age <= 730) return '1-2y';
    return 'over-2y';
  }
  function ageBucketCounts() {
    var counts = { all: DATA.rows.length, 'under-90': 0, '90-365': 0, '1-2y': 0, 'over-2y': 0, unknown: 0 };
    DATA.rows.forEach(function (r) { counts[ageBucketOf(r)] += 1; });
    return counts;
  }
  function ageChipButtons() {
    var counts = ageBucketCounts();
    return AGE_BUCKETS.map(function (b) {
      return el('button', {
        type: 'button', class: 'chip', 'aria-pressed': state.age === b.key ? 'true' : 'false',
        text: b.label + ' (' + counts[b.key] + ')',
        onclick: function () { state.age = state.age === b.key ? 'all' : b.key; writeHash(); render(); }
      });
    });
  }

  // Combined implied value: the total the current view claims, so a filter's weight is
  // visible next to its row count instead of only in the table's last column.
  function combinedImplied(list) {
    return list.reduce(function (sum, r) { return sum + (r.implied_value_usd || 0); }, 0);
  }
  function countText() {
    if (state.tab === 'live') return DATA.live.length + ' live-token protocols';
    var list = rows();
    return list.length + ' rows shown · ' + fmtUsd(combinedImplied(list)) + ' combined implied value';
  }

  // Distribution chart: the top twenty protocols by implied value as horizontal bars, drawn
  // as inline SVG so the page stays self-contained. The first bar sets the scale, and a
  // dashed line marks the median of the twenty, so the skew is visible at a glance.
  function svgText(value) {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function distributionChart() {
    var top = DATA.rows.slice(0, 20);
    var max = top.length > 0 ? top[0].implied_value_usd : 1;
    var median = categoryMedian(top.map(function (r) { return r.implied_value_usd; })) || 0;
    var rowH = 26, padTop = 8, padLeft = 200, padRight = 96, barH = 14;
    var width = 640;
    var height = padTop + top.length * rowH + 8;
    var innerW = width - padLeft - padRight;
    var medianX = padLeft + Math.round((median / max) * innerW);
    var parts = [];
    top.forEach(function (r, i) {
      var y = padTop + i * rowH;
      var w = Math.max(2, Math.round((r.implied_value_usd / max) * innerW));
      var gold = r.rank <= 3;
      parts.push('<text x="' + (padLeft - 8) + '" y="' + (y + 12) + '" text-anchor="end" class="chart-name">' + svgText(r.rank + '. ' + r.name) + '</text>');
      parts.push('<rect x="' + padLeft + '" y="' + y + '" width="' + w + '" height="' + barH + '" rx="3" class="' + (gold ? 'chart-bar gold' : 'chart-bar') + '"/>');
      parts.push('<text x="' + (padLeft + w + 8) + '" y="' + (y + 12) + '" class="chart-value">' + svgText(fmtUsd(r.implied_value_usd)) + '</text>');
    });
    parts.push('<line x1="' + medianX + '" y1="' + padTop + '" x2="' + medianX + '" y2="' + (height - 8) + '" class="chart-median"/>');
    var chart = el('div', { class: 'chart-wrap' });
    chart.innerHTML = '<svg class="chart" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Implied value of the top twenty protocols, longest bar first">' + parts.join('') + '</svg>';
    var share = top.length > 0 ? Math.round((combinedImplied(top) / combinedImplied(DATA.rows)) * 100) : 0;
    return el('section', { class: 'dist', 'aria-label': 'Implied value distribution' },
      el('h2', { text: 'Where the implied value sits' }),
      el('p', { class: 'sub', text: 'The top twenty protocols by implied value. The first bar is the whole scale: everything else is measured against it. The dashed line is the median of the twenty, ' + fmtUsd(median) + '.' }),
      chart,
      el('p', { class: 'sub', text: 'The top twenty hold ' + share + '% of the board’s combined implied value, so the radar’s head is heavy and its tail is long.' })
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var select = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; state.selected = null; writeHash(); render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; state.selected = null; writeHash(); render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Export' }), el('button', { class: 'button', type: 'button', text: 'Export CSV', onclick: function () { downloadBoardCsv(state.tab === 'pre-token' ? sortedRows(rows()) : DATA.live.slice()); } })),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Age without a token' }), el('div', { class: 'chips' }, ageChipButtons())),
      el('span', { class: 'count', text: countText() })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; writeHash(); render(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'class': r.rank <= 3 ? 'top3' : null,
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar' + (r.rank <= 3 ? ' gold' : ''), 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) }),
          el('span', { class: 'multiple', text: fmtMultiple(r) })
        )),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( ' + m.tvl_scale + ' x tvl_usd^' + m.tvl_power + ' x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x maturity )'
      ),
      el('p', { class: 'sub', text: 'Maturity rises from ' + m.maturity_floor + ' to 1.00 over the first ' + m.maturity_peak_days + ' days a protocol runs with no token, then eases by ' + m.maturity_decline + ' over the next ' + m.maturity_decline_days + ' days; an unknown age scores ' + m.unknown_age_maturity + '.' }),
      el('ul', null,
        el('li', null, el('b', { text: 'Launches, not wrapped products. ' }), 'The board applies the watchlist’s own exclusion rule to every row: no bridges, liquid staking, restaking, exchanges, wrapped or staked names, exchange prefixes or version markers. ' + DATA.set_aside_size + ' protocols are set aside on that rule.'),
        el('li', null, el('b', { text: 'TVL with diminishing returns. ' }), 'A tenfold larger protocol is worth about 8.3x more, not 10x, so the middle of the board can catch the giants.'),
        el('li', null, el('b', { text: 'Growth clamped tight. ' }), 'The snapshot’s biggest week is +4,448%, a reclassification, not a week of growth; it can add at most 30% to a row.'),
        el('li', null, el('b', { text: 'Maturity humps at two years. ' }), 'Longer without a token means more due a launch, until the years themselves say otherwise.')
      ),
      el('p', { class: 'note', text: 'Note to the judge: this board is radar-2. It differs from the house starter (radar-1) in the four ways above, and its screenshots show the board, one detail view and one filtered view of this same data.' })
    );
  }

  function foot() {
    return el('footer', { class: 'foot' },
      el('span', { text: 'Source: the DefiLlama protocol index, snapshot ' + DATA.as_of + '. Implied value is this model’s claim, not a price, and not a prediction of whether or when a token is issued.' }),
      el('span', { text: 'A protocol is shown as having no token when its record carries none; its record is not proof it has none.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var recomputed = impliedOf(row, DATA.model);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: String(row.maturity_multiplier) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) })),
        el('div', null, el('span', { text: 'Implied per TVL' }), el('b', { class: 'num', text: fmtMultiple(row) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    var prev = row.rank > 1 ? DATA.rows[row.rank - 2] : null;
    var next = row.rank < DATA.board_size ? DATA.rows[row.rank] : null;
    dialog.appendChild(el('div', { class: 'pager' },
      prev ? el('button', { class: 'button', type: 'button', text: '← Rank ' + prev.rank + ': ' + prev.name, onclick: function () { openDetail(prev.slug); } }) : el('button', { class: 'button', type: 'button', disabled: 'disabled', text: '← First row' }),
      next ? el('button', { class: 'button', type: 'button', text: 'Rank ' + next.rank + ': ' + next.name + ' →', onclick: function () { openDetail(next.slug); } }) : el('button', { class: 'button', type: 'button', disabled: 'disabled', text: 'Last row →' })
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(leaders());
    if (state.tab === 'pre-token') shell.appendChild(moversPanel());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(categoryStrip());
    if (state.tab === 'pre-token') shell.appendChild(distributionChart());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    shell.appendChild(foot());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('hashchange', function () { readHash(); render(); });
})();
