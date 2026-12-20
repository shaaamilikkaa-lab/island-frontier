var CREATOR_NAME = "Shamil. P";
document.getElementById('creatorDisplay').textContent = CREATOR_NAME;
document.getElementById('creditsBtn').onclick = function() { document.getElementById('creditsModal').classList.remove('hidden'); };
document.getElementById('closeCredits').onclick = function() { document.getElementById('creditsModal').classList.add('hidden'); };

var AudioCtx = window.AudioContext || window.webkitAudioContext;
var actx = null, engineOsc = null, engineGain = null;
function initAudio() {
  try {
    if (!actx) {
      actx = new AudioCtx(); engineOsc = actx.createOscillator(); engineGain = actx.createGain();
      engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 60; engineGain.gain.value = 0;
      engineOsc.connect(engineGain); engineGain.connect(actx.destination); engineOsc.start();
    }
    if (actx.state === 'suspended') actx.resume();
  } catch (e) {}
}
function sfx(f1, f2, dur, type, vol) {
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

var ws = null, myId = null, myTeam = 'red', state = null, povEnabled = true;
var slot = 1, moveX = 0, moveY = 0, jump = false, firing = false, altFiring = false, myYaw = 0, myPitch = 0;
var jetMeshes = {}, playerMeshes = {}, projMeshes = [], debrisMeshes = [], expMeshes = [];

function connectWS(hostIp, freeRun, attempt) {
  attempt = attempt || 1;
  var ip = hostIp || '127.0.0.1';
  document.getElementById('hostInfo').textContent = 'Connecting to ' + ip + ' (try ' + attempt + ')...';
  try { if (ws) ws.close(); } catch (e) {}
  ws = new WebSocket('ws://' + ip + ':3000');
  var opened = false;
  ws.onopen = function() {
    opened = true;
    ws.send(JSON.stringify({
      type: 'join', freeRun: !!freeRun,
      name: document.getElementById('nameInput').value.trim() || 'Shamil. P',
      team: document.getElementById('teamSelect').value
    }));
  };
  ws.onmessage = function(e) {
    var msg = JSON.parse(e.data);
    if (msg.type === 'welcome') {
      myId = msg.id; myTeam = msg.team; myYaw = myTeam === 'red' ? 0 : Math.PI;
      document.getElementById('lobby').classList.add('hidden');
      document.getElementById('hud').classList.remove('hidden');
      document.getElementById('touchUI').classList.remove('hidden');
      if (freeRun) document.getElementById('resetBtn').classList.remove('hidden');
    }
    if (msg.type === 'state') {
      var prevE = state && state.explosions ? state.explosions.length : 0;
      state = msg.state;
      if ((state.explosions ? state.explosions.length : 0) > prevE) sfx(100, 24, 0.45, 'sawtooth', 0.15);
    }
  };
  ws.onerror = function() {
    if (!opened && attempt < 5) {
      setTimeout(function() { connectWS(ip, freeRun, attempt + 1); }, 450);
    } else if (!opened) {
      document.getElementById('hostInfo').textContent = 'Failed to connect to ' + ip + ':3000';
    }
  };
}

document.getElementById('freeRunBtn').onclick = function() {
  initAudio();
  document.getElementById('hostInfo').textContent = 'Starting Solo Free Run server...';
  try { if (window.AndroidBridge) window.AndroidBridge.startHostServer(); } catch (e) {}
  setTimeout(function() { connectWS('127.0.0.1', true, 1); }, 350);
};
document.getElementById('hostBtn').onclick = function() {
  initAudio();
  var wifiIp = '127.0.0.1';
  try { if (window.AndroidBridge) wifiIp = window.AndroidBridge.startHostServer(); } catch (e) {}
  document.getElementById('hostInfo').textContent = 'Hosting! Friends enter IP: ' + wifiIp;
  document.getElementById('ipTag').textContent = 'Host IP: ' + wifiIp;
  setTimeout(function() { connectWS('127.0.0.1', false, 1); }, 350);
};
document.getElementById('joinBtn').onclick = function() {
  initAudio();
  var ip = document.getElementById('ipInput').value.trim();
  if (!ip) return alert('Enter Host Wi-Fi IP!');
  connectWS(ip, false, 1);
};
function sendAction(action, extra) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(Object.assign({ type: 'action', action: action }, extra || {})));
}

var stickZone = document.getElementById('stickZone'), stickKnob = document.getElementById('stickKnob');
var stickId = null, lookId = null, lastLX = 0, lastLY = 0;
stickZone.addEventListener('touchstart', function(e) { initAudio(); stickId = e.changedTouches[0].identifier; updateStick(e.changedTouches[0]); });
stickZone.addEventListener('touchmove', function(e) { for (var i = 0; i < e.changedTouches.length; i++) if (e.changedTouches[i].identifier === stickId) updateStick(e.changedTouches[i]); });
function resetStick() { stickId = null; moveX = 0; moveY = 0; stickKnob.style.left = '34px'; stickKnob.style.top = '34px'; }
stickZone.addEventListener('touchend', resetStick); stickZone.addEventListener('touchcancel', resetStick);
function updateStick(t) {
  var rect = stickZone.getBoundingClientRect();
  var dx = t.clientX - (rect.left + rect.width / 2), dy = t.clientY - (rect.top + rect.height / 2);
  var maxR = 42, dist = Math.hypot(dx, dy);
  if (dist > maxR) { dx = (dx / dist) * maxR; dy = (dy / dist) * maxR; }
  stickKnob.style.left = (34 + dx) + 'px'; stickKnob.style.top = (34 + dy) + 'px';
  moveX = dx / maxR; moveY = dy / maxR;
}

var lookZone = document.getElementById('lookZone');
lookZone.addEventListener('touchstart', function(e) { initAudio(); var t = e.changedTouches[0]; lookId = t.identifier; lastLX = t.clientX; lastLY = t.clientY; });
lookZone.addEventListener('touchmove', function(e) {
  for (var i = 0; i < e.changedTouches.length; i++) {
    var t = e.changedTouches[i];
    if (t.identifier === lookId) {
      myYaw += (t.clientX - lastLX) * 0.0065;
      myPitch = Math.max(-1.2, Math.min(1.2, myPitch - (t.clientY - lastLY) * 0.0055));
      lastLX = t.clientX; lastLY = t.clientY;
    }
  }
});
lookZone.addEventListener('touchend', function() { lookId = null; });

function bindHold(id, onDown, onUp) {
  var el = document.getElementById(id);
  el.addEventListener('touchstart', function(e) { e.preventDefault(); initAudio(); onDown(); });
  el.addEventListener('touchend', function(e) { e.preventDefault(); onUp(); });
}
bindHold('btnFire', function() {
  var me = state && state.players ? state.players[myId] : null;
  if (me && me.operatingLauncher) { ws.send(JSON.stringify({ type: 'launcherFire', mode: 'sam', yaw: myYaw, pitch: Math.max(0.1, myPitch) })); sfx(540, 140, 0.25, 'sawtooth', 0.1); }
  else { firing = true; sfx(420, 160, 0.06, 'square', 0.05); }
}, function() { firing = false; });
bindHold('btnNuke', function() {
  var me = state && state.players ? state.players[myId] : null;
  if (me && me.operatingLauncher) { ws.send(JSON.stringify({ type: 'launcherFire', mode: 'cruise', yaw: myYaw, pitch: 0.4 })); sfx(240, 70, 0.35, 'sawtooth', 0.1); }
  else { altFiring = true; sfx(280, 90, 0.22, 'triangle', 0.09); }
}, function() { altFiring = false; });
bindHold('btnJump', function() { jump = true; }, function() { jump = false; });

document.getElementById('btnInteract').onclick = function() { sendAction('interact'); };
document.getElementById('btnChute').onclick = function() { sendAction('parachute'); };
document.getElementById('btnDodge').onclick = function() { sendAction('dodge'); sfx(280, 760, 0.2, 'sine', 0.08); };
document.getElementById('btnSlot').onclick = function() { slot = slot === 1 ? 2 : 1; document.getElementById('btnSlot').textContent = slot === 1 ? 'GUN [1]' : 'RPG [2]'; };
document.getElementById('povBtn').onclick = function() { povEnabled = !povEnabled; document.getElementById('povBtn').textContent = 'POV: ' + (povEnabled ? 'ON' : 'OFF'); };
document.getElementById('resetBtn').onclick = function() { sendAction('reset'); };
document.getElementById('shopBtn').onclick = function() { document.getElementById('shopModal').classList.remove('hidden'); };
document.getElementById('closeShop').onclick = function() { document.getElementById('shopModal').classList.add('hidden'); };
document.querySelectorAll('.shop-btn').forEach(function(b) { b.onclick = function() { sendAction('buy_upgrade', { upgrade: b.dataset.up }); }; });

setInterval(function() {
  if (!ws || ws.readyState !== 1 || !myId) return;
  ws.send(JSON.stringify({ type: 'input', moveX: moveX, moveY: moveY, jump: jump, yaw: myYaw, pitch: myPitch, firing: firing, altFiring: altFiring, slot: slot }));
}, 33);

function drawSideMinimap(me) {
  var mw = 148, mh = 86, mx = 14, my = 66;
  hctx.fillStyle = 'rgba(4, 10, 22, 0.78)'; hctx.fillRect(mx, my, mw, mh);
  hctx.strokeStyle = 'rgba(0, 240, 255, 0.5)'; hctx.lineWidth = 1.5; hctx.strokeRect(mx, my, mw, mh);
  function sx(wx) { return mx + ((wx + 1800) / 3600) * mw; }
  function sz(wz) { return my + ((wz + 900) / 1800) * mh; }
  hctx.fillStyle = '#386641';
  hctx.beginPath(); hctx.arc(sx(-1250), sz(0), 17, 0, Math.PI * 2); hctx.fill();
  hctx.beginPath(); hctx.arc(sx(1250), sz(0), 17, 0, Math.PI * 2); hctx.fill();
  hctx.fillStyle = '#ff4d6d'; hctx.fillRect(sx(-1420) - 3, sz(0) - 3, 6, 6);
  hctx.fillStyle = '#339af0'; hctx.fillRect(sx(1420) - 3, sz(0) - 3, 6, 6);
  state.jets.forEach(function(j) { if (j.alive) { hctx.fillStyle = j.team === 'red' ? '#ff758f' : '#74c0fc'; hctx.beginPath(); hctx.arc(sx(j.x), sz(j.z), 2.5, 0, Math.PI * 2); hctx.fill(); } });
  state.projectiles.forEach(function(pr) { if (pr.kind !== 'bullet') { hctx.fillStyle = pr.kind === 'nuke' ? '#ff2a2a' : '#ffd166'; hctx.fillRect(sx(pr.x) - 1.5, sz(pr.z) - 1.5, 3, 3); } });
  if (me) {
    var px = sx(me.x), pz = sz(me.z);
    hctx.fillStyle = '#38ef7d'; hctx.beginPath(); hctx.arc(px, pz, 3.2, 0, Math.PI * 2); hctx.fill();
    hctx.strokeStyle = 'rgba(56,239,125,0.65)'; hctx.beginPath(); hctx.moveTo(px, pz); hctx.lineTo(px + Math.cos(me.yaw) * 11, pz + Math.sin(me.yaw) * 11); hctx.stroke();
  }
}

var tick = 0;
function animate() {
  requestAnimationFrame(animate); tick++;
  waterBump.offset.x += 0.0012; waterBump.offset.y += 0.0008;
  if (tick % 2 === 0) {
    var pos = oceanGeo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var wx = pos.getX(i), wz = pos.getZ(i);
      pos.setY(i, Math.sin(wx * 0.02 + tick * 0.05) * 1.3 + Math.cos(wz * 0.025 + tick * 0.04) * 1.1);
    }
    pos.needsUpdate = true;
  }
  hqRadars.forEach(function(r) { r.rotation.y += 0.05; });
  clouds.forEach(function(c) { c.position.x += 0.3; if (c.position.x > 2200) c.position.x = -2200; });

  if (!state || !myId) { camera.position.set(0, 180, 650); camera.lookAt(0, 30, 0); renderer.render(scene, camera); return; }

  var r = state.teams.red, b = state.teams.blue;
  document.getElementById('redHp').textContent = r.hqHp + '/' + r.hqMaxHp;
  document.getElementById('redBar').style.width = (r.hqHp / r.hqMaxHp * 100) + '%';
  document.getElementById('blueHp').textContent = b.hqHp + '/' + b.hqMaxHp;
  document.getElementById('blueBar').style.width = (b.hqHp / b.hqMaxHp * 100) + '%';
  document.getElementById('infoTop').textContent = 'Budget: $' + state.teams[myTeam].budget;
  document.getElementById('shopBudget').textContent = state.teams[myTeam].budget;
  document.getElementById('killfeed').innerHTML = (state.killfeed || []).map(function(k) { return '<div style="color:' + k.color + '">' + k.text + '</div>'; }).join('');

  hqTurrets.forEach(function(t) { t.mesh.visible = state.teams[t.team].upgrades.flak > 0; });
  hqShields.forEach(function(s) { s.mesh.visible = state.teams[s.team].upgrades.ciws > 0; });

  state.jets.forEach(function(j) {
    if (!jetMeshes[j.id]) jetMeshes[j.id] = createJetMesh(j.team);
    var m = jetMeshes[j.id]; m.visible = j.alive; if (!j.alive) return;
    m.position.lerp(new THREE.Vector3(j.x, j.y, j.z), 0.35);
    m.rotation.y = -j.yaw; m.rotation.z = j.pitch;
    m.rotation.x = j.dodgeTimer > 0 ? (22 - j.dodgeTimer) * (Math.PI * 2 / 22) : j.roll;
    var fl = m.getObjectByName('flame'); if (fl) { fl.visible = j.speed > 1.5; fl.scale.y = 0.8 + Math.random() * 0.8; }
    var n1 = m.getObjectByName('nuke1'), n2 = m.getObjectByName('nuke2');
    if (n1) n1.visible = j.nukes >= 1; if (n2) n2.visible = j.nukes >= 2;
  });

  Object.keys(playerMeshes).forEach(function(id) { if (!state.players[id]) { scene.remove(playerMeshes[id]); delete playerMeshes[id]; } });
  Object.values(state.players).forEach(function(p) {
    if (!playerMeshes[p.id]) playerMeshes[p.id] = createSoldierMesh(p.team);
    var m = playerMeshes[p.id]; m.visible = p.alive && !p.jetId && p.id !== myId; if (!m.visible) return;
    m.position.lerp(new THREE.Vector3(p.x, p.y, p.z), 0.35); m.rotation.y = -p.yaw;
    m.getObjectByName('chute').visible = p.parachute;
  });

  while (projMeshes.length < state.projectiles.length) {
    var pm = new THREE.Mesh(new THREE.SphereGeometry(2.5, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffe066 }));
    scene.add(pm); projMeshes.push(pm);
  }
  for (var i = 0; i < projMeshes.length; i++) {
    var m = projMeshes[i], pr = state.projectiles[i]; m.visible = !!pr; if (!pr) continue;
    m.position.set(pr.x, pr.y, pr.z);
    m.material.color.setHex(pr.kind === 'nuke' ? 0xff4d6d : pr.kind === 'sam' ? 0x00f0ff : 0xffe066);
    var sc = pr.kind === 'nuke' ? 2.8 : pr.kind === 'bullet' ? 0.6 : 1.6; m.scale.set(sc, sc, sc);
  }

  var debList = state.debris || [];
  while (debrisMeshes.length < debList.length) {
    var dm = new THREE.Mesh(new THREE.BoxGeometry(5, 2.5, 5), new THREE.MeshStandardMaterial({ color: 0x475569, emissive: 0x7c2d12, roughness: 0.7 }));
    scene.add(dm); debrisMeshes.push(dm);
  }
  for (var i = 0; i < debrisMeshes.length; i++) {
    var m = debrisMeshes[i], d = debList[i]; m.visible = !!d; if (!d) continue;
    m.position.set(d.x, d.y, d.z); m.rotation.set(d.rx, d.ry, 0);
  }

  while (expMeshes.length < state.explosions.length) {
    var em = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffbe0b, transparent: true }));
    scene.add(em); expMeshes.push(em);
  }
  for (var i = 0; i < expMeshes.length; i++) {
    var m = expMeshes[i], ex = state.explosions[i]; m.visible = !!ex; if (!ex) continue;
    m.position.set(ex.x, ex.y, ex.z);
    var sc = ex.radius * (0.35 + (1 - ex.life / 24) * 0.75); m.scale.set(sc, sc, sc); m.material.opacity = ex.life / 24;
  }

  var me = state.players[myId];
  var myJet = me && me.jetId ? state.jets.find(function(j) { return j.id === me.jetId; }) : null;
  if (engineGain && actx) { engineGain.gain.value = myJet ? (0.025 + (myJet.speed / 16) * 0.04) : 0; engineOsc.frequency.value = myJet ? (55 + myJet.speed * 7) : 60; }

  hctx.clearRect(0, 0, hudCanvas.width, hudCanvas.height);
  var samWarning = state.projectiles.some(function(pr) { return pr.kind === 'sam' && pr.team !== myTeam; });

  if (myJet && jetMeshes[myJet.id]) {
    var jm = jetMeshes[myJet.id];
    sun.position.set(jm.position.x + 220, 420, jm.position.z + 200); sun.target.position.copy(jm.position); sun.target.updateMatrixWorld();
    if (povEnabled) {
      jm.visible = false;
      var fwd = new THREE.Vector3(1, 0, 0).applyEuler(jm.rotation), up = new THREE.Vector3(0, 1, 0).applyEuler(jm.rotation);
      camera.position.copy(jm.position).addScaledVector(up, 3.6).addScaledVector(fwd, 5);
      camera.up.copy(up); camera.lookAt(camera.position.clone().add(fwd));
      var W = hudCanvas.width, H = hudCanvas.height, cx = W / 2, cy = H / 2;
      hctx.strokeStyle = '#0f172a'; hctx.lineWidth = 18;
      hctx.beginPath(); hctx.moveTo(0, H * 0.35); hctx.lineTo(W * 0.16, 0); hctx.moveTo(W, H * 0.35); hctx.lineTo(W * 0.84, 0); hctx.stroke();
      hctx.strokeStyle = 'rgba(0,255,136,0.85)'; hctx.lineWidth = 2; hctx.beginPath(); hctx.arc(cx, cy, 26, 0, Math.PI * 2); hctx.stroke();
      hctx.fillStyle = '#00ff88'; hctx.font = 'bold 12px monospace';
      hctx.fillText('ALT: ' + Math.round(myJet.y) + 'm', 22, cy - 16);
      hctx.fillText('SPD: ' + Math.round(myJet.speed * 48) + 'kts', 22, cy + 4);
      hctx.fillText('NUKES: ' + myJet.nukes + '/2', 22, cy + 24);
      if (samWarning) { hctx.fillStyle = tick % 10 < 5 ? '#ff2a2a' : '#ffd166'; hctx.font = 'bold 18px monospace'; hctx.textAlign = 'center'; hctx.fillText('⚠ SAM LOCK — TAP DODGE! ⚠', cx, 78); }
    } else {
      camera.up.set(0, 1, 0);
      var fwd = new THREE.Vector3(1, 0, 0).applyEuler(jm.rotation);
      camera.position.copy(jm.position).addScaledVector(fwd, -58).add(new THREE.Vector3(0, 18, 0));
      camera.lookAt(jm.position.clone().addScaledVector(fwd, 30));
    }
  } else if (me) {
    sun.position.set(me.x + 220, 420, me.z + 200); sun.target.position.set(me.x, me.y, me.z); sun.target.updateMatrixWorld();
    camera.up.set(0, 1, 0);
    var fx = Math.cos(myYaw) * Math.cos(myPitch), fy = Math.sin(myPitch), fz = Math.sin(myYaw) * Math.cos(myPitch), eyeY = me.y + 8;
    camera.position.set(me.x, eyeY, me.z); camera.lookAt(me.x + fx * 50, eyeY + fy * 50, me.z + fz * 50);
    var cx = hudCanvas.width / 2, cy = hudCanvas.height / 2;
    hctx.strokeStyle = 'rgba(255,255,255,0.85)'; hctx.lineWidth = 2; hctx.beginPath(); hctx.arc(cx, cy, 10, 0, Math.PI * 2); hctx.stroke();
    if (me.inWater) {
      hctx.fillStyle = 'rgba(0, 119, 182, 0.32)'; hctx.fillRect(0, 0, hudCanvas.width, hudCanvas.height);
      hctx.fillStyle = '#72efdd'; hctx.font = 'bold 14px sans-serif'; hctx.textAlign = 'center';
      hctx.fillText('SWIMMING — OXYGEN: ' + me.oxygen + '% (Swim back to island!)', cx, 85);
    } else if (me.parachute) {
      hctx.fillStyle = '#00f0ff'; hctx.font = 'bold 14px sans-serif'; hctx.textAlign = 'center'; hctx.fillText('PARACHUTE DEPLOYED', cx, 85);
    }
  }

  if (me && me.hit) {
    var cx = hudCanvas.width / 2, cy = hudCanvas.height / 2;
    hctx.strokeStyle = '#ff3b3b'; hctx.lineWidth = 3; hctx.beginPath();
    hctx.moveTo(cx - 12, cy - 12); hctx.lineTo(cx - 4, cy - 4); hctx.moveTo(cx + 12, cy - 12); hctx.lineTo(cx + 4, cy - 4);
    hctx.moveTo(cx - 12, cy + 12); hctx.lineTo(cx - 4, cy + 4); hctx.moveTo(cx + 12, cy + 12); hctx.lineTo(cx + 4, cy + 4); hctx.stroke();
  }
  drawSideMinimap(me);
  if (state.winner) {
    hctx.fillStyle = 'rgba(0,0,0,0.6)'; hctx.fillRect(0, 0, hudCanvas.width, hudCanvas.height);
    hctx.fillStyle = '#ffd166'; hctx.font = 'bold 36px sans-serif'; hctx.textAlign = 'center';
    hctx.fillText(state.winner.toUpperCase() + ' VICTORY!', hudCanvas.width / 2, hudCanvas.height / 2);
  }
  renderer.render(scene, camera);
}
animate();
