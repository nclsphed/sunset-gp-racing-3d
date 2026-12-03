// Track definitions: three original circuits. Control points are laid out in
// the same 2D design space as the flat version (so the shapes are proven),
// then scaled to metres at build time. A track is pure data + queries;
// all rendering lives in render3d.js.

(function (root) {
  var SGP = root.SGP || (root.SGP = {});
  var R = SGP.rng;

  // 2D design pixels -> world metres. At this scale a lap runs 45-85 s at
  // the cars' top speeds, and the asphalt is 13-18 m wide.
  var SCALE = 0.12;
  var SAMPLE_STEP = 1.0; // resample the centreline every 1 m

  // Catmull-Rom point on segment p1->p2 (closed loop, p0/p3 wrap).
  function catmullRom(p0, p1, p2, p3, t) {
    var t2 = t * t;
    var t3 = t2 * t;
    return {
      x:
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
      y:
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
    };
  }

  // Walk the closed spline and keep points SAMPLE_STEP apart (in metres).
  // The dense pass subdivides each segment to a quarter of the step so the
  // resample can actually hit the step spacing (a coarse dense pass would
  // leave 4 m chords that facet tight hairpins).
  function resampleLoop(control, step) {
    var n = control.length;
    var dense = [];
    var i, k;
    for (i = 0; i < n; i++) {
      var p0 = control[(i - 1 + n) % n];
      var p1 = control[i];
      var p2 = control[(i + 1) % n];
      var p3 = control[(i + 2) % n];
      var segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      var cuts = Math.max(4, Math.round((segLen / step) * 4));
      for (k = 0; k < cuts; k++) dense.push(catmullRom(p0, p1, p2, p3, k / cuts));
    }
    var out = [dense[0]];
    var acc = 0;
    for (i = 1; i <= dense.length; i++) {
      var a = dense[i - 1];
      var b = dense[i % dense.length];
      acc += Math.hypot(b.x - a.x, b.y - a.y);
      if (acc >= step) {
        out.push(b);
        acc = 0;
      }
    }
    return out;
  }

  var TRACK_DEFS = [
    {
      id: 'coast',
      name: 'Sunset Coast',
      sub: 'Seaside loop · wide sweepers',
      width: 150,
      seed: 101,
      theme: {
        ground: 0xd9b380,
        groundAlt: 0xcfa66e,
        sea: 0x2e6f8e,
        asphalt: 0x3c4148,
        edge: 0xe8e4d8,
        curbA: 0xd33f2e,
        curbB: 0xf2ede0,
        decor: 'palm',
        sky: 0xf7b267,
        fog: 0xf2c184,
        sun: 0xffe0b3,
      },
      control: [
        { x: 620, y: 720 }, { x: 1420, y: 520 }, { x: 2220, y: 620 },
        { x: 2920, y: 920 }, { x: 3120, y: 1520 }, { x: 2720, y: 2120 },
        { x: 1920, y: 2320 }, { x: 1120, y: 2220 }, { x: 520, y: 1720 },
        { x: 460, y: 1120 },
      ],
    },
    {
      id: 'alpine',
      name: 'Alpine Switchbacks',
      sub: 'Mountain climb · tight hairpins',
      width: 112,
      seed: 202,
      theme: {
        ground: 0x3f6b3a,
        groundAlt: 0x356030,
        sea: null,
        asphalt: 0x34383f,
        edge: 0xe8e4d8,
        curbA: 0xe8b93c,
        curbB: 0xf2ede0,
        decor: 'pine',
        sky: 0x9fc3e0,
        fog: 0xa8c8de,
        sun: 0xfff2cc,
      },
      control: [
        { x: 800, y: 620 }, { x: 1800, y: 520 }, { x: 2600, y: 720 },
        { x: 2400, y: 1220 }, { x: 1500, y: 1120 }, { x: 900, y: 1420 },
        { x: 1800, y: 1720 }, { x: 2700, y: 1620 }, { x: 2900, y: 2120 },
        { x: 2000, y: 2320 }, { x: 1000, y: 2120 }, { x: 700, y: 1520 },
      ],
    },
    {
      id: 'city',
      name: 'Neon City',
      sub: 'Street circuit · long straights',
      width: 132,
      seed: 303,
      theme: {
        ground: 0x232936,
        groundAlt: 0x1e2430,
        sea: null,
        asphalt: 0x2e3442,
        edge: 0xffd166,
        curbA: 0x22d3ee,
        curbB: 0xf2ede0,
        decor: 'building',
        sky: 0x7c5cbf,
        fog: 0x5a4a86,
        sun: 0xd9c8ff,
      },
      control: [
        { x: 700, y: 620 }, { x: 2900, y: 620 }, { x: 2900, y: 1120 },
        { x: 2200, y: 1120 }, { x: 2200, y: 1720 }, { x: 2900, y: 1720 },
        { x: 2900, y: 2220 }, { x: 700, y: 2220 }, { x: 700, y: 1620 },
        { x: 1400, y: 1620 }, { x: 1400, y: 1120 }, { x: 700, y: 1120 },
      ],
    },
  ];

  // Build a race-ready track: centreline in metres with cumulative
  // distances, tangents, curvature and seeded decorations.
  function buildTrack(def) {
    var scaled = def.control.map(function (p) {
      return { x: p.x * SCALE, y: p.y * SCALE };
    });
    var pts = resampleLoop(scaled, SAMPLE_STEP);
    var n = pts.length;
    var cum = new Array(n + 1);
    cum[0] = 0;
    var i;
    for (i = 0; i < n; i++) {
      var a = pts[i];
      var b = pts[(i + 1) % n];
      cum[i + 1] = cum[i] + Math.hypot(b.x - a.x, b.y - a.y);
    }
    var length = cum[n];
    var tangent = new Array(n);
    for (i = 0; i < n; i++) {
      var pa = pts[(i - 1 + n) % n];
      var pb = pts[(i + 1) % n];
      tangent[i] = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    }
    // Curvature (rad per metre) from the tangent change over a 5 m window.
    var curvature = new Array(n);
    for (i = 0; i < n; i++) {
      var ahead = tangent[(i + 5) % n];
      var behind = tangent[(i - 5 + n) % n];
      var d = ahead - behind;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      curvature[i] = Math.abs(d) / 10;
    }
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (i = 0; i < n; i++) {
      minX = Math.min(minX, pts[i].x);
      minY = Math.min(minY, pts[i].y);
      maxX = Math.max(maxX, pts[i].x);
      maxY = Math.max(maxY, pts[i].y);
    }
    var track = {
      id: def.id,
      name: def.name,
      sub: def.sub,
      width: def.width * SCALE,
      seed: def.seed,
      theme: def.theme,
      points: pts,
      cum: cum,
      length: length,
      tangent: tangent,
      curvature: curvature,
      bounds: { minX: minX, minY: minY, maxX: maxX, maxY: maxY, w: maxX - minX, h: maxY - minY },
      decorations: makeDecorations(def, pts, cum, length),
    };
    return track;
  }

  // Scatter theme decorations just outside the asphalt, seeded per track.
  function makeDecorations(def, pts, cum, length) {
    var rng = R.mulberry32(def.seed);
    var items = [];
    var kinds = {
      palm: ['palm', 'palm', 'rock', 'umbrella'],
      pine: ['pine', 'pine', 'pine', 'rock', 'snow'],
      building: ['building', 'building', 'lamp', 'billboard'],
    }[def.theme.decor];
    var count = def.id === 'city' ? 80 : 100;
    var widthM = def.width * SCALE;
    for (var i = 0; i < count; i++) {
      var d = rng() * length;
      var side = rng() < 0.5 ? -1 : 1;
      var lateral = widthM / 2 + 7 + rng() * 32;
      var p = pointAtDistance(pts, cum, length, d);
      var nx = -Math.sin(p.angle);
      var ny = Math.cos(p.angle);
      items.push({
        x: p.x + nx * lateral * side,
        y: p.y + ny * lateral * side,
        kind: kinds[Math.floor(rng() * kinds.length)],
        size: R.rangeRandom(rng, 0.8, 1.5),
        rot: rng() * Math.PI * 2,
      });
    }
    return items;
  }

  // Centreline point + heading at a distance along the loop (wraps).
  function pointAtDistance(pts, cum, length, distance) {
    var d = ((distance % length) + length) % length;
    var lo = 0;
    var hi = pts.length;
    while (lo < hi - 1) {
      var mid = (lo + hi) >> 1;
      if (cum[mid] <= d) lo = mid;
      else hi = mid;
    }
    var i = lo;
    var j = (i + 1) % pts.length;
    var segLen = cum[i + 1] - cum[i];
    var t = segLen === 0 ? 0 : (d - cum[i]) / segLen;
    return {
      x: pts[i].x + (pts[j].x - pts[i].x) * t,
      y: pts[i].y + (pts[j].y - pts[i].y) * t,
      angle: Math.atan2(pts[j].y - pts[i].y, pts[j].x - pts[i].x),
      index: i,
      t: t,
    };
  }

  // Nearest centreline sample to (x, y). The hint index keeps the search
  // local; a full scan is the fallback when the car is far off.
  function nearestOnTrack(track, x, y, hintIndex) {
    var pts = track.points;
    var n = pts.length;
    var WINDOW = 70;
    var best = -1;
    var bestDist = Infinity;
    var start = hintIndex == null ? 0 : hintIndex;
    var span = hintIndex == null ? n : WINDOW * 2 + 1;
    var k, i;
    for (k = 0; k < span; k++) {
      i = hintIndex == null ? k : (start - WINDOW + k + n * 2) % n;
      var dx = pts[i].x - x;
      var dy = pts[i].y - y;
      var d2 = dx * dx + dy * dy;
      if (d2 < bestDist) {
        bestDist = d2;
        best = i;
      }
    }
    if (hintIndex != null && bestDist > 48 * 48) {
      for (i = 0; i < n; i++) {
        var dx2 = pts[i].x - x;
        var dy2 = pts[i].y - y;
        var d2b = dx2 * dx2 + dy2 * dy2;
        if (d2b < bestDist) {
          bestDist = d2b;
          best = i;
        }
      }
    }
    // Refine on the two segments next to the best sample.
    i = best;
    var prev = R.pointToSegment(x, y, pts[(i - 1 + n) % n].x, pts[(i - 1 + n) % n].y, pts[i].x, pts[i].y);
    var next = R.pointToSegment(x, y, pts[i].x, pts[i].y, pts[(i + 1) % n].x, pts[(i + 1) % n].y);
    var seg = prev.dist <= next.dist ? prev : next;
    var segIndex = prev.dist <= next.dist ? (i - 1 + n) % n : i;
    var segLen = track.cum[segIndex + 1] - track.cum[segIndex];
    var distance = track.cum[segIndex] + seg.t * segLen;
    // Signed lateral offset: positive = left of the direction of travel.
    var angle = track.tangent[segIndex];
    var lx = seg.x - pts[segIndex].x;
    var ly = seg.y - pts[segIndex].y;
    var lateral = -Math.sin(angle) * lx + Math.cos(angle) * ly;
    return { distance: distance, lateral: lateral, index: best, dist: seg.dist };
  }

  // Curvature (rad/m) a given distance ahead of the car, for AI braking.
  function curvatureAhead(track, distance, ahead) {
    var p = pointAtDistance(track.points, track.cum, track.length, distance + ahead);
    return track.curvature[p.index];
  }

  // Six grid slots behind the start line, staggered two abreast.
  function gridSlots(track) {
    var slots = [];
    for (var row = 0; row < 3; row++) {
      for (var col = 0; col < 2; col++) {
        var d = -5.5 - row * 7.5;
        var p = pointAtDistance(track.points, track.cum, track.length, d);
        var lateral = col === 0 ? -4 : 4;
        var nx = -Math.sin(p.angle);
        var ny = Math.cos(p.angle);
        slots.push({ x: p.x + nx * lateral, y: p.y + ny * lateral, angle: p.angle });
      }
    }
    return slots;
  }

  SGP.tracks = {
    SCALE: SCALE,
    TRACK_DEFS: TRACK_DEFS,
    buildTrack: buildTrack,
    pointAtDistance: pointAtDistance,
    nearestOnTrack: nearestOnTrack,
    curvatureAhead: curvatureAhead,
    gridSlots: gridSlots,
  };
})(typeof window !== 'undefined' ? window : globalThis);
