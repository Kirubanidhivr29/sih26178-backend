/**
 * Hazard Watch API - Render/ESP32 compatible.
 * Existing payloads continue to work: all newer sensor fields are optional.
 */
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');

const app = express();
app.use(cors());
app.use(express.json({ limit: '64kb' }));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : undefined
});

const numberOrNull = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};
const boolOrNull = (value) => {
  if (value === undefined || value === null || value === '') return null;
  return value === true || value === 1 || value === '1' || String(value).toLowerCase() === 'true';
};
const firstDefined = (source, keys) => {
  for (const key of keys) if (source[key] !== undefined) return source[key];
  return undefined;
};
const envNumber = (name, fallback) => numberOrNull(process.env[name]) ?? fallback;

const thresholds = {
  waterLevelCm: envNumber('FLOOD_WATER_LEVEL_CM', 80),
  rainRaw: envNumber('FLOOD_RAIN_RAW', 1),
  soilMoisture: envNumber('LANDSLIDE_SOIL_MOISTURE_RAW', 700),
  tiltDeg: envNumber('LANDSLIDE_TILT_DEG', 25),
  vibration: envNumber('LANDSLIDE_VIBRATION_RAW', 700),
  airQuality: envNumber('AIR_QUALITY_RAW', 500),
  turbidity: envNumber('TURBIDITY_RAW', 700),
  smoke: envNumber('SMOKE_RAW', 500)
};

function normaliseReading(body = {}) {
  const reading = {
    node_id: String(firstDefined(body, ['node_id', 'nodeId', 'device_id', 'deviceId']) ?? 'ESP32-01').slice(0, 80),
    latitude: numberOrNull(firstDefined(body, ['latitude', 'lat'])),
    longitude: numberOrNull(firstDefined(body, ['longitude', 'lng', 'lon'])),
    water_level_cm: numberOrNull(firstDefined(body, ['water_level_cm', 'waterLevelCm', 'water_level'])),
    rain_raw: numberOrNull(firstDefined(body, ['rain_raw', 'rainRaw', 'rain', 'rain_mm'])),
    soil_moisture_raw: numberOrNull(firstDefined(body, ['soil_moisture_raw', 'soilMoistureRaw', 'soil_moisture'])),
    fire_raw: numberOrNull(firstDefined(body, ['fire_raw', 'fireRaw', 'flame_raw'])),
    flame_detected: boolOrNull(firstDefined(body, ['flame_detected', 'flameDetected', 'fire_detected', 'fireDetected'])),
    smoke_raw: numberOrNull(firstDefined(body, ['smoke_raw', 'smokeRaw', 'smoke'])),
    temperature_c: numberOrNull(firstDefined(body, ['temperature_c', 'temperatureC', 'temperature'])),
    humidity_pct: numberOrNull(firstDefined(body, ['humidity_pct', 'humidityPct', 'humidity'])),
    air_quality_raw: numberOrNull(firstDefined(body, ['air_quality_raw', 'airQualityRaw', 'air_quality', 'aqi'])),
    turbidity_raw: numberOrNull(firstDefined(body, ['turbidity_raw', 'turbidityRaw', 'turbidity'])),
    tilt_deg: numberOrNull(firstDefined(body, ['tilt_deg', 'tiltDeg', 'tilt'])),
    vibration_raw: numberOrNull(firstDefined(body, ['vibration_raw', 'vibrationRaw', 'vibration'])),
    landslide_risk: boolOrNull(firstDefined(body, ['landslide_risk', 'landslideRisk'])),
    forest_fire_risk: boolOrNull(firstDefined(body, ['forest_fire_risk', 'forestFireRisk']))
  };
  reading.flood_alert = (reading.water_level_cm ?? -Infinity) >= thresholds.waterLevelCm ||
    (reading.rain_raw ?? -Infinity) >= thresholds.rainRaw;
  // Existing soil-moisture readings can support a cautious alert; tilt/vibration remain optional.
  reading.landslide_alert = reading.landslide_risk === true ||
    (reading.tilt_deg ?? -Infinity) >= thresholds.tiltDeg ||
    (reading.vibration_raw ?? -Infinity) >= thresholds.vibration ||
    (reading.soil_moisture_raw ?? -Infinity) >= thresholds.soilMoisture;
  reading.air_pollution_alert = (reading.air_quality_raw ?? -Infinity) >= thresholds.airQuality;
  reading.water_pollution_alert = (reading.turbidity_raw ?? -Infinity) >= thresholds.turbidity;
  reading.forest_fire_alert = reading.forest_fire_risk === true || reading.flame_detected === true ||
    (reading.fire_raw ?? -Infinity) >= 1 || (reading.smoke_raw ?? -Infinity) >= thresholds.smoke;
  // Legacy flags retained for existing clients.
  reading.fire_alert = reading.forest_fire_alert;
  reading.pollution_alert = reading.air_pollution_alert || reading.water_pollution_alert;
  return reading;
}

async function ensureSchema() {
  await pool.query(`CREATE TABLE IF NOT EXISTS sensor_readings (
    id BIGSERIAL PRIMARY KEY, node_id TEXT NOT NULL, timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    latitude DOUBLE PRECISION, longitude DOUBLE PRECISION, water_level_cm DOUBLE PRECISION, rain_raw DOUBLE PRECISION,
    soil_moisture_raw DOUBLE PRECISION, fire_raw DOUBLE PRECISION, flame_detected BOOLEAN, smoke_raw DOUBLE PRECISION,
    temperature_c DOUBLE PRECISION, humidity_pct DOUBLE PRECISION, air_quality_raw DOUBLE PRECISION,
    turbidity_raw DOUBLE PRECISION, tilt_deg DOUBLE PRECISION, vibration_raw DOUBLE PRECISION,
    landslide_risk BOOLEAN, forest_fire_risk BOOLEAN, flood_alert BOOLEAN NOT NULL DEFAULT FALSE,
    landslide_alert BOOLEAN NOT NULL DEFAULT FALSE, air_pollution_alert BOOLEAN NOT NULL DEFAULT FALSE,
    water_pollution_alert BOOLEAN NOT NULL DEFAULT FALSE, forest_fire_alert BOOLEAN NOT NULL DEFAULT FALSE,
    fire_alert BOOLEAN NOT NULL DEFAULT FALSE, pollution_alert BOOLEAN NOT NULL DEFAULT FALSE
  )`);
  // Harmless on a fresh database; upgrades a previous sensor_readings table in place.
  const upgrades = [
    'rain_raw DOUBLE PRECISION', 'temperature_c DOUBLE PRECISION', 'humidity_pct DOUBLE PRECISION',
    'turbidity_raw DOUBLE PRECISION', 'tilt_deg DOUBLE PRECISION', 'vibration_raw DOUBLE PRECISION',
    'landslide_risk BOOLEAN', 'forest_fire_risk BOOLEAN', 'landslide_alert BOOLEAN NOT NULL DEFAULT FALSE',
    'air_pollution_alert BOOLEAN NOT NULL DEFAULT FALSE', 'water_pollution_alert BOOLEAN NOT NULL DEFAULT FALSE',
    'forest_fire_alert BOOLEAN NOT NULL DEFAULT FALSE'
  ];
  for (const definition of upgrades) {
    await pool.query(`ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS ${definition}`);
  }
  await pool.query('CREATE INDEX IF NOT EXISTS sensor_readings_node_time_idx ON sensor_readings (node_id, timestamp DESC)');
}

const columns = ['node_id','latitude','longitude','water_level_cm','rain_raw','soil_moisture_raw','fire_raw','flame_detected','smoke_raw','temperature_c','humidity_pct','air_quality_raw','turbidity_raw','tilt_deg','vibration_raw','landslide_risk','forest_fire_risk','flood_alert','landslide_alert','air_pollution_alert','water_pollution_alert','forest_fire_alert','fire_alert','pollution_alert'];

async function receiveReading(req, res, next) {
  try {
    const reading = normaliseReading(req.body);
    const values = columns.map((column) => reading[column]);
    const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
    const result = await pool.query(`INSERT INTO sensor_readings (${columns.join(', ')}) VALUES (${placeholders}) RETURNING *`, values);
    res.status(201).json({ ok: true, reading: result.rows[0] });
  } catch (error) { next(error); }
}

// All aliases accept the same ESP32 JSON payload so a firmware update is not required.
app.post(['/api/sensor-data', '/api/readings', '/api/data'], receiveReading);

app.get('/api/nodes/latest', async (_req, res, next) => {
  try {
    const result = await pool.query(`SELECT DISTINCT ON (node_id) * FROM sensor_readings ORDER BY node_id, timestamp DESC`);
    res.json(result.rows);
  } catch (error) { next(error); }
});

app.get('/api/nodes/:nodeId/history', async (req, res, next) => {
  try {
    const hours = Math.min(Math.max(Number(req.query.hours) || 6, 1), 168);
    const result = await pool.query(
      `SELECT * FROM sensor_readings WHERE node_id = $1 AND timestamp >= NOW() - ($2 * INTERVAL '1 hour') ORDER BY timestamp ASC`,
      [req.params.nodeId, hours]
    );
    res.json(result.rows);
  } catch (error) { next(error); }
});

app.get('/health', (_req, res) => res.json({ ok: true }));
app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ ok: false, error: 'Server error' });
});

ensureSchema().then(() => {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Hazard Watch API listening on ${port}`));
}).catch((error) => { console.error('Database setup failed:', error); process.exit(1); });
