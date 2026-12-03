// Sound: tiny WebAudio synth — engine hum that follows speed, skid hiss,
// countdown beeps and a finish fanfare. No audio files, no network.
// Everything is created lazily on the first user gesture (browser rule).

(function (root) {
  var SGP = root.SGP || (root.SGP = {});

  function makeAudio() {
    var ctx = null;
    var engineOsc = null;
    var engineGain = null;
    var skidGain = null;
    var muted = false;

    function ensure() {
      if (ctx) {
        if (ctx.state === 'suspended') ctx.resume();
        return true;
      }
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      // Engine: two detuned saws through a low-pass, gain follows throttle.
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 60;
      var osc2 = ctx.createOscillator();
      osc2.type = 'sawtooth';
      osc2.frequency.value = 90;
      var filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(filter);
      osc2.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(ctx.destination);
      engineOsc.start();
      osc2.start();
      // Skid: looped noise buffer, gain 0 until drifting.
      var len = ctx.sampleRate * 0.5;
      var buf = ctx.createBuffer(1, len, ctx.sampleRate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      var noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      var bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1400;
      skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      noise.connect(bp);
      bp.connect(skidGain);
      skidGain.connect(ctx.destination);
      noise.start();
      return true;
    }

    function beep(freq, dur, when, vol) {
      if (!ctx || muted) return;
      var t = ctx.currentTime + (when || 0);
      var o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = freq;
      var g = ctx.createGain();
      g.gain.setValueAtTime(vol || 0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(t);
      o.stop(t + dur + 0.02);
    }

    return {
      unlock: function () {
        ensure();
      },
      setMuted: function (m) {
        muted = m;
        if (engineGain) engineGain.gain.value = 0;
        if (skidGain) skidGain.gain.value = 0;
      },
      isMuted: function () {
        return muted;
      },
      // Call every frame with speed (m/s) and whether the car is drifting.
      update: function (speed, drifting, throttle) {
        if (!ctx || muted) return;
        var rpm = 60 + Math.abs(speed) * 4.2;
        engineOsc.frequency.value = rpm;
        var target = throttle > 0 ? 0.05 + Math.abs(speed) * 0.0011 : 0.015;
        engineGain.gain.setTargetAtTime(Math.min(target, 0.11), ctx.currentTime, 0.08);
        skidGain.gain.setTargetAtTime(drifting ? 0.06 : 0, ctx.currentTime, 0.05);
      },
      countBeep: function (last) {
        beep(last ? 880 : 440, 0.14, 0, 0.14);
      },
      goBeep: function () {
        beep(880, 0.1, 0, 0.14);
        beep(1320, 0.28, 0.1, 0.14);
      },
      finishJingle: function () {
        beep(523, 0.16, 0, 0.14);
        beep(659, 0.16, 0.16, 0.14);
        beep(784, 0.16, 0.32, 0.14);
        beep(1047, 0.4, 0.48, 0.16);
      },
      bump: function () {
        beep(140, 0.08, 0, 0.1);
      },
    };
  }

  SGP.audio = { makeAudio: makeAudio };
})(typeof window !== 'undefined' ? window : globalThis);
