const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
(async () => {
 const root = path.resolve(__dirname, '../node_modules/three');
 const browser = await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page = await browser.newPage({ viewport:{width:900,height:740} });
 page.on('pageerror', e => console.error(e));
 await page.route('http://helmet.local/**', async route => {
  const requestPath = new URL(route.request().url()).pathname;
  if (requestPath === '/') return route.fulfill({contentType:'text/html',body:`<!doctype html><style>html,body{margin:0;background:transparent;}canvas{display:block}</style>
<script type="importmap">{"imports":{"three":"/build/three.module.js"}}</script><script type="module">
import * as T from 'three';
import { RoomEnvironment } from '/examples/jsm/environments/RoomEnvironment.js';
const renderer = new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
renderer.setSize(900,740);
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
document.body.appendChild(renderer.domElement);
const scene = new T.Scene();
const pmrem = new T.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(),0.045).texture;
const camera = new T.PerspectiveCamera(35,900/740,.1,20);
camera.position.set(2.75,.92,3.62);
camera.lookAt(0,.02,0);
const group = new T.Group();
scene.add(group);
group.rotation.z = -.10;
function material(c, metal, rough, coat=.35){return new T.MeshPhysicalMaterial({color:c,metalness:metal,roughness:rough,clearcoat:coat,envMapIntensity:1.1,side:T.DoubleSide});}
function surface(aMin,aMax,eMin,eMax,material,scale=1,rows=32,cols=72){
  const positions=[],indices=[];
  for(let row=0;row<=rows;row++) for(let col=0;col<=cols;col++){
   const az=aMin+(aMax-aMin)*col/cols;
   const elevation=typeof eMin==='function' ? eMin(az)+(eMax(az)-eMin(az))*row/rows : eMin+(eMax-eMin)*row/rows;
   const upper = Math.sin(elevation);
   const width = Math.cos(elevation);
   const chin = upper < -.35 ? Math.min(1,(-upper-.35)*2.7) * Math.max(0,Math.cos(az))*.30 : 0;
   positions.push(Math.sin(az)*width*.94*scale, (upper*1.02-.04)*scale, (Math.cos(az)*width*1.01+chin)*scale);
  }
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){const a=r*(cols+1)+c,b=a+1,d=a+cols+1,e=d+1;indices.push(a,b,d,b,e,d);}
  const geo=new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(positions,3));geo.setIndex(indices);geo.computeVertexNormals();
  const mesh = new T.Mesh(geo,material);group.add(mesh);return mesh;
}
const shell=material('#dcdcd2',.39,.31,.8);
const black=material('#151b23',.42,.38);
const flash=material('#eef4ec',.7,.23);
const accent=material('#667889',.48,.35);
const glass=material('#374560',.9,.15,1);
const lower= a=> -.195 + Math.pow(Math.abs(a)/1.56,2)*.19;
const upper= a=> .37 - Math.pow(Math.abs(a)/1.56,2)*.16;
surface(-Math.PI,Math.PI,-.89,Math.PI/2,shell);
surface(-Math.PI,Math.PI,-.92,-.789,black,1.017,10);
surface(-1.58,1.58,a=>lower(a)-.055,a=>upper(a)+.065,black,1.024);
surface(-1.52,1.52,lower,upper,glass,1.044);
surface(-1.47,1.47,a=>upper(a)-.105,a=>upper(a)-.077,flash,1.05,4);
surface(-Math.PI,Math.PI,-.74,-.67,accent,1.014,8);
surface(-Math.PI,Math.PI,-.66,-.645,black,1.015,4);
surface(-Math.PI,Math.PI,.56,.592,accent,1.008,8);
surface(.16,.38,.49,1.50,black,1.012);
surface(.34,.375,.48,1.51,flash,1.016);
surface(-.29,.29,-.54,-.46,black,1.026,8);
surface(-.25,.25,-.516,-.495,accent,1.028,4);
for(const side of [-1,1]){
  const joint = new T.Mesh(new T.CylinderGeometry(.124,.124,.057,40),black);
  joint.rotateZ(Math.PI/2); joint.position.set(.972*side,.102,.049); group.add(joint);
  const pin = new T.Mesh(new T.CylinderGeometry(.061,.061,.015,28),flash);pin.rotateZ(Math.PI/2);pin.position.set(1.005*side,.102,.049);group.add(pin);
}
const key = new T.DirectionalLight('#e2eeff',3);key.position.set(-3,5,5);scene.add(key);
const rim = new T.DirectionalLight('#b8c7e4',4);rim.position.set(3,2,-4);scene.add(rim);
const bounce = new T.DirectionalLight('#e8dfb1',.9);bounce.position.set(0,-2,3);scene.add(bounce);
renderer.render(scene,camera);
window.helmetReady=true;
</script>`});
  try { return route.fulfill({contentType:'application/javascript',body:await fs.readFile(path.join(root,requestPath))}); }
  catch { return route.abort(); }
 });
 try {
   await page.goto('http://helmet.local/');
   await page.waitForFunction(() => window.helmetReady);
   await page.screenshot({path:process.argv[2] || '/tmp/overdrive-helmet.png',omitBackground:true});
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
