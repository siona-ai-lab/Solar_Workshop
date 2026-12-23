/* Surfaces opaques dans le repère Est/Nord/Haut du champ. Les ombres sont
 * découpées sur la surface finie. Une couverture partielle ne vaut pas occultation. */
(function(root,factory){
  if(typeof module==='object' && module.exports) module.exports=factory(require('../terrain.js'));
  else root.SolarBuildingMask=factory(root.SolarTerrain);
})(globalThis,function(Terrain){
  const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0);
  const sub=(a,b)=>a.map((v,i)=>v-b[i]);
  const add=(a,b,k=1)=>a.map((v,i)=>v+k*b[i]);
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const unit=a=>a.map(v=>v/Math.hypot(...a));
  // Inverse numérique de la même projection que celle de l'éditeur.
  function position(e,n,seed){
    const p={...seed};
    for(let k=0;k<3;k++){
      const o=Terrain.lv95(p), a=Terrain.lv95({...p,lat:p.lat+0.0001}), b=Terrain.lv95({...p,lng:p.lng+0.0001});
      const x=a.easting-o.easting,y=a.northing-o.northing,u=b.easting-o.easting,v=b.northing-o.northing;
      const de=e-o.easting,dn=n-o.northing,det=x*v-y*u;
      p.lat+=0.0001*(de*v-dn*u)/det; p.lng+=0.0001*(dn*x-de*y)/det;
    }
    return p;
  }
  function prepare(field,data,local){
    if(!data)return null;
    // Le porteur ne masque pas son propre champ, mais il peut cacher le
    // Soleil à l'observateur : il reste disponible pour ce seul test.
    const groups=[],host=[];
    for(const item of data.buildings){
      const obj=item.object, base=(field.terrainAltitudeM??0)+(field.heightM??0);
      const vertices=obj.vertices.map(v=>{
        const xyz=v.map((x,i)=>x/item.unitsPerMeter+obj.origin[i]);
        return local(field.center,position(xyz[0],xyz[1],field.center),xyz[2]-base);
      });
      const tris=Object.values(obj.faces).flat().map(indices=>indices.map(i=>vertices[i]));
      const low=[Infinity,Infinity,Infinity],high=low.map(()=>-Infinity);
      for(const p of vertices)for(let i=0;i<3;i++){low[i]=Math.min(low[i],p[i]);high[i]=Math.max(high[i],p[i]);}
      (item.id===data.excluded?host:groups).push({tris,low,high});
    }
    return {groups,host,complete:data.complete,observerCoverage:data.observerCoverage,eyeCoverage:data.eyeCoverage,width:field.widthM,length:field.lengthM,az:field.azimuthDeg*Math.PI/180};
  }
  function inBuffer(mask,p){
    const s=Math.sin(mask.az),c=Math.cos(mask.az);
    return Math.hypot(Math.max(0,Math.abs(p[0]*c-p[1]*s)-mask.width/2),
      Math.max(0,Math.abs(p[0]*s+p[1]*c)-mask.length/2))<=300;
  }
  function split(poly,plane){
    const yes=[],no=[];
    for(let i=0;i<poly.length;i++){
      const a=poly[i],b=poly[(i+1)%poly.length],da=plane(a),db=plane(b);
      (da>=0?yes:no).push(a);
      if((da>=0)!==(db>=0)){const p=add(a,sub(b,a),da/(da-db));yes.push(p);no.push(p);}
    }
    return [yes,no];
  }
  // Partie d'une face qui peut renvoyer le Soleil vers l'œil : la direction
  // de l'œil reste à moins d'alpha du reflet du Soleil. Vu de l'œil, ce cône
  // tient dans une pyramide circonscrite à 12 faces ; découper la face par
  // ces plans garde un sur-ensemble convexe de la zone utile. Les preuves de
  // masquage n'ont besoin de couvrir que cette partie.
  function beamPart(poly,eye,reflected,alpha){
    if(!(alpha<Math.PI/2-0.01))return poly;
    const a=unit(reflected).map(x=>-x);
    const u=unit(cross(a,Math.abs(a[2])<0.9?[0,0,1]:[1,0,0])),v=cross(a,u);
    let part=poly;
    for(let i=0;i<12;i++){
      const phi=i*Math.PI/6,e=add(u.map(x=>x*Math.cos(phi)),v,Math.sin(phi));
      const m=add(a.map(x=>-x*Math.sin(alpha)),e,Math.cos(alpha));
      [part]=split(part,p=>{const w=sub(p,eye);return 1e-7*Math.hypot(...w)-dot(m,w);});
      if(part.length<3)return poly;
    }
    return part;
  }
  // Le cône depuis l'observateur (ou le prisme parallèle pour le Soleil)
  // coupe le plan du panneau derrière le triangle. Les quatre demi-espaces
  // imposent à la fois l'intersection dans la face et l'ordre des surfaces.
  function shadow(tri,eye,dir){
    const [a,b,c]=tri,n=cross(sub(b,a),sub(c,a));
    const side=dot(n,eye?sub(eye,a):dir);
    if(Math.abs(side)<1e-9)return null;
    const planes=[p=>-Math.sign(side)*dot(n,sub(p,a))-1e-7];
    for(let i=0;i<3;i++){
      const q=tri[i],edge=sub(tri[(i+1)%3],q);
      const axis=cross(edge,eye?sub(eye,q):dir);
      const sign=Math.sign(dot(axis,sub(tri[(i+2)%3],q)));
      planes.push(p=>sign*dot(axis,sub(p,q)));
    }
    return planes;
  }
  function subtractShadow(patches,planes){
    if(!planes)return patches;
    const result=[];
    for(const patch of patches){
      if(planes.some(f=>patch.every(p=>f(p)<0))){result.push(patch);continue;}
      let inside=patch;const outside=[];
      for(const plane of planes){
        const [yes,no]=split(inside,plane);
        if(no.length>=3)outside.push(no);
        inside=yes;if(inside.length<3)break;
      }
      if(inside.length<3)result.push(patch);else result.push(...outside);
    }
    return result.filter(poly=>poly.some((p,i)=>Math.hypot(...cross(sub(p,poly[0]),sub(poly[(i+1)%poly.length],poly[0])))>0));
  }
  function rayBox(p,d,g,max){
    let lo=0,hi=max;
    for(let i=0;i<3;i++){
      if(Math.abs(d[i])<1e-12){if(p[i]<g.low[i]||p[i]>g.high[i])return false;continue;}
      const a=(g.low[i]-p[i])/d[i],b=(g.high[i]-p[i])/d[i];
      lo=Math.max(lo,Math.min(a,b)); hi=Math.min(hi,Math.max(a,b));
      if(lo>hi)return false;
    }
    return true;
  }
  function intersectsRay(p,d,tri,max,accept){
    const [a,b,c]=tri,ab=sub(b,a),ac=sub(c,a),h=cross(d,ac),det=dot(ab,h);
    if(Math.abs(det)<1e-12)return false;
    const s=sub(p,a),u=dot(s,h)/det,q=cross(s,ab),v=dot(d,q)/det;
    if(u<0||v<0||u+v>1)return false;
    const t=dot(ac,q)/det;
    return t>1e-6 && t<max-1e-6 && accept(add(p,d,t));
  }
  // Un œil placé derrière son propre mur ne verrait plus rien : ce serait une
  // fausse preuve d'absence de reflet. Le point est à l'intérieur d'un objet si
  // le ciel et huit directions horizontales sont tous bouchés par cet objet.
  function enclosing(prep){
    if(prep.enclosing)return prep.enclosing;
    const {mask,target}=prep,dirs=[[0.01,0.02,1]];
    for(let i=0;i<8;i++){const a=(i+0.37)*Math.PI/4;dirs.push([Math.sin(a),Math.cos(a),0]);}
    return prep.enclosing=[...(mask?.groups||[]),...(mask?.host||[])].filter(g=>
      target.every((v,i)=>v>=g.low[i]&&v<=g.high[i])&&
      dirs.every(d=>g.tris.some(t=>intersectsRay(target,d,t,Infinity,()=>true))));
  }
  function filter(prep,sun,helpers,terrain){
    const all=prep.mask?.groups||[],own=enclosing(prep),groups=all.filter(g=>!own.includes(g));
    const result=paths(prep,sun,helpers,terrain,groups);
    // Les autres obstacles peuvent encore prouver l'absence de reflet.
    if(groups.length===all.length||result?.status==='clear')return result;
    return {status:'indeterminate',message:'Point d’observation à l’intérieur d’un bâtiment 3D : placez-le devant le mur.'};
  }
  function paths(prep,sun,helpers,terrain,groups){
    const mask=prep.mask,{panel,target,relief}=prep;
    const buildingsComplete=!mask||(mask.observerCoverage?.[prep.observerId]??mask.complete);
    if(!relief && !groups.length && buildingsComplete)return null;
    if(!prep.visible){
      let patches=prep.parts||[panel.corners];
      const all=[...panel.corners,target], low=[0,1,2].map(i=>Math.min(...all.map(p=>p[i]))),high=[0,1,2].map(i=>Math.max(...all.map(p=>p[i])));
      for(const group of groups){
        if(group.low.some((v,i)=>v>high[i]||group.high[i]<low[i]))continue;
        for(const tri of group.tris){
          const next=subtractShadow(patches,shadow(tri,target,null));
          if(next.length<100)patches=next; // garder un sur-ensemble si découpage trop complexe
          if(!patches.length)break;
        }
        if(!patches.length)break;
      }
      if(relief && patches.length){
        patches=patches.filter(corners=>!terrain.blocksObserver(relief,{corners},target));
        prep.terrainShadow=!patches.length;
      }
      prep.visible=patches;
    }
    const clear=()=>({status:'clear',message:'Trajets de réflexion masqués par les bâtiments.'});
    if(prep.terrainShadow)return {status:'clear',message:'Terrain entre le champ et l’observateur.'};
    if(!prep.visible.length)return clear();
    const rad=Math.PI/180,spread=prep.beamSpreadDeg*rad/2,radius=sun.radiusDeg*rad;
    const reflected=helpers.reflect(sun.vector,panel.normal);
    const up=sub([0,0,1],sun.vector.map(value=>value*sun.vector[2]));
    const highest=Math.hypot(...up)>1e-8
      ? add(sun.vector.map(value=>value*Math.cos(radius)),unit(up),Math.sin(radius))
      : sun.vector;
    const possible=[];
    let missingTerrain=relief?.unavailable, uncertainIncoming=false, uncertainOutgoing=false;
    // Un rayon libre est un témoin suffisant. Un rayon intercepté ne suffit
    // pas à déclarer toute la surface et tout le disque solaire masqués.
    for(const poly of prep.visible){
      const best=helpers.closest(poly,panel.normal,target,reflected);
      if(best.angleRad>spread+radius+1e-9)continue;
      possible.push(poly);
      for(const p of [best.point,...poly]){
        const toEye=sub(target,p),dist=Math.hypot(...toEye),out=unit(toEye);
        const ideal=helpers.reflect(out,panel.normal),theta=helpers.angle(ideal,sun.vector);
        if(theta>spread+radius+1e-9)continue;
        const step=Math.min(radius,theta);
        const tangent=sub(ideal,sun.vector.map(x=>x*dot(ideal,sun.vector)));
        const incident=theta<1e-10?sun.vector:add(sun.vector.map(x=>x*Math.cos(step)),unit(tangent),Math.sin(step));
        if(!buildingsComplete)continue;
        const blocked=(d,max,accept)=>groups.some(g=>rayBox(p,d,g,max)&&g.tris.some(t=>intersectsRay(p,d,t,max,accept)));
        const rays=(relief?[incident,sun.vector,highest]:[incident])
          .filter(ray=>!(ray[2]<=0||dot(ray,panel.normal)<=0||helpers.angle(ray,ideal)>spread+1e-9));
        if(blocked(out,dist,()=>true))continue;
        if(relief){
          if(!prep.terrainRays)prep.terrainRays=new Map();
          const key=p.join(',');
          if(!prep.terrainRays.has(key)){
            if(prep.terrainRays.size>=128)prep.terrainRays.clear();
            prep.terrainRays.set(key,terrain.sight(relief,p,out,dist));
          }
          const outgoing=prep.terrainRays.get(key);
          if(outgoing==='missing')missingTerrain=true;
          // Un trajet rasant vers l'œil n'est signalé que si le Soleil peut
          // encore atteindre ce point : sinon le motif serait trompeur.
          if(outgoing==='unknown' && !rays.every(ray=>blocked(ray,Infinity,q=>inBuffer(mask,q))||terrain.sight(relief,p,ray,Infinity)==='blocked'))uncertainOutgoing=true;
          if(outgoing!=='free')continue;
        }
        for(const ray of rays){
          if(blocked(ray,Infinity,q=>inBuffer(mask,q)))continue;
          if(!relief)return null;
          const incoming=terrain.sight(relief,p,ray,Infinity);
          if(incoming==='free')return null;
          if(incoming==='missing')missingTerrain=true;
          if(incoming==='unknown')uncertainIncoming=true;
        }
      }
    }
    if(!possible.length)return clear();
    // Le disque solaire est contenu dans une pyramide de quatre directions.
    // Si un triangle couvre les quatre directions, sa convexité garantit
    // l'occultation pour toutes les directions intermédiaires.
    const s=sun.vector,u=unit(cross(s,Math.abs(s[2])<0.9?[0,0,1]:[1,0,0])),v=cross(s,u),k=Math.tan(radius);
    const dirs=[[-1,-1],[-1,1],[1,-1],[1,1]].map(([i,j])=>add(add(s,u,k*i),v,k*j));
    const useful=possible.map(poly=>beamPart(poly,target,reflected,spread+radius+1e-9));
    if(relief && terrain.blocksSun(relief,useful,dirs))return {status:'clear',message:'Soleil masqué par le relief.'};
    let remaining=useful;
    for(const group of groups){
      const extent=Math.max(...panel.corners.map(p=>Math.hypot(...p)));
      const reach=Math.hypot(...group.low.map((v,i)=>Math.max(Math.abs(v),Math.abs(group.high[i]))))+extent;
      const margin=extent+reach*Math.tan(radius)*2;
      if(!rayBox([0,0,0],s,{low:group.low.map(v=>v-margin),high:group.high.map(v=>v+margin)},Infinity))continue;
      if(group.high[2]<Math.min(...panel.corners.map(p=>p[2])))continue;
      for(const tri of group.tris){
        if(!tri.every(p=>inBuffer(mask,p)))continue;
        const shadows=dirs.map(d=>shadow(tri,null,d));
        if(shadows.some(p=>!p))continue;
        // Un changement de côté du plan du triangle invalide la preuve convexe.
        const n=cross(sub(tri[1],tri[0]),sub(tri[2],tri[0]));
        if(!dirs.every(d=>dot(n,d)*dot(n,s)>0))continue;
        const next=subtractShadow(remaining,shadows.flat());
        if(next.length<100)remaining=next;
        if(!remaining.length)return clear();
      }
    }
    if(!buildingsComplete)return {status:'indeterminate',message:'Couverture des bâtiments ou bâtiment porteur à vérifier.'};
    if(relief){
      let message='Trajets testés masqués par le relief, sans preuve pour toute la surface utile.';
      if(missingTerrain)message='Couverture du relief incomplète.';
      else if(uncertainIncoming && uncertainOutgoing)message='Les deux trajets frôlent le relief sur les rayons testés.';
      else if(uncertainOutgoing)message='Des rayons testés du panneau vers l’observateur frôlent le relief.';
      else if(uncertainIncoming)message='Des rayons solaires testés frôlent le relief.';
      return {status:'indeterminate',message};
    }
    return {status:'indeterminate',message:'Masque partiel : aucun trajet libre confirmé.'};
  }
  // Double éblouissement : que voit l'œil de l'observateur du Soleil direct ?
  // 'hidden' : un triangle couvre les quatre directions de la pyramide du
  // disque (convexité) ou le relief coupe toute la section.
  // 'visible' : un rayon du disque (centre ou bord) est libre, sans bâtiment à moins de
  // EYE_RADIUS m de l'œil (couverture connue) et sans relief sur son trajet.
  // 'unknown' sinon : l'absence de données ne vaut ni preuve ni exclusion.
  const EYE_RADIUS=300;
  function sunFromEye(prep,sun,terrain){
    if(enclosing(prep).length)return 'unknown';
    const mask=prep.mask,{target,relief}=prep,radius=sun.radiusDeg*Math.PI/180;
    const s=sun.vector,u=unit(cross(s,Math.abs(s[2])<0.9?[0,0,1]:[1,0,0])),v=cross(s,u),k=Math.tan(radius);
    const dirs=[[-1,-1],[-1,1],[1,-1],[1,1]].map(([i,j])=>add(add(s,u,k*i),v,k*j));
    const groups=[...(mask?.groups||[]),...(mask?.host||[])];
    for(const group of groups){
      if(!rayBox(target,s,group,Infinity))continue;
      if(group.tris.some(tri=>dirs.every(d=>intersectsRay(target,d,tri,Infinity,()=>true))))return 'hidden';
    }
    if(relief && terrain.blocksSun(relief,[[target]],dirs))return 'hidden';
    if(mask && !mask.eyeCoverage?.[prep.observerId])return 'unknown';
    // Un Soleil partiellement visible éblouit : centre et cinq points du bord.
    const up=sub([0,0,1],s.map(x=>x*s[2])),rim=w=>add(s.map(x=>x*Math.cos(radius)),unit(w),Math.sin(radius));
    const edges=Math.hypot(...up)>1e-8?[rim(up),rim(up.map(x=>-x))]:[];
    const near=q=>Math.hypot(q[0]-target[0],q[1]-target[1])<=EYE_RADIUS;
    for(const d of [s,...edges,rim(u),rim(u.map(x=>-x)),rim(v)]){
      if(groups.some(g=>rayBox(target,d,g,Infinity)&&g.tris.some(t=>intersectsRay(target,d,t,Infinity,near))))continue;
      if(relief && terrain.sight(relief,target,d,Infinity)!=='free')continue;
      return 'visible';
    }
    return 'unknown';
  }
  return {prepare,filter,position,sunFromEye,EYE_RADIUS};
});
