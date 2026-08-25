/*
  Test Data Sender — SIH26178
  Sends a few rounds of simulated sensor readings to your locally
  running backend, so you can see the dashboard actually populate
  (map markers, node cards, alerts, trend chart) before your ESP32
  hardware is ready.

  USAGE:
    node send_test_data.js

  Run this in a SEPARATE terminal while your server (npm start) is
  still running in the first one. Then refresh dashboard.html in
  your browser.
*/

const BACKEND_URL = 'http://localhost:3000/api/sensor-data';

// Two fake nodes, roughly around Madurai/Tamil Nadu for a believable demo
const NODES = [
  { id: 'NODE_01', lat: 9.9252, lng: 78.1198 },
  { id: 'NODE_02', lat: 10.0159, lng: 78.4867 }
];

let round = 0;
const TOTAL_ROUNDS = 8;

function randomBetween(min, max) {
  return Math.round((Math.random() * (max - min) + min) * 10) / 10;
}

async function sendRound() {
  round++;
  console.log(`\n--- Round ${round}/${TOTAL_ROUNDS} ---`);

  for (const node of NODES) {
    // NODE_01 stays normal throughout.
    // NODE_02 gradually drifts into a "flood alert" state around round 5-6,
    // so you can see the dashboard change color live.
    const isDriftingNode = node.id === 'NODE_02';
    const floodDrift = isDriftingNode ? Math.max(0, (round - 3) * 8) : 0;

    const waterLevel = 20 + randomBetween(-2, 2) + floodDrift;
    const floodAlert = waterLevel > 45;

    const smokeRaw = 100 + randomBetween(-10, 10);
    const fireAlert = false;

    const airQuality = 150 + randomBetween(-15, 15);
    const pollutionAlert = false;

    const payload = {
      node_id: node.id,
      timestamp: Date.now(),
      latitude: node.lat,
      longitude: node.lng,
      flood: {
        water_level_cm: waterLevel,
        rain_raw: Math.round(randomBetween(200, 400)),
        alert: floodAlert
      },
      fire: {
        flame_detected: false,
        smoke_raw: Math.round(smokeRaw),
        temperature_c: 29 + randomBetween(-1, 1),
        humidity_pct: 60 + randomBetween(-5, 5),
        alert: fireAlert
      },
      pollution: {
        air_quality_raw: Math.round(airQuality),
        dust_raw: Math.round(randomBetween(60, 100)),
        alert: pollutionAlert
      }
    };

    try {
      const res = await fetch(BACKEND_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const result = await res.json();
      console.log(`${node.id}: water_level=${waterLevel}cm, flood_alert=${floodAlert} ->`, result);
    } catch (err) {
      console.error(`Failed to send data for ${node.id}:`, err.message);
      console.error('Is your server running? (npm start in the other terminal)');
    }
  }
}

async function run() {
  console.log('Sending simulated sensor data to', BACKEND_URL);
  console.log('Watch your dashboard.html tab — refresh it after a few rounds.\n');

  for (let i = 0; i < TOTAL_ROUNDS; i++) {
    await sendRound();
    await new Promise(resolve => setTimeout(resolve, 3000)); // 3s between rounds
  }

  console.log('\nDone. NODE_02 should now show a FLOOD alert on the dashboard.');
}

run();
