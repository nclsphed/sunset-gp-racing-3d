// Keyboard input: arrows / WASD to drive, Space to drift, P pause,
// M mute, R reset to track, Enter to confirm. One key, one job.

(function (root) {
  var SGP = root.SGP || (root.SGP = {});

  var KEYMAP = {
    ArrowUp: 'up',
    KeyW: 'up',
    ArrowDown: 'down',
    KeyS: 'down',
    ArrowLeft: 'left',
    KeyA: 'left',
    ArrowRight: 'right',
    KeyD: 'right',
    Space: 'drift',
    KeyP: 'pause',
    KeyM: 'mute',
    KeyR: 'reset',
    Enter: 'confirm',
    Escape: 'escape',
  };

  function makeInput() {
    var state = {
      up: false,
      down: false,
      left: false,
      right: false,
      drift: false,
      // Edge-triggered actions (consumed once by the game loop).
      pressedPause: false,
      pressedMute: false,
      pressedReset: false,
      pressedConfirm: false,
      pressedEscape: false,
    };
    function onKeyDown(e) {
      var action = KEYMAP[e.code];
      if (!action) return;
      if (action === 'up' || action === 'down' || action === 'left' || action === 'right' || action === 'drift') {
        state[action] = true;
      } else if (action === 'pause') state.pressedPause = true;
      else if (action === 'mute') state.pressedMute = true;
      else if (action === 'reset') state.pressedReset = true;
      else if (action === 'confirm') state.pressedConfirm = true;
      else if (action === 'escape') state.pressedEscape = true;
      if (e.code === 'Space' || e.code.indexOf('Arrow') === 0) e.preventDefault();
    }
    function onKeyUp(e) {
      var action = KEYMAP[e.code];
      if (!action) return;
      if (action === 'up' || action === 'down' || action === 'left' || action === 'right' || action === 'drift') {
        state[action] = false;
      }
    }
    function attach() {
      root.addEventListener('keydown', onKeyDown);
      root.addEventListener('keyup', onKeyUp);
    }
    function detach() {
      root.removeEventListener('keydown', onKeyDown);
      root.removeEventListener('keyup', onKeyUp);
    }
    // Driving input for one fixed step, from held keys.
    function driveInput() {
      return {
        throttle: state.up ? 1 : 0,
        brake: state.down,
        steer: (state.left ? -1 : 0) + (state.right ? 1 : 0),
        handbrake: state.drift,
      };
    }
    // Take and clear the edge-triggered flags.
    function consumeEdges() {
      var edges = {
        pause: state.pressedPause,
        mute: state.pressedMute,
        reset: state.pressedReset,
        confirm: state.pressedConfirm,
        escape: state.pressedEscape,
      };
      state.pressedPause = false;
      state.pressedMute = false;
      state.pressedReset = false;
      state.pressedConfirm = false;
      state.pressedEscape = false;
      return edges;
    }
    return {
      state: state,
      attach: attach,
      detach: detach,
      driveInput: driveInput,
      consumeEdges: consumeEdges,
    };
  }

  SGP.input = { makeInput: makeInput };
})(typeof window !== 'undefined' ? window : globalThis);
