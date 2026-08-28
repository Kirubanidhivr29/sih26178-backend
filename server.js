/*
  SIH26178 — Multi-Hazard Backend Server
  JSON-file storage only.
  
  No PostgreSQL is used.
  Existing ESP32 / RIVERWATCH payloads remain compatible.

  Hazards:
  - Flood
  - Landslide
  - Air Pollution
  - Water Pollution
  - Forest Fire
*/

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');

app.use(cors());
app.use(express.json({ limit: '64kb' }));

// ============================================================
// THRESHOLDS
// ============================================================

const thresholds = {
  waterLevelCm: Number(process.env.FLOOD_WATER_LEVEL_CM) || 80,
  rainRaw: Number(process.env.FLOOD_RAIN_RAW) || 1,

  soilMoisture: Number(process.env.LANDSLIDE_SOIL_MOISTURE_RAW) || 700,
  tiltDeg: Number(process.env.LANDSLIDE_TILT_DEG) || 25,
  vibration: Number(process.env.LANDSLIDE_VIBRATION_RAW) || 700,

  airQuality: Number(process.env.AIR_QUALITY_RAW) || 500,

  turbidity: Number(process.env.TURBIDITY_RAW) || 700,

  smoke: Number(process.env.SMOKE_RAW) || 500
};

// ============================================================
// JSON FILE DATA STORE
// ============================================================

function loadData() {
  if (!fs.existsSync(DATA_FILE)) {
    return {
      readings: [],
      nodes: {}
    };
  }

  try {
    return JSON.parse(
      fs.readFileSync(DATA_FILE, 'utf8')
    );
  } catch (err) {
    console.error(
      'Failed to parse data.json, starting fresh:',
      err
    );

    return {
      readings: [],
      nodes: {}
    };
  }
}

function saveData(data) {
  try {
    fs.writeFileSync(
      DATA_FILE,
      JSON.stringify(data, null, 2)
    );
  } catch (err) {
    console.error(
      'Failed to save data.json:',
      err
    );
  }
}

let db = loadData();

// ============================================================
// HELPERS
// ============================================================

function numberOrNull(value) {
  if (
    value === undefined ||
    value === null ||
    value === ''
  ) {
    return null;
  }

  const n = Number(value);

  return Number.isFinite(n) ? n : null;
}

function boolOrNull(value) {
  if (
    value === undefined ||
    value === null ||
    value === ''
  ) {
    return null;
  }

  if (typeof value === 'boolean') {
    return value;
  }

  return (
    value === 1 ||
    value === '1' ||
    String(value).toLowerCase() === 'true'
  );
}

function firstDefined(source, keys) {
  for (const key of keys) {
    if (source[key] !== undefined) {
      return source[key];
    }
  }

  return undefined;
}

// ============================================================
// NORMALISE SENSOR PAYLOAD
// Supports old AND new ESP32 payload formats
// ============================================================

function normaliseReading(body = {}) {

  const flood = body.flood || {};
  const fire = body.fire || {};
  const pollution = body.pollution || {};
  const landslide = body.landslide || {};

  // ----------------------------------------------------------
  // BASIC
  // ----------------------------------------------------------

  const node_id = String(
    firstDefined(body, [
      'node_id',
      'nodeId',
      'device_id',
      'deviceId'
    ]) ?? 'ESP32-01'
  ).slice(0, 80);

  const timestamp =
    firstDefined(body, [
      'timestamp',
      'time'
    ]) ??
    new Date().toISOString();

  const latitude = numberOrNull(
    firstDefined(body, [
      'latitude',
      'lat'
    ])
  );

  const longitude = numberOrNull(
    firstDefined(body, [
      'longitude',
      'lng',
      'lon'
    ])
  );

  // ----------------------------------------------------------
  // FLOOD
  // ----------------------------------------------------------

  const water_level_cm = numberOrNull(
    firstDefined(body, [
      'water_level_cm',
      'waterLevelCm',
      'water_level'
    ]) ??
    firstDefined(flood, [
      'water_level_cm',
      'waterLevelCm',
      'water_level'
    ])
  );

  const rain_raw = numberOrNull(
    firstDefined(body, [
      'rain_raw',
      'rainRaw',
      'rain',
      'rain_mm'
    ]) ??
    firstDefined(flood, [
      'rain_raw',
      'rainRaw',
      'rain',
      'rain_mm'
    ])
  );

  const soil_moisture_raw = numberOrNull(
    firstDefined(body, [
      'soil_moisture_raw',
      'soilMoistureRaw',
      'soil_moisture'
    ]) ??
    firstDefined(flood, [
      'soil_moisture_raw',
      'soilMoistureRaw',
      'soil_moisture'
    ])
  );

  const water_temp_c = numberOrNull(
    firstDefined(body, [
      'water_temp_c',
      'waterTempC'
    ]) ??
    firstDefined(flood, [
      'water_temp_c',
      'waterTempC'
    ])
  );

  // ----------------------------------------------------------
  // LANDSLIDE
  // ----------------------------------------------------------

  const tilt_deg = numberOrNull(
    firstDefined(body, [
      'tilt_deg',
      'tiltDeg',
      'tilt'
    ]) ??
    firstDefined(landslide, [
      'tilt_deg',
      'tiltDeg',
      'tilt'
    ])
  );

  const vibration_raw = numberOrNull(
    firstDefined(body, [
      'vibration_raw',
      'vibrationRaw',
      'vibration'
    ]) ??
    firstDefined(landslide, [
      'vibration_raw',
      'vibrationRaw',
      'vibration'
    ])
  );

  const landslide_risk = boolOrNull(
    firstDefined(body, [
      'landslide_risk',
      'landslideRisk'
    ]) ??
    firstDefined(landslide, [
      'landslide_risk',
      'landslideRisk',
      'risk'
    ])
  );

  // ----------------------------------------------------------
  // FOREST FIRE
  // ----------------------------------------------------------

  const fire_raw = numberOrNull(
    firstDefined(body, [
      'fire_raw',
      'fireRaw',
      'flame_raw'
    ]) ??
    firstDefined(fire, [
      'fire_raw',
      'fireRaw',
      'flame_raw'
    ])
  );

  const flame_detected = boolOrNull(
    firstDefined(body, [
      'flame_detected',
      'flameDetected',
      'fire_detected',
      'fireDetected'
    ]) ??
    firstDefined(fire, [
      'flame_detected',
      'flameDetected',
      'fire_detected',
      'fireDetected'
    ])
  );

  const smoke_raw = numberOrNull(
    firstDefined(body, [
      'smoke_raw',
      'smokeRaw',
      'smoke'
    ]) ??
    firstDefined(fire, [
      'smoke_raw',
      'smokeRaw',
      'smoke'
    ])
  );

  // ----------------------------------------------------------
  // TEMPERATURE / HUMIDITY
  // ----------------------------------------------------------

  const temperature_c = numberOrNull(
    firstDefined(body, [
      'temperature_c',
      'temperatureC',
      'temperature'
    ]) ??
    firstDefined(fire, [
      'temperature_c',
      'temperatureC',
      'temperature'
    ])
  );

  const humidity_pct = numberOrNull(
    firstDefined(body, [
      'humidity_pct',
      'humidityPct',
      'humidity'
    ]) ??
    firstDefined(fire, [
      'humidity_pct',
      'humidityPct',
      'humidity'
    ])
  );

  // ----------------------------------------------------------
  // AIR POLLUTION
  // ----------------------------------------------------------

  const air_quality_raw = numberOrNull(
    firstDefined(body, [
      'air_quality_raw',
      'airQualityRaw',
      'air_quality',
      'aqi'
    ]) ??
    firstDefined(pollution, [
      'air_quality_raw',
      'airQualityRaw',
      'air_quality',
      'aqi'
    ])
  );

  // ----------------------------------------------------------
  // WATER POLLUTION / TURBIDITY
  // ----------------------------------------------------------

  const turbidity_raw = numberOrNull(
    firstDefined(body, [
      'turbidity_raw',
      'turbidityRaw',
      'turbidity'
    ]) ??
    firstDefined(pollution, [
      'turbidity_raw',
      'turbidityRaw',
      'turbidity'
    ])
  );

  // ==========================================================
  // ALERT LOGIC
  // ==========================================================

  // FLOOD
  let flood_alert =
    (
      water_level_cm !== null &&
      water_level_cm >= thresholds.waterLevelCm
    ) ||
    (
      rain_raw !== null &&
      rain_raw >= thresholds.rainRaw
    ) ||
    flood.alert === true;

  // LANDSLIDE
  let landslide_alert =
    landslide_risk === true ||
    (
      tilt_deg !== null &&
      tilt_deg >= thresholds.tiltDeg
    ) ||
    (
      vibration_raw !== null &&
      vibration_raw >= thresholds.vibration
    ) ||
    (
      soil_moisture_raw !== null &&
      soil_moisture_raw >= thresholds.soilMoisture
    ) ||
    landslide.alert === true;

  // AIR POLLUTION
  let air_pollution_alert =
    (
      air_quality_raw !== null &&
      air_quality_raw >= thresholds.airQuality
    );

  // WATER POLLUTION
  let water_pollution_alert =
    (
      turbidity_raw !== null &&
      turbidity_raw >= thresholds.turbidity
    );

  // FOREST FIRE
  let forest_fire_alert =
    flame_detected === true ||
    (
      fire_raw !== null &&
      fire_raw >= 1
    ) ||
    (
      smoke_raw !== null &&
      smoke_raw >= thresholds.smoke
    ) ||
    fire.alert === true;

  // ----------------------------------------------------------
  // PREFER THE NODE'S OWN HAZARD STATUS WHEN IT SENDS ONE
  // ----------------------------------------------------------
  // The ESP32 firmware calibrates sensor polarity itself (e.g. a
  // rain/soil sensor that reads LOW when wet). Recomputing alerts
  // here from raw values with generic thresholds can disagree with
  // that calibration and produce false alerts. If the node sends a
  // "hazards" object with its own *Status strings, trust it and use
  // the raw-threshold logic above only as a fallback for nodes that
  // don't send one.
  const firmwareHazards = body.hazards || {};

  function firmwareSaysAlert(status) {
    if (status === undefined || status === null) return null;
    const s = String(status).toUpperCase();
    if (s === 'SAFE' || s === 'NORMAL') return false;
    return true; // WARNING, DANGER, HIGH RISK, POLLUTED, etc.
  }

  const floodFromFirmware = firmwareSaysAlert(firmwareHazards.floodStatus);
  if (floodFromFirmware !== null) flood_alert = floodFromFirmware;

  const landslideFromFirmware = firmwareSaysAlert(firmwareHazards.landslideStatus);
  if (landslideFromFirmware !== null) landslide_alert = landslideFromFirmware;

  const airFromFirmware = firmwareSaysAlert(firmwareHazards.airStatus);
  if (airFromFirmware !== null) air_pollution_alert = airFromFirmware;

  const waterFromFirmware = firmwareSaysAlert(firmwareHazards.waterStatus);
  if (waterFromFirmware !== null) water_pollution_alert = waterFromFirmware;

  const fireFromFirmware = firmwareSaysAlert(firmwareHazards.fireStatus);
  if (fireFromFirmware !== null) forest_fire_alert = fireFromFirmware;

  // OLD FLAGS
  const fire_alert = forest_fire_alert;

  const pollution_alert =
    air_pollution_alert ||
    water_pollution_alert;

  // ==========================================================
  // FINAL READING
  // ==========================================================

  return {

    node_id,

    timestamp,

    received_at:
      new Date().toISOString(),

    latitude,

    longitude,

    // FLOOD
    water_level_cm,
    rain_raw,
    soil_moisture_raw,
    water_temp_c,
    flood_alert,
    flood_status: firmwareHazards.floodStatus ?? null,

    // LANDSLIDE
    tilt_deg,
    vibration_raw,
    landslide_risk,
    landslide_alert,
    landslide_status: firmwareHazards.landslideStatus ?? null,

    // FOREST FIRE
    fire_raw,
    flame_detected,
    smoke_raw,
    forest_fire_alert,
    fire_status: firmwareHazards.fireStatus ?? null,

    // ENVIRONMENT
    temperature_c,
    humidity_pct,

    // AIR POLLUTION
    air_quality_raw,
    air_pollution_alert,
    air_status: firmwareHazards.airStatus ?? null,

    // WATER POLLUTION
    turbidity_raw,
    water_pollution_alert,
    water_status: firmwareHazards.waterStatus ?? null,

    // LEGACY
    fire_alert,
    pollution_alert
  };
}

// ============================================================
// POST SENSOR DATA
// ============================================================

app.post(
  [
    '/api/sensor-data',
    '/api/readings',
    '/api/data'
  ],
  (req, res) => {

    try {

      const reading =
        normaliseReading(req.body);

      db.readings.push(reading);

      // Keep last 20,000 readings
      if (db.readings.length > 20000) {

        db.readings =
          db.readings.slice(-20000);
      }

      // Register/update node
      db.nodes[reading.node_id] = {

        node_id:
          reading.node_id,

        latitude:
          reading.latitude,

        longitude:
          reading.longitude,

        last_seen:
          reading.received_at
      };

      saveData(db);

      console.log(
        `Sensor data received from ${reading.node_id}`
      );

      res.status(201).json({

        status: 'ok',

        received: true

      });

    } catch (err) {

      console.error(
        'Error saving sensor data:',
        err
      );

      res.status(500).json({

        error:
          'internal server error'

      });
    }
  }
);

// ============================================================
// LATEST-BY-NODE HELPER
// ============================================================
// IMPORTANT: this does NOT compare reading.timestamp. The ESP32
// sends millis() (time since its own last boot) as "timestamp",
// which resets to a small number every time the board re-uploads
// or power-cycles. Picking "latest" by comparing that value means
// a fresh reading after a reboot (small millis) can lose to a
// stale reading from before the reboot (large millis) — which is
// exactly why the dashboard used to freeze on old data right after
// a re-upload. db.readings is appended in real arrival order, so
// the simple fix is: just take the last occurrence per node.
function latestReadingsByNode(readings) {
  const map = {};
  for (const reading of readings) {
    map[reading.node_id] = reading;
  }
  return map;
}

// ============================================================
// LATEST READING PER NODE
// ============================================================

app.get(
  '/api/nodes/latest',
  (req, res) => {

    const latestByNode =
      latestReadingsByNode(db.readings);

    res.json(
      Object.values(latestByNode)
    );
  }
);

// ============================================================
// NODE HISTORY
// ============================================================

app.get(
  '/api/nodes/:nodeId/history',
  (req, res) => {

    const { nodeId } =
      req.params;

    const hours = Math.min(
      Math.max(
        Number(req.query.hours) || 6,
        1
      ),
      168
    );

    const cutoff =
      Date.now() -
      hours *
      60 *
      60 *
      1000;

    // NOTE: we filter/sort by received_at (a real timestamp the
    // server stamps on arrival), not the ESP32's client-supplied
    // "timestamp" field. The ESP32 sends millis() — time since its
    // own last boot — which is a tiny number that resets on every
    // reboot/re-upload. Using it against a real-world cutoff meant
    // almost every reading failed the ">= cutoff" check, so the
    // trend chart came back empty.
    const rows =
      db.readings

        .filter(reading => {

          return (
            reading.node_id === nodeId &&
            new Date(
              reading.received_at
            ).getTime() >= cutoff
          );

        })

        .sort((a, b) => {

          return (
            new Date(a.received_at) -
            new Date(b.received_at)
          );

        })

        .map(reading => ({

          timestamp:
            reading.received_at,

          // FLOOD
          water_level_cm:
            reading.water_level_cm,

          rain_raw:
            reading.rain_raw,

          soil_moisture_raw:
            reading.soil_moisture_raw,

          water_temp_c:
            reading.water_temp_c,

          flood_alert:
            reading.flood_alert,

          // LANDSLIDE
          tilt_deg:
            reading.tilt_deg,

          vibration_raw:
            reading.vibration_raw,

          landslide_alert:
            reading.landslide_alert,

          // FIRE
          fire_raw:
            reading.fire_raw,

          flame_detected:
            reading.flame_detected,

          smoke_raw:
            reading.smoke_raw,

          forest_fire_alert:
            reading.forest_fire_alert,

          fire_alert:
            reading.fire_alert,

          // ENVIRONMENT
          temperature_c:
            reading.temperature_c,

          humidity_pct:
            reading.humidity_pct,

          // AIR
          air_quality_raw:
            reading.air_quality_raw,

          air_pollution_alert:
            reading.air_pollution_alert,

          // WATER
          turbidity_raw:
            reading.turbidity_raw,

          water_pollution_alert:
            reading.water_pollution_alert,

          // LEGACY
          pollution_alert:
            reading.pollution_alert

        }));

    res.json(rows);
  }
);

// ============================================================
// ALL NODES
// ============================================================

app.get(
  '/api/nodes',
  (req, res) => {

    res.json(
      Object.values(db.nodes)
    );

  }
);

// ============================================================
// ACTIVE ALERTS
// ============================================================

app.get(
  '/api/alerts/active',
  (req, res) => {

    const latestByNode =
      latestReadingsByNode(db.readings);

    const alerts =
      Object.values(latestByNode)
        .filter(reading =>

          reading.flood_alert ||

          reading.landslide_alert ||

          reading.air_pollution_alert ||

          reading.water_pollution_alert ||

          reading.forest_fire_alert

        );

    res.json(alerts);
  }
);

// ============================================================
// CATEGORISED ALERTS
// ============================================================

app.get(
  '/api/alerts/categorized',
  (req, res) => {

    const latestByNode =
      latestReadingsByNode(db.readings);

    const readings =
      Object.values(latestByNode);

    res.json({

      flood:
        readings.filter(
          r => r.flood_alert
        ),

      landslide:
        readings.filter(
          r => r.landslide_alert
        ),

      air_pollution:
        readings.filter(
          r => r.air_pollution_alert
        ),

      water_pollution:
        readings.filter(
          r => r.water_pollution_alert
        ),

      forest_fire:
        readings.filter(
          r => r.forest_fire_alert
        )

    });
  }
);

// ============================================================
// ALERT SUMMARY
// ============================================================

app.get(
  '/api/alerts/summary',
  (req, res) => {

    const latestByNode =
      latestReadingsByNode(db.readings);

    const readings =
      Object.values(latestByNode);

    res.json({

      flood:
        readings.filter(
          r => r.flood_alert
        ).length,

      landslide:
        readings.filter(
          r => r.landslide_alert
        ).length,

      air_pollution:
        readings.filter(
          r => r.air_pollution_alert
        ).length,

      water_pollution:
        readings.filter(
          r => r.water_pollution_alert
        ).length,

      forest_fire:
        readings.filter(
          r => r.forest_fire_alert
        ).length,

      total_active:
        readings.filter(r =>
          r.flood_alert ||
          r.landslide_alert ||
          r.air_pollution_alert ||
          r.water_pollution_alert ||
          r.forest_fire_alert
        ).length

    });
  }
);

// ============================================================
// THRESHOLDS
// ============================================================

app.get(
  '/api/thresholds',
  (req, res) => {

    res.json(thresholds);

  }
);

// ============================================================
// HEALTH
// ============================================================

app.get(
  '/health',
  (req, res) => {

    res.json({

      status: 'ok',

      time:
        new Date().toISOString(),

      storage:
        'JSON file',

      database:
        'none'

    });

  }
);

// ============================================================
// ROOT
// ============================================================

app.get(
  '/',
  (req, res) => {

    res.json({

      name:
        'Hazard Watch API',

      status:
        'online',

      version:
        '2.0',

      storage:
        'data.json',

      hazards: [
        'flood',
        'landslide',
        'air_pollution',
        'water_pollution',
        'forest_fire'
      ]

    });

  }
);

// ============================================================
// ERROR HANDLER
// ============================================================

app.use(
  (error, req, res, next) => {

    console.error(error);

    res.status(500).json({

      ok: false,

      error:
        'Server error'

    });

  }
);

// ============================================================
// START SERVER
// ============================================================

app.listen(
  PORT,
  () => {

    console.log(
      `Hazard Watch API running on port ${PORT}`
    );

    console.log(
      'Storage: data.json'
    );

    console.log(
      'PostgreSQL: NOT USED'
    );

  }
);
