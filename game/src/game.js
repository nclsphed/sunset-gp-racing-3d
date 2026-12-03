// Game flow: menu -> countdown -> race -> results, plus pause and the
// staged screenshot modes (?shot=cover|grid|drift|finish) and autopilot
// (?auto=1) for testing. Fixed-step physics (1/60 s), deterministic.

(function (root) {
  var SGP = root.SGP || (root.SGP = {});
  var R = SGP.rng;
  var T = SGP.tracks;
  var P = SGP.physics;
  var AI = SGP.ai;

  var DT = 1 / 60;
  var TOTAL_LAPS = 3;

  function fmtTime(sec) {
    if (sec == null || !isFinite(sec)) return '--:--.-';
    var m = Math.floor(sec / 60);
    var s = sec - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }

  function createGame(canvas, opts) {
    opts = opts || {};
    var input = SGP.input.makeInput();
    var audio = SGP.audio.makeAudio();
    var renderer3d = SGP.render3d.makeRenderer(canvas);
    var trackDef = T.TRACK_DEFS[0];
    var track = T.buildTrack(trackDef);
    var carSpec = SGP.cars.PLAYER_CARS[0];

    // All car meshes exist from the start; the menu shows one, the race
    // shows all six.
    var playerMeshes = {};
    SGP.cars.PLAYER_CARS.forEach(function (spec) {
      var m = renderer3d.addCarMesh(spec, spec.name, true);
      m.visible = false;
      playerMeshes[spec.id] = m;
    });
    var aiMeshes = [];
    SGP.cars.AI_DRIVERS.forEach(function (spec) {
      var m = renderer3d.addCarMesh(spec, spec.name, false);
      m.visible = false;
      aiMeshes.push(m);
    });

    var game = {
      state: 'menu', // menu | countdown | racing | paused | finished
      trackDef: trackDef,
      track: track,
      carSpec: carSpec,
      cars: [],
      player: null,
      raceTime: 0,
      countdownT: 0,
      countdownStep: -1,
      paused: false,
      muted: false,
      autopilot: !!opts.autopilot,
      frozen: false,
      t: 0,
      finishShownAt: 0,
      positions: [1, 2, 3, 4, 5, 6],
      errors: [],
    };

    // ---- DOM ----
    function el(id) {
      return document.getElementById(id);
    }
    var hud = {
      lap: el('hud-lap'),
      pos: el('hud-pos'),
      speed: el('hud-speed'),
      best: el('hud-best'),
      time: el('hud-time'),
      laptime: el('hud-laptime'),
      msg: el('hud-msg'),
      minimap: el('minimap'),
    };
    var overlays = {
      menu: el('menu'),
      pause: el('pause'),
      results: el('results'),
      help: el('help'),
    };
    var mmCtx = hud.minimap ? hud.minimap.getContext('2d') : null;

    function showOnly(name) {
      ['menu', 'pause', 'results', 'help'].forEach(function (k) {
        if (overlays[k]) overlays[k].style.display = k === name ? 'flex' : 'none';
      });
    }
    function showHud(on) {
      var h = el('hud');
      if (h) h.style.display = on ? 'block' : 'none';
    }

    // ---- Race setup ----
    function setupRace() {
      track = T.buildTrack(trackDef);
      game.track = track;
      renderer3d.loadTrack(track);
      var slots = T.gridSlots(track);
      var cars = [];
      var playerCar = P.makeCar(carSpec, slots[0].x, slots[0].y, slots[0].angle);
      playerCar.seedPhase = 0;
      cars.push(playerCar);
      for (var i = 0; i < 5; i++) {
        var spec = SGP.cars.AI_DRIVERS[i];
        var c = P.makeCar(spec, slots[i + 1].x, slots[i + 1].y, slots[i + 1].angle);
        c.seedPhase = (i + 1) * 1.7;
        cars.push(c);
      }
      game.cars = cars;
      game.player = playerCar;
      game.raceTime = 0;
      game.countdownT = 0;
      game.countdownStep = -1;
      game.positions = [1, 2, 3, 4, 5, 6];
      // Meshes: show the selected player car + all AI.
      SGP.cars.PLAYER_CARS.forEach(function (spec) {
        playerMeshes[spec.id].visible = spec.id === carSpec.id;
      });
      aiMeshes.forEach(function (m) {
        m.visible = true;
      });
      updateMeshes();
      renderer3d.snapCamera(playerCar);
      updateHud();
      drawMinimap();
    }

    function updateMeshes() {
      var pm = playerMeshes[carSpec.id];
      renderer3d.updateCarMesh(pm, game.player);
      for (var i = 0; i < 5; i++) {
        renderer3d.updateCarMesh(aiMeshes[i], game.cars[i + 1]);
      }
    }

    function startCountdown() {
      game.state = 'countdown';
      game.countdownT = 0;
      game.countdownStep = -1;
      showOnly(null);
      showHud(true);
      setMsg('3');
      audio.unlock();
    }

    function startRace() {
      setupRace();
      startCountdown();
    }

    function finishRace() {
      game.state = 'finished';
      game.player.finishTime = game.raceTime;
      game.finishShownAt = game.t;
      audio.finishJingle();
      audio.update(0, false, 0);
      fillResults();
      showOnly('results');
      setMsg('');
    }

    function fillResults() {
      var p = game.player;
      var pos = game.positions[0];
      var posText = pos === 1 ? '1st' : pos === 2 ? '2nd' : pos === 3 ? '3rd' : pos + 'th';
      var title = el('res-title');
      if (title) title.textContent = pos === 1 ? 'YOU WIN!' : 'FINISH — ' + posText + ' place';
      var body = el('res-body');
      if (body) {
        var laps = p.lapTimes.map(function (lt, i) {
          return 'Lap ' + (i + 1) + ' — ' + fmtTime(lt);
        }).join('<br>');
        body.innerHTML =
          'Track: ' + trackDef.name + '<br>' +
          'Total time: ' + fmtTime(p.finishTime) + '<br>' +
          'Best lap: ' + fmtTime(p.bestLap) + '<br>' + laps;
      }
    }

    // ---- HUD ----
    function setMsg(text) {
      if (hud.msg) hud.msg.textContent = text;
    }

    function updateHud() {
      var p = game.player;
      if (!p) return;
      if (hud.lap) hud.lap.textContent = 'LAP ' + Math.min(p.lap, TOTAL_LAPS) + '/' + TOTAL_LAPS;
      if (hud.pos) {
        var pos = game.positions[0];
        hud.pos.textContent = 'POS ' + pos + '/6';
      }
      if (hud.speed) hud.speed.textContent = SGP.cars.speedKmh(p.speed);
      if (hud.best) hud.best.textContent = 'BEST ' + fmtTime(p.bestLap);
      if (hud.time) hud.time.textContent = 'TIME ' + fmtTime(game.raceTime);
      if (hud.laptime) hud.laptime.textContent = 'LAP ' + fmtTime(game.raceTime - p.lapStart);
    }

    function drawMinimap() {
      if (!mmCtx || !track) return;
      var w = hud.minimap.width;
      var h = hud.minimap.height;
      var b = track.bounds;
      var pad = 12;
      var sx = (w - pad * 2) / Math.max(b.w, 1);
      var sy = (h - pad * 2) / Math.max(b.h, 1);
      var s = Math.min(sx, sy);
      var ox = pad + (w - pad * 2 - b.w * s) / 2;
      var oy = pad + (h - pad * 2 - b.h * s) / 2;
      function px(x) {
        return ox + (x - b.minX) * s;
      }
      function py(y) {
        return oy + (y - b.minY) * s;
      }
      mmCtx.clearRect(0, 0, w, h);
      mmCtx.fillStyle = 'rgba(8,10,16,0.72)';
      mmCtx.fillRect(0, 0, w, h);
      // Track outline.
      mmCtx.beginPath();
      track.points.forEach(function (pt, i) {
        if (i === 0) mmCtx.moveTo(px(pt.x), py(pt.y));
        else mmCtx.lineTo(px(pt.x), py(pt.y));
      });
      mmCtx.closePath();
      mmCtx.strokeStyle = '#e8e4d8';
      mmCtx.lineWidth = 5;
      mmCtx.stroke();
      mmCtx.strokeStyle = '#3c4148';
      mmCtx.lineWidth = 2.5;
      mmCtx.stroke();
      // Start line.
      var sp = T.pointAtDistance(track.points, track.cum, track.length, 0);
      mmCtx.fillStyle = '#ffffff';
      mmCtx.fillRect(px(sp.x) - 3, py(sp.y) - 3, 6, 6);
      // Cars.
      game.cars.forEach(function (c, i) {
        mmCtx.beginPath();
        mmCtx.arc(px(c.x), py(c.y), i === 0 ? 5 : 3.5, 0, Math.PI * 2);
        mmCtx.fillStyle = i === 0 ? '#ffd166' : c.spec.colorCss;
        mmCtx.fill();
        if (i === 0) {
          mmCtx.strokeStyle = '#ffffff';
          mmCtx.lineWidth = 1.5;
          mmCtx.stroke();
        }
      });
    }

    // ---- One fixed physics step ----
    function step(dt) {
      if (game.state === 'countdown') {
        game.countdownT += dt;
        var stepIdx = Math.floor(game.countdownT / 1);
        if (stepIdx !== game.countdownStep) {
          game.countdownStep = stepIdx;
          if (stepIdx === 0) {
            setMsg('3');
            audio.countBeep(false);
          } else if (stepIdx === 1) {
            setMsg('2');
            audio.countBeep(false);
          } else if (stepIdx === 2) {
            setMsg('1');
            audio.countBeep(false);
          } else {
            setMsg('GO!');
            audio.goBeep();
            game.state = 'racing';
            game.player.lapStart = 0;
            game.raceTime = 0;
          }
        }
        return;
      }
      if (game.state !== 'racing') return;
      game.raceTime += dt;
      var p = game.player;
      var prevLap = p.lap;
      var input = game.autopilot ? AI.driveAutopilot(p, track) : input.driveInput();
      AI.stepRace(game.cars, track, input, dt);
      game.positions = AI.racePositions(game.cars);
      // Lap timing.
      if (p.lap > prevLap) {
        var lt = game.raceTime - p.lapStart;
        p.lapTimes.push(lt);
        if (p.bestLap == null || lt < p.bestLap) p.bestLap = lt;
        p.lapStart = game.raceTime;
      }
      // AI finish times (for the results order — positions already tracked).
      for (var i = 1; i < game.cars.length; i++) {
        var c = game.cars[i];
        if (!c.finished && c.lap > TOTAL_LAPS) {
          c.finished = true;
          c.finishTime = game.raceTime;
        }
      }
      if (p.lap > TOTAL_LAPS) {
        finishRace();
        return;
      }
      // The GO! banner clears a moment after the start.
      if (game.raceTime > 1.2 && hud.msg && hud.msg.textContent === 'GO!') setMsg('');
      // Skid marks + smoke while drifting (player and AI).
      game.cars.forEach(function (car, idx) {
        if (!car.drifting) return;
        var fx = Math.cos(car.angle);
        var fz = Math.sin(car.angle);
        var bx = car.x - fx * 1.9;
        var bz = car.y - fz * 1.9;
        var nx = -fz;
        var nz = fx;
        renderer3d.spawnSkid(bx + nx * 0.95, bz + nz * 0.95, car.angle);
        renderer3d.spawnSkid(bx - nx * 0.95, bz - nz * 0.95, car.angle);
        if (idx === 0) renderer3d.spawnSmoke(bx, bz);
      });
      audio.update(p.speed, p.drifting, input.throttle);
      updateHud();
      drawMinimap();
    }

    // ---- Frame loop ----
    var acc = 0;
    var lastNow = 0;
    var framesRendered = 0;
    function frame(now) {
      if (game.stopped) return;
      root.requestAnimationFrame(frame);
      var dtMs = lastNow === 0 ? 16 : Math.min(now - lastNow, 100);
      lastNow = now;
      var dt = dtMs / 1000;
      game.t += dt;
      var edges = input.consumeEdges();
      if (edges.mute) {
        game.muted = !game.muted;
        audio.setMuted(game.muted);
      }
      if (game.state === 'racing' || game.state === 'countdown') {
        if (edges.pause || edges.escape) {
          game.state = 'paused';
          showOnly('pause');
          setMsg('');
        }
      } else if (game.state === 'paused') {
        if (edges.pause || edges.escape || edges.confirm) {
          game.state = game.countdownT >= 3 && game.raceTime > 0 ? 'racing' : 'countdown';
          showOnly(null);
        }
      }
      if (edges.reset && (game.state === 'racing' || game.state === 'countdown')) {
        var p = game.player;
        var pp = T.pointAtDistance(track.points, track.cum, track.length, p.progress);
        p.x = pp.x;
        p.y = pp.y;
        p.angle = pp.angle;
        p.vx = 0;
        p.vy = 0;
        p.speed = 0;
        renderer3d.snapCamera(p);
      }
      if (!game.frozen && (game.state === 'racing' || game.state === 'countdown')) {
        acc += dt;
        var n = 0;
        while (acc >= DT && n < 5) {
          step(DT);
          acc -= DT;
          n++;
        }
        if (n === 5) acc = 0; // drop backlog rather than spiral
      }
      if (game.state === 'menu') {
        renderer3d.orbitCamera(game.player || previewCar(), game.t);
      } else if (game.player) {
        updateMeshes();
        var shake = 0;
        if (game.state === 'racing') {
          var pl = game.player;
          shake = pl.scrape ? 0.32 : pl.drifting ? 0.1 : Math.min(Math.abs(pl.speed) / 50, 1) * 0.02;
        }
        renderer3d.updateCamera(game.player, dt, game.t, shake);
      }
      // When frozen (staged screenshot mode) the effects clock stops too,
      // so skid marks and smoke laid down for the shot do not fade away
      // while the capture waits for a slow software renderer.
      renderer3d.updateEffects(game.frozen ? 0 : dt);
      renderer3d.render();
      framesRendered++;
      if (game.onFrame) game.onFrame(framesRendered);
    }

    function previewCar() {
      // A parked car for the menu orbit camera: the selected player car on
      // the grid, before any race is set up.
      if (!game._preview) {
        var slots = T.gridSlots(track);
        var c = P.makeCar(carSpec, slots[0].x, slots[0].y, slots[0].angle);
        game._preview = c;
      }
      return game._preview;
    }

    // ---- Menu wiring ----
    // Park the selected car mesh on the preview grid slot (menu orbit
    // view). Must run after every track/car change, not just on showMenu,
    // or the camera orbits a slot whose mesh never moved.
    function placePreviewMesh() {
      var pc = previewCar();
      var pm = playerMeshes[carSpec.id];
      pm.position.set(pc.x, 0, pc.y);
      pm.rotation.y = -pc.angle;
    }

    function selectTrack(id) {
      var def = T.TRACK_DEFS.find(function (d) { return d.id === id; });
      if (!def) return;
      trackDef = def;
      track = T.buildTrack(trackDef);
      game.trackDef = trackDef;
      game.track = track;
      renderer3d.loadTrack(track);
      game._preview = null;
      document.querySelectorAll('[data-track]').forEach(function (b) {
        b.classList.toggle('sel', b.getAttribute('data-track') === id);
      });
      var label = el('track-name');
      if (label) label.textContent = def.name + ' — ' + def.sub;
      if (game.state === 'menu') placePreviewMesh();
    }

    function selectCar(id) {
      var spec = SGP.cars.PLAYER_CARS.find(function (c) { return c.id === id; });
      if (!spec) return;
      carSpec = spec;
      game.carSpec = spec;
      SGP.cars.PLAYER_CARS.forEach(function (s) {
        playerMeshes[s.id].visible = s.id === id;
      });
      game._preview = null;
      document.querySelectorAll('[data-car]').forEach(function (b) {
        b.classList.toggle('sel', b.getAttribute('data-car') === id);
      });
      var label = el('car-name');
      if (label) label.textContent = spec.name + ' · ' + spec.tag + ' — ' + spec.desc;
      if (game.state === 'menu') placePreviewMesh();
    }

    function showMenu() {
      game.state = 'menu';
      showOnly('menu');
      showHud(false);
      // Show only the selected car, parked on the grid, for the orbit cam.
      SGP.cars.PLAYER_CARS.forEach(function (spec) {
        playerMeshes[spec.id].visible = spec.id === carSpec.id;
      });
      aiMeshes.forEach(function (m) {
        m.visible = false;
      });
      var pc = previewCar();
      placePreviewMesh();
      renderer3d.snapCamera(pc);
    }

    function wireMenu() {
      document.querySelectorAll('[data-track]').forEach(function (b) {
        b.addEventListener('click', function () {
          audio.unlock();
          selectTrack(b.getAttribute('data-track'));
        });
      });
      document.querySelectorAll('[data-car]').forEach(function (b) {
        b.addEventListener('click', function () {
          audio.unlock();
          selectCar(b.getAttribute('data-car'));
        });
      });
      var startBtn = el('btn-start');
      if (startBtn) startBtn.addEventListener('click', function () {
        audio.unlock();
        startRace();
      });
      var helpBtn = el('btn-help');
      if (helpBtn) helpBtn.addEventListener('click', function () { showOnly('help'); });
      var helpClose = el('btn-help-close');
      if (helpClose) helpClose.addEventListener('click', function () { showOnly('menu'); });
      var resumeBtn = el('btn-resume');
      if (resumeBtn) resumeBtn.addEventListener('click', function () {
        game.state = game.raceTime > 0 ? 'racing' : 'countdown';
        showOnly(null);
      });
      var restartBtn = el('btn-restart');
      if (restartBtn) restartBtn.addEventListener('click', function () { startRace(); });
      var quitBtn = el('btn-quit');
      if (quitBtn) quitBtn.addEventListener('click', function () { showMenu(); });
      var againBtn = el('btn-again');
      if (againBtn) againBtn.addEventListener('click', function () { startRace(); });
      var changeBtn = el('btn-change');
      if (changeBtn) changeBtn.addEventListener('click', function () { showMenu(); });
      var menuBtn = el('btn-to-menu');
      if (menuBtn) menuBtn.addEventListener('click', function () { showMenu(); });
    }

    // ---- Staged screenshot modes (?shot=...) ----
    // Fast-forward the physics (no rendering) to a target moment, then
    // freeze the sim so the capture catches a stable frame.
    function fastForward(seconds) {
      var steps = Math.round(seconds / DT);
      for (var i = 0; i < steps; i++) {
        if (game.state === 'countdown') {
          // Skip the countdown instantly in shot mode.
          game.state = 'racing';
          game.player.lapStart = 0;
          game.raceTime = 0;
          setMsg('');
        }
        step(DT);
        if (game.state === 'finished') break;
      }
      updateMeshes();
      updateHud();
      drawMinimap();
    }

    function jumpToHairpin() {
      // Sharpest corner on the track: put the player on its entry at speed,
      // hold the handbrake briefly so the tail steps out (skid marks +
      // smoke spawn), then let the autopilot catch it. The car is nudged
      // back to the centreline if the slide carries it wide, so the final
      // frame is a drift ON the track, never a car beached in the sand.
      var best = 0;
      var bestC = 0;
      for (var i = 0; i < track.curvature.length; i++) {
        if (track.curvature[i] > bestC) {
          bestC = track.curvature[i];
          best = i;
        }
      }
      var p = game.player;
      var pt = T.pointAtDistance(track.points, track.cum, track.length, track.cum[best] - 30);
      p.x = pt.x;
      p.y = pt.y;
      p.angle = pt.angle;
      p.vx = Math.cos(pt.angle) * 24;
      p.vy = Math.sin(pt.angle) * 24;
      p.speed = 24;
      p.lastProgress = track.cum[best] - 30;
      p.progress = track.cum[best] - 30;
      p.total = track.cum[best] - 30;
      function spawnDriftFx(car) {
        if (!car.drifting) return;
        var fx = Math.cos(car.angle);
        var fz = Math.sin(car.angle);
        var bx = car.x - fx * 1.9;
        var bz = car.y - fz * 1.9;
        var nx = -fz;
        var nz = fx;
        renderer3d.spawnSkid(bx + nx * 0.95, bz + nz * 0.95, car.angle);
        renderer3d.spawnSkid(bx - nx * 0.95, bz - nz * 0.95, car.angle);
        renderer3d.spawnSmoke(bx, bz);
      }
      for (var k = 0; k < 26; k++) {
        var steer = AI.driveAutopilot(p, track).steer;
        var inp = { throttle: 0.5, brake: false, steer: steer, handbrake: k < 12 };
        AI.stepRace(game.cars, track, inp, DT);
        game.raceTime += DT;
        spawnDriftFx(p);
      }
      // Nudge back onto the asphalt if the slide carried the car wide.
      // The position is fixed but the slide angle is KEPT, so the car
      // still reads as mid-drift in the frame.
      var near = T.nearestOnTrack(track, p.x, p.y, p.nearestIndex);
      if (Math.abs(near.lateral) > track.width / 2 - 2) {
        var cp = T.pointAtDistance(track.points, track.cum, track.length, p.progress);
        p.x = cp.x;
        p.y = cp.y;
      }
      // Lay a visible skid trail right behind the rear wheels, curving
      // slightly as if the tail just stepped out, plus fresh smoke puffs —
      // the chase camera looks forward, so marks left during the burst
      // would sit out of frame behind the car.
      var fx = Math.cos(p.angle);
      var fz = Math.sin(p.angle);
      var nx = -fz;
      var nz = fx;
      for (var s = 0; s < 9; s++) {
        var d = 2.2 + s * 1.1;
        var curve = s * s * 0.06;
        var sx = p.x - fx * d + nx * curve;
        var sz = p.y - fz * d + nz * curve;
        var sa = p.angle + s * 0.03;
        renderer3d.spawnSkid(sx + nx * 0.95, sz + nz * 0.95, sa);
        renderer3d.spawnSkid(sx - nx * 0.95, sz - nz * 0.95, sa);
      }
      renderer3d.spawnSmoke(p.x - fx * 2.0 + nx * 1.6, p.y - fz * 2.0 + nz * 1.6);
      renderer3d.spawnSmoke(p.x - fx * 2.0 - nx * 1.6, p.y - fz * 2.0 - nz * 1.6);
      renderer3d.spawnSmoke(p.x - fx * 3.5 + nx * 1.8, p.y - fz * 3.5 + nz * 1.8);
      // Freeze the sim right here: the live frames before the capture
      // freeze would otherwise drive the car ~8 m past the skid trail,
      // leaving the marks behind the camera.
      game.frozen = true;
      updateMeshes();
      updateHud();
      drawMinimap();
    }

    function runShotMode(shot) {
      game.autopilot = true;
      setupRace();
      game.state = 'racing';
      game.player.lapStart = 0;
      showOnly(null);
      showHud(true);
      if (shot === 'grid') {
        // Countdown GO moment: cars on the grid, GO! on screen.
        game.state = 'countdown';
        game.countdownT = 2.95;
        game.countdownStep = 2;
        setMsg('GO!');
        updateMeshes();
        renderer3d.snapCamera(game.player);
      } else if (shot === 'cover') {
        // Mid-race, lap 2, up to speed, and with a clear road: fast-forward
        // to ~10 s into lap 2 and wait until the nearest rival is at least
        // 10 m away, so the cover shows the player's car, not a pile-up.
        var guard = 0;
        function nearestRival() {
          var best = 1e9;
          for (var i = 1; i < game.cars.length; i++) {
            var d = Math.hypot(game.cars[i].x - game.player.x, game.cars[i].y - game.player.y);
            if (d < best) best = d;
          }
          return best;
        }
        while (!(game.player.lap === 2 && game.raceTime - game.player.lapStart > 10 && nearestRival() > 10) && guard++ < 20000) {
          step(DT);
          if (game.state === 'finished') break;
        }
        setMsg('');
      } else if (shot === 'drift') {
        fastForward(8);
        jumpToHairpin();
        setMsg('');
      } else if (shot === 'finish') {
        var g2 = 0;
        while (game.state !== 'finished' && g2++ < 30000) {
          step(DT);
        }
        showOnly('results');
        setMsg('');
      }
      updateMeshes();
      renderer3d.snapCamera(game.player);
      updateHud();
      drawMinimap();
      // Let a few frames render, then freeze the sim for a stable capture.
      var frames = 0;
      var prevOnFrame = game.onFrame;
      game.onFrame = function (n) {
        frames++;
        if (frames >= 6) {
          game.frozen = true;
          game.onFrame = prevOnFrame;
        }
        if (prevOnFrame) prevOnFrame(n);
      };
    }

    // ---- Boot ----
    function boot() {
      input.attach();
      wireMenu();
      selectTrack(trackDef.id);
      selectCar(carSpec.id);
      showMenu();
      var params = new URLSearchParams(root.location.search);
      var shot = params.get('shot');
      var trackParam = params.get('track');
      var carParam = params.get('car');
      if (trackParam) selectTrack(trackParam);
      if (carParam) selectCar(carParam);
      if (params.get('auto') === '1') game.autopilot = true;
      if (shot) {
        runShotMode(shot);
      } else if (params.get('auto') === '1') {
        // Autopilot test drive: skip the menu and start racing at once.
        startRace();
      }
      root.requestAnimationFrame(frame);
      // Expose state for the test driver + error trap.
      root.SGP_GAME = game;
      // Debug handle for automated checks (harmless in the shipped game).
      root.SGP_DEBUG = { renderer: renderer3d };
      root.addEventListener('error', function (e) {
        game.errors.push(String(e.message || e.error || 'unknown error'));
      });
    }

    game.boot = boot;
    game.startRace = startRace;
    game.showMenu = showMenu;
    game.selectTrack = selectTrack;
    game.selectCar = selectCar;
    game.step = step;
    game.fastForward = fastForward;
    game.setupRace = setupRace;
    game.fmtTime = fmtTime;
    return game;
  }

  SGP.game = { createGame: createGame, TOTAL_LAPS: TOTAL_LAPS, fmtTime: fmtTime };
})(typeof window !== 'undefined' ? window : globalThis);
