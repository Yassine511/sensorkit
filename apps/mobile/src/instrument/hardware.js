const paths = {
  search: 'M16 16l5 5 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0',
  filter: 'M3 7h5m4 0h9M3 17h10m4 0h4M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  settings:
    'M9 4l1-2h4l1 2 2 1 2-.2 2 3.4-1.2 2v3.6l1.2 2-2 3.4-2-.2-2 1-1 2h-4l-1-2-2-1-2 .2-2-3.4 1.2-2v-3.6L3 8.2l2-3.4L7 5z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  next: 'M9 6l6 6-6 6',
  back: 'M15 5l-7 7 7 7',
  down: 'M6 9l6 6 6-6',
  sort: 'M4 6h16M4 12h11M4 18h6',
  close: 'M6 6l12 12M6 18L18 6',
  check: 'M4 12l5 5L20 6',
  ok: 'M8 12l3 3 5-6M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  partial: 'M12 2v10l7 7M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  info: 'M12 16v-5m0-4v.25M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  warn: 'M12 9v4m0 3v.2M12 3L1.8 20h20.4z',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  chip: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  external: 'M9 5H4v15h15v-5M13 4h7v7M20 4L10 14',
  wave: 'M2 12h5l3-9 4 18 3-9h5',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1 1m14 14 1 1M4 20l1-1M19 5l1-1',
};
const icon = (i, n = 21) =>
  `<svg width="${n}" height="${n}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="${paths[i] || paths.info}"/></svg>`;
Object.assign(paths, {
  expand: 'M8 4H4v4m12-4h4v4M8 20H4v-4m12 4h4v-4',
  zoom: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  book: 'M6 3h13v18H6Q3 21 3 18V6Q3 3 6 3ZM4 17h15M8 8h7M8 12h5',
  wire: 'M6 9v6a4 4 0 0 0 4 4h4a4 4 0 0 0 4-4V9M3 4h6v5H3ZM15 4h6v5h-6Z',
  list: 'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1',
  arrowback: 'M20 12H4m7 7-7-7 7-7',
  rev: 'M3 5v6h6M3 11a9 9 0 1 1 2 7',
  moon: 'M20 15a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z',
  home: 'M4 10l8-7 8 7v10h-6v-6h-4v6H4Z',
  scope: 'M2 5h20v14H2zM3 12h4l2-4 4 8 3-4h5',
  code: 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  shield: 'M12 2l9 4v5q0 7-9 11-9-4-9-11V6ZM8 12l3 3 5-6',
  dots: 'M4 12h.2m7.8 0h.2m7.8 0h.2',
});
const logo =
  '<svg aria-hidden="true" width="34" height="34" viewBox="0 0 64 64"><rect width="64" height="64" rx="17" fill="#ff5b22"/><path fill="none" stroke="#171a19" stroke-width="6.2" stroke-linecap="round" d="M11 32h5l5-15 9 31 7-36 6 34 5-14h5"/></svg>';
const repeat = (n, f) => Array.from({ length: n }, (_, j) => f(j)).join(''),
  rect = (x, y, w, h, c, r = 0) =>
    '<rect x="' +
    x +
    '" y="' +
    y +
    '" width="' +
    w +
    '" height="' +
    h +
    '" fill="' +
    c +
    '" rx="' +
    r +
    '"/>',
  dot = (x, y, r, c) => '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + c + '"/>',
  line = (p, c, w = 1) => '<path fill="none" stroke="' + c + '" stroke-width="' + w + '" d="' + p + '"/>',
  txt = (x, y, str, size, c, weight = 550) =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" text-anchor="middle" font-family="Mono,monospace" font-weight="' +
    weight +
    '" font-size="' +
    size +
    '" fill="' +
    c +
    '">' +
    str +
    '</text>';
let serial = 0;
function draw(i, label = '') {
  let id = 'v' + ++serial,
    g = (n, colors, y = 0) =>
      '<linearGradient id="' +
      id +
      n +
      '" x2="1" y2="' +
      y +
      '">' +
      colors
        .split(' ')
        .map((a, k, z) => '<stop offset="' + k / (z.length - 1) + '" stop-color="#' + a + '"/>')
        .join('') +
      '</linearGradient>',
    color = (n) => 'url(#' + id + n + ')',
    metal = color('m'),
    gold = color('g'),
    black = color('b'),
    shell = color('s'),
    ink = '#101618',
    w = '#fffbea',
    silk = '#fffcdfb0',
    blue = i === 18;
  let pcb = [
    '35444a',
    '394540',
    '1b392c',
    '262726',
    '008181',
    '1462a1',
    '1c2b2a',
    '222321',
    '1858a1',
    '124b94',
    '162f46',
    '252729',
    'dc351e',
    '222324',
    '195caa',
    '184f41',
    '292d39',
    '242d2e',
    '19589b',
  ][i] ?? '1c2b2a';
  let defs =
    g('m', '686c6c eaeae7 bfc5c5 929998 626767') +
    g('s', 'b2b8b8 f8f9f3 a8aeae dee0de 868887', 0.7) +
    g('b', '484e50 2a3032 161a1b', 1) +
    g('g', '91661a ffe9a3 e29e32 c7842e', 0.6) +
    g('p', pcb + ' ' + pcb + ' 151d21', 1.8);
  const pad = (x, y, r = 3) =>
      dot(x, y + 0.5, r + 0.4, '#080b0c') + dot(x, y, r, gold) + dot(x, y, r * 0.58, '#111719'),
    smd = (x, y, w = 8, h = 4, c = '#191b1b') =>
      rect(x, y + 1, w, h, ink, 0.4) +
      rect(x, y, w, h, shell, 0.4) +
      rect(x + w * 0.19, y, w * 0.62, h, c, 0.4);
  const chip = (x, y, a, b, label = '', n = 8) =>
    '<g>' +
    repeat(
      n,
      (j) =>
        rect(x - 3, y + 2 + (j * (b - 3)) / n, a + 6, 1.6, metal) +
        rect(x + 2 + (j * (a - 3)) / n, y - 3, 1.6, b + 6, shell),
    ) +
    rect(x, y + 2, a, b, '#101416', 2) +
    rect(x, y, a, b, black, 2) +
    dot(x + 3.4, y + 3.4, 1.2, '#9a9a8c') +
    txt(x + a / 2, y + b * 0.54, label, Math.min(5, a / 6), '#c6c8c7') +
    rect(x + a * 0.28, y + b * 0.67, a * 0.44, 0.6, '#a6a9ad') +
    '</g>';
  let pic = '',
    box = '0 0 150 144';
  if ([0, 1, 2, 3].includes(i)) {
    pic =
      '<g transform="translate(84 59) rotate(32)">' +
      repeat(
        i === 2 ? 2 : 3,
        (j) =>
          rect(-20 + j * (i === 2 ? 34 : 17), 12, 5.7, 74, metal, 0.7) +
          rect(-20 + j * (i === 2 ? 34 : 17), 23, 5.7, 10, '#0003'),
      ) +
      (i === 2
        ? rect(-28, -26, 56, 52, '#132728', 23) +
          rect(-28, -28, 53, 53, '#275251', 22) +
          txt(0, 2, '103', 11, w)
        : '<path d="M-36 18V-23Q-5-49 32-34L41-22V22L30 29H-24Z" fill="#101617"/>' +
          rect(-36, -24, 63, 52, black, 5) +
          txt(-4, -3, label, 10, '#c2c3be') +
          txt(-4, 10, '  •  ', 6, w)) +
      '</g>';
  } else if (i === 6) {
    pic =
      '<g transform="rotate(36 75 72)">' +
      rect(61, 42, 28, 95, ink) +
      rect(65, 66, 20, 71, metal) +
      dot(75, 46, 42, '#4b4b48') +
      dot(75, 46, 38, '#ddd') +
      dot(75, 46, 35, ink) +
      repeat(18, (j) => rect(53, 21 + j * 3, 44, 1, '#646464')) +
      '</g>';
  } else if (i >= 17) {
    box = '0 0 204 160';
    pic =
      '<g transform="matrix(.96 -.42 .65 .70 1 88)">' +
      rect(4, 7, 146, 82, '#090a0d', 5) +
      rect(4, 3, 146, 82, '#74766f', 5) +
      rect(4, 2, 146, 82, color('p'), 5) +
      repeat(
        19,
        (j) =>
          pad(10 + j * 7.42, 7, 3.1) +
          pad(10 + j * 7.42, 79, 3.1) +
          rect(8 + j * 7.42, 12, 4, 0.9, silk) +
          rect(8 + j * 7.42, 73, 4, 0.9, silk),
      ) +
      repeat(11, (j) => line('M' + (13 + j * 7) + ' 11v11l15 15v18l-11 11v8', '#c9ece726', 0.8)) +
      repeat(5, (j) => smd(48, 17 + j * 11) + smd(64, 19 + j * 10, 6, 3, '#957440')) +
      rect(-1, 30, 24, 25, '#121414', 3) +
      rect(-2, 25, 23, 25, shell, 3) +
      rect(-3, 28, 4, 23, '#858885', 2) +
      rect(-4, 31, 3, 17, ink, 1) +
      repeat(
        2,
        (j) =>
          rect(12, 16 + j * 41, 13, 12, shell, 1) +
          dot(18, 21 + j * 41, 5, black) +
          dot(18, 20 + j * 41, 4, '#46494a'),
      ) +
      chip(30, 32, 12, 19, '', 5) +
      rect(56, 27, 13, 26, black, 2) +
      smd(33, 58, 7, 5, '#ff6225') +
      smd(32, 22, 8, 5, '#f3f6e0');
    if (!blue)
      pic +=
        rect(80, 16, 72, 54, '#111717', 2) +
        repeat(13, (k) => rect(82 + k * 4, 14, 2.4, 5, gold, 1) + rect(82 + k * 4, 65, 2.4, 5, gold, 1)) +
        line('M136 62v-8h10v-6h-10v-6h10v-6h-10v-6h10v-6h-14', '#ba9857', 1.9) +
        rect(80, 16, 51, 51, '#7e8382', 3) +
        rect(80, 12, 51, 51, shell, 3) +
        txt(105, 35, 'ESP32-S3', 6, '#515656', 700) +
        txt(105, 42, 'WROOM', 4.5, '#636a69') +
        repeat(8, (j) => rect(86 + 2 * j, 49, 1 + (j % 2) * 0.6, 6, '#636565')) +
        dot(120, 52, 4, '#878b89');
    else pic += chip(86, 22, 38, 38, 'STM32', 12) + repeat(5, (j) => smd(132, 22 + j * 8));
    pic += '</g>';
  } else {
    let shade = i === 12 ? '#992e1b' : '#132628';
    pic =
      '<g transform="matrix(.925 .38 -.61 .77 49 5)">' +
      rect(2, 11, 110, 86, shade, 6) +
      rect(2, 8, 110, 86, '#94917c', 6) +
      rect(2, 7, 110, 86, color('p'), 6) +
      repeat(10, (j) => line('M' + (12 + j * 10) + ' 84v-9l-6-6V45l9-9V23', '#fff3', 1)) +
      repeat(2, (j) => pad(11 + j * 92, 16, 5.2)) +
      repeat(8, (j) => pad(13 + j * 12.6, 85, 4.2) + txt(13 + j * 12.6, 77, '•', 4, silk)) +
      txt(56, 17, label.toUpperCase(), 6.6, w, 750) +
      repeat(2, (j) =>
        repeat(
          6,
          (k) =>
            smd(9 + j * 78, 28 + k * 7, 9, 4, k % 3 ? '#1e2526' : '#d5aa70') +
            smd(21 + j * 78, 28 + k * 7, 6, 3, k % 2 ? '#cca770' : ink),
        ),
      ) +
      rect(32, 23, 50, 0.9, silk) +
      rect(32, 71, 50, 0.9, silk);
    if (i === 8 || i === 7)
      pic += repeat(
        2,
        (j) =>
          repeat(11, (k) => dot(30 + j * 53, 54 - k, 24, metal)) +
          dot(30 + j * 53, 43, 23, shell) +
          dot(30 + j * 53, 43, 19, ink) +
          dot(30 + j * 53, 43, 14, black) +
          repeat(10, (k) => rect(20 + j * 53, 33 + 2 * k, 20, 0.6, '#9b9e9a')),
      );
    else if ([4, 5, 16].includes(i))
      pic +=
        rect(33, 29, 44, 40, ink, 3) +
        rect(33, 24, 44, 40, shell, 3) +
        dot(41, 32, 3, ink) +
        txt(56, 48, label, 6, '#565c5c') +
        rect(44, 53, 16, 1, '#82898b');
    else
      pic +=
        chip(38, 29, 36, 35, label.split(' ')[0].slice(0, 6), 10) +
        repeat(4, (j) => smd(78, 32 + j * 8, 6, 4));
    if ([12, 13, 9, 10].includes(i))
      pic +=
        rect(4, 44, 24, 28, '#a8997b', 2) +
        rect(4, 38, 24, 28, '#fffdf0', 2) +
        repeat(3, (j) => rect(4, 42 + j * 7, 13, 4, '#666665', 1) + rect(5, 43 + j * 7, 7, 1.5, gold));
    pic += '</g>';
  }
  return (
    '<svg aria-hidden="true" class="object" viewBox="' +
    box +
    '"><defs>' +
    defs +
    '</defs><g>' +
    pic +
    '</g></svg>'
  );
}

// Illustrations are drawn per sensor family. Keyed by sensor id so the
// database can be reordered or extended; unknown ids get a generic module.
const ORDER = [
  'lm35', 'tmp36', 'ntcle100e3-10k', 'ds18b20', 'bme280', 'sgp30', 'fsr-402', 'gp2y0a21yk0f', 'hc-sr04',
  'ph-4502c', 'sen0244', 'dfr0026', 'ad8232', 'myoware-2', 'mpu-6050', 'adxl335', 'max30102',
];
const LABELS = {
  lm35: 'LM35', tmp36: 'TMP36', 'ntcle100e3-10k': 'NTCLE100E3', ds18b20: 'DS18B20', bme280: 'BME280',
  sgp30: 'SGP30', 'fsr-402': 'FSR 402', gp2y0a21yk0f: 'GP2Y0A21YK0F', 'hc-sr04': 'HC-SR04',
  'ph-4502c': 'PH-4502C', sen0244: 'SEN0244', dfr0026: 'DFR0026', ad8232: 'AD8232', 'myoware-2': 'MyoWare 2.0',
  'mpu-6050': 'MPU-6050', adxl335: 'ADXL335', max30102: 'MAX30102',
};
const shortName = (sensor) => LABELS[sensor.id] ?? sensor.name;
const sensorArt = (sensor) => draw(ORDER.indexOf(sensor.id), shortName(sensor));
const boardArt = (mcu) => draw(/stm32/i.test(mcu.id) ? 18 : 17);
export { icon, logo, sensorArt, boardArt, shortName, line, rect, txt, dot };
