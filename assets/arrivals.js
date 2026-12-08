(() => {
  const board = document.querySelector('.arrival-board');
  const status = board.querySelector('.board-status');
  const lines = board.querySelector('.board-lines');
  const station = '900014101';
  const minute = 60_000;
  const freshFor = 2 * minute;
  const bases = ['https://v6.bvg.transport.rest', 'https://v6.vbb.transport.rest'];
  const berlinTime = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  let receivedAt = 0;
  let trains = [];
  let pending = false;
  let repeat, tick;

  function describe(state, label) {
    status.textContent = state;
    board.title = 'U3 at Görlitzer Bahnhof · ' + label + ' · Station info at BVG';
    board.setAttribute('aria-label', board.title);
  }

  function message(state, text) {
    describe(state, text);
    lines.textContent = text;
  }

  function span(className, text) {
    const node = document.createElement('span');
    node.className = className;
    node.textContent = text;
    return node;
  }

  function render(now = Date.now()) {
    if (!receivedAt || now - receivedAt >= freshFor) {
      message('Offline', 'Check arrivals at BVG ↗');
      return;
    }
    const next = new Map();
    for (const train of trains) {
      if (train.at < now || next.has(train.track)) continue;
      next.set(train.track, train);
    }
    const rows = [...next.values()].sort((a, b) => a.track.localeCompare(b.track, 'de', {numeric: true}));
    if (!rows.length) {
      message('U3 info', 'No arrival with a destination listed');
      return;
    }
    const liveCount = rows.filter(t => t.live).length;
    const mixed = liveCount > 0 && liveCount < rows.length;
    const descriptions = [];
    const elements = rows.map(train => {
      const row = span('board-row', '');
      const clock = berlinTime.format(train.at);
      const left = train.at - now;
      const count = left <= 20_000 ? 'now' : Math.ceil(left / minute) + ' min';
      const label = (train.live ? 'Live' : 'Scheduled') + ' arrival toward ' + train.direction + ' at ' + clock + ' Berlin time, ' + count;
      descriptions.push(label);
      row.title = label;
      row.append(span('board-direction', train.direction.replace(/Straße\b/u, 'Str.')),
        span('board-time', clock), span('board-count', (mixed && !train.live ? 'plan ' : '') + count));
      return row;
    });
    describe(mixed ? 'Live/plan' : liveCount ? 'Live' : 'Timetable', descriptions.join('. '));
    lines.replaceChildren(...elements);
  }

  function isU3(event) {
    return event.line?.name?.replace(/\s/g, '') === 'U3' &&
      (!event.line.product || event.line.product === 'subway') &&
      (!event.stop?.id || event.stop.id === station || event.stop.station?.id === station);
  }

  function upcoming(arrivalFeed, departureFeed, now) {
    if (!Array.isArray(arrivalFeed.arrivals) || !Array.isArray(departureFeed.departures)) throw Error('Invalid station data');
    // An arrival gives the time and origin. The matching departure supplies its onward destination.
    const departures = new Map(departureFeed.departures.filter(e => isU3(e) && e.tripId).map(e => [e.tripId, e]));
    const sourceTime = Number(arrivalFeed.realtimeDataUpdatedAt) * 1000;
    const stale = sourceTime > 0 && now - sourceTime > freshFor;
    const result = [];
    const tracks = new Map();
    for (const arrival of arrivalFeed.arrivals) {
      if (!isU3(arrival) || arrival.cancelled) continue;
      const onward = departures.get(arrival.tripId);
      if (!onward || onward.cancelled) continue;
      const rawName = onward.direction || onward.destination?.name;
      if (typeof rawName !== 'string') continue;
      const direction = rawName.replace(/^(?:S\+U|U)\s+/, '').replace(/\s*\(Berlin\)$/, '').trim();
      if (!direction) continue;
      const planned = Date.parse(arrival.plannedWhen);
      const predicted = Date.parse(arrival.when);
      const live = !stale && Number.isFinite(predicted) &&
        (Number.isFinite(arrival.delay) || (Number.isFinite(planned) && predicted !== planned));
      const at = live ? predicted : planned;
      if (!Number.isFinite(at) || at < now || at > now + 60 * minute) continue;
      const platform = onward.platform || arrival.platform || onward.plannedPlatform || arrival.plannedPlatform;
      if (platform) tracks.set(direction, String(platform));
      result.push({at, live, direction, track: platform && String(platform)});
    }
    // A short-working train must keep its actual headsign. Select the next train per platform.
    for (const train of result) train.track ||= tracks.get(train.direction) || train.direction;
    return result.sort((a, b) => a.at - b.at);
  }

  async function fetchBoard(base) {
    const params = new URLSearchParams({
      duration: '60', when: new Date(Math.floor(Date.now() / minute) * minute).toISOString(),
      subway: 'true', suburban: 'false', tram: 'false', bus: 'false', ferry: 'false',
      express: 'false', regional: 'false', remarks: 'false', pretty: 'false'
    });
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 9000);
    async function read(kind) {
      const url = new URL('/stops/' + station + '/' + kind, base);
      url.search = params;
      const response = await fetch(url, {signal: abort.signal, credentials: 'omit', referrerPolicy: 'no-referrer'});
      if (!response.ok) throw Error('Feed unavailable');
      return response.json();
    }
    try {
      const [arrivals, departures] = await Promise.all([read('arrivals'), read('departures')]);
      return upcoming(arrivals, departures, Date.now());
    } finally { clearTimeout(timeout); abort.abort(); }
  }

  async function refresh() {
    if (pending || document.hidden) return;
    pending = true;
    try {
      for (const base of bases) {
        try {
          trains = await fetchBoard(base);
          receivedAt = Date.now();
          break;
        } catch { /* Retry with the other feed, then let cached predictions expire. */ }
      }
      render();
    } finally { pending = false; }
  }

  function activate() {
    clearInterval(repeat);
    clearInterval(tick);
    if (document.hidden) return;
    if (receivedAt) render();
    else message('Arrivals', 'Checking both directions…');
    refresh();
    repeat = setInterval(refresh, minute);
    tick = setInterval(() => { if (receivedAt) render(); }, 5000);
  }
  document.addEventListener('visibilitychange', activate);
  window.addEventListener('online', refresh);
  activate();
})();
