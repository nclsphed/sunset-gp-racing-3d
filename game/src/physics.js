// Arcade car physics: one step function shared by the player and the AI.
// The model is a velocity vector split into forward + lateral parts, so a
// car can slide sideways while its nose points elsewhere (drift), and grip
// pulls the slide back in. Everything is deterministic at a fixed dt.

(function (root) {
  var SGP = root.SGP || (root.SGP = {});
  var R = SGP.rng;
  var T = SGP.tracks;
  var C = SGP.cars;

  function makeCar(spec, x, y, angle) {
    return {
      spec: spec,
      x: x,
      y: y,
      angle: angle,
      vx: 0,
      vy: 0,
      speed: 0, // signed forward speed (m/s)
      lateralSpeed: 0,
      steer: 0,
      throttle: 0,
      brake: false,
      handbrake: false,
      drifting: false,
      offTrack: false,
      scrape: false, // hard off-track scrape (shakes the camera)
      progress: 0, // distance along the centreline
      total: 0, // accumulated signed forward progress (lap counting)
      lastProgress: 0,
      lap: 1,
      lapStart: 0,
      lapTimes: [],
      bestLap: null,
      finished: false,
      finishTime: null,
      nearestIndex: 0,
      stuckTime: 0,
      name: spec.name,
    };
  }

  // One fixed step. input: { throttle 0..1, brake bool, steer -1..1, handbrake bool }
  function stepCar(car, track, input, dt) {
    var spec = car.spec;
    var fx = Math.cos(car.angle);
    var fy = Math.sin(car.angle);
    // Split velocity into forward and lateral parts relative to the nose.
    var forward = car.vx * fx + car.vy * fy;
    var lateralX = car.vx - fx * forward;
    var lateralY = car.vy - fy * forward;
    var lateral = Math.hypot(lateralX, lateralY);
    if (lateral > 0.001) {
      lateralX /= lateral;
      lateralY /= lateral;
    }

    // Steering: stronger with speed, much stronger while drifting.
    var speedFactor = R.clamp(Math.abs(forward) / 14, 0, 1);
    var driftBoost = input.handbrake && Math.abs(forward) > 7 ? 1.55 : 1;
    car.angle += input.steer * spec.turn * speedFactor * driftBoost * dt * (forward < -0.1 ? -1 : 1);

    // Throttle / brake / drag. speedCap (set by the AI rubber-band) lets a
    // car run past its nominal top speed while it is catching up.
    if (input.throttle > 0) forward += spec.accel * input.throttle * dt;
    if (input.brake) forward -= 62 * dt;
    if (forward < 0) forward = Math.max(forward, -8); // weak reverse
    var cap = car.speedCap != null ? car.speedCap : spec.topSpeed;
    var drag = car.offTrack ? 1.9 : 0.55;
    forward -= forward * drag * dt * (forward > cap ? 2.2 : 1);
    if (forward > cap) forward = cap;

    // Grip eats the slide; the handbrake lets it live (drift).
    var gripRate = input.handbrake ? 1.6 : spec.grip;
    var keep = Math.exp(-gripRate * dt);
    lateral *= keep;
    car.drifting = input.handbrake
      ? Math.abs(forward) > 11 && lateral > 3.2
      : lateral > 6.5 && Math.abs(forward) > 17;
    car.lateralSpeed = lateral;

    // Rebuild velocity from the new heading.
    var nfx = Math.cos(car.angle);
    var nfy = Math.sin(car.angle);
    car.vx = nfx * forward + lateralX * lateral;
    car.vy = nfy * forward + lateralY * lateral;
    car.speed = forward;
    car.x += car.vx * dt;
    car.y += car.vy * dt;

    // Where are we on the track?
    var near = T.nearestOnTrack(track, car.x, car.y, car.nearestIndex);
    car.nearestIndex = near.index;
    var halfW = track.width / 2;
    car.offTrack = Math.abs(near.lateral) > halfW - 0.5;
    car.scrape = Math.abs(near.lateral) > halfW + 3;
    if (car.scrape) {
      // Soft wall: push back inside along the track normal, kill the slide.
      var over = Math.abs(near.lateral) - (halfW + 3);
      var sign = near.lateral > 0 ? 1 : -1;
      var tAngle = track.tangent[near.index];
      var nx = -Math.sin(tAngle) * sign;
      var ny = Math.cos(tAngle) * sign;
      car.x += nx * over * 0.9;
      car.y += ny * over * 0.9;
      car.vx *= 0.94;
      car.vy *= 0.94;
    }

    // Lap / progress accounting: signed forward progress along the loop.
    var delta = near.distance - car.lastProgress;
    var half = track.length / 2;
    if (delta > half) delta -= track.length;
    if (delta < -half) delta += track.length;
    car.lastProgress = near.distance;
    car.progress = near.distance;
    car.total += delta;
    var lap = Math.floor(car.total / track.length) + 1;
    if (lap > car.lap) car.lap = lap; // game.js records the lap time itself
  }

  // Push two overlapping cars apart (circle vs circle) and bleed speed.
  function resolveCarCollision(a, b) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var dist = Math.hypot(dx, dy);
    var min = C.CAR_RADIUS * 2 - 0.25;
    if (dist === 0 || dist >= min) return;
    var push = (min - dist) / 2;
    var nx = dx / dist;
    var ny = dy / dist;
    a.x -= nx * push;
    a.y -= ny * push;
    b.x += nx * push;
    b.y += ny * push;
    // Exchange a little forward speed so bumps feel like bumps.
    var aF = a.vx * nx + a.vy * ny;
    var bF = b.vx * nx + b.vy * ny;
    var swap = (aF - bF) * 0.25;
    a.vx -= nx * swap;
    a.vy -= ny * swap;
    b.vx += nx * swap;
    b.vy += ny * swap;
  }

  // A car that barely moves for a while is stuck (spun into a wall or beached
  // off-track): put it back on the centreline at its progress, facing forward.
  function recoverIfStuck(car, track, dt) {
    if (Math.abs(car.speed) < 3) car.stuckTime += dt;
    else car.stuckTime = 0;
    if (car.stuckTime < 2.2) return false;
    var p = T.pointAtDistance(track.points, track.cum, track.length, car.progress);
    car.x = p.x;
    car.y = p.y;
    car.angle = p.angle;
    car.vx = 0;
    car.vy = 0;
    car.speed = 0;
    car.stuckTime = 0;
    return true;
  }

  SGP.physics = {
    makeCar: makeCar,
    stepCar: stepCar,
    resolveCarCollision: resolveCarCollision,
    recoverIfStuck: recoverIfStuck,
  };
})(typeof window !== 'undefined' ? window : globalThis);
