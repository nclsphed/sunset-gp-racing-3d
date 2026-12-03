// Car definitions: three player cars that genuinely drive differently, plus
// the AI field. Speeds are m/s in the 3D world (display km/h = m/s * 3.6).
// A 3D silhouette is a body recipe (proportions + spoiler + cabin) so every
// car reads as a different car, not a recoloured copy.

(function (root) {
  var SGP = root.SGP || (root.SGP = {});
  var S = SGP.tracks.SCALE;

  var PLAYER_CARS = [
    {
      id: 'falcon',
      name: 'Falcon GT',
      tag: 'Top speed',
      desc: 'Fastest top speed. Lazy in hairpins.',
      topSpeed: 470 * S,
      accel: 250 * S,
      grip: 8.5,
      turn: 2.55,
      color: 0xe63946,
      colorCss: '#e63946',
      dark: 0x8f1d27,
      glass: 0xbfe3ea,
      shape: 'coupe',
    },
    {
      id: 'terra',
      name: 'Terra Grip',
      tag: 'Grip',
      desc: 'Best grip. Steady in corners.',
      topSpeed: 405 * S,
      accel: 265 * S,
      grip: 11.5,
      turn: 2.9,
      color: 0x2a9d8f,
      colorCss: '#2a9d8f',
      dark: 0x14655c,
      glass: 0xcfe8d8,
      shape: 'rally',
    },
    {
      id: 'spark',
      name: 'Spark Rookie',
      tag: 'Acceleration',
      desc: 'Quickest off the line. Nimble.',
      topSpeed: 385 * S,
      accel: 330 * S,
      grip: 9.5,
      turn: 3.05,
      color: 0xf4c531,
      colorCss: '#f4c531',
      dark: 0xa67c00,
      glass: 0xdcefe8,
      shape: 'hatch',
    },
  ];

  // Five AI rivals: distinct colours, names and base pace (rubber-banding
  // in ai.js keeps the field close around the player either way).
  var AI_DRIVERS = [
    { name: 'VEX', color: 0x7c5cbf, colorCss: '#7c5cbf', dark: 0x4c3480, glass: 0xd8ccf0, topSpeed: 430 * S, accel: 250 * S, grip: 9.0, turn: 2.7, skill: 0.97, shape: 'coupe' },
    { name: 'NOVA', color: 0x118ab2, colorCss: '#118ab2', dark: 0x0a5470, glass: 0xcfe8f2, topSpeed: 420 * S, accel: 255 * S, grip: 9.2, turn: 2.75, skill: 0.95, shape: 'rally' },
    { name: 'ORIN', color: 0xef476f, colorCss: '#ef476f', dark: 0x93253f, glass: 0xf2d3dc, topSpeed: 415 * S, accel: 245 * S, grip: 9.0, turn: 2.7, skill: 0.93, shape: 'hatch' },
    { name: 'JUNO', color: 0x06d6a0, colorCss: '#06d6a0', dark: 0x037a5c, glass: 0xd2f2e8, topSpeed: 410 * S, accel: 260 * S, grip: 9.4, turn: 2.8, skill: 0.91, shape: 'coupe' },
    { name: 'MILO', color: 0xff8500, colorCss: '#ff8500', dark: 0x9c5200, glass: 0xf2e3cc, topSpeed: 405 * S, accel: 250 * S, grip: 9.1, turn: 2.7, skill: 0.89, shape: 'rally' },
  ];

  // Car footprint in metres (length along heading, width across).
  var CAR_LENGTH = 4.4;
  var CAR_WIDTH = 2.0;
  var CAR_RADIUS = 2.1; // collision circle

  // Display speed: m/s -> km/h shown on the HUD.
  function speedKmh(speed) {
    return Math.round(Math.abs(speed) * 3.6);
  }

  SGP.cars = {
    PLAYER_CARS: PLAYER_CARS,
    AI_DRIVERS: AI_DRIVERS,
    CAR_LENGTH: CAR_LENGTH,
    CAR_WIDTH: CAR_WIDTH,
    CAR_RADIUS: CAR_RADIUS,
    speedKmh: speedKmh,
  };
})(typeof window !== 'undefined' ? window : globalThis);
