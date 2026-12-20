var glCanvas = document.getElementById('glCanvas');
var hudCanvas = document.getElementById('hudOverlay');
var hctx = hudCanvas.getContext('2d');

var renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));

var scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a2639);
scene.fog = new THREE.Fog(0x1a2639, 140, 520);

var camera = new THREE.PerspectiveCamera(76, window.innerWidth / window.innerHeight, 0.2, 650);
function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  hudCanvas.width = window.innerWidth; hudCanvas.height = window.innerHeight;
}
window.addEventListener('resize', onResize); onResize();

var hemiLight = new THREE.HemisphereLight(0xffe8c2, 0x1e293b, 0.95);
scene.add(hemiLight);
var sunLight = new THREE.DirectionalLight(0xfff1d6, 1.4);
sunLight.position.set(40, 80, -60);
scene.add(sunLight);

function makeAsphaltTex() {
  var c = document.createElement('canvas'); c.width = 256; c.height = 256;
  var ctx = c.getContext('2d');
  ctx.fillStyle = '#20242c'; ctx.fillRect(0, 0, 256, 256);
  for (var i = 0; i < 1800; i++) {
    var v = 26 + Math.floor(Math.random() * 22);
    ctx.fillStyle = 'rgb(' + v + ',' + v + ',' + (v + 3) + ')';
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 3);
  }
  ctx.fillStyle = '#fbbf24'; ctx.fillRect(4, 0, 4, 256); ctx.fillRect(248, 0, 4, 256);
  ctx.fillStyle = '#e2e8f0';
  for (var y = 0; y < 256; y += 64) {
    ctx.fillRect(63, y, 3, 34); ctx.fillRect(126, y, 4, 34); ctx.fillRect(190, y, 3, 34);
  }
  var t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 24);
  return t;
}

var roadTex = makeAsphaltTex();
var roadGroup = new THREE.Group();
var roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(26, 720), new THREE.MeshLambertMaterial({ map: roadTex }));
roadMesh.rotation.x = -Math.PI / 2;
roadGroup.add(roadMesh);

// Guardrails & shoulders
var shoulderMat = new THREE.MeshLambertMaterial({ color: 0x162238 });
var groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(400, 720), shoulderMat);
groundMesh.rotation.x = -Math.PI / 2; groundMesh.position.y = -0.15;
roadGroup.add(groundMesh);

var railMat = new THREE.MeshPhongMaterial({ color: 0x94a3b8 });
var railL = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.1, 720), railMat); railL.position.set(-13.3, 0.7, 0);
var railR = railL.clone(); railR.position.x = 13.3;
roadGroup.add(railL); roadGroup.add(railR);

// Streetlight poles (tiling every 45m)
var poleLights = [];
for (var pz = -360; pz <= 360; pz += 45) {
  var pL = new THREE.Mesh(new THREE.BoxGeometry(0.4, 9, 0.4), railMat); pL.position.set(-14, 4.5, pz);
  var pR = pL.clone(); pR.position.x = 14;
  var lampL = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.35, 0.7), new THREE.MeshBasicMaterial({ color: 0xffd166 }));
  lampL.position.set(-13, 9, pz);
  var lampR = lampL.clone(); lampR.position.x = 13;
  roadGroup.add(pL); roadGroup.add(pR); roadGroup.add(lampL); roadGroup.add(lampR);
  poleLights.push(lampL, lampR);
}
scene.add(roadGroup);

// 3D Cockpit Interior attached to Camera
var cockpitGroup = new THREE.Group();
var dashMat = new THREE.MeshPhongMaterial({ color: 0x111827 });
var dash = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.55, 1.1), dashMat);
dash.position.set(0, -0.58, -0.85); cockpitGroup.add(dash);

var pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.4, 0.11), dashMat);
pillarL.position.set(-1.12, 0.15, -0.95); pillarL.rotation.z = -0.22; cockpitGroup.add(pillarL);
var pillarR = pillarL.clone(); pillarR.position.x = 1.12; pillarR.rotation.z = 0.22; cockpitGroup.add(pillarR);

var wheelGroup = new THREE.Group();
wheelGroup.position.set(-0.34, -0.34, -0.62);
var wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.025, 8, 20), new THREE.MeshPhongMaterial({ color: 0x1f2937 }));
wheelGroup.add(wheelRim);
var wheelSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.04, 0.02), new THREE.MeshPhongMaterial({ color: 0xef4444 }));
wheelGroup.add(wheelSpoke);
cockpitGroup.add(wheelGroup);

var wiperL = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.03, 0.02), dashMat);
wiperL.position.set(-0.25, -0.32, -0.92); cockpitGroup.add(wiperL);
var wiperR = wiperL.clone(); wiperR.position.x = 0.35; cockpitGroup.add(wiperR);
camera.add(cockpitGroup);
scene.add(camera);

var HEADLIGHT_FLASH = new THREE.SpotLight(0xffffff, 0, 140, 0.55, 0.5);
HEADLIGHT_FLASH.position.set(0, 0.6, -1);
camera.add(HEADLIGHT_FLASH);
HEADLIGHT_FLASH.target.position.set(0, 0, -40);
camera.add(HEADLIGHT_FLASH.target);

function applyTrackTheme(tid) {
  if (tid === 1) {
    scene.background.setHex(0xfb923c); scene.fog.color.setHex(0xfdba74);
    hemiLight.color.setHex(0xffedd5); hemiLight.intensity = 1.1;
    shoulderMat.color.setHex(0x0369a1);
    poleLights.forEach(function(l) { l.material.color.setHex(0xffedd5); });
  } else if (tid === 2) {
    scene.background.setHex(0x050816); scene.fog.color.setHex(0x0b1026);
    hemiLight.color.setHex(0x38bdf8); hemiLight.intensity = 0.65;
    shoulderMat.color.setHex(0x090d16);
    poleLights.forEach(function(l) { l.material.color.setHex(0x00f0ff); });
  } else {
    scene.background.setHex(0x38bdf8); scene.fog.color.setHex(0xbae6fd);
    hemiLight.color.setHex(0xffffff); hemiLight.intensity = 1.15;
    shoulderMat.color.setHex(0x365314);
    poleLights.forEach(function(l) { l.material.color.setHex(0xfef08a); });
  }
}

function createCarMesh(kind, hexColor, isGhost) {
  var g = new THREE.Group();
  var op = isGhost ? 0.55 : 1.0;
  var bodyMat = new THREE.MeshPhongMaterial({ color: hexColor, transparent: isGhost, opacity: op, shininess: 80 });
  var glassMat = new THREE.MeshPhongMaterial({ color: 0x0f172a, shininess: 120, transparent: isGhost, opacity: op });

  if (kind === 'truck') {
    var trailer = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.8, 13.5), new THREE.MeshPhongMaterial({ color: 0xe2e8f0 }));
    trailer.position.set(0, 2.5, 1.5); g.add(trailer);
    var cab = new THREE.Mesh(new THREE.BoxGeometry(3.0, 3.1, 3.6), bodyMat);
    cab.position.set(0, 2.0, -7.2); g.add(cab);
    var tL = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.35, 0.2), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
    tL.position.set(-1.1, 1.2, 8.3); g.add(tL);
    var tR = tL.clone(); tR.position.x = 1.1; g.add(tR);
  } else {
    var h = kind === 'van' ? 1.8 : 1.05;
    var len = kind === 'van' ? 6.2 : 5.4;
    var body = new THREE.Mesh(new THREE.BoxGeometry(2.5, h, len), bodyMat);
    body.position.y = 0.8 + h * 0.4; g.add(body);
    var cabin = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.85, len * 0.5), glassMat);
    cabin.position.set(0, 1.2 + h * 0.75, 0.2); g.add(cabin);
    var tailL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.25, 0.2), new THREE.MeshBasicMaterial({ color: 0xff1e1e }));
    tailL.position.set(-0.85, 1.05, len / 2 + 0.05); g.add(tailL);
    var tailR = tailL.clone(); tailR.position.x = 0.85; g.add(tailR);
  }
  return g;
}
