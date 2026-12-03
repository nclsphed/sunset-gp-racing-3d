// 3D rendering: Three.js r149 (vendored UMD global THREE). Chase camera,
// track ribbon mesh, themed decorations, distinct car silhouettes, skid
// marks + smoke, name sprites. No network, no textures from disk — every
// texture is a canvas painted at runtime.

(function (root) {
  var SGP = root.SGP || (root.SGP = {});
  var R = SGP.rng;

  function makeGroundTexture(theme) {
    var c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    var g = c.getContext('2d');
    g.fillStyle = '#' + theme.ground.toString(16).padStart(6, '0');
    g.fillRect(0, 0, 256, 256);
    var rng = R.mulberry32(7);
    g.fillStyle = '#' + theme.groundAlt.toString(16).padStart(6, '0');
    for (var i = 0; i < 90; i++) {
      g.globalAlpha = 0.25 + rng() * 0.3;
      var r = 8 + rng() * 26;
      g.beginPath();
      g.arc(rng() * 256, rng() * 256, r, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(24, 24);
    return tex;
  }

  function makeCheckerTexture() {
    var c = document.createElement('canvas');
    c.width = 64;
    c.height = 32;
    var g = c.getContext('2d');
    for (var y = 0; y < 2; y++) {
      for (var x = 0; x < 8; x++) {
        g.fillStyle = (x + y) % 2 === 0 ? '#111111' : '#f5f5f5';
        g.fillRect(x * 8, y * 16, 8, 16);
      }
    }
    return new THREE.CanvasTexture(c);
  }

  function makeDashTexture() {
    var c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    var g = c.getContext('2d');
    g.clearRect(0, 0, 16, 16);
    // Dash varies along U (the ribbon's length): a vertical bar in the tile.
    g.fillStyle = '#f2ede0';
    g.fillRect(0, 0, 9, 16);
    return new THREE.CanvasTexture(c);
  }

  function makeSmokeTexture() {
    var c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(230,230,230,0.85)');
    grad.addColorStop(1, 'rgba(230,230,230,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  function makeNameSprite(text, colorCss) {
    var c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    var g = c.getContext('2d');
    g.fillStyle = 'rgba(10,10,14,0.72)';
    g.beginPath();
    g.roundRect(28, 6, 200, 52, 12);
    g.fill();
    g.fillStyle = colorCss;
    g.font = 'bold 34px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 128, 34);
    var tex = new THREE.CanvasTexture(c);
    var mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    var sp = new THREE.Sprite(mat);
    sp.scale.set(4.2, 1.05, 1);
    return sp;
  }

  // Build a flat ribbon along the centreline: vertices left/right of each
  // sample, triangle strip. y is the lift above the ground. uvScale maps
  // the U coordinate to metres (centre line: 1/14 so a dash tile is 14 m).
  function ribbonGeometry(track, halfW, y, uvScale) {
    var pts = track.points;
    var n = pts.length;
    var pos = new Float32Array(n * 2 * 3);
    var uv = new Float32Array(n * 2 * 2);
    var idx = [];
    for (var i = 0; i < n; i++) {
      var a = track.tangent[i];
      var nx = -Math.sin(a);
      var ny = Math.cos(a);
      var p = pts[i];
      pos[(i * 2) * 3] = p.x + nx * halfW;
      pos[(i * 2) * 3 + 1] = y;
      pos[(i * 2) * 3 + 2] = p.y + ny * halfW;
      pos[(i * 2 + 1) * 3] = p.x - nx * halfW;
      pos[(i * 2 + 1) * 3 + 1] = y;
      pos[(i * 2 + 1) * 3 + 2] = p.y - ny * halfW;
      var u = uvScale ? track.cum[i] * uvScale : i;
      uv[(i * 2) * 2] = u;
      uv[(i * 2) * 2 + 1] = 0;
      uv[(i * 2 + 1) * 2] = u;
      uv[(i * 2 + 1) * 2 + 1] = 1;
      var j = (i + 1) % n;
      idx.push(i * 2, j * 2, i * 2 + 1, j * 2, j * 2 + 1, i * 2 + 1);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  // A car's 3D body: boxes with a distinct silhouette per shape.
  function buildCarMesh(spec, name, isPlayer) {
    var group = new THREE.Group();
    var bodyMat = new THREE.MeshPhongMaterial({ color: spec.color, shininess: 70 });
    var darkMat = new THREE.MeshPhongMaterial({ color: spec.dark, shininess: 30 });
    var glassMat = new THREE.MeshPhongMaterial({ color: spec.glass, shininess: 120 });
    var tyreMat = new THREE.MeshPhongMaterial({ color: 0x141414, shininess: 10 });

    function box(w, h, d, x, y, z, mat) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      group.add(m);
      return m;
    }

    var len = 4.4;
    if (spec.shape === 'coupe') {
      box(len, 0.55, 2.0, 0, 0.5, 0, bodyMat); // low long body
      box(1.3, 0.38, 1.7, 1.55, 0.42, 0, bodyMat); // nose
      box(2.0, 0.5, 1.7, -0.35, 0.98, 0, glassMat); // sleek cabin
      box(0.18, 0.08, 1.9, -2.05, 1.02, 0, darkMat); // spoiler blade
      box(0.1, 0.3, 0.12, -2.0, 0.82, -0.7, darkMat); // struts
      box(0.1, 0.3, 0.12, -2.0, 0.82, 0.7, darkMat);
    } else if (spec.shape === 'rally') {
      box(len, 0.62, 2.0, 0, 0.54, 0, bodyMat); // boxy body
      box(1.1, 0.42, 1.75, 1.6, 0.46, 0, bodyMat); // nose
      box(2.1, 0.62, 1.75, -0.25, 1.1, 0, glassMat); // tall cabin
      box(1.7, 0.22, 1.3, -0.25, 1.5, 0, darkMat); // roof box
      box(0.5, 0.3, 0.5, 1.9, 0.75, 0, darkMat); // bull bar hint
    } else {
      box(3.9, 0.6, 2.0, -0.1, 0.52, 0, bodyMat); // short hatch body
      box(1.0, 0.4, 1.7, 1.55, 0.44, 0, bodyMat); // nose
      box(2.2, 0.78, 1.78, -0.35, 1.14, 0, glassMat); // tall cabin
      box(0.16, 0.07, 1.85, -2.0, 0.95, 0, darkMat); // small spoiler
    }
    // Wheels.
    var wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.36, 14);
    var wheelPos = [[1.45, 0.95], [1.45, -0.95], [-1.45, 0.95], [-1.45, -0.95]];
    for (var w = 0; w < 4; w++) {
      var wheel = new THREE.Mesh(wheelGeo, tyreMat);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(wheelPos[w][0], 0.42, wheelPos[w][1]);
      group.add(wheel);
    }
    // Headlights + taillights (emissive so they read at dusk).
    var headMat = new THREE.MeshBasicMaterial({ color: 0xfff6c9 });
    var tailMat = new THREE.MeshBasicMaterial({ color: 0xff2222 });
    box(0.08, 0.16, 0.34, 2.21, 0.55, -0.62, headMat);
    box(0.08, 0.16, 0.34, 2.21, 0.55, 0.62, headMat);
    box(0.08, 0.14, 0.4, -2.21, 0.58, -0.6, tailMat);
    box(0.08, 0.14, 0.4, -2.21, 0.58, 0.6, tailMat);
    // Fake blob shadow under the car.
    var shadow = new THREE.Mesh(
      new THREE.CircleGeometry(2.6, 20),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    shadow.scale.set(1, 0.55, 1);
    group.add(shadow);
    // Name tag floating above AI cars, YOU marker above the player.
    var tag = makeNameSprite(isPlayer ? 'YOU' : name, isPlayer ? '#ffd166' : (spec.colorCss || '#ffffff'));
    tag.position.y = 2.7;
    group.add(tag);
    group.userData.tag = tag;
    return group;
  }

  function makeRenderer(canvas) {
    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false });
    renderer.setPixelRatio(1);
    renderer.setSize(1280, 720, false);
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(62, 1280 / 720, 0.1, 1500);
    var hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 0.85);
    scene.add(hemi);
    var sun = new THREE.DirectionalLight(0xffffff, 1.05);
    sun.position.set(120, 180, 60);
    scene.add(sun);

    var smokeTex = makeSmokeTexture();
    var skids = []; // {mesh, life}
    var smokes = []; // {sprite, life}
    var skidGeo = new THREE.PlaneGeometry(2.6, 0.4);
    var skidMat = new THREE.MeshBasicMaterial({ color: 0x0a0a0a, transparent: true, opacity: 0.7, depthWrite: false });
    var trackGroup = null;
    var camPos = new THREE.Vector3(0, 8, -14);
    var camLook = new THREE.Vector3(0, 0, 0);

    function loadTrack(track) {
      if (trackGroup) {
        scene.remove(trackGroup);
      }
      trackGroup = new THREE.Group();
      var theme = track.theme;
      scene.background = new THREE.Color(theme.sky);
      scene.fog = new THREE.Fog(theme.fog, 160, 720);
      hemi.color.setHex(0xffffff);
      hemi.groundColor.setHex(theme.ground);
      sun.color.setHex(theme.sun);

      // Ground.
      var ground = new THREE.Mesh(
        new THREE.PlaneGeometry(1400, 1400),
        new THREE.MeshLambertMaterial({ map: makeGroundTexture(theme) })
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.set((track.bounds.minX + track.bounds.maxX) / 2, -0.06, (track.bounds.minY + track.bounds.maxY) / 2);
      trackGroup.add(ground);
      // Sea beside the coast track.
      if (theme.sea != null) {
        var sea = new THREE.Mesh(
          new THREE.PlaneGeometry(420, 420),
          new THREE.MeshLambertMaterial({ color: theme.sea })
        );
        sea.rotation.x = -Math.PI / 2;
        sea.position.set(track.bounds.maxX + 200, -0.03, (track.bounds.minY + track.bounds.maxY) / 2);
        trackGroup.add(sea);
      }

      var halfW = track.width / 2;
      // Asphalt ribbon.
      var asphalt = new THREE.Mesh(
        ribbonGeometry(track, halfW, 0),
        new THREE.MeshLambertMaterial({ color: theme.asphalt })
      );
      trackGroup.add(asphalt);
      // Edge lines.
      var edgeMat = new THREE.MeshBasicMaterial({ color: theme.edge });
      var leftEdge = new THREE.Mesh(ribbonGeometry(track, halfW - 0.5, 0.015), edgeMat);
      var rightEdge = new THREE.Mesh(ribbonGeometry(track, halfW - 0.5, 0.015), edgeMat);
      // Offset the two edge ribbons: rebuild with shifted half-widths by
      // scaling the ribbon vertices is complex; instead use two thin ribbons
      // made from the same geometry but scaled outward/inward via position is
      // wrong — so build dedicated thin ribbons:
      trackGroup.remove(leftEdge);
      trackGroup.remove(rightEdge);
      function thinRibbon(offset, width, y, mat) {
        var pts = track.points;
        var n = pts.length;
        var pos = new Float32Array(n * 2 * 3);
        var idx = [];
        for (var i = 0; i < n; i++) {
          var a = track.tangent[i];
          var nx = -Math.sin(a);
          var ny = Math.cos(a);
          var p = pts[i];
          var o1 = offset - width / 2;
          var o2 = offset + width / 2;
          pos[(i * 2) * 3] = p.x + nx * o1;
          pos[(i * 2) * 3 + 1] = y;
          pos[(i * 2) * 3 + 2] = p.y + ny * o1;
          pos[(i * 2 + 1) * 3] = p.x + nx * o2;
          pos[(i * 2 + 1) * 3 + 1] = y;
          pos[(i * 2 + 1) * 3 + 2] = p.y + ny * o2;
          var j = (i + 1) % n;
          idx.push(i * 2, j * 2, i * 2 + 1, j * 2, j * 2 + 1, i * 2 + 1);
        }
        var geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        return new THREE.Mesh(geo, mat);
      }
      trackGroup.add(thinRibbon(-halfW + 0.55, 0.5, 0.015, edgeMat));
      trackGroup.add(thinRibbon(halfW - 0.55, 0.5, 0.015, edgeMat));
      // Dashed centre line: one dash tile per 14 m of track.
      var dashTex = makeDashTexture();
      dashTex.wrapS = THREE.RepeatWrapping;
      var dashMat = new THREE.MeshBasicMaterial({ map: dashTex, transparent: true });
      var centre = new THREE.Mesh(ribbonGeometry(track, 0.35, 0.02, 1 / 14), dashMat);
      trackGroup.add(centre);
      // Start / finish checker line across the track at distance 0.
      var p0 = SGP.tracks.pointAtDistance(track.points, track.cum, track.length, 0);
      var checker = new THREE.Mesh(
        new THREE.PlaneGeometry(track.width, 3),
        new THREE.MeshBasicMaterial({ map: makeCheckerTexture() })
      );
      checker.rotation.x = -Math.PI / 2;
      checker.rotation.z = -p0.angle;
      checker.position.set(p0.x, 0.03, p0.y);
      trackGroup.add(checker);

      // Curbs: alternating red/white blocks on both edges at tight corners.
      // They sit fully on the asphalt (inset from the edge) so they never
      // hang off the track like floating bricks.
      var curbRed = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.18, 0.9), new THREE.MeshLambertMaterial({ color: theme.curbA }), 400);
      var curbWhite = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.18, 0.9), new THREE.MeshLambertMaterial({ color: theme.curbB }), 400);
      var m4 = new THREE.Matrix4();
      var q = new THREE.Quaternion();
      var eul = new THREE.Euler();
      var sc = new THREE.Vector3(1, 1, 1);
      var nr = 0, nw = 0;
      for (var s = 0; s < track.points.length; s += 6) {
        if (track.curvature[s] < 0.004) continue;
        var pt = track.points[s];
        var ta = track.tangent[s];
        var nnx = -Math.sin(ta);
        var nny = Math.cos(ta);
        for (var side = -1; side <= 1; side += 2) {
          var cx = pt.x + nnx * (halfW - 0.45) * side;
          var cz = pt.y + nny * (halfW - 0.45) * side;
          eul.set(0, -ta, 0);
          q.setFromEuler(eul);
          m4.compose(new THREE.Vector3(cx, 0.09, cz), q, sc);
          if ((s / 6) % 2 === 0) {
            if (nr < 400) curbRed.setMatrixAt(nr++, m4);
          } else {
            if (nw < 400) curbWhite.setMatrixAt(nw++, m4);
          }
        }
      }
      curbRed.count = nr;
      curbWhite.count = nw;
      curbRed.instanceMatrix.needsUpdate = true;
      curbWhite.instanceMatrix.needsUpdate = true;
      trackGroup.add(curbRed);
      trackGroup.add(curbWhite);

      // Decorations, instanced per kind for speed.
      addDecorations(trackGroup, track);
      scene.add(trackGroup);
    }

    function addDecorations(group, track) {
      var byKind = {};
      track.decorations.forEach(function (d) {
        (byKind[d.kind] = byKind[d.kind] || []).push(d);
      });
      var m4 = new THREE.Matrix4();
      var q = new THREE.Quaternion();
      var eul = new THREE.Euler();
      function instanced(geo, mat, list, scaleFn) {
        if (!list || list.length === 0) return;
        var mesh = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach(function (d, i) {
          eul.set(0, d.rot, 0);
          q.setFromEuler(eul);
          var s = scaleFn ? scaleFn(d) : d.size;
          m4.compose(new THREE.Vector3(d.x, 0, d.y), q, new THREE.Vector3(s, s, s));
          mesh.setMatrixAt(i, m4);
        });
        mesh.instanceMatrix.needsUpdate = true;
        group.add(mesh);
      }
      var palmTrunk = new THREE.CylinderGeometry(0.35, 0.5, 5, 6);
      var palmTop = new THREE.ConeGeometry(2.6, 3.2, 7);
      var pineTrunk = new THREE.CylinderGeometry(0.4, 0.55, 2.5, 6);
      var pineTop = new THREE.ConeGeometry(2.4, 6, 7);
      var rockGeo = new THREE.DodecahedronGeometry(1.6, 0);
      var umbPole = new THREE.CylinderGeometry(0.12, 0.12, 3, 5);
      var umbTop = new THREE.ConeGeometry(2.2, 1.4, 8);
      var bldGeo = new THREE.BoxGeometry(9, 18, 9);
      var lampPole = new THREE.CylinderGeometry(0.14, 0.14, 6, 5);
      var lampTop = new THREE.SphereGeometry(0.55, 8, 6);
      var billGeo = new THREE.BoxGeometry(6, 3.4, 0.4);
      var trunkMat = new THREE.MeshLambertMaterial({ color: 0x8a5a33 });
      var palmMat = new THREE.MeshLambertMaterial({ color: 0x2f9e44 });
      var pineMat = new THREE.MeshLambertMaterial({ color: 0x1f6b34 });
      var rockMat = new THREE.MeshLambertMaterial({ color: 0x8d8d8d });
      var umbMat = new THREE.MeshLambertMaterial({ color: 0xe8590c });
      var bldMat = new THREE.MeshLambertMaterial({ color: 0x3a4358 });
      var bldMat2 = new THREE.MeshLambertMaterial({ color: 0x4a3a5e });
      var lampMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
      var lampGlow = new THREE.MeshBasicMaterial({ color: 0xffe9a8 });
      var billMat = new THREE.MeshLambertMaterial({ color: 0x22d3ee });

      // Palms: trunk + canopy (canopy lifted so it sits on the trunk).
      instanced(palmTrunk, trunkMat, byKind.palm);
      if (byKind.palm) {
        var tops = new THREE.InstancedMesh(palmTop, palmMat, byKind.palm.length);
        byKind.palm.forEach(function (d, i) {
          eul.set(0, d.rot, 0);
          q.setFromEuler(eul);
          m4.compose(new THREE.Vector3(d.x, 5.6 * d.size, d.y), q, new THREE.Vector3(d.size, d.size, d.size));
          tops.setMatrixAt(i, m4);
        });
        tops.instanceMatrix.needsUpdate = true;
        group.add(tops);
      }
      instanced(pineTrunk, trunkMat, byKind.pine);
      if (byKind.pine) {
        var pines = new THREE.InstancedMesh(pineTop, pineMat, byKind.pine.length);
        byKind.pine.forEach(function (d, i) {
          eul.set(0, d.rot, 0);
          q.setFromEuler(eul);
          m4.compose(new THREE.Vector3(d.x, 4.2 * d.size, d.y), q, new THREE.Vector3(d.size, d.size, d.size));
          pines.setMatrixAt(i, m4);
        });
        pines.instanceMatrix.needsUpdate = true;
        group.add(pines);
      }
      instanced(rockGeo, rockMat, byKind.rock, function (d) { return d.size * 1.4; });
      instanced(umbPole, trunkMat, byKind.umbrella);
      if (byKind.umbrella) {
        var umbs = new THREE.InstancedMesh(umbTop, umbMat, byKind.umbrella.length);
        byKind.umbrella.forEach(function (d, i) {
          eul.set(0, d.rot, 0);
          q.setFromEuler(eul);
          m4.compose(new THREE.Vector3(d.x, 3.2 * d.size, d.y), q, new THREE.Vector3(d.size, d.size, d.size));
          umbs.setMatrixAt(i, m4);
        });
        umbs.instanceMatrix.needsUpdate = true;
        group.add(umbs);
      }
      // Snow peaks for alpine.
      instanced(new THREE.ConeGeometry(3.2, 5, 6), new THREE.MeshLambertMaterial({ color: 0xf2f5f7 }), byKind.snow, function (d) { return d.size * 1.6; });
      // Buildings: two colour variants, split by index.
      if (byKind.building) {
        var bA = byKind.building.filter(function (_, i) { return i % 2 === 0; });
        var bB = byKind.building.filter(function (_, i) { return i % 2 === 1; });
        instanced(bldGeo, bldMat, bA, function (d) { return d.size * (0.8 + (d.rot % 0.5)); });
        instanced(bldGeo, bldMat2, bB, function (d) { return d.size * (0.8 + (d.rot % 0.5)); });
      }
      instanced(lampPole, lampMat, byKind.lamp);
      if (byKind.lamp) {
        var lamps = new THREE.InstancedMesh(lampTop, lampGlow, byKind.lamp.length);
        byKind.lamp.forEach(function (d, i) {
          eul.set(0, d.rot, 0);
          q.setFromEuler(eul);
          m4.compose(new THREE.Vector3(d.x, 6.1 * d.size, d.y), q, new THREE.Vector3(d.size, d.size, d.size));
          lamps.setMatrixAt(i, m4);
        });
        lamps.instanceMatrix.needsUpdate = true;
        group.add(lamps);
      }
      instanced(billGeo, billMat, byKind.billboard);
    }

    function addCarMesh(spec, name, isPlayer) {
      var mesh = buildCarMesh(spec, name, isPlayer);
      scene.add(mesh);
      return mesh;
    }

    function updateCarMesh(mesh, car) {
      mesh.position.set(car.x, 0, car.y);
      mesh.rotation.y = -car.angle;
      // Lean into corners a touch, pitch a touch under braking feel.
      mesh.rotation.z = -car.lateralSpeed * 0.012;
      // Name tags scale with distance so a rival right behind the camera
      // does not fill the frame with its tag.
      var tag = mesh.userData.tag;
      if (tag) {
        var d = camera.position.distanceTo(mesh.position);
        var s = Math.max(0.5, Math.min(1.3, d / 14));
        tag.scale.set(4.2 * s, 1.05 * s, 1);
      }
    }

    // Chase camera: behind and above the car, lerped; FOV widens with
    // speed; a small time-based wobble shakes it on scrapes and drifts.
    function updateCamera(car, dt, t, shakeAmp) {
      camera.clearViewOffset();
      var fx = Math.cos(car.angle);
      var fz = Math.sin(car.angle);
      var wantPos = new THREE.Vector3(car.x - fx * 11.5, 5.2, car.y - fz * 11.5);
      var k = 1 - Math.exp(-5.5 * dt);
      camPos.lerp(wantPos, k);
      var wantLook = new THREE.Vector3(car.x + fx * 9, 1.1, car.y + fz * 9);
      camLook.lerp(wantLook, 1 - Math.exp(-7 * dt));
      var shake = shakeAmp || 0;
      camera.position.set(
        camPos.x + Math.sin(t * 47) * shake,
        camPos.y + Math.sin(t * 53 + 1.3) * shake * 0.7,
        camPos.z + Math.cos(t * 41) * shake
      );
      camera.lookAt(camLook);
      var speedFrac = Math.min(Math.abs(car.speed) / 50, 1);
      var wantFov = 62 + speedFrac * 10;
      if (Math.abs(camera.fov - wantFov) > 0.05) {
        camera.fov += (wantFov - camera.fov) * Math.min(1, dt * 4);
        camera.updateProjectionMatrix();
      }
    }

    // Slow orbit around a parked car (menu car preview). The view offset
    // shifts the car to the right of the frame, clear of the menu panel.
    function orbitCamera(car, t) {
      var a = t * 0.45;
      camera.position.set(car.x + Math.cos(a) * 9, 3.4, car.y + Math.sin(a) * 9);
      camera.lookAt(car.x, 1, car.y);
      camera.setViewOffset(1280, 720, -330, 0, 1280, 720);
      if (Math.abs(camera.fov - 55) > 0.05) {
        camera.fov = 55;
        camera.updateProjectionMatrix();
      }
    }

    function spawnSkid(x, y, angle) {
      if (skids.length > 140) {
        var old = skids.shift();
        scene.remove(old.mesh);
      }
      var mesh = new THREE.Mesh(skidGeo, skidMat.clone());
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = -angle;
      mesh.position.set(x, 0.04, y);
      scene.add(mesh);
      skids.push({ mesh: mesh, life: 3.5 });
    }

    function spawnSmoke(x, y) {
      if (smokes.length > 46) {
        var oldS = smokes.shift();
        scene.remove(oldS.sprite);
      }
      var mat = new THREE.SpriteMaterial({ map: smokeTex, transparent: true, opacity: 0.5, depthWrite: false });
      var sp = new THREE.Sprite(mat);
      sp.position.set(x, 0.7, y);
      sp.scale.set(1.4, 1.4, 1);
      scene.add(sp);
      smokes.push({ sprite: sp, life: 0.85 });
    }

    function updateEffects(dt) {
      for (var i = skids.length - 1; i >= 0; i--) {
        skids[i].life -= dt;
        if (skids[i].life <= 0) {
          scene.remove(skids[i].mesh);
          skids.splice(i, 1);
        } else if (skids[i].life < 1) {
          skids[i].mesh.material.opacity = 0.55 * skids[i].life;
        }
      }
      for (var j = smokes.length - 1; j >= 0; j--) {
        var s = smokes[j];
        s.life -= dt;
        if (s.life <= 0) {
          scene.remove(s.sprite);
          smokes.splice(j, 1);
        } else {
          s.sprite.position.y += dt * 1.6;
          var sc = 1.4 + (0.85 - s.life) * 3.2;
          s.sprite.scale.set(sc, sc, 1);
          s.sprite.material.opacity = 0.5 * (s.life / 0.85);
        }
      }
    }

    function render() {
      renderer.render(scene, camera);
    }

    function snapCamera(car) {
      camera.clearViewOffset();
      var fx = Math.cos(car.angle);
      var fz = Math.sin(car.angle);
      camPos.set(car.x - fx * 11.5, 5.2, car.y - fz * 11.5);
      camLook.set(car.x + fx * 9, 1.1, car.y + fz * 9);
      camera.position.copy(camPos);
      camera.lookAt(camLook);
    }

    return {
      renderer: renderer,
      scene: scene,
      camera: camera,
      loadTrack: loadTrack,
      addCarMesh: addCarMesh,
      updateCarMesh: updateCarMesh,
      updateCamera: updateCamera,
      orbitCamera: orbitCamera,
      snapCamera: snapCamera,
      spawnSkid: spawnSkid,
      spawnSmoke: spawnSmoke,
      updateEffects: updateEffects,
      debugCounts: function () {
        var all = [];
        for (var i = 0; i < skids.length; i++) {
          var m = skids[i].mesh;
          all.push([+m.position.x.toFixed(1), +m.position.z.toFixed(1), +m.material.opacity.toFixed(2)]);
        }
        return { skidsVisible: skids.length, smokeVisible: smokes.length, allSkids: all };
      },
      render: render,
    };
  }

  SGP.render3d = { makeRenderer: makeRenderer, buildCarMesh: buildCarMesh };
})(typeof window !== 'undefined' ? window : globalThis);
