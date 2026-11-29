// Compare a sector against an independent point profile from the source DEM.
const fs = require('node:fs/promises');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const Relief = require('../../js/solar/relief');

async function main() {
  const [lat, lng, altitude, distance=100000, step=5, start=0] = process.argv.slice(2).map(Number);
  if (![lat,lng,altitude,distance,step,start].every(Number.isFinite) || start < 0 || distance <= start || distance > 100000 || step <= 0) {
    throw new Error('Usage: node scripts/relief/horizon.cjs latitude longitude capteur_LN02 [distance_m] [pas_azimut_deg] [distance_depart_m]');
  }
  const index = pathToFileURL(resolve(process.env.SOLAR_RELIEF_INDEX || '.local-data/relief/index.json'));
  const load = Relief.load(index, async url => {
    try { return new Response(await fs.readFile(url)); }
    catch { return new Response(null, { status: 404 }); }
  });
  const field = { id:'profile', center:{lat,lng}, terrainAltitudeM:altitude, heightM:0, widthM:1, lengthM:1, azimuthDeg:0 };
  const data = await load([field]);
  const model = Relief.prepare(field,data,{corners:[[0,0,0]]});
  const radians = Math.PI / 180;
  console.log('azimut_deg;horizon_min_deg;horizon_max_deg;distance_m;distance_depart_m;edition');
  for (let az=0; az<360; az+=step) {
    function boundary(condition) {
      let lo = 0, hi = 90;
      for (let i=0;i<14;i++) {
        const angle = (lo+hi)/2*radians;
        const direction = [Math.sin(az*radians)*Math.cos(angle), Math.cos(az*radians)*Math.cos(angle), Math.sin(angle)];
        if (condition(Relief.sight(model,[0,0,0], direction, Infinity, distance, start))) hi=(lo+hi)/2;
        else lo=(lo+hi)/2;
      }
      return [lo,hi];
    }
    const [minimum] = boundary(s => s !== 'blocked');
    const [,maximum] = boundary(s => s === 'free');
    console.log([az, minimum.toFixed(2), maximum.toFixed(2), distance, start, data.edition].join(';'));
  }
}
main().catch(error => { console.error(error.message); process.exitCode=1; });
