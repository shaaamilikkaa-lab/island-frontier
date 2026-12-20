var ws = null, myId = null, state = null;
var camMode = 0; // 0 = Cockpit POV, 1 = Hood Cam, 2 = Chase Cam
var myX = 0, myZ = 0, mySpeed = 0, mySteer = 0, myNitro = 100, myAlive = true;
var crashTimer = 0, crashSpin = 0, washerAlpha = 0, wiperTimer = 0, flashTimer = 0;
var steerL = false, steerR = false, gasOn = false, brakeOn = false, nitroOn = false;
var specIdx = 0, lastSeed = -1, lastTrack = -1, lastCountdown = -1;
var trafficData = [], trafficMeshes = [], driverMeshes = {}, myCarMesh = null;
var DRIVER_COLORS = [0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b];

// Audio Engine (Engine RPM + Horn + Countdown + Crash)
var AudioCtx = window.AudioContext || window.webkitAudioContext;
var actx = null, engOsc = null, engGain = null;
function initAudio() {
  try {
    if (!actx) {
      actx = new AudioCtx();
      engOsc = actx.createOscillator(); engGain = actx.createGain();
      engOsc.type = 'sawtooth'; engOsc.frequency.value = 55; engGain.gain.value = 0;
      engOsc.connect(engGain); engGain.connect(actx.destination); engOsc.start();
    }
    if (actx.state === 'suspended') actx.resume();
  } catch (e) {}
}
function tone(f1, f2, dur, type, vol) {
  try {
    initAudio();
    var o = actx.createOscillator(), g = actx.createGain();
    o.type = type || 'sawtooth'; o.frequency.setValueAtTime(f1, actx.currentTime);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), actx.currentTime + dur);
    g.gain.setValueAtTime(vol || 0.08, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + dur);
    o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + dur);
  } catch (e) {}
}
function playHorn() { tone(380, 375, 0.35, 'sawtooth', 0.1); tone(475, 470, 0.35, 'sawtooth', 0.08); }

function connectWS(hostIp, solo, attempt) {
  attempt = attempt || 1;
  var ip = hostIp || '127.0.0.1';
  document.getElementById('hostInfo').textContent = 'Connecting to ' + ip + ' (' + attempt + ')...';
  try { if (ws) ws.close(); } catch (e) {}
  ws = new WebSocket('ws://' + ip + ':3000');
  var opened = false;
  ws.onopen = function() {
    opened = true;
    ws.send(JSON.stringify({
      type: 'join', solo: !!solo,
      trackId: Number(document.getElementById('trackSelect').value) || 1,
      name: document.getElementById('nameInput').value.trim() || 'Shamil. P'
    }));
  };
  ws.onmessage = function(e) {
    var msg = JSON.parse(e.data);
    if (msg.type === 'welcome') {
      myId = msg.id;
      document.getElementById('lobby').classList.add('hidden');
      document.getElementById('hud').classList.remove('hidden');
      document.getElementById('driveUI').classList.remove('hidden');
    }
    if (msg.type === 'state') {
      state = msg;
      if (msg.events) {
        msg.events.forEach(function(ev) {
          if (ev.targetId === myId || (!ev.targetId && ev.kind === 'honk')) {
            if (ev.kind === 'honk') playHorn();
            if (ev.kind === 'flash') { flashTimer = 18; tone(700, 500, 0.08, 'sine', 0.05); }
            if (ev.kind === 'washer') { washerAlpha = 1.0; wiperTimer = 95; tone(220, 420, 0.2, 'triangle', 0.06); }
          }
        });
      }
    }
  };
  ws.onerror = function() {
    if (!opened && attempt < 5) setTimeout(function() { connectWS(ip, solo, attempt + 1); }, 400);
    else if (!opened) document.getElementById('hostInfo').textContent = 'Could not reach ' + ip + ':3000';
  };
}

document.getElementById('soloBtn').onclick = function() {
  initAudio();
  document.getElementById('hostInfo').textContent = 'Starting Solo Quick Drive...';
  try { if (window.AndroidBridge) window.AndroidBridge.startHostServer(); } catch (e) {}
  setTimeout(function() { connectWS('127.0.0.1', true, 1); }, 300);
};
document.getElementById('hostBtn').onclick = function() {
  initAudio();
  var wifiIp = '127.0.0.1';
  try { if (window.AndroidBridge) wifiIp = window.AndroidBridge.startHostServer(); } catch (e) {}
  document.getElementById('hostInfo').textContent = 'Hosting! Friends enter IP: ' + wifiIp;
  document.getElementById('ipTag').textContent = 'Host IP: ' + wifiIp;
  setTimeout(function() { connectWS('127.0.0.1', false, 1); }, 300);
};
document.getElementById('joinBtn').onclick = function() {
  initAudio();
  var ip = document.getElementById('ipInput').value.trim();
  if (!ip) return alert('Enter Host Wi-Fi IP!');
  connectWS(ip, false, 1);
};

function bindBtn(id, onDown, onUp) {
  var el = document.getElementById(id);
  el.addEventListener('touchstart', function(e) { e.preventDefault(); initAudio(); onDown(); });
  el.addEventListener('touchend', function(e) { e.preventDefault(); onUp(); });
  el.addEventListener('touchcancel', function() { onUp(); });
}
bindBtn('btnLeft', function() { steerL = true; }, function() { steerL = false; });
bindBtn('btnRight', function() { steerR = true; }, function() { steerR = false; });
bindBtn('btnGas', function() { gasOn = true; }, function() { gasOn = false; });
bindBtn('btnBrake', function() { brakeOn = true; }, function() { brakeOn = false; });
bindBtn('btnNitro', function() { nitroOn = true; }, function() { nitroOn = false; });

document.getElementById('camBtn').onclick = function() {
  camMode = (camMode + 1) % 3;
  document.getElementById('camBtn').textContent = 'CAM: ' + (camMode === 0 ? 'COCKPIT' : camMode === 1 ? 'HOOD' : 'CHASE');
};
document.getElementById('restartBtn').onclick = function() {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'restart', trackId: Number(document.getElementById('trackSelect').value) || 1 }));
};

function sendPrank(kind) {
  if (!ws || ws.readyState !== 1 || !state) return;
  var aliveList = state.drivers.filter(function(d) { return d.alive && d.id !== myId; });
  var target = aliveList.length ? aliveList[specIdx % aliveList.length] : null;
  if (target) ws.send(JSON.stringify({ type: 'prank', kind: kind, targetId: target.id }));
  if (kind === 'honk') playHorn();
}
document.getElementById('btnHonk').onclick = function() { sendPrank('honk'); };
document.getElementById('btnFlash').onclick = function() { sendPrank('flash'); };
document.getElementById('btnWasher').onclick = function() { sendPrank('washer'); };
document.getElementById('btnNextSpec').onclick = function() { specIdx++; };

// Deterministic Synchronized Traffic Generator (All 4 phones see exact same cars!)
function buildTraffic(seed, tid) {
  trafficMeshes.forEach(function(m) { scene.remove(m); });
  trafficMeshes = []; trafficData = [];
  var s = seed || 1337;
  function rand() { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }
  var lanes = [-9.0, -3.0, 3.0, 9.0];
  var cols = [0xe2e8f0, 0x94a3b8, 0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0x8b5cf6];
  var zCursor = 160;
  for (var i = 0; i < 125; i++) {
    zCursor += 38 + rand() * 32;
    var lane = lanes[Math.floor(rand() * 4)];
    var rKind = rand();
    var kind = rKind > 0.78 ? 'truck' : rKind > 0.5 ? 'van' : 'car';
    var spd = kind === 'truck' ? (1.1 + rand() * 0.4) : (1.5 + rand() * 0.9);
    trafficData.push({ lane: lane, z0: zCursor, spd: spd, kind: kind, hw: kind === 'truck' ? 1.65 : 1.25, hl: kind === 'truck' ? 8.2 : 2.9 });
    var mesh = createCarMesh(kind, cols[Math.floor(rand() * cols.length)], false);
    scene.add(mesh); trafficMeshes.push(mesh);
  }
}

// Finish Line Gantry
var finishGate = new THREE.Mesh(new THREE.BoxGeometry(28, 12, 2), new THREE.MeshBasicMaterial({ color: 0xffbe0b }));
finishGate.position.set(0, 6, -5000); scene.add(finishGate);

setInterval(function() {
  if (!ws || ws.readyState !== 1 || !myId || !state) return;
  ws.send(JSON.stringify({ type: 'sync', x: myX, z: myZ, speed: mySpeed, steer: mySteer, alive: myAlive }));
}, 33);

var tick = 0;
function animate() {
  requestAnimationFrame(animate); tick++;
  if (!state || !myId) {
    roadGroup.position.z = -(Math.floor((tick * 1.5) / 90) * 90);
    camera.position.set(0, 4, -tick * 1.5); camera.lookAt(0, 2, -tick * 1.5 - 40);
    renderer.render(scene, camera); return;
  }

  if (state.trackSeed !== lastSeed || state.trackId !== lastTrack) {
    lastSeed = state.trackSeed; lastTrack = state.trackId;
    applyTrackTheme(state.trackId);
    buildTraffic(state.trackSeed, state.trackId);
    finishGate.visible = state.trackId !== 3;
  }

  // Reset local car on new countdown
  if (state.raceState === 'countdown') {
    var meSrv = state.drivers.find(function(d) { return d.id === myId; });
    if (meSrv) { myX = meSrv.x; myZ = 0; mySpeed = 0; mySteer = 0; myNitro = 100; myAlive = true; crashTimer = 0; }
    var sec = Math.ceil(state.countdown / 30);
    if (sec !== lastCountdown && sec > 0) { lastCountdown = sec; tone(520, 500, 0.12, 'sine', 0.08); }
  } else if (state.raceState === 'racing' && lastCountdown !== 0) {
    lastCountdown = 0; tone(880, 920, 0.25, 'sine', 0.12);
  }

  // Driving Physics
  if (state.raceState === 'racing' && myAlive) {
    var steerDir = (steerR ? 1 : 0) - (steerL ? 1 : 0);
    mySteer += (steerDir - mySteer) * 0.22;
    var boost = nitroOn && myNitro > 0;
    if (boost) myNitro = Math.max(0, myNitro - 0.85);
    else myNitro = Math.min(100, myNitro + 0.18);

    var maxSpd = boost ? 5.6 : 4.2; // 5.6 ~ 320 km/h
    if (brakeOn) mySpeed = Math.max(0.8, mySpeed - 0.16);
    else if (gasOn || boost) mySpeed += (maxSpd - mySpeed) * 0.045;
    else mySpeed += (2.4 - mySpeed) * 0.025; // auto-cruise minimum speed

    myX += mySteer * (0.28 + mySpeed * 0.04);
    if (myX < -11.4) { myX = -11.4; mySpeed *= 0.88; tone(140, 80, 0.08, 'sawtooth', 0.04); }
    if (myX > 11.4) { myX = 11.4; mySpeed *= 0.88; tone(140, 80, 0.08, 'sawtooth', 0.04); }
    myZ += mySpeed;
  } else if (!myAlive && crashTimer > 0) {
    crashTimer--; crashSpin += 0.28; myZ += mySpeed * 0.35; mySpeed *= 0.94;
  }

  // Position Synchronized Traffic + Check Collision
  var refZ = myAlive ? myZ : (state.drivers.find(function(d) { return d.alive; })?.z || myZ);
  for (var i = 0; i < trafficData.length; i++) {
    var td = trafficData[i], tm = trafficMeshes[i];
    var tz = td.z0 + state.raceTick * td.spd;
    if (state.trackId === 3) {
      while (tz < refZ - 120) tz += 5600;
      while (tz > refZ + 5480) tz -= 5600;
    }
    tm.position.set(td.lane, 0, -tz);
    tm.visible = Math.abs(tz - refZ) < 620;

    if (state.raceState === 'racing' && myAlive) {
      if (Math.abs(myX - td.lane) < td.hw + 0.9 && Math.abs(myZ - tz) < td.hl + 2.2) {
        myAlive = false; crashTimer = 45; crashSpin = 0;
        tone(110, 24, 0.55, 'sawtooth', 0.18);
      }
    }
  }

  // Sync Friend Ghost Cars
  Object.keys(driverMeshes).forEach(function(id) {
    if (!state.drivers.some(function(d) { return d.id === id; })) { scene.remove(driverMeshes[id]); delete driverMeshes[id]; }
  });
  state.drivers.forEach(function(d) {
    if (d.id === myId) return;
    if (!driverMeshes[d.id]) { driverMeshes[d.id] = createCarMesh('car', DRIVER_COLORS[d.colorIdx % 4], true); scene.add(driverMeshes[d.id]); }
    var dm = driverMeshes[d.id];
    dm.visible = d.alive;
    dm.position.lerp(new THREE.Vector3(d.x, 0, -d.z), 0.45);
    dm.rotation.y = -d.steer * 0.12;
  });

  // Own Car Mesh (for Chase Cam)
  if (!myCarMesh) { myCarMesh = createCarMesh('car', 0xffbe0b, false); scene.add(myCarMesh); }
  myCarMesh.position.set(myX, crashTimer > 0 ? Math.sin(crashTimer * 0.14) * 3 : 0, -myZ);
  myCarMesh.rotation.set(crashTimer > 0 ? crashSpin : 0, -mySteer * 0.1, 0);

  // Camera Selection (Own Car vs Passenger Spectator)
  var aliveOthers = state.drivers.filter(function(d) { return d.alive && d.id !== myId; });
  var isPassenger = !myAlive && crashTimer <= 0 && aliveOthers.length > 0;
  document.getElementById('driveUI').classList.toggle('hidden', !myAlive);
  document.getElementById('prankUI').classList.toggle('hidden', !isPassenger);

  var camX = myX, camZ = myZ, camSpd = mySpeed, camSteer = mySteer;
  if (isPassenger) {
    var target = aliveOthers[specIdx % aliveOthers.length];
    camX = target.x; camZ = target.z; camSpd = target.speed; camSteer = target.steer;
    document.getElementById('specLabel').textContent = 'PASSENGER IN ' + target.name.toUpperCase() + "'S CAR";
  }

  roadGroup.position.z = -(Math.floor(camZ / 90) * 90);
  var activeCockpit = isPassenger || camMode === 0;
  cockpitGroup.visible = activeCockpit && crashTimer <= 0;
  myCarMesh.visible = !activeCockpit && !isPassenger;

  if (crashTimer > 0) {
    camera.position.set(myX, 2.5 + Math.sin(crashTimer * 0.2) * 2, -myZ + 4);
    camera.rotation.set(crashSpin * 0.3, 0, Math.sin(crashTimer * 0.4) * 0.4);
  } else if (activeCockpit) {
    camera.position.set(camX + 0.32, 1.38, -camZ + 0.2);
    camera.rotation.set(0, -camSteer * 0.04, -camSteer * 0.035);
    wheelGroup.rotation.z = -camSteer * 1.35;
  } else if (camMode === 1) {
    camera.position.set(camX, 1.45, -camZ - 1.5);
    camera.rotation.set(0, -camSteer * 0.04, 0);
  } else {
    camera.position.set(camX, 3.6, -camZ + 9.5);
    camera.rotation.set(-0.14, -camSteer * 0.04, 0);
  }

  camera.fov = 74 + Math.min(20, camSpd * 3.2);
  camera.updateProjectionMatrix();

  // Engine Sound + Wipers + Flash
  if (engGain && actx) {
    engGain.gain.value = (myAlive || isPassenger) ? 0.035 : 0;
    engOsc.frequency.value = 55 + camSpd * 34;
  }
  HEADLIGHT_FLASH.intensity = flashTimer > 0 ? 6 : 0;
  if (flashTimer > 0) flashTimer--;
  if (wiperTimer > 0) {
    wiperTimer--;
    var wAng = Math.abs(Math.sin(wiperTimer * 0.28)) * 1.2;
    wiperL.rotation.z = wAng; wiperR.rotation.z = wAng;
    washerAlpha = Math.max(0, washerAlpha - 0.012);
  } else { wiperL.rotation.z = 0; wiperR.rotation.z = 0; }

  // HUD Updates & Windshield Washer Splash Overlay
  var kmh = Math.round(camSpd * 56);
  document.getElementById('speedVal').textContent = kmh;
  document.getElementById('distVal').textContent = state.trackId === 3 ? (Math.round(camZ) + 'm') : (Math.round(camZ) + ' / 5000m');
  document.getElementById('nitroFill').style.width = myNitro + '%';
  document.getElementById('raceStatus').textContent = state.raceState === 'countdown' ? ('START IN ' + Math.ceil(state.countdown / 30)) : state.raceState.toUpperCase();

  var sorted = state.drivers.slice().sort(function(a, b) { return b.z - a.z; });
  document.getElementById('standings').innerHTML = sorted.map(function(d, idx) {
    var tag = d.finished ? '🏁' : d.alive ? '🚗' : '💥';
    return '<div>' + (idx + 1) + '. ' + tag + ' <b>' + d.name + '</b> (' + Math.round(d.z) + 'm)</div>';
  }).join('');

  hctx.clearRect(0, 0, hudCanvas.width, hudCanvas.height);
  if (washerAlpha > 0.02) {
    hctx.fillStyle = 'rgba(125, 211, 252, ' + (washerAlpha * 0.45) + ')';
    hctx.fillRect(0, 0, hudCanvas.width, hudCanvas.height);
    hctx.fillStyle = 'rgba(255,255,255,' + (washerAlpha * 0.7) + ')';
    for (var b = 0; b < 14; b++) {
      hctx.beginPath(); hctx.arc((b * 137) % hudCanvas.width, (b * 89) % hudCanvas.height, 14 + (b % 4) * 8, 0, Math.PI * 2); hctx.fill();
    }
  }
  if (flashTimer > 0) { hctx.fillStyle = 'rgba(255,255,255,0.45)'; hctx.fillRect(0, 0, hudCanvas.width, hudCanvas.height); }
  if (state.raceState === 'countdown') {
    hctx.fillStyle = '#ffbe0b'; hctx.font = 'bold 64px sans-serif'; hctx.textAlign = 'center';
    hctx.fillText(Math.ceil(state.countdown / 30), hudCanvas.width / 2, hudCanvas.height / 2);
  }
  if (state.raceState === 'finished') {
    hctx.fillStyle = 'rgba(0,0,0,0.6)'; hctx.fillRect(0, 0, hudCanvas.width, hudCanvas.height);
    hctx.fillStyle = '#ffbe0b'; hctx.font = 'bold 34px sans-serif'; hctx.textAlign = 'center';
    hctx.fillText('🏆 ' + state.winner.toUpperCase() + ' WINS!', hudCanvas.width / 2, hudCanvas.height / 2 - 10);
    hctx.fillStyle = '#fff'; hctx.font = '16px sans-serif';
    hctx.fillText('Tap NEW RACE at top to drive again!', hudCanvas.width / 2, hudCanvas.height / 2 + 28);
  }

  renderer.render(scene, camera);
}
animate();
