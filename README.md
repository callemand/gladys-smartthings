# Gladys SmartThings integration

External [Gladys Assistant](https://gladysassistant.com) integration for
**Samsung SmartThings**: control your SmartThings switches, lights, locks,
motorized shades, thermostats and sensors from Gladys.

It runs as a standalone Docker container and talks to Gladys through the
[`@gladysassistant/integration-sdk`](https://www.npmjs.com/package/@gladysassistant/integration-sdk),
and to Samsung through the [SmartThings Cloud API](https://developer.smartthings.com/docs/api/public),
authenticated with **OAuth2** (tokens refreshed automatically) or a **Personal
Access Token**.

## Supported capabilities

| SmartThings capability                                                                | Gladys feature                                     |
| ------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `switch`                                                                              | Switch / light on-off                              |
| `switchLevel`                                                                         | Brightness (light) or dimmer (switch)              |
| `colorControl`                                                                        | Hue + saturation                                   |
| `colorTemperature`                                                                    | Color temperature (K)                              |
| `lock`                                                                                | Lock / unlock                                      |
| `windowShadeLevel`                                                                    | Shade position (%)                                 |
| `thermostatMode` / `thermostatHeatingSetpoint` / `thermostatCoolingSetpoint`          | Thermostat mode + setpoints                        |
| `temperatureMeasurement`                                                              | Temperature sensor (°C, Fahrenheit auto-converted) |
| `relativeHumidityMeasurement`                                                         | Humidity sensor                                    |
| `contactSensor` / `motionSensor` / `presenceSensor` / `waterSensor` / `smokeDetector` | Binary sensors                                     |
| `battery`                                                                             | Battery                                            |
| `powerMeter` / `voltageMeasurement`                                                   | Power (W), voltage (read-only)                     |
| `powerConsumptionReport` (Samsung appliances)                                         | Instantaneous power (W) from the nested report     |
| `samsungce.kidsLock` (Samsung appliances)                                             | Child lock (read-only)                             |
| `washerOperatingState`                                                                | Washer start / pause / stop, cycle step            |
| `samsungce.washerOperatingState` / `washerOperatingState.completionTime`              | Washer remaining time (minutes)                    |
| `samsungce.washerCycle`                                                               | Washer program (names per reference table)         |
| `remoteControlStatus`                                                                 | Remote control enabled (read-only)                 |
| `illuminanceMeasurement`                                                              | Light sensor (lux)                                 |
| `carbonDioxideMeasurement` / `airQualitySensor`                                       | CO2 / air-quality index                            |
| `dustSensor`                                                                          | PM2.5 + PM10 (µg/m³)                               |
| `atmosphericPressureMeasurement`                                                      | Atmospheric pressure (hPa)                         |

Only the `main` component of each device is mapped.

## Dashboard widget

A **Washer** widget (Gladys >= 5.2.0) shows one washer per card: the program,
the remaining time and progress, the state with the cycle step, the program
settings (temperature, spin, rinses) and the buttons the machine accepts in its
state (Start + Program when ready, Pause or Resume + Stop during a cycle). The
content is built from a fresh status (`src/devices/washerWidget.js`); a poll
that sees the washer change asks the open widgets to refresh at once.

## References

The capability mapping and API usage were verified against:

- the SmartThings OpenAPI (Swagger) spec: <https://swagger.api.smartthings.com/public/st-api.yml>
- the SmartThings public API reference: <https://developer.smartthings.com/docs/api/public>
- the official Home Assistant SmartThings integration
  ([`homeassistant/components/smartthings`](https://github.com/home-assistant/core/tree/dev/homeassistant/components/smartthings))
  and its [`pysmartthings`](https://github.com/pySmartThings/pysmartthings) library
- the [localthings](https://github.com/mbillow/localthings) project (MIT), for the
  names of the Samsung washer course codes (`src/devices/washerCycles.js`)
- a live SmartThings account (real `GET /devices` and `/status` payloads), which
  is what surfaced the Samsung `powerConsumptionReport` nested-object shape.

## Configuration

Two ways to authenticate:

- **OAuth2 (recommended)** — create a SmartThings _OAuth-In_ app once with the
  [SmartThings CLI](https://developer.smartthings.com/docs/sdks/cli/)
  (`smartthings apps:create`, scopes `r:devices:*`, `x:devices:*`,
  `r:locations:*`, redirect URI `https://my.gladysassistant.com/redirect/oauth`),
  fill in its client id / secret, then click **Connect**. The access token
  (~24 h) is refreshed before it expires; SmartThings rotates the refresh token
  on every refresh, so the new pair is stored (outside the config schema, never
  shown in the UI) before being used.
- **Personal Access Token** — generated at <https://account.smartthings.com/tokens>
  with the _Devices_ (list, see, control) and _Locations_ (see) scopes.
  ⚠️ New SmartThings PATs expire after 24 hours (policy change of late 2024).

See [`docs/en.md`](docs/en.md) / [`docs/fr.md`](docs/fr.md) for the full user
documentation.

## Development

```bash
npm install
npm test          # node:test unit tests + e2e (boots index.js against fakes)
npm run lint
npm run format
```

The end-to-end test (`test/e2e.test.js`) boots the real `index.js` against a
fake Gladys host (WebSocket + REST) and a fake SmartThings API, exercising
discovery, poll, set-value and the OAuth2 "Connect" flow.

## License

Apache-2.0
