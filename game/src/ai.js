// AI driver: each rival follows the racing line, brakes for corners using
// the curvature ahead, and rubber-bands around the player so the field
// stays close for a whole race. Deterministic: no clock, no Math.random.

(function (root) {
  var SGP = root.SGP || (root.SGP = {});
  var R = SGP.rng;
  var T = SGP.tracks;
  var P = SGP.physics;

  // Drive one AI car for one fixed step. gapToPlayer is the signed distance
  // (metres along the track) from this car to the player: positive means
  // the AI is ahead. Returns the input object stepCar wants.
  function driveAI(car, track, gapToPlayer, dt) {
    var spec = car.spec;
    var skill = spec.skill != null ? spec.skill : 1;

    // Rubber-band: an AI far ahead eases off, one far behind pushes harder.
    // The band is gentle (0.82x..1.18x) so it reads as a close race, not
    // as cars teleporting. It also raises the car's speed cap, so a car
    // behind can actually catch up on the straights.
    var band = R.clamp(1 - gapToPlayer * 0.0035, 0.82, 1.18);
    car.speedCap = spec.topSpeed * band;

    // Cornering: how tight is the road ahead? Brake early for hairpins.
    var ahead = 26;
    var curv = T.curvatureAhead(track, car.progress, ahead);
    // Target speed from curvature: tight corner -> slow, sweeper -> fast.
    var cornerSpeed = curv > 0.012 ? 16 : curv > 0.006 ? 24 : curv > 0.0025 ? 34 : spec.topSpeed;
    var targetSpeed = Math.min(spec.topSpeed * skill * band, cornerSpeed * band);

    // Lookahead point: steer toward the centreline a little ahead, with a
    // per-driver lateral offset so rivals don't all run one groove.
    var look = T.pointAtDistance(track.points, track.cum, track.length, car.progress + 14);
    var wobble = Math.sin((car.total || 0) * 0.02 + (car.seedPhase || 0)) * (track.width * 0.14);
    var tx = look.x + -Math.sin(look.angle) * wobble;
    var ty = look.y + Math.cos(look.angle) * wobble;
    var want = Math.atan2(ty - car.y, tx - car.x);
    var steer = R.clamp(R.angleDelta(car.angle, want) * 2.4, -1, 1);

    // Throttle when below target, coast/brake when above it.
    var throttle = 0;
    var brake = false;
    if (car.speed < targetSpeed) throttle = 1;
    else if (car.speed > targetSpeed + 6) brake = true;

    // Gentle nudge away from the car directly ahead (avoid trains).
    return { throttle: throttle, brake: brake, steer: steer, handbrake: false };
  }

  // Autopilot for the PLAYER car (used by the test driver and the attract
  // mode): same line-following, full pace, no rubber-band.
  function driveAutopilot(car, track) {
    var spec = car.spec;
    var curv = T.curvatureAhead(track, car.progress, 26);
    var cornerSpeed = curv > 0.012 ? 17 : curv > 0.006 ? 25 : curv > 0.0025 ? 35 : spec.topSpeed;
    var targetSpeed = Math.min(spec.topSpeed, cornerSpeed);
    var look = T.pointAtDistance(track.points, track.cum, track.length, car.progress + 16);
    var want = Math.atan2(look.y - car.y, look.x - car.x);
    var steer = R.clamp(R.angleDelta(car.angle, want) * 2.6, -1, 1);
    var throttle = 0;
    var brake = false;
    if (car.speed < targetSpeed) throttle = 1;
    else if (car.speed > targetSpeed + 6) brake = true;
    return { throttle: throttle, brake: brake, steer: steer, handbrake: false };
  }

  // Full race step for every car: AI inputs, player input, physics, pairwise
  // collisions, stuck recovery. cars[0] is always the player.
  function stepRace(cars, track, playerInput, dt) {
    var player = cars[0];
    var i, j;
    for (i = 1; i < cars.length; i++) {
      var ai = cars[i];
      var gap = ai.total - player.total;
      var input = driveAI(ai, track, gap, dt);
      P.stepCar(ai, track, input, dt);
    }
    P.stepCar(player, track, playerInput, dt);
    for (i = 0; i < cars.length; i++) {
      for (j = i + 1; j < cars.length; j++) {
        P.resolveCarCollision(cars[i], cars[j]);
      }
    }
    for (i = 0; i < cars.length; i++) {
      P.recoverIfStuck(cars[i], track, dt);
    }
  }

  // Race positions: 1st = furthest total progress. Returns an array of
  // positions aligned with cars[] (1-based).
  function racePositions(cars) {
    var order = cars
      .map(function (c, i) {
        return { i: i, total: c.total };
      })
      .sort(function (a, b) {
        return b.total - a.total;
      });
    var pos = new Array(cars.length);
    for (var k = 0; k < order.length; k++) pos[order[k].i] = k + 1;
    return pos;
  }

  SGP.ai = {
    driveAI: driveAI,
    driveAutopilot: driveAutopilot,
    stepRace: stepRace,
    racePositions: racePositions,
  };
})(typeof window !== 'undefined' ? window : globalThis);
