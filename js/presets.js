/*
 * TabatAle - Ready-made workouts
 * Fixed setups the user can open, change and save under their own name.
 * They do not count toward the 10 saved workouts. Written in the v2 format (see workout-v2.js).
 */
(function (root) {
  "use strict";

  var V2 = typeof module !== "undefined" && module.exports ? require("./workout-v2.js") : root.WorkoutV2;

  /** A ready-made workout, written in the v2 format. */
  function make(w) {
    w.v = 2;
    return { id: "preset-" + w.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name: w.name, cfg: V2.toCfg(w).cfg, w: w };
  }
  function iv(work, rest, rounds, more) {
    var b = { type: "interval", work: work, rest: rest, rounds: rounds, loops: 1 };
    Object.keys(more || {}).forEach(function (k) { b[k] = more[k]; });
    return b;
  }

  var PRESETS = [
    make({ name: "Classic Tabata", prep: 10, cool: null, blocks: [iv(20, 10, 8)] }),
    make({ name: "Beginner", prep: 10, cool: null, blocks: [iv(20, 40, 6)] }),
    make({ name: "HIIT 30/30", prep: 10, cool: null, blocks: [iv(30, 30, 10)] }),
    make({ name: "Endurance", prep: 10, cool: null, blocks: [iv(40, 20, 8)] }),
    make({ name: "Core blast", prep: 10, cool: 60, blocks: [iv(45, 15, 6)] }),
    make({ name: "EMOM 10", prep: 10, cool: null, blocks: [{ type: "emom", every: 60, rounds: 10 }] }),
    make({ name: "AMRAP 12", prep: 10, cool: null, blocks: [{ type: "amrap", dur: 720 }] }),
    make({ name: "Circuit", prep: 10, cool: null, blocks: [
      iv(40, 20, 4, { name: "Squats" }),
      iv(40, 20, 4, { name: "Push-ups", restBefore: 30 }),
      iv(30, 30, 4, { name: "Burpees", restBefore: 30 })
    ] })
  ];

  var API = {
    list: function () { return PRESETS.slice(); },
    get: function (id) { for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i]; return null; },
    search: function (fold, text) {
      var q = fold(text);
      if (!q) return PRESETS.slice();
      return PRESETS.filter(function (p) { return fold(p.name).indexOf(q) >= 0; });
    }
  };

  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.Presets = API;
})(this);
