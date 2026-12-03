// Shared math helpers: seeded RNG plus the small geometry the track and
// physics code needs. Everything here is deterministic — no clock reads.

(function (root) {
  var SGP = root.SGP || (root.SGP = {});

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // Smallest signed angle from a to b, in (-PI, PI].
  function angleDelta(a, b) {
    var d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d <= -Math.PI) d += Math.PI * 2;
    return d;
  }

  // Deterministic PRNG (mulberry32). One stream per seed keeps decorations,
  // AI jitter and grids reproducible across runs.
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function rangeRandom(rng, lo, hi) {
    return lo + rng() * (hi - lo);
  }

  function pickRandom(rng, arr) {
    return arr[Math.floor(rng() * arr.length)];
  }

  // Closest point on segment AB to P, with the along-segment fraction t.
  function pointToSegment(px, py, ax, ay, bx, by) {
    var dx = bx - ax;
    var dy = by - ay;
    var len2 = dx * dx + dy * dy;
    var t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
    t = clamp(t, 0, 1);
    var x = ax + dx * t;
    var y = ay + dy * t;
    return { x: x, y: y, t: t, dist: Math.hypot(px - x, py - y) };
  }

  SGP.rng = {
    clamp: clamp,
    lerp: lerp,
    angleDelta: angleDelta,
    mulberry32: mulberry32,
    rangeRandom: rangeRandom,
    pickRandom: pickRandom,
    pointToSegment: pointToSegment,
  };
})(typeof window !== 'undefined' ? window : globalThis);
