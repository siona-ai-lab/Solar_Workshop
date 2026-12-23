/* Chargement et choix du porteur indépendants pour chaque champ. */
(function(){
  const D=globalThis.SolarBuildingDomain;
  function inside(p,ring){
    let hit=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const a=ring[j],b=ring[i];
      if((a[1]>p[1])!==(b[1]>p[1]) && p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;
    }
    return hit;
  }
  function classify(result) {
    const candidates=[], footprints=new Map(), field=result.domain.footprint;
    for(const item of result.buildings){
      const obj=item.object;
      const rings=obj.outlineXY.map(poly=>poly.map(r=>r.map(p=>p.map((v,i)=>obj.origin[i]+v/item.unitsPerMeter))));
      footprints.set(item.id,rings);
      if(!rings.length)continue;
      const crosses=rings.some(poly=>poly.some(r=>r.some((a,i)=>D.distance2([a,r[(i+1)%r.length]],field)===0)));
      const contained=field.every(p=>rings.some(poly=>inside(p,poly[0])&&!poly.slice(1).some(r=>inside(p,r))));
      if(crosses||contained)candidates.push({id:item.id,auto:contained&&!crosses&&obj.outlineFrom==='floor'});
    }
    return {...result,candidates,footprints};
  }
  globalThis.SolarBuildingUI=function(editor,change,invalidate){
    const el=id=>document.getElementById(id),layer=L.layerGroup().addTo(editor.map);
    const tr=s=>globalThis.SolarI18n?.t(s)||s;
    let generation=0, loader, signature, results=[], current, selected, drawKey, timer;
    function choice(row,field){
      const options=row?.candidates||[],setting=field.hostBuilding;
      if(setting==='none')return {excluded:null,ok:true};
      if(setting)return {excluded:setting,ok:options.some(o=>o.id===setting)};
      if(!options.length)return {excluded:null,ok:true};
      return options.length===1&&options[0].auto ? {excluded:options[0].id,ok:true} : {excluded:null,ok:false};
    }
    function data(){
      const out=Object.create(null);
      for(const row of results){
        const field=current.fields.find(f=>f.id===row.fieldId);
        if(!field)continue;
        const c=choice(row,field);
        const missing=new Set(row.missingCells);
        const regions=row.domain?.regions||[];
        const covered=r=>r.cells.every(key=>!missing.has(key));
        const solarComplete=c.ok&&regions.length>0&&covered(regions[0]);
        const paths=regions.slice(1).filter(r=>!r.eye), eyes=regions.filter(r=>r.eye);
        const observerCoverage=Object.fromEntries(paths.map(r=>[r.observerId,solarComplete&&covered(r)]));
        const eyeCoverage=Object.fromEntries(eyes.map(r=>[r.observerId,covered(r)]));
        out[field.id]={buildings:row.buildings,excluded:c.excluded,complete:row.complete&&c.ok,observerCoverage,eyeCoverage};
      }
      return out;
    }
    function draw(){
      const enabled=!!current.simulation.buildings,field=current.fields.find(f=>f.id===selected);
      el('use-buildings').checked=enabled;
      el('building-settings').hidden=!enabled||!field;
      const key=JSON.stringify([signature,selected,field?.hostBuilding,results.length,globalThis.SolarI18n?.language]);
      if(drawKey===key)return;
      drawKey=key;layer.clearLayers();
      if(!enabled||!field)return;
      const row=results.find(r=>r.fieldId===selected), selector=el('host-building');
      selector.replaceChildren(new Option(tr('Détection automatique'),''),new Option(tr('Conserver tous les bâtiments'),'none'));
      selector.disabled=!row;
      el('retry-buildings').hidden=!row||row.complete;
      if(!row){el('building-status').textContent=tr('Chargement des bâtiments…');return;}
      const c=choice(row,field);
      for(const candidate of row.candidates){
        selector.add(new Option(candidate.id.split('/').at(-1),candidate.id));
      }
      if(field.hostBuilding && !c.ok)selector.add(new Option(tr('Choix à vérifier'),field.hostBuilding));
      selector.value=field.hostBuilding||'';
      const pos=p=>globalThis.SolarBuildingMask.position(p[0],p[1],field.center);
      for(const item of row.buildings){
        const excluded=c.excluded===item.id, candidate=row.candidates.some(o=>o.id===item.id);
        const style={color:excluded?'#af3d17':candidate?'#7952a8':'#3e737e',weight:excluded?3:1,
          dashArray:excluded?'5 4':null,fillOpacity:excluded?0.08:0.26,interactive:candidate};
        for(const poly of row.footprints.get(item.id)){
          const shape=L.polygon(poly.map(r=>r.map(pos)),style).addTo(layer).bringToBack();
          if(candidate)shape.bindTooltip(excluded?tr('Bâtiment porteur exclu'):tr('Bâtiment porteur possible'));
        }
      }
      el('building-status').textContent=row.buildings.length+' '+tr('objets 3D · ©swisstopo')+' · '+
        (!row.complete?tr('Couverture incomplète'):!c.ok?tr('Choisir le bâtiment porteur'):c.excluded?tr('Porteur exclu (orange)'):tr('Tous les bâtiments conservés'));
    }
    // Mur 3D le plus proche du point, ou null. L'azimut est rapporté au nord
    // vrai : la grille MN95 en dévie jusqu'à 2° aux extrémités du pays.
    function wall(observer){
      if(!current?.simulation.buildings)return null;
      const p=globalThis.SolarTerrain.lv95(observer.center),items=new Map();
      for(const row of results)for(const item of row.buildings){
        const [w,s,e,n]=item.object.bbox;
        if(p.easting>=w-6&&p.easting<=e+6&&p.northing>=s-6&&p.northing<=n+6)items.set(item.id,item);
      }
      const known=Number.isFinite(observer.terrainAltitudeM)&&Number.isFinite(observer.heightM);
      const found=globalThis.SolarFacade.nearestWall([...items.values()],[p.easting,p.northing],
        known?observer.terrainAltitudeM+observer.heightM:null,observer.facadeAzimuthDeg);
      if(!found)return null;
      const at=(x,y)=>globalThis.SolarBuildingMask.position(x,y,observer.center),[x,y]=found.placed;
      const center=at(x,y);
      return {inside:found.inside,distanceM:found.distanceM,center:{lat:center.lat,lng:center.lng},
        azimuthDeg:globalThis.SolarGeometry.bearing(center,at(x+10*found.normal[0],y+10*found.normal[1]))};
    }
    function sync(project,selection){
      current=project;selected=selection;
      const key=JSON.stringify(project.simulation.buildings ? [project.fields.map(f=>[f.id,f.center,f.widthM,f.lengthM,f.azimuthDeg]),project.observers.map(o=>[o.id,o.center])] : false);
      if(key!==signature){
        clearTimeout(timer);const revision=++generation;signature=key;results=[];
        if(project.simulation.buildings)timer=setTimeout(async()=>{
          loader??=D.nationalLoader(new URL('.local-data/batiments-ch/index.json',document.baseURI).href);
          let rows;
          try{rows=(await D.select(project.fields,loader,project.observers)).map(classify);}
          catch{rows=project.fields.map(f=>({fieldId:f.id,complete:false,buildings:[],footprints:new Map(),candidates:[]}));}
          if(revision!==generation)return;
          results=rows;drawKey=null;invalidate();draw();
        },150);
      }
      draw();
    }
    el('use-buildings').onchange=e=>change(p=>{p.simulation.buildings=e.target.checked;});
    el('host-building').onchange=e=>change(p=>{p.fields.find(f=>f.id===selected).hostBuilding=e.target.value;});
    el('retry-buildings').onclick=()=>{signature=null;loader=null;invalidate();sync(current,selected);};
    return {sync,data,wall};
  };
})();
