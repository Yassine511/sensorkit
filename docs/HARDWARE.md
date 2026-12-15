# SensorKit hardware guide

The library contains 17 sensors. Guided wiring covers all 17 on both supported boards. If the selected supply cannot power a sensor, change the setup to restore the guide.

## Which boards match the photos?

Hold the board with its USB connector on the left, as shown in the guide. Confirm the exact revision and header markings. GPIO assignments are example firmware choices for one sensor at a time. Some pins have multiple functions. Check for conflicts before combining circuits.

| Connection | ESP32-S3-DevKitC-1 | STM32F030F4P6 demo V1.1 |
| --- | --- | --- |
| Analog input | GPIO1 | PA0 |
| ADXL335 X, Y, Z | GPIO1, GPIO2, GPIO4 (GPIO3 is a strapping pin) | PA0, PA1, PA2 |
| I²C data, clock (MAX30102: D/T, C/R) | GPIO8, GPIO9 | PA10, PA9 |
| 1-Wire data | GPIO4 | PA3 |
| HC-SR04 trigger | GPIO4 | PA3 |
| HC-SR04 echo | GPIO5 via the calculated divider | PA10 in digital timer capture mode with internal pulls off |

The [Espressif header tables](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html) identify the two headers. The [STM board schematic](https://stm32-base.org/assets/pdf/boards/original-schematic-STM32F030F4P6_STM32F030_DEMO_BOARD_V1.1.pdf) shows the PA4 LED and the headers. See the [STM32F030 datasheet](https://www.st.com/resource/en/datasheet/stm32f030f4.pdf) for alternate functions and the limits of FT inputs. Before connecting a pulse sensor, check the trigger threshold and the input configuration. HC-SR04 modules vary.

## Reading the guide

- Match the package and printed labels before connecting anything. Work with power disconnected. Each orange line shows one step. A part label in the line means the connection passes through that part. A shared row is a single connected strip of breadboard holes.
- The guide uses the current design’s supply, ADC pin, series or divider resistors, bypass, pull-up and signal capacitor. Turning off fault protection can change the required parts. Adjusting the setup restarts the guide.
- The pictured Adafruit [BME280](https://learn.adafruit.com/adafruit-bme280-humidity-barometric-pressure-temperature-sensor-breakout/pinouts), [MPU-6050](https://learn.adafruit.com/mpu6050-6-dof-accelerometer-and-gyro/pinouts) and [SGP30](https://learn.adafruit.com/adafruit-sgp30-gas-tvoc-eco2-mox-sensor/pinouts) have pull-ups. The example addresses assume the default jumpers. BME280 labels SDI and SCK correspond to SDA and SCL.
- The [Adafruit ADXL335](https://learn.adafruit.com/adafruit-analog-accelerometer-breakouts/arduino-wiring) is powered through 3Vo at 3.3 V, with Vin and Test open. Its 0.1 µF capacitors set a 50 Hz bandwidth, so each axis goes straight to its own analog input.
- The [DFRobot SEN0518](https://wiki.dfrobot.com/SKU_SEN0518_Gravity_MAX30102_Heart_Rate_and_Oximeter_Sensor) computes heart rate and SpO₂ on its own MCU. Set its switch to I2C and power VCC from 3.3 V: its bus pull-ups go to VCC. The Gravity plug hides the pins, so the guide calls out the printed labels.
- The [SparkFun AD8232](https://learn.sparkfun.com/tutorials/ad8232-heart-rate-monitor-hookup-guide/connecting-the-hardware) guide assumes an assembled SEN-12650. Use the schematic for the separate IC reference design. Its filter values and simulation are illustrative. Use the AD8232 and MyoWare examples on the bench only, with no person connected.
- The [LM35](https://www.ti.com/lit/ds/symlink/lm35.pdf), [TMP36](https://www.analog.com/media/en/technical-documentation/data-sheets/TMP35_36_37.pdf) and [DS18B20](https://www.analog.com/media/en/technical-documentation/data-sheets/ds18b20.pdf) examples use the TO-92 package. Follow the orientation note, since lead order differs.
- On [Sharp GP2Y0A21YK0F](https://www.pololu.com/file/0j85/gp2y0a21yk0f.pdf), PH-4502C, [SEN0244](https://wiki.dfrobot.com/sen0244/) and [DFR0026](https://wiki.dfrobot.com/dfr0026/), the photo does not reliably show individual contacts. The guide calls out the printed label or connector number. Match it to the actual module. Stop if the model or header differs.
- Check marks record navigation. The app cannot detect physical connections. The calculated checks are separate from the verification status of the source data.

## Maintenance

The designer creates steps in [wiring.ts](../packages/designer/src/wiring.ts). [pinMap.js](../apps/mobile/src/instrument/pinMap.js) holds the photo dimensions, crop and header coordinates. After changing a photo, check the highlight in the main view and the close-up. Run the [wiring tests](../packages/designer/test/wiring.test.ts) with `npm test` at the project root. Validate real assemblies before release.

## Photograph sources

The files in [public/hardware](../apps/mobile/public/hardware/) are local copies of the product photographs below, resized or recompressed for the app. The second views show pin locations. The product pages are also linked in the app. Photo attribution does not establish redistribution rights. Confirm permissions or substitute licensed images before public distribution.

| Local image | Product page | Original photograph |
| --- | --- | --- |
| esp32-s3.jpg | [www.adafruit.com](https://www.adafruit.com/product/5336) | [Photo](https://cdn-shop.adafruit.com/970x728/5336-00.jpg) |
| stm32f030.jpg | [stm32-base.org](https://stm32-base.org/boards/STM32F030F4P6-STM32F030-DEMO-BOARD-V1.1.html) | [Photo](https://stm32-base.org/assets/img/boards/STM32F030F4P6_STM32F030_DEMO_BOARD_V1.1-1.jpg) |
| sgp30.jpg | [www.adafruit.com](https://www.adafruit.com/product/3709) | [Photo](https://cdn-shop.adafruit.com/970x728/3709-07.jpg) |
| lm35.jpg | [components101.com](https://components101.com/sensors/lm35-temperature-sensor) | [Photo](https://components101.com/sites/default/files/components/LM35-Tempereature-Sensor.jpg) |
| tmp36.jpg | [www.adafruit.com](https://www.adafruit.com/product/165) | [Photo](https://cdn-shop.adafruit.com/970x728/165-01.jpg) |
| ntcle100e3-10k.jpg | [uk.rs-online.com](https://uk.rs-online.com/web/p/thermistor-ics/7546645) | [Photo](https://media.rs-online.com/t_large/F7546645-01.jpg) |
| ds18b20.jpg | [www.adafruit.com](https://www.adafruit.com/product/374) | [Photo](https://cdn-shop.adafruit.com/970x728/374-02.jpg) |
| bme280.jpg | [www.adafruit.com](https://www.adafruit.com/product/2652) | [Photo](https://cdn-shop.adafruit.com/970x728/2652-04.jpg) |
| fsr-402.jpg | [www.pololu.com](https://www.pololu.com/product/1696) | [Photo](https://a.pololu-files.com/picture/0J2691.600x480.jpg?7ea1acb355f5fbcd00b05ddd32939498) |
| gp2y0a21yk0f.jpg | [www.adafruit.com](https://www.adafruit.com/product/164) | [Photo](https://cdn-shop.adafruit.com/970x728/164-00.jpg) |
| hc-sr04.jpg | [www.adafruit.com](https://www.adafruit.com/product/3942) | [Photo](https://cdn-shop.adafruit.com/970x728/3942-00.jpg) |
| ph-4502c.jpg | [askelectronics.co.ke](https://askelectronics.co.ke/product/analog-ph-sensor-meter-kit-ph-4502c-liquid-ph-0-14-value-detection-regulator-sensor-module-monitoring-control-meter-tester-bnc-ph-electrode-probe-for-arduino/) | [Photo](https://askelectronics.co.ke/wp-content/uploads/2024/01/28553-29417e.jpeg) |
| sen0244.jpg | [www.dfrobot.com](https://www.dfrobot.com/product-1662.html) | [Photo](https://dfimg.dfrobot.com/enshop/image/data/SEN0244/SEN0244_ShipList_06.jpg) |
| dfr0026.jpg | [www.dfrobot.com](https://www.dfrobot.com/product-1004.html) | [Photo](https://dfimg.dfrobot.com/enshop/DFR0026/DFR0026_Main_01.jpg) |
| ad8232.jpg | [www.sparkfun.com](https://www.sparkfun.com/sparkfun-single-lead-heart-rate-monitor-ad8232.html) | [Photo](https://www.sparkfun.com/media/catalog/product/1/2/12650-01.jpg) |
| myoware-2.jpg | [www.sparkfun.com](https://www.sparkfun.com/myoware-2-0-muscle-sensor.html) | [Photo](https://www.sparkfun.com/media/catalog/product/2/1/21265_DEV-_01.jpg) |
| mpu-6050.jpg | [www.adafruit.com](https://www.adafruit.com/product/3886) | [Photo](https://cdn-shop.adafruit.com/970x728/3886-05.jpg) |
| adxl335.jpg | [www.adafruit.com](https://www.adafruit.com/product/163) | [Photo](https://cdn-shop.adafruit.com/970x728/163-05.jpg) |
| max30102.jpg | [www.dfrobot.com](https://www.dfrobot.com/product-2529.html) | [Photo](https://dfimg.dfrobot.com/enshop/SEN0518/SEN0518_Main_01.jpg) |
| esp32-s3-pins.jpg | [www.adafruit.com](https://www.adafruit.com/product/5336) | [Photo](https://cdn-shop.adafruit.com/970x728/5336-02.jpg) |
| stm32f030-pins.jpg | [stm32-base.org](https://stm32-base.org/boards/STM32F030F4P6-STM32F030-DEMO-BOARD-V1.1.html) | [Photo](https://stm32-base.org/assets/img/boards/STM32F030F4P6_STM32F030_DEMO_BOARD_V1.1-2.jpg) |
| sgp30-pins.jpg | [www.adafruit.com](https://www.adafruit.com/product/3709) | [Photo](https://cdn-shop.adafruit.com/970x728/3709-11.jpg) |
| bme280-pins.jpg | [www.adafruit.com](https://www.adafruit.com/product/2652) | [Photo](https://cdn-shop.adafruit.com/970x728/2652-12.jpg) |
| mpu-6050-pins.jpg | [www.adafruit.com](https://www.adafruit.com/product/3886) | [Photo](https://cdn-shop.adafruit.com/970x728/3886-10.jpg) |
| hc-sr04-pins.jpg | [www.adafruit.com](https://www.adafruit.com/product/3942) | [Photo](https://cdn-shop.adafruit.com/970x728/3942-02.jpg) |
| ad8232-pins.jpg | [www.sparkfun.com](https://www.sparkfun.com/sparkfun-single-lead-heart-rate-monitor-ad8232.html) | [Photo](https://www.sparkfun.com/media/catalog/product/1/2/12650-02.jpg) |
