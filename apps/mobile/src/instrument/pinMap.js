import { photoURL, shortName } from './hardware';

// [image width, height, crop x, y, width, height]. Width and height must equal
// the JPEG's real pixel size (the image is drawn unscaled). Coordinates use the
// source photo, so both the overview and enlargement share the same anchor.
// Use label-only callouts where a cable or variant obscures a terminal.
const views = {
  'esp32-s3': {
    front: true,
    box: [970, 728, 96, 222, 778, 284],
    pins: {
      GND: [193, 236],
      '5V': [221, 236],
      '3V3': [785, 240],
      GPIO1: [699, 489],
      GPIO2: [670, 489],
      GPIO4: [700, 239],
      GPIO5: [672, 239],
      GPIO8: [475, 238],
      GPIO9: [390, 238],
    },
    // Header numbers as listed in Espressif's J1 and J3 tables.
    positions: {
      GND: 'Top row, first from the left (G).',
      '5V': 'Top row, second from the left.',
      '3V3': 'Top row, first from the right.',
      GPIO1: 'Bottom row, fourth from the right (1).',
      GPIO2: 'Bottom row, fifth from the right (2).',
      GPIO4: 'Top row, fourth from the right (4).',
      GPIO5: 'Top row, fifth from the right (5).',
      GPIO8: 'Top row, twelfth from the right (8).',
      GPIO9: 'Top row, eighth from the left (9).',
    },
  },
  stm32f030: {
    front: true,
    box: [1280, 854, 65, 94, 1175, 650],
    pins: {
      GND: [1190, 253],
      '3V3': [1190, 192],
      '5V': [337, 114],
      PA0: [630, 721],
      PA1: [688, 721],
      PA2: [746, 721],
      PA3: [807, 721],
      PA9: [626, 110],
      PA10: [568, 110],
    },
  },
  sgp30: {
    front: true,
    box: [970, 728, 132, 115, 700, 487],
    pins: { VIN: [345, 536], GND: [485, 536], SDA: [625, 536], SCL: [555, 536] },
  },
  'mpu-6050': {
    front: true,
    box: [970, 728, 173, 160, 617, 430],
    pins: { VIN: [325, 530], GND: [447, 530], SDA: [570, 530], SCL: [509, 530] },
  },
  bme280: {
    front: true,
    box: [970, 728, 182, 165, 594, 416],
    pins: { VIN: [299, 518], GND: [418, 518], SDI: [596, 518], SCK: [477, 518] },
  },
  'hc-sr04': {
    front: true,
    box: [970, 728, 152, 206, 667, 366],
    pins: { VCC: [428, 544], TRIG: [465, 544], ECHO: [500, 544], GND: [535, 544] },
  },
  ad8232: {
    front: true,
    box: [600, 600, 142, 20, 394, 447],
    pins: { GND: [174, 167], '3.3V': [174, 197], OUTPUT: [174, 228] },
  },
  'myoware-2': {
    box: [600, 600, 50, 49, 480, 504],
    // The pad beside END is the electrode lead, not ENV. ENV is the third power-row pad.
    pins: { VIN: [242, 431], GND: [272, 442], RAW: [183, 241], ENV: [302, 451] },
  },
  lm35: {
    box: [500, 552, 110, 32, 255, 479],
    pins: { '+VS': [165, 475], VOUT: [232, 475], GND: [293, 475] },
  },
  tmp36: {
    box: [800, 600, 203, 105, 418, 403],
    pins: { '+VS': [535, 464], VOUT: [556, 447], GND: [576, 429] },
  },
  ds18b20: {
    box: [800, 600, 300, 64, 202, 478],
    pins: { GND: [369, 507], DQ: [399, 507], VDD: [429, 507] },
  },
  'ntcle100e3-10k': {
    box: [444, 304, 2, 0, 344, 262],
    pins: { 'Lead 1': [14, 224], 'Lead 2': [42, 249] },
  },
  'fsr-402': {
    box: [600, 480, 0, 89, 600, 300],
    pins: { 'Lead 1': [579, 341], 'Lead 2': [568, 359] },
  },
  // Pads along the angled header, silkscreen Vin, 3Vo, GND, Zout, Yout, Xout, Test.
  adxl335: {
    box: [800, 600, 190, 130, 420, 320],
    pins: {
      '3Vo': [412, 382],
      GND: [442, 361],
      Zout: [471, 340],
      Yout: [500, 319],
      Xout: [529, 299],
    },
  },
  // The Gravity plug hides the pins; the labels and the I2C/UART switch are visible.
  max30102: {
    box: [800, 534, 160, 80, 480, 370],
    pins: {},
    hint: 'Plug in the Gravity cable. Its pins are labeled D/T, C/R, GND and VCC beside the plug. Set the switch at the top right to I2C.',
  },
  gp2y0a21yk0f: {
    box: [800, 600, 49, 85, 350, 218],
    pins: {},
    hint: 'Connector pin 1 is Vo, 2 is ground and 3 is VCC. Check the keyed plug and pin numbers.',
  },
  'ph-4502c': {
    box: [800, 800, 287, 545, 265, 224],
    pins: {},
    hint: 'Match the printed label on the six-pin header. Different versions use different layouts.',
  },
  sen0244: {
    box: [800, 534, 133, 264, 240, 190],
    pins: {},
    hint: 'Use the three-pin plug on the right. Match the markings on the connector.',
  },
  dfr0026: {
    box: [800, 534, 128, 60, 529, 461],
    pins: {},
    hint: 'Use the three-pin cable. A or S identifies the analog signal. Match + and − on the connector.',
  },
};

function crop(id, box, left, top, width, height) {
  const [w, h, x, y, cw, ch] = box;
  const src = photoURL(id + (views[id].front ? '-pins' : ''));
  return `<svg x="${left}" y="${top}" width="${width}" height="${height}" viewBox="${x} ${y} ${cw} ${ch}" overflow="hidden">
    <image href="${src}" width="${w}" height="${h}" preserveAspectRatio="none"/>
  </svg>`;
}

const text = (x, y, label, anchor = 'start') =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="13.5" font-weight="620" fill="#fafaf8">${label}</text>`;

function terminal(term, sensor, board, first) {
  if (term.kind === 'junction') {
    const y = first ? 86 : 211;
    return {
      x: 170,
      y,
      image: `<rect x="99" y="${y - 17}" width="142" height="34" rx="7" fill="#e6e5df"/>
      ${[118, 144, 170, 196, 222].map((x) => `<rect x="${x - 5}" y="${y - 5}" width="10" height="10" rx="2" fill="#303639"/>`).join('')}`,
    };
  }
  const bottom = term.kind === 'board';
  const id = bottom ? board : sensor;
  const { box, pins } = views[id];
  const [, , x, y, w, h] = box;
  const scale = bottom ? Math.min(268 / w, 120 / h) : Math.min(192 / w, 94 / h);
  const dx = 170 - (w * scale) / 2,
    dy = bottom ? 191 : 121 - h * scale;
  const image = crop(id, box, dx, dy, w * scale, h * scale);
  const point = pins[term.label];
  if (!point) return { x: 170, y: 130, image, labelOnly: true };
  return { x: dx + (point[0] - x) * scale, y: dy + (point[1] - y) * scale, image };
}

function ring(x, y, size = 6.7) {
  return `<circle cx="${x}" cy="${y}" r="${size + 1}" stroke="white" stroke-width="2" fill="none"/>
    <circle cx="${x}" cy="${y}" r="${size - 1}" stroke="#ff5a20" stroke-width="3.5" fill="none"/>`;
}

export function connectionMap(s, m, step, value) {
  const { from, to, part } = step;
  const a = terminal(from, s.id, m.id, true);
  const b = terminal(to, s.id, m.id, false);
  // Reach underside headers around the board edge, never through the board.
  const lower = b.y > 265;
  const finish = lower ? `H19V322H${b.x}V${b.y}` : `H${b.x}V${b.y}`;
  const path = `M${a.x} ${a.y}${part ? 'V136H170V180' : 'V156'}${finish}`;
  const note = part
    ? `<rect x="110" y="140" width="120" height="32" rx="8" fill="#ffede5"/>
    <text x="170" y="161" fill="#642209" font-size="14" font-weight="670" text-anchor="middle">${part.id} · ${value}</text>`
    : '';
  const fromBoard = from.kind === 'sensor';
  const toBoard = to.kind === 'board';
  const height = lower ? 357 : toBoard ? (m.id === 'stm32f030' ? 346 : 321) : 260;
  return `<svg viewBox="0 0 340 ${height}" aria-hidden="true">
    ${a.image}${b.image}
    <path d="${path}" stroke="#151819" stroke-width="7" fill="none" stroke-linejoin="round"/>
    <path d="${path}" stroke="#ff642b" stroke-width="4.2" fill="none" stroke-linejoin="round"/>
    ${
      a.labelOnly
        ? '<rect x="110" y="109" width="120" height="22" rx="6" fill="#303639"/>' +
          text(170, 125, 'Label · ' + from.label, 'middle')
        : ring(a.x, a.y)
    }${ring(b.x, b.y)}${note}
    ${text(13, 19, fromBoard ? shortName(s) : 'Breadboard')}
    ${text(282, 19, from.label, 'end')}
    ${text(13, height - 11, toBoard ? m.name : 'Breadboard')}
    ${text(327, height - 11, to.label, 'end')}
    <path d="M306 10h18v18m0-18-18 18" fill="none" stroke="#fafaf8" stroke-width="2"/>
    </svg>`;
}

export function closeUp(term, sensor, board) {
  if (term.kind === 'junction')
    return '<h3>Shared row</h3><p>Use one connected strip of holes on the breadboard. Do not cross the center gap.</p>';
  const id = term.kind === 'board' ? board.id : sensor.id;
  const { box, pins, hint, positions } = views[id];
  const [w, h] = box;
  const point = pins[term.label];
  const name = term.kind === 'board' ? board.name : shortName(sensor);
  const title =
    `<h3>${name} · ${term.label}</h3>` +
    (term.kind === 'board'
      ? '<p>USB on the left. ' + (positions?.[term.label] || 'Match the printed label.') + '</p>'
      : '');
  if (!point)
    return title + `<p>${hint}</p>` + `<img class="full-photo" alt="${name}" src="${photoURL(id)}">`;
  const width = Math.min(w, id === 'esp32-s3' ? 334 : w * 0.55);
  const height = Math.min(h, width * 0.52);
  const x = Math.max(0, Math.min(w - width, point[0] - width / 2));
  const y = Math.max(0, Math.min(h - height, point[1] - height / 2));
  return (
    title +
    `<svg class="pin-close" viewBox="0 0 330 172" aria-hidden="true">
    ${crop(id, [w, h, x, y, width, height], 0, 0, 330, 172)}
    ${ring(((point[0] - x) * 330) / width, ((point[1] - y) * 172) / height, 12)}
  </svg>`
  );
}
