import { sensors, mcus } from '@sensorkit/sensor-db';
import { design, runSimulationAsync, wiringGuide } from '@sensorkit/designer';
import { createGuide } from './guide';
import { formulaLines, plainSymbols } from './notation';
import { formatEng, stepsMagDb } from '@sensorkit/engine';
import {
  sensorArt,
  boardArt,
  boardName,
  photoSource,
  shortName,
  icon,
  logo,
  line,
  rect,
  txt,
  dot,
} from './hardware';
import styles from './styles';

// Each router screen owns its controls, view state and asynchronous simulation.
export function mount(container, host, initial) {
  const tree = container.attachShadow({ mode: 'open' });
  tree.innerHTML = '<style>' + styles + '</style><div id=instrument><div id=ui></div></div>';
  const root = tree.getElementById('instrument');
  let free = [],
    actions = [],
    whole = false,
    running,
    dark = initial.dark;
  function bind(fn) {
    // Reuse slots from replaced search results, dialogs and cursor readouts.
    const slot = free.pop() ?? actions.length;
    actions[slot] = fn;
    return slot;
  }
  function release(node) {
    for (const element of node.querySelectorAll('[data-action]')) {
      const index = Number(element.dataset.action);
      actions[index] = null;
      free.push(index);
    }
  }
  function applyTheme() {
    root.classList.toggle('dark', pref.theme === 2 || (!pref.theme && dark));
  }
  function backMode() {
    host.localBack(
      !!el('popup').children.length ||
        !['library', 'settings', 'overview', 'lab', 'wiring', 'unknown'].includes(page),
    );
  }
  function cancelRun() {
    if (running) running.aborted = true;
  }
  async function startRun(cacheKey) {
    const signal = (running = { aborted: false });
    try {
      const data = await runSimulationAsync(sim, signal);
      if (signal.aborted) return;
      if (!data) throw Error('Simulation returned no result');
      result = data;
      key = cacheKey;
    } catch {
      if (signal.aborted) return;
      labState = 'error';
    }
    render();
  }
  const themes = ['system', 'light', 'dark'];
  function persist() {
    host.save({
      theme: themes[pref.theme],
      mcuId: mcus[pref.m].id,
      mains: pref.hz ? 60 : 50,
      rails: pref.rails ? '3v3' : 'both',
      protect: pref.protect,
      animate: pref.animate,
      mcuBySensor: Object.fromEntries(Object.entries(over).map(([i, v]) => [sensors[i].id, mcus[v].id])),
    });
  }
  function restore(options) {
    let board = (id) =>
      Math.max(
        0,
        mcus.findIndex((x) => x.id === id),
      );
    pref = {
      ...defaults(),
      theme: Math.max(0, themes.indexOf(options.theme)),
      m: board(options.mcuId),
      hz: +(options.mains === 60),
      rails: +(options.rails === '3v3'),
      protect: options.protect,
      animate: options.animate,
    };
    over = {};
    sensors.forEach((x, i) => {
      if (options.mcuBySensor[x.id]) over[i] = board(options.mcuBySensor[x.id]);
    });
  }

  const DESC = {
    lm35: 'Temperature',
    tmp36: 'Low-voltage temperature',
    'ntcle100e3-10k': 'Temperature · thermistor',
    ds18b20: 'Digital temperature',
    bme280: 'Weather & humidity',
    sgp30: 'Air quality',
    'fsr-402': 'Force & pressure',
    gp2y0a21yk0f: 'Infrared distance',
    'hc-sr04': 'Ultrasonic distance',
    'ph-4502c': 'Acidity · pH',
    sen0244: 'Dissolved solids',
    dfr0026: 'Ambient light',
    ad8232: 'Heart signal',
    'myoware-2': 'Muscle activity',
    'mpu-6050': 'Motion & rotation',
    adxl335: 'Acceleration',
    max30102: 'Optical pulse',
  };
  const examples = ['ad8232', 'mpu-6050', 'bme280', 'adxl335', 'max30102'];
  const suggested = ['sgp30', 'hc-sr04', 'ad8232', 'lm35', 'bme280'];
  const rank = (i) =>
    suggested.includes(sensors[i].id) ? suggested.indexOf(sensors[i].id) : suggested.length;
  let plan,
    lastDesignKey = '';
  function boardChoice(x) {
    return (
      '<span class="row board-choice">' +
      boardArt(x) +
      '<span><b>' +
      x.name +
      '</b><small>' +
      boardName(x) +
      '</small></span></span>'
    );
  }
  // Index-aligned with the sensor database, whatever its order or length.
  const names = sensors.map(shortName);
  const desc = sensors.map((x) => DESC[x.id] ?? x.measurand ?? '');
  const is = (id) => sensors[idx]?.id === id;
  const types = {
    'analog-voltage': 'Analog',
    resistive: 'Resistive',
    'analog-biopotential': 'Biopotential',
    'digital-i2c': 'I²C',
    'digital-1wire': '1-Wire',
    'digital-pulse': 'Pulse',
  };
  const defaults = () => ({ m: 0, rails: 0, hz: 0, protect: true, animate: true, theme: 0, iir: 4, bits: 3 });
  let pref = defaults(),
    over = {},
    cfg = { ...pref },
    page = 'library',
    idx = 12,
    q = '',
    cat = '',
    sort = 0,
    step = 0,
    selected = -1,
    s,
    m,
    d,
    sim,
    result,
    key,
    hidden = {};
  const el = (x) => tree.getElementById(x),
    btn = (label, a, c = '', title = '') =>
      `<button class="${c}" data-action="${bind(a)}" ${title ? 'aria-label="' + title + '"' : ''}>${label}</button>`,
    ic = (i, a, t, c = '') => btn(icon(i), a, 'icon ' + c, t),
    go = (p) => () => openPage(p),
    title = (t) => '<h1>' + t + '</h1>',
    ey = (t) => '<div class="eyebrow">' + t + '</div>',
    row = (a, b, c = '') => '<div class="spread ' + c + '"><span>' + a + '</span><b>' + b + '</b></div>',
    entry = (a, b, act) => btn('<span>' + a + '</span><b>' + b + '</b>' + icon('next', 17), act, 'entry'),
    seg = (arr, i, fn) =>
      '<div class="seg">' +
      arr
        .map((x, j) =>
          btn(x, fn(j), j === i ? 'selected' : '').replace(
            '<button',
            '<button aria-pressed="' + (j === i) + '"',
          ),
        )
        .join('') +
      '</div>',
    esc = (t) => String(t).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
  function supply(x) {
    let v = x.specs.supplyVoltage;
    return v
      ? (v.min !== undefined && v.max !== undefined && v.min === v.max
          ? v.min
          : v.min !== undefined && v.max !== undefined
            ? v.min + '–' + v.max
            : (v.typ ?? v.min ?? v.max)) + ' V'
      : '';
  }
  function ver(x, full = false) {
    let v = x.verification.status;
    return (
      '<span class="row ' +
      { verified: 'ok', partial: 'warn', pending: 'muted' }[v] +
      '" style="gap:5px" title="' +
      v +
      '">' +
      icon(v === 'verified' ? 'ok' : v === 'partial' ? 'partial' : 'info', 16) +
      (full ? { verified: 'Verified', partial: 'Partial', pending: 'Pending' }[v] : '') +
      '</span>'
    );
  }
  function math(t) {
    return t
      ? '<div class="math">' +
          formulaLines(t)
            .map((x) => '<div>' + esc(x) + '</div>')
            .join('') +
          '</div>'
      : '';
  }
  function photoLink(x) {
    return docLink({
      title: (x === m ? m.name : names[idx]) + ' · Photo source',
      url: photoSource[x.id],
      publisher: new URL(photoSource[x.id]).hostname,
    });
  }
  function setup(global = false) {
    let c = global ? pref : cfg,
      board = mcus[c.m],
      set = (k, v) => () => adjust(global, k, v),
      group = (label, k, a) =>
        ey(label) +
        seg(a, c[k], (j) => set(k, j)).replace('<div', '<div role=group aria-label="' + label + '"'),
      toggle = (label, k, hint) =>
        btn(
          '<span class=grow><h3>' +
            label +
            '</h3><small>' +
            hint +
            '</small></span><div class="switch ' +
            (c[k] ? 'on' : '') +
            '"></div>',
          set(k, !c[k]),
          'entry',
        ).replace('<button', '<button role=switch aria-checked="' + c[k] + '"');
    return (
      title(global ? 'Settings' : 'Board setup') +
      (global
        ? group('Appearance', 'theme', ['System', 'Light', 'Dark']) +
          toggle('Scope sweep', 'animate', 'Respects reduced motion settings.')
        : '<p>Changes apply to ' + names[idx] + '. Only the board selection is remembered.</p>') +
      ey(global ? 'Default board' : 'Your board') +
      mcus.map((x, j) => option(boardChoice(x), set('m', j), c.m === j)).join('') +
      details(
        'Board specifications',
        '<p>' +
          board.specs.adcBits.typ +
          '-bit ADC · ' +
          board.adcPins.length +
          ' analog pins · ' +
          (board.adcRanges.length > 1
            ? board.adcRanges.length + ' ranges'
            : '0–' + board.adcRanges[0].vMax + ' V') +
          '</p><p>' +
          (board.specs.ftPinVoltageMax?.note || 'No 5 V tolerant pins') +
          '</p>',
      ) +
      (global && Object.keys(over).length
        ? ey('Sensor overrides · tap to remove') +
          Object.keys(over)
            .map((i) =>
              btn(
                '<span>' + names[i] + '</span>' + mcus[over[i]].name + icon('close', 16),
                () => {
                  delete over[i];
                  persist();
                  render(true);
                },
                'entry',
              ),
            )
            .join('')
        : '') +
      group('Supply rails', 'rails', ['3.3 V + 5 V', '3.3 V only']) +
      group('Mains frequency', 'hz', ['50 Hz', '60 Hz']) +
      (!global && is('bme280')
        ? group('On-chip IIR coefficient', 'iir', ['1', '2', '4', '8', '16'])
        : !global && is('ds18b20')
          ? group('Resolution', 'bits', ['9-bit', '10-bit', '11-bit', '12-bit'])
          : '') +
      toggle('Fault protection', 'protect', 'Allow for a fault at the sensor supply voltage.') +
      (global
        ? entry('About SensorKit', '', go('about')) + btn('Reset all settings', resetSheet, 'entry bad')
        : '')
    );
  }
  function resetSheet() {
    sheet(
      'Reset all settings?',
      '<p>This restores board and appearance defaults and clears individual sensor overrides.</p>' +
        btn(
          'Reset settings',
          () => {
            pref = defaults();
            over = {};
            persist();
            render();
          },
          'primary destruct',
        ) +
        btn('Cancel', closeSheet, 'entry'),
    );
  }
  let android = true,
    section = 0,
    lastFocus = null,
    scale = 1,
    history = [],
    labState = '',
    marker = null,
    planX = 0;
  const cap = (x) => x[0].toUpperCase() + x.slice(1),
    catName = (x) => ({ 'optical-bio': 'Optical sensing', biopotential: 'Biopotential' })[x] || cap(x),
    val = (p) =>
      p.value === undefined ? (p.kind === 'opamp' ? 'On chip' : 'Unspecified') : formatEng(p.value, p.unit);
  function details(a, b, open = false) {
    return (
      '<details class="details" ' + (open ? 'open' : '') + '><summary>' + a + '</summary>' + b + '</details>'
    );
  }
  function linkRow(label, end, action, i = '') {
    return btn(
      (i ? icon(i, 20) : '') +
        '<span class=grow>' +
        label +
        '</span><span class=end>' +
        end +
        '</span>' +
        icon('next', 16),
      action,
      'entry',
    );
  }
  const session = createGuide({
    btn,
    ic,
    sheet,
    go,
    linkRow,
    render,
    val,
    inspect: (p) => inspect(d.parts.indexOf(p)),
  });
  function goBack() {
    if (el('popup').children.length) return closeSheet();
    if (page === 'library') return;
    // The top arrow leaves the guide; "Previous wire" in the footer steps back.
    const last = history.pop();
    if (!last) return openPage('library');
    page = last.page;
    labState = '';
    render();
    el('sc').scrollTop = last.scroll;
  }
  function openPage(p) {
    if (el('popup').children.length) closeSheet();
    if (p === page) return;
    if (['settings', 'library'].includes(p) && p !== initial.route) {
      host.navigate(p);
      return;
    }
    if (['overview', 'lab', 'wiring', 'library', 'settings'].includes(p)) history = [];
    else history.push({ page, scroll: el('sc').scrollTop });
    if (p === 'evidence') section = 0;
    if (p === 'circuit') {
      scale = 1;
      planX = 0;
    }
    page = p;
    labState = '';
    render();
  }
  function choose(i) {
    host.navigate('sensor', sensors[i].id);
  }
  function closeSheet() {
    if (scrollBefore !== null) {
      el('sc').scrollTop = scrollBefore;
      scrollBefore = null;
    }
    release(el('popup'));
    el('popup').innerHTML = '';
    el('body').inert = false;
    lastFocus?.focus({ preventScroll: true });
    lastFocus = null;
    backMode();
  }
  function sheet(t, body) {
    if (!el('popup').children.length) lastFocus = tree.activeElement;
    el('body').inert = true;
    release(el('popup'));
    el('popup').innerHTML =
      '<div class=sheet ><article role="dialog" aria-modal="true" aria-labelledby=dialog-title><div class=sheet-head><div class=handle></div><div class=spread><h2 id=dialog-title>' +
      t +
      '</h2>' +
      ic('close', closeSheet, 'Close', 'disc') +
      '</div></div>' +
      body +
      '</article></div>';
    backMode();
    el('popup').querySelector('article').tabIndex = -1;
    el('popup').querySelector('article').focus({ preventScroll: true });
    let head = tree.querySelector('.sheet-head'),
      down;
    head.onpointerdown = (e) => {
      if (e.target.closest('button')) return;
      down = e.clientY;
      head.setPointerCapture(e.pointerId);
    };
    head.onpointerup = (e) => {
      if (down !== null && e.clientY - down > 46) closeSheet();
      down = null;
    };
  }
  function option(label, a, checked, t = '') {
    return btn(
      '<span class=grow>' + label + '</span><small>' + t + '</small>' + (checked ? icon('check', 20) : ''),
      a,
      'entry ' + (checked ? 'hot' : ''),
    ).replace('<button', '<button aria-pressed="' + checked + '"');
  }
  function filters() {
    sheet(
      'Sensor category',
      ['', ...new Set(sensors.map((x) => x.category))]
        .sort()
        .map((c) =>
          option(
            c ? catName(c) : 'All sensors',
            () => {
              cat = c;
              closeSheet();
              refreshResults();
            },
            cat === c,
            sensors.filter((x) => !c || x.category === c).length,
          ),
        )
        .join(''),
    );
  }
  function ordering() {
    sheet(
      'Sort sensors',
      ['Suggested', 'Part number', 'Category', 'Manufacturer']
        .map((x, i) =>
          option(
            x,
            () => {
              sort = i;
              closeSheet();
              refreshResults();
            },
            sort === i,
          ),
        )
        .join(''),
    );
  }
  function boardPicker() {
    sheet(
      'Default board',
      '<p>Applies to sensors without a board override.</p>' +
        mcus.map((x, j) => option(boardChoice(x), () => adjust(true, 'm', j), pref.m === j)).join('') +
        btn('Board defaults', go('settings'), 'primary secondary'),
    );
  }
  function library() {
    let board = mcus[pref.m];
    return (
      btn(
        '<div><div class=eyebrow>My board</div><h2 class=row>' +
          board.name +
          icon('down', 17) +
          '</h2><small>' +
          boardName(board) +
          '</small></div>' +
          boardArt(board),
        boardPicker,
        'board',
        'Default board ' + board.name + ', change board',
      ) +
      '<div class=tools><div class="row search">' +
      icon('search', 20) +
      '<input id=query aria-label="Search sensors" placeholder="Search sensors or parts" value="' +
      esc(q) +
      '" autocomplete=off>' +
      ic(
        'close',
        () => {
          q = '';
          el('query').value = '';
          refreshResults();
          el('query').focus();
        },
        'Clear search',
      ).replace('<button', '<button id=clear') +
      '</div>' +
      btn(icon('filter'), filters, 'filter', 'Filter by category').replace('<button', '<button id=filter') +
      '</div><div id=results></div>'
    );
  }
  function refreshResults() {
    let normalize = (t) => t.toLowerCase().replaceAll('²', '2').replaceAll('-', '');
    let a = sensors
      .map((_, i) => i)
      .filter((i) => {
        let x = sensors[i];
        return (
          (!cat || x.category === cat) &&
          normalize(q)
            .split(/\s+/)
            .every((w) =>
              normalize(
                [
                  names[i],
                  desc[i],
                  x.name,
                  x.id,
                  x.category,
                  x.manufacturer,
                  x.measurand,
                  types[x.output.kind],
                ].join(' '),
              ).includes(w),
            )
        );
      })
      .sort((i, j) => {
        const k = [null, null, 'category', 'manufacturer'][sort];
        return (
          (sort === 0 ? rank(i) - rank(j) : k ? sensors[i][k].localeCompare(sensors[j][k]) : 0) ||
          names[i].localeCompare(names[j])
        );
      });
    release(el('results'));
    el('results').innerHTML =
      '<div class="spread bar"><div class=row><h2 role=status>' +
      (cat ? catName(cat) : q ? 'Results' : 'Sensors') +
      '</h2><span class=tag>' +
      a.length +
      '</span>' +
      (cat
        ? ic(
            'close',
            () => {
              cat = '';
              refreshResults();
            },
            'Remove category',
          )
        : '') +
      '</div>' +
      btn(icon('sort', 16) + ['Sort', 'Part no.', 'Category', 'Maker'][sort], ordering) +
      '</div><div id=grid>' +
      a
        .map((i) => {
          let x = sensors[i];
          return btn(
            '<div class=art>' +
              sensorArt(x) +
              '</div><div class=grow><h3>' +
              desc[i] +
              '</h3><small>' +
              names[i] +
              (sort === 3 ? ' · ' + x.manufacturer : examples.includes(x.id) ? ' · Board example' : '') +
              (x.verification.status === 'pending' ? ' · Pending' : '') +
              '</small></div>' +
              icon('next', 17),
            () => choose(i),
            'item',
            [names[i], desc[i], x.verification.status, types[x.output.kind], supply(x)].join(', '),
          );
        })
        .join('') +
      '</div>' +
      (a.length
        ? btn(icon('info', 16) + 'Specification status', go('about'), 'muted about')
        : '<div class=empty>' +
          icon('search', 42) +
          '<h2>No matching sensors</h2><p>Try a part number, manufacturer or signal type.</p>' +
          btn(
            'Clear search and filters',
            () => {
              cat = q = '';
              render();
            },
            'primary',
          ) +
          '</div>');
    el('clear').style.display = q ? 'flex' : 'none';
    el('filter').classList.toggle('filtered', !!cat);
  }
  function docLink(z, r) {
    if (!z) return '';
    let url = z.readFrom || z.url,
      src = z.docNumber || z.title,
      pageNum = r?.page;
    let label =
      (r ? src + (pageNum ? ' · p. ' + pageNum : '') : z.title) +
      '<small>' +
      (r ? r.where || z.publisher : [z.docNumber, z.publisher].filter(Boolean).join(' · ')) +
      '</small>';
    return url && /^https?:/.test(url)
      ? '<a class=source target=_blank rel=noopener href="' +
          esc(url) +
          (pageNum && /\.pdf$/i.test(url) ? '#page=' + pageNum : '') +
          '"><span class=grow>' +
          label +
          '</span>' +
          icon('external', 17) +
          '</a>'
      : '<div class="note muted">' +
          label +
          '<small>Reference only · ' +
          (z.localFile || 'No public link in library') +
          '</small></div>';
  }
  function ref(r) {
    if (!r) return '';
    return docLink((r.of === 'mcu' ? m : s).sources[r.doc], r);
  }
  function metric(entries) {
    return (
      '<div class=metric>' +
      entries
        .map(
          ([l, v, c]) => '<div><small>' + l + '</small><b class="num ' + (c || '') + '">' + v + '</b></div>',
        )
        .join('') +
      '</div>'
    );
  }
  function warnings() {
    const warnings = d.checks.filter((x) => x.level === 'warn' || x.level === 'error');
    const partial = s.verification.status === 'partial';
    if (!warnings.length && !partial) return '';
    return (
      '<div class="review"><b class="row ' +
      (d.status === 'blocked' ? 'bad' : 'warn') +
      '">' +
      icon('warn', 18) +
      (d.status === 'blocked' ? 'Design blocked' : 'Check before wiring') +
      '</b>' +
      (partial ? '<p>Some specifications still need confirmation. Check your exact module.</p>' : '') +
      (warnings.length
        ? '<ul class="tips">' +
          warnings.map((x) => '<li>' + plainSymbols(x.text) + '</li>').join('') +
          '</ul>'
        : '') +
      '</div>'
    );
  }
  function adcPins() {
    return d.adc.channels ? d.adc.channels.map((c) => c.pin).join(' · ') : d.adc.pinHint.split(' ')[0];
  }
  function checks() {
    const address = { sgp30: '0x58', bme280: '0x77', 'mpu-6050': '0x68', max30102: '0x57' }[s.id];
    const pinFor = (from) => plan?.connections.find((x) => x.from.label === from)?.to.label ?? '—';
    const rows = [['Power supply', d.rail + ' V']];
    if (d.adc) {
      rows.push(
        [d.adc.channels ? 'Analog inputs' : 'Analog input', adcPins()],
        ['Input error', '±' + formatEng(d.adc.inputReferredError, 'V')],
      );
    } else if (address) {
      rows.push(['I²C address', address]);
      if (is('sgp30')) rows.push(['Reading rate', 'Once a second']);
      else if (is('bme280')) rows.push(['IIR coefficient', String(2 ** cfg.iir)]);
      else rows.push(['Data pin', pinFor(is('max30102') ? 'D/T' : 'SDA')]);
    } else if (is('ds18b20')) {
      rows.push(
        ['Resolution', 9 + cfg.bits + ' bits'],
        ['Data pin', pinFor('DQ')],
      );
    } else if (is('hc-sr04')) {
      rows.push(
        ['Trigger', pinFor('TRIG')],
        ['Echo input', plan?.connections.at(-1).to.label ?? '—'],
      );
    }
    const pass = d.status === 'ok';
    return (
      '<section class="checks"><h3 class="row ' +
      (pass ? 'ok' : '') +
      '">' +
      (pass ? icon('ok', 19) + 'Design checks passed' : 'Design settings') +
      '</h3>' +
      rows.map(([label, value]) => row((pass ? icon('check', 15) : '') + label, value)).join('') +
      btn('View all checks' + icon('next', 16), go('evidence'), 'hot') +
      '</section>'
    );
  }
  function overview() {
    const pending = s.verification.status === 'pending';
    const photo = () =>
      sheet(
        names[idx],
        '<div class="enlarged">' +
          sensorArt(s) +
          '</div>' +
          '<p>' +
          (plan?.hardware || s.name) +
          '. Check your package and pin labels.</p>' +
          photoLink(s),
      );
    const subtitle = plan?.hardware || s.manufacturer + ' · ' + names[idx];
    const fitted = plan?.included.length;
    return (
      btn(
        sensorArt(s) + '<span>' + icon('expand', 17) + '</span>',
        photo,
        'hero photo-' + s.id,
        'Enlarge sensor photo',
      ) +
      '<h1 class="measure">' +
      desc[idx] +
      '</h1><p class="model">' +
      subtitle +
      '</p>' +
      (pending
        ? '<div class="note"><b>Datasheet review pending</b><p>Wiring and simulation will be available once the specifications are checked.</p></div>'
        : linkRow('Board', m.name, go('setup'), 'chip') +
          warnings() +
          (d.status === 'blocked'
            ? btn('Change board setup', go('setup'), 'primary')
            : checks() +
              linkRow(
                fitted ? 'Parts already fitted' : 'Parts list',
                fitted ? (d.adc?.channels ? 'Filter capacitors on board' : 'Pull-ups on board') : String(plan?.external.length ?? d.parts.length),
                go('parts'),
                'list',
              ) +
              linkRow('Firmware', '', go('firmware'), 'code') +
              linkRow('Circuit diagram', 'Advanced', go('circuit'), 'chip'))) +
      linkRow('Checks & sources', '', go('evidence'), 'book') +
      (!pending
        ? details(
            'Specification status',
            ver(s, true) + '<p>' + plainSymbols(s.verification.notes || '') + '</p>',
          )
        : '')
    );
  }
  function partsPage() {
    return (
      title('Parts list') +
      row('Board', m.name, 'line') +
      (plan
        ? '<p>' +
          plan.hardware +
          '</p>' +
          plan.included.map((x) => '<p>' + x + '</p>').join('') +
          (plan.external.length ? ey('Add these parts') + parts(plan.external) : '') +
          (is('ad8232') ? '<p>The two filters are fitted on the SparkFun breakout.</p>' : '') +
          (d.parts.length > plan.external.length
            ? details(
                'Reference design parts',
                '<p>These are example circuit values. The parts already on a breakout may differ.</p>' +
                  parts(d.parts.filter((p) => !plan.external.includes(p))),
              )
            : '')
        : partGroups()) +
      linkRow('Circuit diagram', 'Advanced', go('circuit'), 'chip')
    );
  }
  function evidence() {
    let list = d.checks
      .slice()
      .sort(
        (a, b) =>
          ['error', 'warn', 'ok', 'info'].indexOf(a.level) - ['error', 'warn', 'ok', 'info'].indexOf(b.level),
      );
    return (
      title('Checks & sources') +
      seg(['Checks', 'Choices', 'Sources'], section, (j) => () => {
        section = j;
        render();
      }) +
      (section === 0
        ? list
            .map(
              (x) =>
                '<div class="row line" style="align-items:flex-start"><span class="' +
                x.level +
                '">' +
                icon(x.level === 'error' ? 'warn' : x.level, 20) +
                '</span><div class=grow><b class="' +
                x.level +
                '">' +
                { error: 'Blocked', warn: 'Review', info: 'Note', ok: 'Passed' }[x.level] +
                '</b><p>' +
                plainSymbols(x.text) +
                '</p>' +
                ref(x.ref) +
                '</div></div>',
            )
            .join('')
        : section === 1
          ? d.assumptions.length
            ? '<p>These assumptions affect the design. Check them against your build.</p>' +
              lines(d.assumptions.map(plainSymbols))
            : '<div class=note>No assumptions for this configuration.</div>'
          : [s, m]
              .map(
                (x) =>
                  ey(x === s ? names[idx] : m.name) +
                  photoLink(x) +
                  (Object.values(x.sources)
                    .map((z) => '<div class=line>' + docLink(z) + '</div>')
                    .join('') || '<p>No reviewed document is available yet.</p>'),
              )
              .join(''))
    );
  }
  function lines(a) {
    return (
      a
        .map(
          (x, i) =>
            '<div class="row line" style="align-items:flex-start"><b class="mono hot">' +
            String(i + 1).padStart(2, '0') +
            '</b><div class=grow>' +
            x +
            '</div></div>',
        )
        .join('') || '<p>No entries for this design.</p>'
    );
  }
  function adjust(g, k, v) {
    if (g) {
      pref[k] = v;
    } else {
      if (cfg[k] === v) return;
      session.reset();
      selected = -1;
      cfg[k] = v;
      if (k === 'm') {
        if (v === pref.m) delete over[idx];
        else over[idx] = v;
      }
      step = 0;
      marker = null;
      hidden = {};
      scale = 1;
      planX = 0;
    }
    if (g || k === 'm') persist();
    render(true);
  }
  function about() {
    return (
      '<div class="brand" style="margin:25px 0">' +
      logo +
      'SensorKit <small>1.0.0</small></div><p>Plan sensor circuits and explore simulated signals. Photos show specific hardware examples. Find photo credits in Checks & sources. Check the exact package and pinout in the manufacturer’s documents.</p><h2>Specification status</h2>' +
      ['verified', 'partial', 'pending']
        .map((status) => sensors.findIndex((x) => x.verification.status === status))
        .map((i, j) =>
          i < 0
            ? ''
            : '<div class=key>' +
              ver(sensors[i], true) +
              '<p>' +
              [
                'Listed specifications were checked against the cited pages.',
                'Some specifications still need confirmation.',
                'Wiring and simulation are unavailable until the datasheet is reviewed.',
              ][j] +
              '</p></div>',
        )
        .join('') +
      '<h2>Filter Lab</h2><p>Signals are synthetic and intended for learning. Calculated checks do not certify a physical circuit.</p>'
    );
  }

  let scrollBefore = null;
  function filterGroup(k) {
    let block = d.chain.filter((x) => x.kind === 'filter-block')[k];
    sheet(block.label, parts(d.parts.filter((p) => block.partIds.includes(p.id))));
  }
  function inspect(i) {
    let p = d.parts[i];
    selected = i;
    if (el('drawing')) {
      let sc = el('sc'),
        draw = el('drawing');
      scrollBefore = sc.scrollTop;
      repaint();
      let part = draw.querySelector('[data-part="' + i + '"]');
      if (part) {
        let a = part.getBoundingClientRect(),
          b = draw.getBoundingClientRect();
        if (a.left < b.left || a.right > b.right)
          draw.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
        sc.scrollTop += a.top - sc.getBoundingClientRect().top - 68;
      }
    }
    sheet(
      p.id + ' · ' + val(p),
      (p.cutoff
        ? cutoffExplanation(p)
        : '<h3 style="margin-top:15px">' +
          plainSymbols(p.role) +
          '</h3><p>' +
          plainSymbols(p.why) +
          '</p>' +
          (p.formula ? details('How it’s calculated', math(p.formula)) : '')) +
        ref(p.ref) +
        btn('Done', closeSheet, 'primary'),
    );
  }
  function cutoffExplanation(p) {
    const { hz, targetHz, ohms, minimum } = p.cutoff;
    const result = formatEng(hz, 'Hz');
    // R is what the capacitor sees: R1 ∥ R2 for a divider, Rs for a series resistor.
    const source = minimum
      ? 'Maximum source resistance'
      : d.chain.some((x) => x.kind === 'divider')
        ? 'Resistance (R1 ∥ R2)'
        : d.chain.some((x) => x.kind === 'series-r')
          ? 'Resistance (Rs)'
          : 'Source resistance';
    return (
      '<h3>Smooth the reading</h3><p>This capacitor reduces rapid changes at the board input.</p>' +
      '<div class="equation"><small>Cutoff frequency</small><h2>fc ' +
      (minimum ? '≥ ' : '= ') +
      result +
      '</h2><small>Target ' +
      formatEng(targetHz, 'Hz') +
      '</small></div>' +
      details(
        'How we got ' + result,
        math('fc = 1 ÷ (2π × R × C)') +
          row(source, formatEng(ohms, 'Ω'), 'line') +
          row('Capacitance', val(p), 'line') +
          math('1 ÷ (2π × ' + formatEng(ohms, 'Ω') + ' × ' + val(p) + ') ≈ ' + result) +
          '<p>We used the selected standard capacitor value. The calculation uses unrounded values.</p>',
      ) +
      details(
        'What does fc mean?',
        '<p>At this frequency, the filter passes about 71% of the original signal amplitude. It reduces faster changes even more.</p>',
      ) +
      details('Capacitor selection', math(p.formula))
    );
  }
  function parts(arr = d.parts) {
    return arr
      .map((p) =>
        btn(
          '<span class=mono>' +
            p.id +
            '</span><span class=grow>' +
            plainSymbols(p.role) +
            '</span><span class="mono end">' +
            val(p) +
            '</span>' +
            icon('next', 15),
          () => inspect(d.parts.indexOf(p)),
          'entry part',
        ),
      )
      .join('');
  }
  function partGroups() {
    let blocks = d.chain.filter((x) => x.kind === 'filter-block');
    return (
      blocks.map((b) => ey(b.label) + parts(d.parts.filter((p) => b.partIds.includes(p.id)))).join('') +
      (blocks.length ? ey('Pin network') : '') +
      parts(d.parts.filter((p) => !blocks.some((b) => b.partIds.includes(p.id))))
    );
  }
  const wire = (path, c = 'currentColor') => line(path, c, 1.9),
    jr = (x, y, c = 'currentColor') => dot(x, y, 3.2, c);
  function schematic() {
    const hot = 'var(--hot)',
      paper = 'var(--panel)',
      ink = 'var(--fg)',
      sub = 'var(--sub)',
      sig = 'currentColor',
      lib = d.parts,
      ends = d.chain.at(-1),
      get = (k) => d.chain.find((a) => a.kind === k),
      pulse = get('pulse-io'),
      bus = get('i2c-bus'),
      one = get('onewire-bus'),
      res = get('resistive-divider'),
      byp = get('bypass'),
      div = get('divider'),
      ser = get('series-r'),
      cap = get('shunt-c'),
      blocks = d.chain.filter((a) => ['filter-block', 'onboard-filter'].includes(a.kind));
    let x = 45,
      y = 135,
      gnd = 263,
      art = '',
      paths = '',
      partsSvg = '',
      Y1 = bus || pulse ? y - 17 : y,
      Y2 = y + 17,
      pin = ends.label.split(' ')[0];
    let box = (x, y, w, h, c = ink, fill = paper, r = 5) =>
      '<rect x="' +
      x +
      '" y="' +
      y +
      '" width="' +
      w +
      '" height="' +
      h +
      '" stroke="' +
      c +
      '" stroke-width="1.65" fill="' +
      fill +
      '" rx="' +
      r +
      '"/>';
    let label = (x, y, t, c = sig, size = 12) => txt(x, y, t, size, c, 570),
      text = (x, y, t) => label(x, y, t, sub, 11);
    function part(id, x, y, w, h, body) {
      let j = lib.findIndex((p) => p.id === id),
        sel = selected === j;
      if (j < 0) throw Error('Missing part ' + id);
      if (h < 48)
        return (
          '<g data-part="' +
          j +
          '" style="color:' +
          (sel ? hot : ink) +
          '">' +
          rect(x, y, w, h, sel ? '#ff5b2220' : 'transparent', 7) +
          body(lib[j], sel) +
          '</g>'
        );
      return (
        '<g role="button"  tabindex="0" aria-label="' +
        id +
        ' ' +
        val(lib[j]) +
        '" data-part="' +
        j +
        '" data-action="' +
        bind(() => inspect(j)) +
        '" style="color:' +
        (sel ? hot : ink) +
        '">' +
        rect(x, y, w, h, sel ? '#ff5b2220' : 'transparent', 7) +
        body(lib[j], sel) +
        '</g>'
      );
    }
    function rh(id, x, y, down = false) {
      return part(
        id,
        x - 34,
        down ? y - 9 : y - 49,
        68,
        62,
        (p) =>
          box(x - 17, y - 6, 34, 12, sig, paper, 1) +
          label(x, y + (down ? 27 : -29), id) +
          label(x, y + (down ? 41 : -15), val(p), sig, 11.2),
      );
    }
    function rv(id, x, y, side = 1, isCap = false) {
      let lx = x + side * 40;
      return part(
        id,
        x - (side === 1 ? 12 : 72),
        y - 25,
        84,
        50,
        (p) =>
          (isCap
            ? line('M' + (x - 13) + ' ' + (y - 5) + 'h26m-26 10h26', sig, 2.2)
            : box(x - 6, y - 16, 12, 32, sig, paper, 1)) +
          label(lx, y - 2, id) +
          label(lx, y + 13, p.value === undefined ? 'TBD' : val(p), sig, 11),
      );
    }
    function unit(x, name, labels) {
      let h = labels.length === 2 ? 94 : 76,
        cy = labels.length === 2 ? 125 : 129;
      paths += wire('M' + x + ' ' + (cy + h / 2) + 'V' + gnd, sub);
      art +=
        box(x - 40, cy - h / 2, 80, h, ink, paper, 9) +
        label(x, cy - h / 2 + 20, name, ink, Math.min(12, 114 / name.length)) +
        labels.map((l, j) => text(x, labels.length === 2 ? (j ? Y2 : Y1) + 4 : y + 13, l)).join('');
    }
    let railTo = x;
    if (res) {
      paths += wire('M45 28V263') + jr(45, y);
      let top = res.sensorOnTop ? 78 : 202;
      art +=
        box(39, top - 15, 12, 30) + wire('M32 ' + (top + 17) + 'l26-34') + text(92, top + 3, res.sensorLabel);
      partsSvg += rv(res.fixedPartId, 45, res.sensorOnTop ? 202 : 78, 1);
    } else {
      paths += wire('M45 28V91', hot);
      const labels = bus
        ? is('bme280')
          ? ['SDI', 'SCK']
          : ['SDA', 'SCL']
        : pulse
          ? ['TRIG', 'ECHO']
          : [get('sensor').pin];
      unit(45, names[idx], labels);
    }
    let start = x;
    if (byp) {
      x += 76;
      railTo = x;
      paths += wire('M' + x + ' 28V197', hot) + wire('M' + x + ' 207V263', sub);
      partsSvg += rv(byp.partId, x, 202, -1, true);
    }
    let blocksLeft = x + 58;
    for (let b of blocks) {
      let cx = blocksLeft + 71;
      paths += wire('M' + start + ' ' + y + 'H' + blocksLeft);
      let n = b.partIds?.length || 0,
        high = n ? 34 + n * 25 : 86,
        top = y - high / 2;
      art +=
        box(blocksLeft, top, 142, high, sub, paper, 10) +
        label(
          cx,
          top + 19,
          n ? (b.partIds[0] === 'HP-C1' ? 'High-pass' : 'Low-pass') : 'On-board filter',
          ink,
          12,
        );
      if (!n) {
        let t = (b.label || '').replace(/^MyoWare\s+/i, ''),
          band = t.match(/^(.*?)\s*\(?([\d.]+\s*[–-]\s*[\d.]+\s*Hz|[\d.]+\s*Hz)\)?$/);
        art += band
          ? text(
              cx,
              top + 42,
              (band[1] || 'filter').replace(/^./, (c) => c.toUpperCase()),
            ) + text(cx, top + 60, band[2])
          : text(cx, top + 51, t);
      } else
        b.partIds.forEach((id, k) => {
          let cy = top + 35 + k * 25;
          partsSvg += part(
            id,
            blocksLeft + 3,
            cy - 10,
            136,
            23,
            (p) => label(cx - 34, cy + 5, id, sig, 11.2) + label(cx + 33, cy + 5, val(p), sig, 11.2),
          );
        });
      if (n)
        partsSvg +=
          '<rect role="button" aria-label="Inspect ' +
          b.label +
          ' parts" tabindex="0" style="cursor:pointer" x="' +
          blocksLeft +
          '" y="' +
          top +
          '" width="142" height="' +
          high +
          '" fill="transparent" data-action="' +
          bind(() => filterGroup(blocks.indexOf(b))) +
          '"/>';
      x = blocksLeft + 142;
      start = x;
      blocksLeft = x + 27;
    }
    let dest = 301;
    if (bus || one) {
      let left = bus ? 120 : 170;
      railTo = bus ? 205 : left;
      paths += wire('M45 ' + Y1 + 'H301') + (bus ? wire('M45 ' + Y2 + 'H301') : '');
      for (let j = 0; j < (bus ? 2 : 1); j++) {
        let xx = left + j * 85,
          y1 = j ? Y2 : Y1;
        paths += wire('M' + xx + ' 28V' + y1, hot) + jr(xx, 28, hot) + jr(xx, y1);
        partsSvg += rv((bus || one).pullUpPartId, xx, 60, 1);
      }
    } else if (pulse) {
      paths += wire('M45 ' + Y1 + 'H301 M45 ' + Y2 + 'H301');
      if (pulse.echoR1PartId) {
        paths += wire('M211 ' + Y2 + 'V263') + jr(211, Y2);
        partsSvg += rh(pulse.echoR1PartId, 143, Y2, true) + rv(pulse.echoR2PartId, 211, 218, 1);
      }
    } else {
      let r = blocks.length ? x + 45 : res ? 0 : byp ? x + 56 : 122,
        split = r + 39;
      let cc = res ? 195 : split + 69;
      dest = Math.max(301, cc + 73);
      paths += wire('M' + start + ' 135H' + dest);
      if (div || ser) partsSvg += rh(div ? div.r1PartId : ser.partId, r, 135);
      if (div) {
        paths += wire('M' + split + ' 135V263') + jr(split, 135);
        partsSvg += rv(div.r2PartId, split, 202, -1);
        if (byp) {
          /* space bypass label above divider */
        }
      }
      if (cap) {
        paths += wire('M' + cc + ' 135V197') + wire('M' + cc + ' 207V263', sub) + jr(cc, 135);
        partsSvg += rv(cap.partId, cc, 202, 1, true);
      }
    }
    const signalPins = plan?.connections
      .filter((c) => c.to.kind === 'board' && !['GND', '3V3', '5V'].includes(c.to.label))
      .map((c) => c.to.label);
    unit(dest, m.name, signalPins?.length ? signalPins : [pin]);
    paths += wire('M45 263H' + dest, sub) + wire('M45 28H' + Math.max(railTo, 60), hot);
    let w = dest + 46;
    art +=
      rect(9, 16, 62, 24, 'var(--tint)', 7) + label(40, 32, d.rail + ' V', hot) + label(45, 282, 'GND', sub);
    let width = Math.max(Math.min(el('drawing').clientWidth, 560), w > 360 ? w : 347) * scale;
    return (
      '<svg viewBox="0 0 ' +
      w +
      ' 297" width="' +
      width +
      '" role="group" aria-label="' +
      names[idx] +
      ' circuit to ' +
      m.name +
      '. Select a part here or in the list below.">' +
      paths +
      art +
      partsSvg +
      '</svg>'
    );
  }
  function repaint() {
    let a = el('drawing');
    if (!a) return;
    release(a);
    a.innerHTML = schematic();
    a.scrollLeft = planX;
    el('smaller').disabled = scale <= 1;
    el('larger').disabled = scale >= 2;
    el('fit').textContent = Math.round(scale * 100) + '%';
    el('pan').hidden = a.scrollWidth <= a.clientWidth;
    panState(a);
  }
  function panState(a) {
    let bar = el('thumb');
    if (!bar || !a.scrollWidth) return;
    bar.style.width = (100 * a.clientWidth) / a.scrollWidth + '%';
    bar.style.left = (100 * a.scrollLeft) / a.scrollWidth + '%';
    el('panBack').disabled = a.scrollLeft < 1;
    el('panNext').disabled = a.scrollLeft + a.clientWidth >= a.scrollWidth - 1;
  }
  function zoom(v) {
    let a = el('drawing'),
      ratio = (a.scrollLeft + a.clientWidth / 2) / a.scrollWidth;
    scale = v ? Math.min(2, Math.max(1, scale + v)) : 1;
    repaint();
    a.scrollLeft = v ? ratio * a.scrollWidth - a.clientWidth / 2 : 0;
    planX = a.scrollLeft;
  }
  function circuit() {
    return (
      (is('ad8232')
        ? '<p>Bare-chip reference design. The SparkFun module already has filters. Follow the guide for its external connections.</p>'
        : '') +
      '<div class=spread style="margin-top:12px"><h2 style="margin:0">Circuit</h2>' +
      btn(icon('chip', 17) + m.name + icon('down', 15), go('setup'), 'mono') +
      '</div><div class=plan><div class=spread><b class=mono>' +
      d.rail +
      ' V · ' +
      ({ gpio: 'Pulse', onewire: '1-Wire', i2c: 'I²C', adc: d.chain.at(-1).label.split(' ')[0] }[
        d.chain.at(-1).fn
      ] || 'Signal') +
      '</b><div class=row>' +
      ic('minus', () => zoom(-0.5), 'Zoom out').replace('<button', '<button id=smaller') +
      btn('100%', () => zoom(0), 'mono', 'Reset zoom').replace('<button', '<button id=fit') +
      ic('zoom', () => zoom(0.5), 'Zoom in').replace('<button', '<button id=larger') +
      '</div></div><div class="schematic dots" id=drawing></div></div><div id=pan>' +
      ic(
        'back',
        () => {
          let a = el('drawing');
          a.scrollLeft -= a.clientWidth * 0.75;
        },
        'Pan left',
      ).replace('<button', '<button id=panBack') +
      '<span><i id=thumb></i></span>' +
      ic(
        'next',
        () => {
          let a = el('drawing');
          a.scrollLeft += a.clientWidth * 0.75;
        },
        'Pan right',
      ).replace('<button', '<button id=panNext') +
      '</div><small>Tap a part to inspect its value and calculation.</small><div class="spread" style="margin:21px 0 4px"><h3>Parts</h3><span class=tag>' +
      d.parts.length +
      '</span></div>' +
      partGroups() +
      linkRow('Firmware', '', go('firmware'), 'code')
    );
  }

  function steps() {
    const names = {
      hp: 'Reduce slow drift',
      lp: 'Smooth rapid changes',
      pin: 'Steady the board input',
      hw: 'Steady the board input',
      notch: 'Remove mains hum',
      fw: 'Smooth the readings',
      median: 'Reject sudden spikes',
      dlpf: 'Reduce motion noise',
      conv: 'Round each reading',
      tm: 'Average the middle readings',
      avg: 'Average the readings',
      iir: cfg.iir ? 'Smooth pressure changes' : 'Skip pressure smoothing',
    };
    return [
      'Raw signal',
      ...sim.stages.map((x) => names[x.id] || plainSymbols(x.label)),
      'Best simulated fit',
      'Wiener reference',
    ];
  }
  function picker() {
    sheet(
      'Filter stages',
      steps()
        .map((x, i) =>
          option(
            '<span class=row><small class=mono>0' + (i + 1) + '</small>' + x + '</span>',
            () => changeStep(i),
            step === i,
          ),
        )
        .join(''),
    );
  }
  function changeStep(i) {
    step = i;
    hidden = {};
    marker = null;
    labState = '';
    render();
  }
  let scopeData = null;
  const fmt = (v) => Number(v.toPrecision(3));
  function plot(series, unit, lo, hi, log = false) {
    let all = series.flatMap((x) => Array.from(x[0])).filter(Number.isFinite),
      min = Math.min(...all),
      max = Math.max(...all),
      span = max - min || 1;
    let fy = (v) => 8 + (149 * (max - v)) / span;
    let svg =
      '<svg viewBox="0 0 324 187" width="100%" font-size="10.4" font-family="Mono" fill="#bdc5c6" ' +
      (log
        ? 'role="img" aria-label="Magnitude from ' + fmt(min) + ' to ' + fmt(max) + ' decibels"'
        : 'tabindex="0" role="slider" aria-label="Inspect sample time in seconds" aria-valuemin="' +
          lo +
          '" aria-valuemax="' +
          hi +
          '" aria-valuenow="' +
          (marker ?? lo) +
          '" class="plot"') +
      '>';
    for (let j = 0; j <= 8; j++) {
      let x = 46 + (271 * j) / 8,
        y = 8 + (149 * j) / 8;
      svg += '<path stroke="#384346" stroke-width=".8" d="M' + x + ' 8V157 M46 ' + y + 'H317"/>';
      if (!(j % 2))
        svg +=
          txt(21, y + 3, fmt(max - (span * j) / 8), 10, '#bcc6c7', 420) +
          '<text x="' +
          x +
          '" y="177" text-anchor="' +
          (j === 8 ? 'end' : j ? 'middle' : 'start') +
          '">' +
          fmt(log ? lo * (hi / lo) ** (j / 8) : lo + ((hi - lo) * j) / 8) +
          '</text>';
    }
    if (log && min < -3 && max > -3) svg += line('M46 ' + fy(-3) + 'H317', '#8a999e', 0.9);
    if (!log) scopeData = { series, lo, hi, unit, fy };
    return (
      svg +
      series
        .map(([a, c, n], i) =>
          hidden[n]
            ? ''
            : '<polyline class="' +
              (pref.animate && !log && marker === null ? 'sweep' : '') +
              '" fill="none" stroke="' +
              c +
              '" stroke-width="' +
              (i || log ? 1.65 : 0.9) +
              '" stroke-opacity="' +
              (i || log ? 1 : 0.69) +
              '" ' +
              (i === 1 ? 'stroke-dasharray="4 3"' : i === 0 && !log ? 'stroke-dasharray="1.2 1"' : '') +
              ' points="' +
              Array.from(
                a,
                (v, j) => (46 + (271 * j) / (a.length - 1)).toFixed(2) + ',' + fy(v).toFixed(2),
              ).join(' ') +
              '"/>',
        )
        .join('') +
      (log ? '' : '<g id=cursor></g>') +
      '</svg>' +
      row(unit, log ? 'Frequency (Hz)' : 'Time (s)', 'mono') +
      (log ? '' : '<div id=reading aria-live=polite></div>')
    );
  }
  function readAt(e) {
    let { series, lo, hi, fy } = scopeData,
      b = tree.querySelector('.plot'),
      n = series[0][0].length - 1;
    if (e) {
      let box = b.getBoundingClientRect();
      let f =
        e.type === 'keydown'
          ? ((marker ?? lo) - lo) / (hi - lo) + (['ArrowLeft', 'ArrowDown'].includes(e.key) ? -1 : 1) / n
          : (((e.clientX - box.left) / box.width) * 324 - 46) / 271;
      marker = lo + Math.max(0, Math.min(1, f)) * (hi - lo);
    }
    if (marker === null) return;
    let j = Math.round(((marker - lo) / (hi - lo)) * n),
      x = 46 + (271 * j) / n;
    marker = lo + ((hi - lo) * j) / n;
    b.setAttribute('aria-valuenow', marker);
    el('cursor').innerHTML =
      line('M' + x + ' 8V157', '#fff', 1) +
      series.map(([a, c, n]) => (hidden[n] ? '' : dot(x, fy(a[j]), 3.3, c))).join('');
    release(el('reading'));
    el('reading').innerHTML =
      '<div class="spread" style="margin-top:8px"><span class=mono>' +
      Number(marker.toFixed(5)) +
      ' s</span>' +
      ic(
        'close',
        () => {
          marker = null;
          el('reading').innerHTML = el('cursor').innerHTML = '';
        },
        'Clear cursor',
      ) +
      '</div><div class=spread>' +
      series
        .map(([a, c, n]) =>
          hidden[n] ? '' : '<span style="color:' + c + '" class=mono>' + n + '<br>' + fmt(a[j]) + '</span>',
        )
        .join('') +
      '</div>';
  }
  function toggleTrace(i) {
    let a = scopeData.series,
      n = a[i][2];
    if (!hidden[n] && a.filter((x) => !hidden[x[2]]).length === 1) {
      hidden = {};
      hidden[n] = true;
    } else hidden[n] = !hidden[n];
    render(true);
  }
  function lab() {
    let cacheKey = JSON.stringify([idx, cfg.m, cfg.rails, cfg.hz, cfg.bits, cfg.iir, cfg.protect]);
    if (labState === 'error')
      return (
        '<div class=empty>' +
        icon('warn', 40) +
        title('Simulation paused') +
        '<p>No new result is available. Retry this setup or change your board.</p>' +
        btn(
          'Retry',
          () => {
            labState = '';
            key = null;
            render();
          },
          'primary',
        ) +
        btn('Board setup', go('setup'), 'primary secondary') +
        '</div>'
      );
    if (labState === 'loading' || key !== cacheKey) {
      startRun(cacheKey);
      return (
        '<div class=empty role=status><div class=spin>' +
        icon('rev', 32) +
        '</div><h2>Simulating ' +
        names[idx] +
        '</h2><p>Comparing ' +
        sim.sweep.length +
        ' candidate filters on a synthetic signal.</p>' +
        '</div>'
      );
    }
    let r = result,
      st = sim.stages[step - 1],
      opt = step === sim.stages.length + 1,
      tr = st ? r.stages[step - 1] : opt ? r.optimal : r.wiener,
      prev = step <= 1 ? r.inputSnrDb : st ? r.stages[step - 2].snrDb : r.combined.snrDb,
      gain = tr.snrDb - prev,
      skip = Math.min(Math.round(r.fs), Math.floor(r.clean.length / 5)),
      end = is('ad8232') && !whole ? Math.min(skip + 3 * r.fs, r.clean.length) : r.clean.length,
      series = [
        [r.noisy, '#a4afb3', 'Input'],
        [r.clean, '#68e1c5', 'Clean'],
        ...(step ? [[tr.output, '#ff7848', 'Output']] : []),
      ],
      stats = step
        ? [
            [(st ? 'Before' : 'Chain') + ' · dB', prev.toFixed(1)],
            ['After · dB', tr.snrDb.toFixed(1)],
            ['Change · dB', (gain > 0 ? '+' : '') + gain.toFixed(1), 'hot'],
          ]
        : [
            ['Input SNR · dB', prev.toFixed(1)],
            ['Sample rate', r.fs + ' Hz'],
          ],
      extra = '';
    if (st) {
      let own = st.steps.flatMap((a) => (['bosch-iir', 'hold'].includes(a.kind) ? [a.rateHz / 2] : [])),
        lo = Math.max(0.01, sim.bandHz / 100),
        hi = Math.min(r.fs / 2, ...own),
        mag = Array.from({ length: 150 }, (_, j) => stepsMagDb(st.steps, lo * (hi / lo) ** (j / 149)));
      extra = mag.every(Number.isFinite)
        ? '<div class=scope style="padding-top:18px">' +
          plot([[mag, '#ff7344', 'Response']], 'Gain (dB)', lo, hi, true) +
          '</div>'
        : '<p>This nonlinear stage has no single frequency response. Compare its traces above.</p>';
    }
    if (opt) {
      let a = r.ranked.slice(0, 5),
        best = a[0].snrDb,
        worst = Math.min(...a.map((x) => x.snrDb), r.inputSnrDb);
      extra =
        '<h2>Top candidates</h2>' +
        a
          .map(
            (x, j) =>
              '<div class=line><div class=grow>' +
              x.label +
              '<div class=hist><i style="width:' +
              Math.max(2, (100 * (x.snrDb - worst)) / Math.max(1e-6, best - worst)) +
              '%"></i></div></div><b class=mono>' +
              x.snrDb.toFixed(1) +
              ' dB</b></div>',
          )
          .join('');
    }
    return (
      '<div class=track>' +
      steps()
        .map((x, j) => '<i class="' + (j <= step ? 'done' : '') + '"></i>')
        .join('') +
      '</div><div class=spread>' +
      btn('Stage ' + (step + 1) + ' of ' + steps().length + icon('down', 16), picker, 'hot') +
      '<small class=mono>Synthetic · ' +
      r.fs +
      ' Hz</small></div><h2 style="margin:4px 0 8px">' +
      steps()[step] +
      '</h2><p>' +
      (st
        ? Math.abs(gain) < 0.05
          ? 'The signal-to-noise ratio changed by less than 0.1 dB.'
          : 'The signal-to-noise ratio ' +
            (gain > 0 ? 'rose' : 'fell') +
            ' by ' +
            Math.abs(gain).toFixed(1) +
            ' dB in this stage.'
        : !step
          ? sim.scenario
          : opt
            ? 'Lowest mean squared error among ' + sim.sweep.length + ' candidates.'
            : 'An offline benchmark that uses future samples.') +
      '</p><div class=scope><div class=spread>' +
      series
        .map(([a, c, n], i) =>
          btn(n, () => toggleTrace(i), 'trace').replace(
            '<button',
            '<button aria-pressed="' + !hidden[n] + '" style="color:' + c + '"',
          ),
        )
        .join('') +
      '</div>' +
      plot(
        series.map(([a, c, n]) => [a.slice(skip, end), c, n]),
        r.unit,
        skip / r.fs,
        (end - 1) / r.fs,
      ) +
      '</div><div class=spread style="margin-top:14px"><h3>Signal-to-noise ratio</h3>' +
      btn(icon('info', 19), signalInfo, 'icon', 'About this simulation') +
      '</div><div style="margin-top:-19px">' +
      metric(stats) +
      '</div>' +
      details(
        step ? 'What changed?' : 'How to read this',
        '<p>' +
          (st
            ? plainSymbols(st.teach.why)
            : !step
              ? 'Clean is the simulated reference. Tap a label to hide a trace or touch the plot to read a sample.'
              : opt
                ? r.optimal.label
                : 'The Wiener filter uses future samples. Compare this offline result with the complete chain.') +
          '</p>',
      ) +
      details(
        'Technical details',
        (st ? '<h3>' + plainSymbols(st.label) + '</h3><p>' + plainSymbols(st.teach.what) + '</p>' : '') +
          math(
            st
              ? st.teach.formula
              : !step
                ? 'SNR = 10 log₁₀(Psignal / Pnoise)'
                : opt
                  ? 'MSE = Σ(y[n] − s[n])² / N'
                  : 'H(f) = Sₛ(f) / (Sₛ(f) + Sₙ(f))',
          ),
      ) +
      (extra ? details(opt ? 'Compare filters' : 'Frequency response', extra) : '')
    );
  }
  function signalInfo() {
    sheet(
      'Synthetic signal',
      (is('ad8232')
        ? btn(
            whole ? 'Show 3 seconds' : 'Show full trace',
            () => {
              whole = !whole;
              marker = null;
              render(true);
            },
            'hot',
          )
        : '') +
        '<p>' +
        sim.description +
        '</p><h2>Reading the plot</h2><p>Input is the original noisy signal. Clean is the reference. Output shows the selected processing result. Touch the plot to inspect a sample.</p><h2>Signal-to-noise ratio</h2><p>Higher values mean less noise relative to the signal. A stage compares against the previous step. The best candidate and Wiener reference compare against the complete chain.</p>',
    );
  }
  function render(keep = false) {
    cancelRun();
    actions = [];
    free = [];
    scrollBefore = null;
    let scroll = keep ? el('sc')?.scrollTop : 0,
      focused = keep ? tree.activeElement?.getAttribute('data-action') : null;
    s = sensors[idx];
    m = mcus[cfg.m];
    // Wire steps, tabs and sheets re-render often; the design only changes with the setup.
    const designKey = [idx, cfg.m, cfg.rails, cfg.hz, cfg.protect, cfg.iir, cfg.bits].join();
    if (designKey !== lastDesignKey) {
      lastDesignKey = designKey;
      d = design(s, m, {
        rails: cfg.rails ? [3.3] : [3.3, 5],
        mainsHz: cfg.hz ? 60 : 50,
        protectAgainstSupplyFault: cfg.protect,
        bmeIir: 2 ** cfg.iir,
        ds18b20Bits: 9 + cfg.bits,
      });
      plan = wiringGuide(d, m);
    }
    sim = d.simulation;
    if (
      (d.status === 'blocked' && ['lab', 'parts', 'circuit', 'firmware'].includes(page)) ||
      (!plan && page === 'wiring')
    ) {
      page = 'overview';
      history = [];
    }
    applyTheme();
    let home = page === 'library',
      top = ['overview', 'lab', 'wiring'].includes(page),
      sub = ['about', 'settings', 'unknown'].includes(page);
    let head = home
      ? '<div class=top><div class=brand>' +
        logo +
        'SensorKit</div>' +
        ic('settings', go('settings'), 'Settings', 'disc') +
        '</div>'
      : '<div class=top>' +
        ic(android ? 'arrowback' : 'back', goBack, 'Back', 'disc').replace('<button', '<button id=back') +
        '<h3>' +
        (sub ? 'SensorKit' : names[idx]) +
        '</h3>' +
        (top && s.verification.status !== 'pending'
          ? ic('filter', go('setup'), 'Board setup', 'disc')
          : '<div class=icon></div>') +
        '</div>';
    if (top && d.status !== 'blocked')
      head +=
        '<nav aria-label="Sensor views">' +
        [
          ['overview', 'Overview'],
          ...(plan ? [['wiring', 'Wiring']] : []),
          ...(sim ? [['lab', 'Filter Lab']] : []),
        ]
          .map(([p, l]) =>
            btn(l, go(p), p === page ? 'selected' : '').replace(
              '<button',
              '<button aria-current="' + (p === page ? 'page' : 'false') + '"',
            ),
          )
          .join('') +
        '</nav>';
    const guide = page === 'wiring' ? session.view(plan, s, m, warnings()) : null;
    let content = {
      library,
      overview,
      lab,
      wiring: () => guide.body,
      circuit,
      evidence,
      parts: partsPage,
      setup: () => setup(),
      settings: () => setup(true),
      firmware: () =>
        title('Firmware') +
        linkRow('Board', m.name, go('setup'), 'chip') +
        row('Connection', d.adc ? (d.adc.channels ? adcPins() : d.adc.pinHint) : types[s.output.kind], 'line') +
        ey('Configuration') +
        lines([...(plan?.firmware || []), ...d.firmware]) +
        linkRow('Checks & sources', '', go('evidence'), 'book'),
      about,
      unknown: () =>
        '<div class=empty>' +
        icon('search', 38) +
        title('Sensor unavailable') +
        '<p>This part is missing from the current library.</p>' +
        btn('View sensors', go('library'), 'primary') +
        '</div>',
    }[page]();
    let foot = guide
      ? guide.foot
      : page === 'overview' && plan
        ? '<footer>' +
          btn(
            (session.active() ? 'Resume wiring' : 'Start wiring') + icon('arrow', 19),
            go('wiring'),
            'primary',
          ) +
          '</footer>'
        : page === 'lab' && !labState && content.includes('class=track')
          ? '<footer>' +
            (step ? ic(android ? 'arrowback' : 'back', () => changeStep(step - 1), 'Previous stage') : '') +
            ic('list', picker, 'All stages') +
            btn(
              step === steps().length - 1 ? 'Start over' : 'Next stage ' + icon('arrow', 18),
              () => changeStep((step + 1) % steps().length),
              'primary',
            ) +
            '</footer>'
          : page === 'setup'
            ? '<footer>' + btn('View design', go('overview'), 'primary') + '</footer>'
            : '';
    el('ui').innerHTML =
      '<div id=body>' +
      head +
      '<main class="scroll ' +
      (keep ? '' : 'enter') +
      '" id=sc tabindex="-1">' +
      content +
      '</main>' +
      foot +
      '</div><div id=popup></div>';
    if (home) refreshResults();
    if (page === 'circuit') {
      repaint();
      const drawing = el('drawing');
      drawing.onscroll = () => {
        if (!drawing.isConnected) return;
        planX = drawing.scrollLeft;
        panState(drawing);
      };
    }
    if (page === 'lab' && marker !== null && el('cursor')) readAt();
    el('sc').scrollTop = scroll || 0;
    if (focused)
      Array.from(tree.querySelectorAll('button'))
        .find((b) => b.getAttribute('data-action') === focused)
        ?.focus({ preventScroll: true });
    backMode();
  }
  tree.addEventListener('keydown', (e) => {
    if (e.target.matches('[data-action][role=button]') && [' ', 'Enter'].includes(e.key)) {
      e.preventDefault();
      actions[e.target.dataset.action]();
      return;
    }
    if (e.key === 'Escape') {
      if (el('popup').children.length) closeSheet();
      else if (tree.activeElement === el('query')) tree.activeElement.blur();
      else goBack();
    }
    if (e.key === 'Tab' && el('popup').children.length) {
      let a = Array.from(el('popup').querySelectorAll('button,a,[tabindex]'));
      if ((e.shiftKey && tree.activeElement === a[0]) || (!e.shiftKey && tree.activeElement === a.at(-1))) {
        e.preventDefault();
        a[e.shiftKey ? a.length - 1 : 0].focus();
      }
    }
  });
  tree.addEventListener('click', (event) => {
    let target = event.target.closest('[data-action],a');
    if (event.target.matches('.sheet')) closeSheet();
    else if (target?.matches('a')) {
      event.preventDefault();
      host.external(target.href);
    } else if (target) actions[target.dataset.action]();
  });
  tree.addEventListener('input', (event) => {
    if (event.target.id === 'query') {
      q = event.target.value;
      refreshResults();
    }
  });
  for (const name of ['pointerdown', 'pointermove', 'keydown'])
    tree.addEventListener(name, (event) => {
      if (!event.target.closest('.plot')) return;
      if (name === 'pointermove' && !event.buttons) return;
      if (name === 'keydown') {
        if (!event.key.startsWith('Arrow')) return;
        event.preventDefault();
      }
      readAt(event);
    });
  function resize() {
    if (el('drawing')) repaint();
  }
  window.addEventListener('resize', resize);
  restore(initial.settings);
  android = initial.android;
  root.classList.toggle('android', android);
  page = initial.route;
  if (page === 'library' && initial.library) {
    q = initial.library.query;
    cat = initial.library.category;
    sort = initial.library.sort;
  }
  if (page === 'sensor') {
    idx = sensors.findIndex((x) => x.id === initial.sensor);
    page = idx < 0 ? 'unknown' : 'overview';
    idx = Math.max(idx, 0);
  }
  cfg = { ...pref, m: over[idx] ?? pref.m };
  render();
  if (page === 'library' && initial.library) el('sc').scrollTop = initial.library.scroll;
  return {
    libraryState: () => ({ query: q, category: cat, sort, scroll: el('sc').scrollTop }),
    back: goBack,
    update(options, isDark) {
      dark = isDark;
      restore(options);
      applyTheme();
      if (page === 'library' || page === 'settings') render(true);
    },
    dispose() {
      cancelRun();
      window.removeEventListener('resize', resize);
      container.remove();
    },
  };
}
