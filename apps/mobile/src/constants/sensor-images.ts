/**
 * Sensor pictures (16:9, 960 × 540 JPEG), shown as the card thumbnail on the
 * home screen and as the hero on each sensor page.
 *
 * Taken from the product images inside the datasheets. LM35, TMP36, AD8232,
 * MPU-6050, ADXL335 and MAX30102 have none (their datasheets carry only
 * drawings), so they show the drawn thumbnail until a photo is added. To use your own photo,
 * save it as assets/sensors/<sensor id>.jpg (16:9 crops best) and add or
 * change its line below. Sensors without a line get a drawn oscilloscope
 * thumbnail instead.
 */
/** A bundled image (the number Metro gives a require()). */
type Bundled = number;

export const SENSOR_IMAGES: Record<string, Bundled> = {
  bme280: require('../../assets/sensors/bme280.jpg'),
  dfr0026: require('../../assets/sensors/dfr0026.jpg'),
  ds18b20: require('../../assets/sensors/ds18b20.jpg'),
  'fsr-402': require('../../assets/sensors/fsr-402.jpg'),
  gp2y0a21yk0f: require('../../assets/sensors/gp2y0a21yk0f.jpg'),
  'hc-sr04': require('../../assets/sensors/hc-sr04.jpg'),
  'myoware-2': require('../../assets/sensors/myoware-2.jpg'),
  'ntcle100e3-10k': require('../../assets/sensors/ntcle100e3-10k.jpg'),
  'ph-4502c': require('../../assets/sensors/ph-4502c.jpg'),
  sen0244: require('../../assets/sensors/sen0244.jpg'),
  sgp30: require('../../assets/sensors/sgp30.jpg'),
};
