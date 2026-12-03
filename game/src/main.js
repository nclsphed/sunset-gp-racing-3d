// Boot: fail loudly (naming the missing file) instead of a black screen
// when the vendored Three.js library or WebGL is unavailable.

(function () {
  function fatal(msg) {
    var box = document.getElementById('fatal');
    if (box) {
      box.style.display = 'flex';
      box.textContent = msg;
    }
    document.title = 'Sunset Grand Prix 3D — failed to load';
  }

  function boot() {
    if (typeof THREE === 'undefined') {
      fatal('Missing file: game/vendor/three.min.js — the 3D library did not load. Re-extract the game folder with its vendor/ folder intact.');
      return;
    }
    try {
      var test = document.createElement('canvas').getContext('webgl');
      if (!test) {
        fatal('WebGL is not available in this browser. Sunset Grand Prix 3D needs WebGL — try desktop Chrome.');
        return;
      }
    } catch (e) {
      fatal('WebGL is not available in this browser. Sunset Grand Prix 3D needs WebGL — try desktop Chrome.');
      return;
    }
    var canvas = document.getElementById('gl');
    var params = new URLSearchParams(window.location.search);
    var game = window.SGP.game.createGame(canvas, {
      autopilot: params.get('auto') === '1',
    });
    game.boot();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
