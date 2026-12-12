/* Sélection MN95 du tampon solaire et des trajets vers les observateurs. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../terrain.js'), require('../geometry.js'));
  else root.SolarBuildingDomain = factory(root.SolarTerrain, root.SolarGeometry);
})(globalThis, function (Terrain, Geometry) {
  'use strict';
  const RADIUS = 300;
  const CELL = 500;

  function distanceToSegmentSquared(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / length)) : 0;
    return (a[0] + t * dx) ** 2 + (a[1] + t * dy) ** 2;
  }

  const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const xy = pos => { const p=Terrain.lv95(pos); return [p.easting,p.northing]; };
  function hull(points) {
    const sorted = points.slice().sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
    function chain(ps) {
      const out=[];
      for (const p of ps) {
        while(out.length>1 && cross(out.at(-2),out.at(-1),p)<=0) out.pop();
        out.push(p);
      }
      return out;
    }
    return sorted.length===1 ? sorted : chain(sorted).slice(0,-1).concat(chain(sorted.reverse()).slice(0,-1));
  }
  function distance2(a,b) {
    let best=Infinity;
    for (const [points,poly] of [[a,b],[b,a]]) for(const p of points) {
      if(poly.length>=3 && poly.every((q,i)=>cross(q,poly[(i+1)%poly.length],p)>=0)) return 0;
      for(let i=0;i<poly.length;i++) {
        const q=poly[i],r=poly[(i+1)%poly.length];
        best=Math.min(best,distanceToSegmentSquared([q[0]-p[0],q[1]-p[1]],[r[0]-p[0],r[1]-p[1]]));
      }
    }
    for(let i=0;i<a.length;i++) for(let j=0;j<b.length;j++) {
      const p=a[i],q=a[(i+1)%a.length],r=b[j],s=b[(j+1)%b.length];
      if(cross(p,q,r)*cross(p,q,s)<0 && cross(r,s,p)*cross(r,s,q)<0) return 0;
    }
    return best;
  }
  const box=(w,s,e,n)=>[[w,s],[e,s],[e,n],[w,n]];
  function forField(field, observers=[]) {
    const center=xy(field.center);
    const footprint=field.widthM && field.lengthM ? hull(Geometry.corners(field).map(xy)) : [center];
    const regions=[{polygon:footprint,r:RADIUS}];
    for(const observer of observers) {
      const point=xy(observer.center);
      if(Math.hypot(point[0]-center[0],point[1]-center[1])<=2010){
        regions.push({polygon:hull([...footprint,point]),r:0,observerId:observer.id});
        // Soleil direct vu par l'observateur (double éblouissement).
        regions.push({polygon:[point],r:RADIUS,observerId:observer.id,eye:true});
      }
    }
    const contains=(x,y)=>distance2([[x,y]],footprint)<=RADIUS**2;
    const cells=new Set();
    for(const region of regions) {
      const {polygon,r}=region;region.cells=[];
      const xs=polygon.map(p=>p[0]),ys=polygon.map(p=>p[1]);
      for(let x=(Math.ceil((Math.min(...xs)-r)/CELL)-1)*CELL;x<=Math.max(...xs)+r;x+=CELL)
        for(let y=(Math.ceil((Math.min(...ys)-r)/CELL)-1)*CELL;y<=Math.max(...ys)+r;y+=CELL)
          if(distance2(box(x,y,x+CELL,y+CELL),polygon)<=r*r){
            const key=x+'_'+y;cells.add(key);region.cells.push(key);
          }
    }
    function intersectsBuilding(obj,units) {
      const nearby=regions.filter(({polygon,r})=>distance2(box(...obj.bbox),polygon)<=r*r);
      if(!nearby.length)return false;
      const v=obj.vertices.map(([x,y])=>[obj.origin[0]+x/units,obj.origin[1]+y/units]);
      return Object.values(obj.faces).some(fs=>fs.some(f=>{
        const tri=hull(f.map(i=>v[i]));
        return nearby.some(({polygon,r})=>distance2(tri,polygon)<=r*r);
      }));
    }
    return {center,footprint,regions,radiusM:RADIUS,cells:[...cells],contains,intersectsBuilding};
  }

  // loadCell renvoie null si la couverture est inconnue, [] si elle est connue vide,
  // ou les fragments de toutes les sources couvrant cette cellule. Cache partagé
  // par appel, sélection et contrôle de couverture indépendants pour chaque champ.
  async function select(fields, loadCell, observers=[]) {
    const cache = new Map();
    async function read(key) {
      if (!cache.has(key)) cache.set(key, Promise.resolve().then(() => loadCell(key)).catch(() => null));
      return cache.get(key);
    }
    return Promise.all(fields.map(async field => {
      const domain = forField(field, observers), objects = new Map(), missingCells = [];
      for (const key of domain.cells) {
        const data = await read(key);
        const tiles = Array.isArray(data) ? data : data?.parts;
        if (!Array.isArray(tiles)) { missingCells.push(key); continue; }
        if (data.covered === false) missingCells.push(key);
        for (const tile of tiles) {
          if (tile.id !== key || tile.format !== 'siona-buildings-3d/1' || !(tile.unitsPerMeter > 0)) {
            throw new Error('Fragment bâtiments incompatible : '+key);
          }
          for (const obj of tile.buildings) {
            const id = tile.sourceItem+'/'+obj.id;
            if (!objects.has(id) && domain.intersectsBuilding(obj,tile.unitsPerMeter)) {
              objects.set(id,{id, object:obj, unitsPerMeter:tile.unitsPerMeter});
            }
          }
        }
      }
      return {fieldId:field.id, domain, buildings:[...objects.values()], missingCells, complete:!missingCells.length};
    }));
  }
  // Une URL absolue vers index.json suffit pour utiliser le jeu national.
  function nationalLoader(indexUrl, request = globalThis.fetch) {
    const cache = new Map();
    function fetchOnce(path, decode) {
      const url = new URL(path, indexUrl).href;
      if (!cache.has(url)) {
        cache.set(url, request(url).then(response => {
          if (!response.ok) throw new Error('Fichier bâtiments indisponible : ' + response.status);
          return decode(response);
        }).catch(error => { cache.delete(url); throw error; }));
      }
      return cache.get(url);
    }
    return async key => {
      const index = await fetchOnce(indexUrl, r => r.json());
      if (index.format !== 'siona-buildings-national/1') throw new Error('Index national incompatible');
      const [x,y] = key.split('_').map(Number);
      const block = index.blocks[Math.floor(x/10000)+'_'+Math.floor(y/10000)];
      if (!block) return null;
      const entry = (await fetchOnce(block, r => r.json()))[key];
      if (!entry) return null;
      const parts = await Promise.all(entry.parts.map(([file, digest]) => fetchOnce(file, async response => {
        const bytes = new Uint8Array(await response.arrayBuffer());
        const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
        const hex = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('');
        if (hex !== digest) throw new Error('Empreinte du fragment incorrecte');
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        return new Response(stream).json();
      })));
      return {parts, covered:entry.covered};
    };
  }
  return {forField, select, nationalLoader, distance2, hull};
});
