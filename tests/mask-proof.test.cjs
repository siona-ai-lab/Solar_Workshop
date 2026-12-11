// Recherche aléatoire de contre-exemples : un masque ne doit jamais retirer un reflet
// pour lequel une force brute trouve un trajet libre (panneau → observateur et Soleil → panneau).
const test=require('node:test');const assert=require('node:assert/strict');
test('bâtiments : aucun reflet retiré sans preuve d’occultation',()=>{for(const SEED of [1,7]){
// Recherche de contre-exemples : un « clear » dû aux bâtiments alors qu'un trajet libre existe.
const R='../js/solar/';const Refl=require(R+'reflection.js');
const D=Math.PI/180,dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b,k=1)=>a.map((v,i)=>v+k*b[i]),
cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>a.map(v=>v/Math.hypot(...a)),refl=(v,n)=>sub(v,n.map(x=>2*dot(v,n)*x));
let seed=SEED;const rnd=()=>((seed=(seed*1103515245+12345)%2147483648)/2147483648);const U=(a,b)=>a+(b-a)*rnd();
function box(cx,cy,w,l,z0,h){const P=[[cx-w,cy-l,z0],[cx+w,cy-l,z0],[cx+w,cy+l,z0],[cx-w,cy+l,z0]];const T=P.map(p=>[p[0],p[1],z0+h]);const V=[...P,...T];
 const F=[[0,1,2],[0,2,3],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]];return F.map(f=>f.map(i=>V[i]));}
function hit(p,d,tri,max){const [a,b,c]=tri,ab=sub(b,a),ac=sub(c,a),h=cross(d,ac),det=dot(ab,h);if(Math.abs(det)<1e-12)return false;const s=sub(p,a),u=dot(s,h)/det;if(u<0||u>1)return false;const q=cross(s,ab),v=dot(d,q)/det;if(v<0||u+v>1)return false;const t=dot(ac,q)/det;return t>1e-6&&t<max-1e-6;}
let tested=0,clears=0,bad=0,potential=0,indet=0;
for(let iter=0;iter<600;iter++){
 const az=U(0,360)*D,inc=U(0,60)*D,n=[Math.sin(inc)*Math.sin(az),Math.sin(inc)*Math.cos(az),Math.cos(inc)];
 const w=U(2,15),l=U(2,15),e1=unit(cross(n,[0,0,1]).map((v,i)=>i===0&&Math.hypot(...cross(n,[0,0,1]))<1e-9?1:v)),e2=cross(n,e1);
 const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>add(e1.map(v=>v*i*w/2),e2,j*l/2));
 const panel={normal:n,corners};
 const sa=U(0,360)*D,se=U(2,70)*D,s=[Math.sin(sa)*Math.cos(se),Math.cos(sa)*Math.cos(se),Math.sin(se)];
 if(dot(s,n)<=0.02)continue;
 // observateur près du reflet central
 const r=refl(s.map(x=>-x),n);const dist=U(30,250);const jitter=[U(-1,1),U(-1,1),U(-1,1)].map(x=>x*dist*0.06);
 const target=add(r.map(x=>x*dist),jitter);if(dot(target,n)<=0.5)continue;
 const tris=[];const nb=1+Math.floor(rnd()*3);
 for(let k=0;k<nb;k++){const t=U(0.15,0.85),side=rnd()<0.5?'out':'in';const base=side==='out'?target.map(x=>x*t):s.map(x=>x*U(10,120));
  tris.push(...box(base[0]+U(-6,6),base[1]+U(-6,6),U(1,10),U(1,10),base[2]-U(0,25),U(3,40)));}
 const lo=[0,1,2].map(i=>Math.min(...tris.flat().map(p=>p[i]))),hi=[0,1,2].map(i=>Math.max(...tris.flat().map(p=>p[i])));
 const mask={groups:[{low:lo,high:hi,tris}],complete:true,width:w,length:l,az:0};
 const sun={vector:s,elevationDeg:se/D,radiusDeg:0.266};
 const prep={panel,target,beamSpreadDeg:5,mask};
 const base0=Refl.evaluatePair({panel,target,beamSpreadDeg:5},sun).status;if(base0!=='potential')continue;
 tested++;const st=Refl.evaluatePair(prep,sun).status;
 if(st==='potential'){potential++;continue;} if(st==='indeterminate'){indet++;continue;} if(st!=='clear')continue;clears++;
 // force brute : points du panneau × directions du disque
 const spread=2.5*D,rad=0.266*D;const u1=unit(cross(s,Math.abs(s[2])<0.9?[0,0,1]:[1,0,0])),v1=cross(s,u1);let free=null;
 const inBuf=q=>{const c=Math.cos(0),sn=Math.sin(0);return Math.hypot(Math.max(0,Math.abs(q[0])-w/2),Math.max(0,Math.abs(q[1])-l/2))<=300;};
 outer: for(let i=0;i<=24;i++)for(let j=0;j<=24;j++){const p=add(add(corners[0],sub(corners[1],corners[0]),i/24),sub(corners[3],corners[0]),j/24);
  const toE=sub(target,p),dE=Math.hypot(...toE),out=unit(toE);if(tris.some(t=>hit(p,out,t,dE)))continue;
  for(let a=0;a<16;a++)for(let b=0;b<=4;b++){const rr=rad*b/4,ang=a*2*Math.PI/16;const d=unit(add(add(s,u1,Math.tan(rr)*Math.cos(ang)),v1,Math.tan(rr)*Math.sin(ang)));
   if(d[2]<=0||dot(d,n)<=0)continue;const ideal=refl(out,n).map(x=>-x);if(Math.acos(Math.min(1,dot(unit(ideal),d)))>spread)continue;
   if(tris.some(t=>t.every(inBuf)&&hit(p,d,t,1e9)))continue;free={p,d};break outer;}}
 if(free){bad++;}
}
assert.equal(bad,0,'retrait sans preuve');assert.ok(clears>100,'trop peu de retraits testés');
}});
test('relief : aucun reflet retiré sans preuve d’occultation',()=>{const SEED=3;
const R='../js/solar/';const Refl=require(R+'reflection.js'),Relief=require(R+'relief.js');
const D=Math.PI/180,dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b,k=1)=>a.map((v,i)=>v+k*b[i]),
cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>a.map(v=>v/Math.hypot(...a)),refl=(v,n)=>sub(v,n.map(x=>2*dot(v,n)*x));
let seed=SEED;const rnd=()=>((seed=(seed*1103515245+12345)%2147483648)/2147483648);const U=(a,b)=>a+(b-a)*rnd();
const NT=[-2,-1,0,1];const RAD=6371000;
function model(h){const near={},far={};
 for(const x of NT)for(const y of NT){const values=new Int16Array(500**2);for(let i=0;i<values.length;i++)values[i]=Math.round(h(1000*x+2*(i%500)+1,1000*y+2*Math.floor(i/500)+1)*4);near[x+'_'+y]={step:2,size:500,values};}
 for(let x=-6;x<=5;x++)for(let y=-6;y<=5;y++){const values=new Int16Array(200**2*2);far[x+'_'+y]={step:100,size:200,values,paired:true};}
 return {origin:[0,0],base:20,extent:15,toGrid:(x,y)=>[x,y],data:{near,far},bounds:new Map(),minPanelHeight:-10};}
let tested=0,clears=0,bad=0,pot=0,ind=0;
for(let iter=0;iter<250;iter++){
 const az=U(0,360)*D,inc=U(0,50)*D,n=[Math.sin(inc)*Math.sin(az),Math.sin(inc)*Math.cos(az),Math.cos(inc)];
 let e1=cross(n,[0,0,1]);e1=Math.hypot(...e1)<1e-9?[1,0,0]:unit(e1);const e2=cross(n,e1);const w=U(2,12),l=U(2,12);
 const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>add(e1.map(v=>v*i*w/2),e2,j*l/2));const panel={normal:n,corners};
 const sa=U(0,360)*D,se=U(3,40)*D,s=[Math.sin(sa)*Math.cos(se),Math.cos(sa)*Math.cos(se),Math.sin(se)];if(dot(s,n)<=0.05)continue;
 const r=refl(s.map(x=>-x),n);const dist=U(60,400);const target=add(r.map(x=>x*dist),[U(-1,1)*dist*.05,U(-1,1)*dist*.05,U(-1,1)*dist*.05]);
 if(dot(target,n)<=1)continue;
 // crête : bande perpendiculaire au trajet sortant ou entrant
 const onOut=rnd()<0.5;const dir=onOut?unit([target[0],target[1],0]):unit([s[0],s[1],0]);const at=onOut?U(0.2,0.8)*Math.hypot(target[0],target[1]):U(15,300);
 const cx=dir[0]*at,cy=dir[1]*at,half=U(2,30),wide=U(5,200),H=U(0,1)*((onOut?Math.max(target[2],0):at*Math.tan(se))+20)+20;
 const h=(x,y)=>{const a=(x-cx)*dir[0]+(y-cy)*dir[1],b=-(x-cx)*dir[1]+(y-cy)*dir[0];return Math.abs(a)<=half&&Math.abs(b)<=wide?H:0;};
 const relief=model(h);const sun={vector:s,elevationDeg:se/D,radiusDeg:0.266};
 if(Refl.evaluatePair({panel,target,beamSpreadDeg:5},sun).status!=='potential')continue;
 tested++;const st=Refl.evaluatePair({panel,target,beamSpreadDeg:5,relief},sun).status;
 if(st==='potential'){pot++;continue;}if(st==='indeterminate'){ind++;continue;}if(st!=='clear')continue;clears++;
 // force brute « certainement libre » : rayon au-dessus de la borne haute (h+1,25) partout hors 3 m des extrémités
 const upper=(x,y)=>h(Math.floor(x/2)*2+1,Math.floor(y/2)*2+1)+1.25;
 const clearRay=(p,d,len)=>{const hz=Math.hypot(d[0],d[1]);if(hz<1e-9)return true;for(let t=3;t<=(isFinite(len)?len*hz-3:1500);t+=0.25){const q=add(p,d,t/hz);const z=relief.base+q[2]+(q[0]**2+q[1]**2)/(2*RAD);if(z<=upper(q[0],q[1]))return false;}return true;};
 const spread=2.5*D,rad=0.266*D,u1=unit(cross(s,Math.abs(s[2])<0.9?[0,0,1]:[1,0,0])),v1=cross(s,u1);let free=null;
 outer:for(let i=0;i<=12;i++)for(let j=0;j<=12;j++){const p=add(add(corners[0],sub(corners[1],corners[0]),i/12),sub(corners[3],corners[0]),j/12);
  const toE=sub(target,p),dE=Math.hypot(...toE),out=unit(toE);const ideal=refl(out,n).map(x=>-x);
  let ok=false;const ds=[];for(let a=0;a<12;a++)for(let b=0;b<=3;b++){const rr=rad*b/3,an=a*Math.PI/6;const d=unit(add(add(s,u1,Math.tan(rr)*Math.cos(an)),v1,Math.tan(rr)*Math.sin(an)));
   if(d[2]>0&&dot(d,n)>0&&Math.acos(Math.min(1,dot(unit(ideal),d)))<=spread)ds.push(d);}
  if(!ds.length||!clearRay(p,out,dE))continue;for(const d of ds)if(clearRay(p,d,Infinity)){free={p,d};break outer;}}
 if(free){bad++;}
}
assert.equal(bad,0,'retrait sans preuve');assert.ok(clears>30,'trop peu de retraits testés');
});
