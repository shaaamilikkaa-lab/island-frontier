var glCanvas = document.getElementById('glCanvas');
var hudCanvas = document.getElementById('hudOverlay');
var hctx = hudCanvas.getContext('2d');

var renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

var scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x8ecae6, 0.00038);

function makeTex(size, drawFn, rx, ry) {
  var c = document.createElement('canvas'); c.width = size; c.height = size;
  drawFn(c.getContext('2d'), size);
  var t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx || 1, ry || 1);
  return t;
}

var grassTex = makeTex(256, function(c, s) { c.fillStyle='#3b6133'; c.fillRect(0,0,s,s); for(var i=0;i<2400;i++){c.fillStyle=Math.random()>0.5?'#2d4c26':'#4f7a42';c.fillRect(Math.random()*s,Math.random()*s,3,3);} }, 10, 10);
var sandTex = makeTex(256, function(c, s) { c.fillStyle='#c8aa76'; c.fillRect(0,0,s,s); for(var i=0;i<1800;i++){c.fillStyle=Math.random()>0.5?'#b3925d':'#dec492';c.fillRect(Math.random()*s,Math.random()*s,2,2);} }, 12, 2);
var asphaltTex = makeTex(256, function(c, s) { c.fillStyle='#282c34'; c.fillRect(0,0,s,s); for(var i=0;i<2200;i++){var v=30+Math.floor(Math.random()*25);c.fillStyle='rgb('+v+','+v+','+(v+4)+')';c.fillRect(Math.random()*s,Math.random()*s,2,2);} }, 6, 4);
var concreteTex = makeTex(256, function(c, s) {
  c.fillStyle='#4f5a66'; c.fillRect(0,0,s,s);
  for(var i=0;i<1500;i++){var v=65+Math.floor(Math.random()*30);c.fillStyle='rgb('+v+','+(v+4)+','+(v+8)+')';c.fillRect(Math.random()*s,Math.random()*s,2,2);}
  c.strokeStyle='#333b44'; c.lineWidth=3;
  for(var p=0;p<s;p+=64){c.beginPath();c.moveTo(0,p);c.lineTo(s,p);c.stroke();c.beginPath();c.moveTo(p,0);c.lineTo(p,s);c.stroke();}
}, 2, 2);
var metalTex = makeTex(256, function(c, s) {
  c.fillStyle='#8b95a5'; c.fillRect(0,0,s,s); c.strokeStyle='#5a6370'; c.lineWidth=2;
  c.strokeRect(4,4,s-8,s/2-6); c.strokeRect(4,s/2+2,s-8,s/2-6);
  c.fillStyle='#b4becb'; for(var i=12;i<s;i+=24){c.fillRect(i,10,2,2);c.fillRect(i,s-12,2,2);}
}, 2, 2);
var waterBump = makeTex(256, function(c, s) { c.fillStyle='#808080';c.fillRect(0,0,s,s); for(var i=0;i<900;i++){var v=90+Math.floor(Math.random()*80);c.fillStyle='rgb('+v+','+v+','+v+')';c.fillRect(Math.random()*s,Math.random()*s,14,3);} }, 22, 14);

var skyCanvas = document.createElement('canvas'); skyCanvas.width = 16; skyCanvas.height = 256;
var sctx = skyCanvas.getContext('2d'), sg = sctx.createLinearGradient(0,0,0,256);
sg.addColorStop(0,'#0a1f44'); sg.addColorStop(0.45,'#2b6cb0'); sg.addColorStop(0.55,'#f6ad55'); sg.addColorStop(1,'#0c2d48');
sctx.fillStyle = sg; sctx.fillRect(0,0,16,256);
var skyTex = new THREE.CanvasTexture(skyCanvas);
scene.add(new THREE.Mesh(new THREE.SphereGeometry(3200,24,16), new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide })));

var pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene();
envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100,12,8), new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide })));
scene.environment = pmrem.fromScene(envScene, 0.04).texture;

var camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.5, 4500);
function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  hudCanvas.width = window.innerWidth; hudCanvas.height = window.innerHeight;
}
window.addEventListener('resize', onResize); onResize();

scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e3a5f, 0.65));
var sun = new THREE.DirectionalLight(0xffe8b8, 1.85);
sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.near = 50; sun.shadow.camera.far = 1800;
sun.shadow.camera.left = -450; sun.shadow.camera.right = 450; sun.shadow.camera.top = 450; sun.shadow.camera.bottom = -450;
scene.add(sun); scene.add(sun.target);

var oceanGeo = new THREE.PlaneGeometry(5200, 2800, 56, 32); oceanGeo.rotateX(-Math.PI / 2);
var ocean = new THREE.Mesh(oceanGeo, new THREE.MeshStandardMaterial({ color: 0x054a6e, roughness: 0.16, metalness: 0.45, bumpMap: waterBump, bumpScale: 1.8 }));
ocean.receiveShadow = true; scene.add(ocean);

var hqRadars = [], hqTurrets = [], hqShields = [];
function buildIsland(cx, isRed) {
  var grp = new THREE.Group();
  var cliff = new THREE.Mesh(new THREE.CylinderGeometry(375, 465, 14, 32), new THREE.MeshStandardMaterial({ map: sandTex, roughness: 0.9 }));
  cliff.position.set(cx, 6.5, 0); cliff.receiveShadow = true; grp.add(cliff);
  var grass = new THREE.Mesh(new THREE.CylinderGeometry(358, 370, 4, 32), new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.85 }));
  grass.position.set(cx, 13.5, 0); grass.receiveShadow = true; grp.add(grass);
  var hill = new THREE.Mesh(new THREE.ConeGeometry(135, 72, 10), new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.9 }));
  hill.position.set(cx + (isRed ? -140 : 140), 48, 175); hill.castShadow = true; hill.receiveShadow = true; grp.add(hill);

  var rx = isRed ? -1050 : 1050;
  var runway = new THREE.Mesh(new THREE.BoxGeometry(290, 1.5, 200), new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.85 }));
  runway.position.set(rx, 15.2, 0); runway.receiveShadow = true; grp.add(runway);
  for (var z = -75; z <= 75; z += 75) for (var x = -115; x <= 115; x += 46) {
    var strip = new THREE.Mesh(new THREE.BoxGeometry(22, 0.5, 3), new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
    strip.position.set(rx + x, 16.1, z); grp.add(strip);
  }
  var hangar = new THREE.Mesh(new THREE.CylinderGeometry(34, 34, 70, 12, 1, false, 0, Math.PI), new THREE.MeshStandardMaterial({ map: metalTex, metalness: 0.65, roughness: 0.4 }));
  hangar.rotation.z = Math.PI / 2; hangar.rotation.y = Math.PI / 2;
  hangar.position.set(rx, 16, 135); hangar.castShadow = true; hangar.receiveShadow = true; grp.add(hangar);

  for (var i = 0; i < 10; i++) {
    var ang = i * 0.62, tx = cx + Math.cos(ang) * 295, tz = Math.sin(ang) * 265;
    if (Math.abs(tz) < 105 && Math.abs(tx - rx) < 175) continue;
    var trunk = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 4.2, 30, 7), new THREE.MeshStandardMaterial({ color: 0x5c3d2e, roughness: 0.95 }));
    trunk.position.set(tx, 29, tz); trunk.castShadow = true; grp.add(trunk);
    var leaves = new THREE.Mesh(new THREE.ConeGeometry(18, 16, 7), new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.8 }));
    leaves.position.set(tx, 46, tz); leaves.castShadow = true; grp.add(leaves);
  }
  scene.add(grp);

  var hqX = isRed ? -1420 : 1420, accent = isRed ? 0xff3b5c : 0x2589ff;
  var hq = new THREE.Group(); hq.position.set(hqX, 15, 0);
  var base = new THREE.Mesh(new THREE.BoxGeometry(108, 58, 108), new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.75, metalness: 0.2 }));
  base.position.y = 29; base.castShadow = true; base.receiveShadow = true; hq.add(base);
  var topDeck = new THREE.Mesh(new THREE.BoxGeometry(74, 24, 74), new THREE.MeshStandardMaterial({ map: metalTex, metalness: 0.6, roughness: 0.35 }));
  topDeck.position.y = 70; topDeck.castShadow = true; hq.add(topDeck);
  var glow = new THREE.Mesh(new THREE.BoxGeometry(110, 8, 110), new THREE.MeshBasicMaterial({ color: accent }));
  glow.position.y = 48; hq.add(glow);

  var radar = new THREE.Mesh(new THREE.BoxGeometry(28, 12, 4), new THREE.MeshStandardMaterial({ map: metalTex, metalness: 0.8, roughness: 0.2 }));
  radar.position.set(18, 90, 0); hq.add(radar); hqRadars.push(radar);

  var turret = new THREE.Mesh(new THREE.CylinderGeometry(8, 12, 16, 10), new THREE.MeshStandardMaterial({ color: 0xffd166, metalness: 0.7, roughness: 0.3 }));
  turret.position.set(-18, 88, 0); turret.visible = false; hq.add(turret); hqTurrets.push({ team: isRed ? 'red' : 'blue', mesh: turret });

  var shield = new THREE.Mesh(new THREE.SphereGeometry(86, 18, 14), new THREE.MeshBasicMaterial({ color: 0x38ef7d, wireframe: true, transparent: true, opacity: 0.28 }));
  shield.visible = false; hq.add(shield); hqShields.push({ team: isRed ? 'red' : 'blue', mesh: shield });
  scene.add(hq);

  var lx = isRed ? -1280 : 1280, lz = -115;
  var truck = new THREE.Group(); truck.position.set(lx, 15, lz);
  var chassis = new THREE.Mesh(new THREE.BoxGeometry(40, 12, 22), new THREE.MeshStandardMaterial({ map: metalTex, color: 0x4b5563, metalness: 0.5, roughness: 0.5 }));
  chassis.position.y = 6; chassis.castShadow = true; truck.add(chassis);
  var tubes = new THREE.Mesh(new THREE.BoxGeometry(34, 10, 14), new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.6, roughness: 0.3 }));
  tubes.position.set(0, 16, 0); tubes.rotation.z = isRed ? 0.55 : -0.55; tubes.castShadow = true; truck.add(tubes);
  scene.add(truck);
}
buildIsland(-1250, true); buildIsland(1250, false);

var clouds = [], cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1.0, transparent: true, opacity: 0.85 });
for (var i = 0; i < 20; i++) {
  var c = new THREE.Group();
  for (var k = 0; k < 3; k++) {
    var puff = new THREE.Mesh(new THREE.DodecahedronGeometry(34 + k * 8, 1), cloudMat);
    puff.position.set((k - 1) * 32, (k % 2) * 10, 0); puff.scale.set(1.6, 0.7, 1.3); c.add(puff);
  }
  c.position.set((i - 10) * 200, 260 + (i % 4) * 45, ((i * 197) % 1200) - 600);
  scene.add(c); clouds.push(c);
}

function createJetMesh(team) {
  var g = new THREE.Group(); g.rotation.order = 'YZX';
  var hullMat = new THREE.MeshStandardMaterial({ map: metalTex, color: team === 'red' ? 0x991b1b : 0x1e40af, metalness: 0.72, roughness: 0.28 });
  var darkMat = new THREE.MeshStandardMaterial({ map: metalTex, color: 0x334155, metalness: 0.8, roughness: 0.25 });
  var fuselage = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 4.2, 30, 10), hullMat);
  fuselage.rotation.z = -Math.PI / 2; fuselage.castShadow = true; g.add(fuselage);
  var nose = new THREE.Mesh(new THREE.ConeGeometry(2.4, 12, 10), darkMat);
  nose.rotation.z = -Math.PI / 2; nose.position.x = 18; nose.castShadow = true; g.add(nose);
  var wings = new THREE.Mesh(new THREE.BoxGeometry(14, 0.8, 34), hullMat);
  wings.position.set(-2, 0, 0); wings.castShadow = true; g.add(wings);
  var tailL = new THREE.Mesh(new THREE.BoxGeometry(8, 10, 1.0), darkMat);
  tailL.position.set(-12, 5, 3.2); tailL.rotation.x = 0.22; tailL.castShadow = true; g.add(tailL);
  var tailR = tailL.clone(); tailR.position.z = -3.2; tailR.rotation.x = -0.22; g.add(tailR);
  var canopy = new THREE.Mesh(new THREE.SphereGeometry(3.1, 12, 10), new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.9, roughness: 0.08 }));
  canopy.scale.set(2.5, 0.85, 0.8); canopy.position.set(6, 3.0, 0); g.add(canopy);
  var flame = new THREE.Mesh(new THREE.ConeGeometry(2.8, 16, 10), new THREE.MeshBasicMaterial({ color: 0xffbe0b }));
  flame.rotation.z = Math.PI / 2; flame.position.set(-22, 0, 0); flame.name = 'flame'; g.add(flame);
  var nMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.6, roughness: 0.3 });
  var n1 = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 8, 8), nMat);
  n1.rotation.z = Math.PI / 2; n1.position.set(0, -2, 8); n1.name = 'nuke1'; g.add(n1);
  var n2 = n1.clone(); n2.position.set(0, -2, -8); n2.name = 'nuke2'; g.add(n2);
  scene.add(g); return g;
}

function createSoldierMesh(team) {
  var g = new THREE.Group(); var col = team === 'red' ? 0xb91c1c : 0x1d4ed8;
  var torso = new THREE.Mesh(new THREE.BoxGeometry(4.5, 6, 3), new THREE.MeshStandardMaterial({ color: col, roughness: 0.7 }));
  torso.position.y = 5.5; torso.castShadow = true; g.add(torso);
  var head = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.4, 3.4), new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.8 }));
  head.position.y = 10.5; g.add(head);
  var helmet = new THREE.Mesh(new THREE.BoxGeometry(4, 2, 4), new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.4, roughness: 0.5 }));
  helmet.position.y = 12; g.add(helmet);
  var gun = new THREE.Mesh(new THREE.BoxGeometry(7, 1.3, 1.3), new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7, roughness: 0.3 }));
  gun.position.set(4, 6.2, 1.8); g.add(gun);
  var chute = new THREE.Mesh(new THREE.SphereGeometry(14, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: col, side: THREE.DoubleSide, roughness: 0.8 }));
  chute.position.y = 22; chute.name = 'chute'; chute.visible = false; g.add(chute);
  scene.add(g); return g;
}
