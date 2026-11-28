'use strict';
/* One-time seed: load data.json into samdo_db.menu_data (id=1). Run from the app dir: node scripts/seed.js */
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const envPath = path.join(__dirname, '..', '.env');
for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data.json'), 'utf8'));
const pool = new Pool({
  host: process.env.PGHOST || '127.0.0.1',
  port: parseInt(process.env.PGPORT || '5432', 10),
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
});
pool.query('INSERT INTO menu_data (id, data, updated_at) VALUES (1, $1, now()) ON CONFLICT (id) DO UPDATE SET data = $1, updated_at = now()', [JSON.stringify(data)])
  .then(() => { console.log('seeded ' + data.cats.length + ' cats, ' + data.items.length + ' items'); return pool.end(); })
  .catch(e => { console.error('seed failed: ' + e.message); process.exit(1); });
