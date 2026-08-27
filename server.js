/*
  SIH26178 — Multi-Hazard Backend Server
  Extends the RIVERWATCH Node.js/Express architecture
  (Kirubanidhivr29/river-node-backend) to handle three hazard
  channels — flood, fire, pollution — instead of flood alone.

  DEPLOY TARGET: Render.com (same as RIVERWATCH)
  NOTE: Render free-tier sleeps after inactivity (~60s wake time) —
  same known demo risk as RIVERWATCH. Consider a keep-alive ping
  (e.g. UptimeRobot hitting /health every 10 min) before your demo.

  DATA STORAGE: plain JSON file (data.json), no native compilation
  required. This avoids the Visual Studio Build Tools requirement
  that a native module like better-sqlite3 needs on Windows. Fine
  for hackathon-scale data volumes; swap for a real database later
  if you outgrow single-file storage.

  SETUP:
    npm install express cors
    node server.js
*/

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');

app.use(cors());
app.use(express.json());

// ---------------- Simple JSON File Datastore ----------------
function loadData() {
  if (!fs.existsSync(DATA_FILE)) {
    return { readings: [], nodes: {} };
  }
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
  } catch (err) {
    console.error('Failed to parse data.json, starting fresh:', err);
    return { readings: [], nodes: {} };
  }
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

let db = loadData();

// ---------------- POST: Sensor Node Sends Data ----------------
// This is the endpoint your ESP32 firmware's sendToBackend() posts to.
app.post('/api/sensor-data', (req, res) => {
  try {
    const { node_id, timestamp, latitude, longitude, flood, fire, pollution } = req.body;

    if (!node_id || !timestamp) {
      return res.status(400).json({ error: 'node_id and timestamp are required' });
    }

    const reading = {
      node_id,
      timestamp,
      received_at: new Date().toISOString(),
      latitude: latitude || null,
      longitude: longitude || null,
      water_level_cm: flood?.water_level_cm ?? null,
      rain_raw: flood?.rain_raw ?? null,
      soil_moisture_raw: flood?.soil_moisture_raw ?? null,
      water_temp_c: flood?.water_temp_c ?? null,
      flood_alert: !!flood?.alert,
      flame_detected: !!fire?.flame_detected,
      smoke_raw: fire?.smoke_raw ?? null,
      temperature_c: fire?.temperature_c ?? null,
      humidity_pct: fire?.humidity_pct ?? null,
      fire_alert: !!fire?.alert,
      air_quality_raw: pollution?.air_quality_raw ?? null,
      turbidity_raw: pollution?.turbidity_raw ?? null,
      pollution_alert: !!pollution?.alert
    };

    db.readings.push(reading);

    // Cap stored readings to avoid the file growing unbounded during a demo
    if (db.readings.length > 20000) {
      db.readings = db.readings.slice(-20000);
    }

    db.nodes[node_id] = {
      node_id,
      latitude: latitude || null,
      longitude: longitude || null,
      last_seen: new Date().toISOString()
    };

    saveData(db);
    res.status(201).json({ status: 'ok', received: true });
  } catch (err) {
    console.error('Error saving sensor data:', err);
    res.status(500).json({ error: 'internal server error' });
  }
});

// ---------------- GET: Latest Reading Per Node (for dashboard cards) ----------------
app.get('/api/nodes/latest', (req, res) => {
  const latestByNode = {};
  for (const r of db.readings) {
    if (!latestByNode[r.node_id] || r.timestamp > latestByNode[r.node_id].timestamp) {
      latestByNode[r.node_id] = r;
    }
  }
  res.json(Object.values(latestByNode));
});

// ---------------- GET: Trend History for a Node (for Chart.js) ----------------
// Example: /api/nodes/NODE_01/history?hours=6
app.get('/api/nodes/:nodeId/history', (req, res) => {
  const { nodeId } = req.params;
  const hours = parseInt(req.query.hours) || 6;
  const cutoff = Date.now() - hours * 60 * 60 * 1000;

  const rows = db.readings
    .filter(r => r.node_id === nodeId && r.timestamp >= cutoff)
    .sort((a, b) => a.timestamp - b.timestamp)
    .map(r => ({
      timestamp: r.timestamp,
      water_level_cm: r.water_level_cm,
      soil_moisture_raw: r.soil_moisture_raw,
      water_temp_c: r.water_temp_c,
      smoke_raw: r.smoke_raw,
      air_quality_raw: r.air_quality_raw,
      turbidity_raw: r.turbidity_raw,
      flood_alert: r.flood_alert,
      fire_alert: r.fire_alert,
      pollution_alert: r.pollution_alert
    }));

  res.json(rows);
});

// ---------------- GET: All Registered Nodes (for Leaflet map) ----------------
app.get('/api/nodes', (req, res) => {
  res.json(Object.values(db.nodes));
});

// ---------------- GET: Active Alerts (for alert log/dashboard banner) ----------------
app.get('/api/alerts/active', (req, res) => {
  const latestByNode = {};
  for (const r of db.readings) {
    if (!latestByNode[r.node_id] || r.timestamp > latestByNode[r.node_id].timestamp) {
      latestByNode[r.node_id] = r;
    }
  }
  const alerts = Object.values(latestByNode).filter(
    r => r.flood_alert || r.fire_alert || r.pollution_alert
  );
  res.json(alerts);
});

// ---------------- Health Check (for Render keep-alive pings) ----------------
app.get('/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

app.listen(PORT, () => {
  console.log(`Multi-hazard backend running on port ${PORT}`);
});
