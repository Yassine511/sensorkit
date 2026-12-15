import type { Design, Mcu, Part } from './types';

export interface Terminal {
  kind: 'sensor' | 'board' | 'junction';
  label: string;
}

export interface Connection {
  title: string;
  instruction: string;
  from: Terminal;
  to: Terminal;
  part?: Part;
}

export interface WiringGuide {
  board: string;
  hardware: string;
  preparation: string[];
  connections: Connection[];
  firmware: string[];
  included: string[];
  external: Part[];
}

// These are specific assemblies, not interchangeable pinouts for every board
// with the same chip. Sources and photo variants are in docs/HARDWARE.md.
const hardware: Record<string, { name: string; power?: string; ground?: string; note?: string }> = {
  lm35: {
    name: 'LM35 · TO-92',
    note: 'Flat face toward you, leads down. Left is supply, middle is output, right is ground.',
  },
  tmp36: {
    name: 'TMP36 · TO-92',
    note: 'Flat face toward you, leads down. Left is supply, middle is output, right is ground.',
  },
  ds18b20: {
    name: 'DS18B20 · TO-92',
    power: 'VDD',
    note: 'Flat face toward you, leads down. Left is ground, middle is data, right is power. Use all three pins.',
  },
  'ntcle100e3-10k': { name: 'Vishay NTCLE100E3 · 10 kΩ' },
  'fsr-402': { name: 'Interlink FSR 402' },
  gp2y0a21yk0f: {
    name: 'Sharp GP2Y0A21YK0F',
    note: 'Use the connector numbers. Pin 1 is Vo, pin 2 is GND and pin 3 is VCC. Check the cable pinout independently of its colors.',
  },
  'hc-sr04': {
    name: 'HC-SR04 · 4 pins',
    note: 'Confirm your module accepts a 3.3 V trigger before starting.',
  },
  sen0244: {
    name: 'DFRobot Gravity SEN0244',
    power: '+',
    ground: '−',
    note: 'Attach the probe to its interface. Use the three-pin cable marked A, + and − on the interface.',
  },
  dfr0026: {
    name: 'DFRobot Gravity DFR0026',
    power: '+',
    ground: '−',
    note: 'Use the Gravity cable. Follow the signal, positive and negative markings.',
  },
  'ph-4502c': {
    name: 'PH-4502C · six-pin version',
    power: 'V+',
    ground: 'G',
    note: 'Check for V+, G, G, PO, DO and TO before starting. Use PO for the analog reading. Attach the probe to the BNC socket.',
  },
  bme280: {
    name: 'Adafruit BME280 · STEMMA QT',
    power: 'VIN',
    note: 'Use I²C. Leave 3Vo, CS and SDO open for the default address 0x77.',
  },
  'mpu-6050': {
    name: 'Adafruit MPU-6050 · STEMMA QT',
    power: 'VIN',
    note: 'Leave 3Vo and the address jumper alone. This guide uses the default address 0x68.',
  },
  sgp30: {
    name: 'Adafruit SGP30 · STEMMA QT',
    power: 'VIN',
    note: 'Leave 1V8 empty. The regulator on this breakout powers the chip.',
  },
  ad8232: {
    name: 'SparkFun AD8232 · SEN-12650',
    power: '3.3V',
    note: 'Use the assembled board. Its filters are already fitted. The chip reference circuit and simulation may differ. LO+ and LO− are optional lead indicators. Leave SDN open for normal operation.',
  },
  adxl335: {
    name: 'Adafruit ADXL335 · product 163',
    power: '3Vo',
    note: 'Power the chip through 3Vo and leave Vin open: Vin feeds the board regulator, which needs more than 3.3 V. Leave Test open. The board already has a 0.1 µF filter capacitor on each output.',
  },
  max30102: {
    name: 'DFRobot Gravity SEN0518 · MAX30102',
    power: 'VCC',
    note: 'Slide the switch on the module to I2C. Use the Gravity cable: D/T is data, C/R is clock.',
  },
  'myoware-2': {
    name: 'MyoWare 2.0',
    power: 'VIN',
    note: 'Use the labeled signal pad. RAW and ENV carry different signals. The sensor already includes its filters.',
  },
};

export function wiringGuide(d: Design, mcu: Mcu): WiringGuide | null {
  if (d.status === 'blocked' || d.mcuId !== mcu.id || !d.rail) return null;
  const hw = hardware[d.sensorId];
  const esp = mcu.id === 'esp32-s3';
  if (!hw || (!esp && mcu.id !== 'stm32f030')) return null;
  const board = esp ? 'ESP32-S3-DevKitC-1' : 'STM32F030 demo V1.1';
  const steps: Connection[] = [];
  const preparation = hw.note ? [hw.note] : [];
  const firmware: string[] = [];
  const included: string[] = [];
  const sensor = (label: string): Terminal => ({ kind: 'sensor', label });
  const pin = (label: string): Terminal => ({ kind: 'board', label });
  const ground = pin('GND');
  const power = pin(d.rail === 5 ? '5V' : '3V3');
  const supply = hw.power ?? (['lm35', 'tmp36'].includes(d.sensorId) ? '+VS' : 'VCC');
  const junction: Terminal = { kind: 'junction', label: 'Shared row' };
  const out = d.chain.find((c) => c.kind === 'sensor')?.pin;
  // PA4 drives the demo board's LED. Leave that load off the data line.
  const gpio = pin(esp ? 'GPIO4' : 'PA3');
  const add = (title: string, from: Terminal, to: Terminal, instruction: string, partId?: string) => {
    const part = partId ? d.parts.find((p) => p.id === partId) : undefined;
    if (partId && !part) throw new Error('Missing wiring part ' + partId);
    steps.push({ title, from, to, instruction, part });
  };
  const adc = d.adc?.pinHint.split(' ')[0];
  const divider = d.chain.find((c) => c.kind === 'resistive-divider');
  const first =
    'Put one end at the sensor pin and the other in an empty row. Use that same row in the next steps.';
  const signal = d.sensorId === 'dfr0026' ? 'A / S' : out;
  const passive = (signalPin: string, top: string, bottom: string) => {
    add('Add the first resistor', sensor(signalPin), junction, first, top);
    add(
      'Add the second resistor',
      junction,
      ground,
      'Place this resistor between the same row and ground. Leave the first resistor in place.',
      bottom,
    );
  };

  if (d.sensorId === 'ad8232' || d.sensorId === 'myoware-2')
    preparation.unshift(
      'Bench setup only. Keep electrodes disconnected from people. These checks do not establish electrical isolation or medical safety.',
    );
  if (d.rail === 5)
    preparation.push('Confirm a 5 V supply is present on the board. Never connect it to a 3V3 pin.');
  if (divider) {
    add(
      'Connect one lead',
      sensor('Lead 1'),
      divider.sensorOnTop ? power : ground,
      'Either lead can go first. Keep the other one free.',
    );
    add(
      'Place the other lead',
      sensor('Lead 2'),
      junction,
      'Place the free lead in an empty breadboard row. This is the shared row.',
    );
    add(
      'Add the fixed resistor',
      junction,
      divider.sensorOnTop ? ground : power,
      'Use the row holding the second lead.',
      divider.fixedPartId,
    );
  } else {
    const gnd = hw.ground ?? 'GND';
    add(
      'Connect ground',
      sensor(gnd),
      ground,
      'Join ' + gnd + ' to board ground' + (esp ? ' (marked G).' : '.'),
    );
    if (d.sensorId === 'ph-4502c')
      add(
        'Connect the other ground',
        sensor('Second G'),
        ground,
        'Join the remaining G terminal to the same ground.',
      );
    add(
      'Connect power',
      sensor(supply),
      power,
      'Join ' + supply + ' to the ' + d.rail + ' V supply. Keep the board unplugged.',
    );
  }

  for (const node of d.chain) {
    switch (node.kind) {
      case 'bypass':
        add(
          'Stabilize the supply',
          sensor(supply),
          ground,
          'Fit the capacitor close to the sensor, across its power and ground. If polarized, the negative lead goes to ground.',
          node.partId,
        );
        break;
      case 'divider':
        if (!signal) return null;
        passive(signal, node.r1PartId, node.r2PartId);
        break;
      case 'series-r':
        if (!signal) return null;
        add('Add the series resistor', sensor(signal), junction, first, node.partId);
        break;
      case 'shunt-c':
        add(
          'Smooth the reading',
          junction,
          ground,
          'Connect the capacitor across the shared row and ground, near the board input. If polarized, put the negative lead at ground.',
          node.partId,
        );
        break;
      case 'i2c-bus': {
        if (node.shifter || d.rail !== 3.3) return null;
        const bus = mcu.digitalPins.i2c;
        const data = esp ? 'GPIO8' : bus?.sda;
        const clock = esp ? 'GPIO9' : bus?.scl;
        if (!data || !clock) return null;
        const bme = d.sensorId === 'bme280';
        const gravity = d.sensorId === 'max30102';
        const sda = bme ? 'SDI' : gravity ? 'D/T' : 'SDA';
        const scl = bme ? 'SCK' : gravity ? 'C/R' : 'SCL';
        add(
          'Connect the data wire',
          sensor(sda),
          pin(data),
          'Join ' + sda + ' to ' + data + ' to send readings to the board.',
        );
        add(
          'Connect the clock wire',
          sensor(scl),
          pin(clock),
          'Join ' + scl + ' to ' + clock + ' to keep both boards in sync.',
        );
        firmware.push('Set I²C data (SDA) to ' + data + ' and clock (SCL) to ' + clock + '.');
        preparation.push('Check that the header pins are soldered and both data pins are free.');
        included.push(
          gravity
            ? 'The module has pull-ups on both lines behind its level shifters. No extra resistors are needed.'
            : 'The pictured Adafruit board has pull-ups on both lines. No extra resistors are needed.',
        );
        break;
      }
      case 'onewire-bus':
        add(
          'Connect the data wire',
          sensor('DQ'),
          gpio,
          'Use the middle lead for data. Leave space for a resistor on the same row.',
        );
        add(
          'Pull data up to power',
          sensor('DQ'),
          power,
          'Bridge DQ and the supply with this resistor. Keep the data wire connected.',
          node.pullUpPartId,
        );
        firmware.push('Use ' + gpio.label + ' as an open-drain 1-Wire data pin.');
        break;
      case 'pulse-io': {
        const capture = mcu.digitalPins.timerCapture;
        const echoPin = esp ? 'GPIO5' : capture?.pin;
        if (!echoPin) return null;
        const echo = pin(echoPin);
        add('Connect the trigger', sensor('TRIG'), gpio, 'The board sends a short pulse on this wire.');
        if (node.echoR1PartId && node.echoR2PartId) {
          passive('ECHO', node.echoR1PartId, node.echoR2PartId);
          add(
            'Read the reduced signal',
            junction,
            echo,
            'Connect only the shared row to this input. Never connect the 5 V ECHO pin directly.',
          );
        } else {
          if (!capture?.fiveVoltTolerant) return null;
          add(
            'Connect the echo',
            sensor('ECHO'),
            echo,
            'Use only ' +
              echo.label +
              ' in digital timer mode with both internal pulls disabled. Do not substitute an analog input.',
          );
          preparation.push(
            'Before connecting ECHO, set ' + echo.label + ' to digital timer capture with no internal pulls.',
          );
        }
        firmware.push(
          'Set TRIG to ' +
            gpio.label +
            ' and ECHO to ' +
            echo.label +
            (node.echoR1PartId
              ? ' through the divider.'
              : ' in digital capture mode, with internal pulls off.'),
        );
        break;
      }
      case 'mcu-pin':
        if (node.fn === 'adc' && d.adc?.channels) {
          for (const ch of d.adc.channels)
            add(
              'Connect the ' + ch.name + ' axis',
              sensor(ch.sensorPin),
              pin(ch.pin),
              'Join ' + ch.sensorPin + ' to ' + ch.pin + ' directly. No resistor: the board already filters each output.',
            );
          included.push(
            'The board already has a 0.1 µF filter capacitor on each output. No extra parts are needed.',
          );
          firmware.push(
            'Read ' + d.adc.channels.map((ch) => ch.name + ' on ' + ch.pin).join(', ') + ' as analog inputs.',
          );
          break;
        }
        if (node.fn === 'adc' && !adc) return null;
        if (node.fn === 'adc' && adc)
          add(
            'Connect the signal',
            junction,
            pin(adc),
            'Connect the shared row to ' + adc + '. Check the parts before powering the board.',
          );
        break;
    }
  }
  const external = steps.flatMap((s) => (s.part ? [s.part] : []));
  if (steps.some((s) => s.from === junction || s.to === junction))
    preparation.push('Use a breadboard. Keep the shared row separate from the power and ground rails.');
  return { board, hardware: hw.name, preparation, connections: steps, firmware, included, external };
}
