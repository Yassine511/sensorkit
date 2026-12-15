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
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" aria-hidden="true" width="32" height="32"><rect rx="26" width="100" height="100" fill="#ff5a20"/><path d="M72 24H39a13 13 0 0 0 0 26h22a13 13 0 0 1 0 26H28" fill="none" stroke="#171a1c" stroke-width="13.25"/><circle cx="72" cy="24" r="10.7" fill="#171a1c"/><circle cx="72" cy="24" r="4.35" fill="#fff8ed"/><circle cx="28" cy="76" r="10.7" fill="#171a1c"/><circle cx="28" cy="76" r="4.35" fill="#fff8ed"/></svg>';
const rect = (x, y, w, h, c, r = 0) =>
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
const LABELS = {
  lm35: 'LM35',
  tmp36: 'TMP36',
  'ntcle100e3-10k': 'NTCLE100E3',
  ds18b20: 'DS18B20',
  bme280: 'BME280',
  sgp30: 'SGP30',
  'fsr-402': 'FSR 402',
  gp2y0a21yk0f: 'GP2Y0A21YK0F',
  'hc-sr04': 'HC-SR04',
  'ph-4502c': 'PH-4502C',
  sen0244: 'SEN0244',
  dfr0026: 'DFR0026',
  ad8232: 'AD8232',
  'myoware-2': 'MyoWare 2.0',
  'mpu-6050': 'MPU-6050',
  adxl335: 'ADXL335',
  max30102: 'MAX30102',
};
const shortName = (sensor) => LABELS[sensor.id] ?? sensor.name;

// Expo packages public files with the DOM component in native builds.
const prefix = process.env.EXPO_BASE_URL || '/';
export const photoURL = (id) => prefix + (prefix.endsWith('/') ? '' : '/') + 'hardware/' + id + '.jpg';
export const photoSource = {
  'esp32-s3': 'https://www.adafruit.com/product/5336',
  stm32f030: 'https://stm32-base.org/boards/STM32F030F4P6-STM32F030-DEMO-BOARD-V1.1.html',
  sgp30: 'https://www.adafruit.com/product/3709',
  lm35: 'https://components101.com/sensors/lm35-temperature-sensor',
  tmp36: 'https://www.adafruit.com/product/165',
  'ntcle100e3-10k': 'https://uk.rs-online.com/web/p/thermistor-ics/7546645',
  ds18b20: 'https://www.adafruit.com/product/374',
  bme280: 'https://www.adafruit.com/product/2652',
  'fsr-402': 'https://www.pololu.com/product/1696',
  gp2y0a21yk0f: 'https://www.adafruit.com/product/164',
  'hc-sr04': 'https://www.adafruit.com/product/3942',
  'ph-4502c':
    'https://askelectronics.co.ke/product/analog-ph-sensor-meter-kit-ph-4502c-liquid-ph-0-14-value-detection-regulator-sensor-module-monitoring-control-meter-tester-bnc-ph-electrode-probe-for-arduino/',
  sen0244: 'https://www.dfrobot.com/product-1662.html',
  dfr0026: 'https://www.dfrobot.com/product-1004.html',
  ad8232: 'https://www.sparkfun.com/sparkfun-single-lead-heart-rate-monitor-ad8232.html',
  'myoware-2': 'https://www.sparkfun.com/myoware-2-0-muscle-sensor.html',
  'mpu-6050': 'https://www.adafruit.com/product/3886',
  adxl335: 'https://www.adafruit.com/product/163',
  max30102: 'https://www.dfrobot.com/product-2529.html',
};
export const boardName = (mcu) => (mcu.id === 'esp32-s3' ? 'DevKitC-1' : 'Demo board V1.1');
const photograph = (id, label) =>
  `<img class="object" src="${photoURL(id)}" alt="${label}" decoding="async">`;
const sensorArt = (sensor) => photograph(sensor.id, shortName(sensor));
const boardArt = (mcu) => photograph(mcu.id, mcu.name + ' ' + boardName(mcu));
export { icon, logo, sensorArt, boardArt, shortName, line, rect, txt, dot };
