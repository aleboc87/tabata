/*
 * TabatAle - Workout format v2
 * One shape for a workout, used for saving, sharing and (later) the AI:
 *   { v: 2, name, prep: seconds | null, cool: seconds | null, blocks: [ ... ] }
 * Every block looks alike:
 *   interval: { type, name?, work, rest, rounds, loops, loopRest?, restBefore? }
 *   emom:     { type, name?, every, rounds, restBefore? }
 *   amrap:    { type, name?, dur, restBefore? }
 * restBefore is the rest before a block (not used on the first one); loopRest only when loops > 1.
 * The setup form still edits the older flat setup ("cfg"): toCfg / fromCfg convert both ways.
 */
(function (root) {
  "use strict";

  var Plan = typeof module !== "undefined" && module.exports ? require("./tabata-plan.js") : root.TabataPlan;

  function int(v, d) {
    var s = String(v == null ? "" : v).trim();
    return /^\d{1,5}$/.test(s) ? Number(s) : d;
  }

  /** One block of the setup (first or extra) as a v2 block. */
  function blockOf(type, name, src, first) {
    var b = { type: Plan.cleanType(type) };
    var n = Plan.cleanName(name);
    if (n) b.name = n;
    if (b.type === "interval") {
      b.work = int(src.work, 20); b.rest = int(src.rest, 10); b.rounds = int(src.rounds, 8);
      b.loops = int(src.loops, 1);
      if (b.loops > 1) b.loopRest = int(src.between, 0);
    } else if (b.type === "emom") {
      b.every = int(src.every, 60); b.rounds = int(src.rounds, 10);
    } else {
      b.dur = int(first ? src.amrapDur : src.dur, 600);
    }
    if (!first) b.restBefore = int(src.gap, 0);
    return b;
  }

  /** A v2 workout from a name and a setup (the form's cfg). */
  function fromCfg(name, cfg) {
    var c = Plan.normalizeCfg(cfg);
    var w = {
      v: 2,
      name: Plan.cleanName(name),
      prep: c.prep ? int(c.prepDur, 10) : null,
      cool: c.cool ? int(c.coolDur, 120) : null,
      blocks: [blockOf(c.type, c.name1, c, true)]
    };
    c.blocks.forEach(function (b) { w.blocks.push(blockOf(b.type, b.name, b, false)); });
    return w;
  }

  function str(v, d) { return v == null ? d : String(v); }

  /** The setup (cfg) and name for a v2 workout. Unknown or missing values fall back to the defaults. */
  function toCfg(w) {
    w = w && typeof w === "object" ? w : {};
    var D = Plan.DEFAULTS, BD = Plan.BLOCK_DEFAULTS;
    var blocks = Array.isArray(w.blocks) && w.blocks.length ? w.blocks : [{ type: "interval" }];
    var f = blocks[0] && typeof blocks[0] === "object" ? blocks[0] : {};
    var src = {
      prep: w.prep != null, prepDur: str(w.prep, D.prepDur),
      cool: w.cool != null, coolDur: str(w.cool, D.coolDur),
      type: f.type, name1: f.name,
      work: str(f.work, D.work), rest: str(f.rest, D.rest), rounds: str(f.rounds, D.rounds),
      loops: str(f.loops, D.loops), between: str(f.loopRest, D.between),
      every: str(f.every, D.every), amrapDur: str(f.dur, D.amrapDur),
      blocks: blocks.slice(1).map(function (b) {
        b = b && typeof b === "object" ? b : {};
        return {
          type: b.type, name: b.name,
          work: str(b.work, BD.work), rest: str(b.rest, BD.rest), rounds: str(b.rounds, BD.rounds),
          every: str(b.every, BD.every), dur: str(b.dur, BD.dur), gap: str(b.restBefore, BD.gap),
          loops: str(b.loops, BD.loops), between: str(b.loopRest, BD.between)
        };
      })
    };
    return { name: Plan.cleanName(w.name), cfg: Plan.normalizeCfg(src) };
  }

  var REQUIRED = { interval: ["work", "rest", "rounds"], emom: ["every", "rounds"], amrap: ["dur"] };

  /**
   * Strict check of a v2 workout (from a link, or later from the AI).
   * Returns { ok: true, name, cfg } or { ok: false, error }.
   */
  function check(w) {
    if (!w || typeof w !== "object" || w.v !== 2) return { ok: false, error: "format" };
    if (!Array.isArray(w.blocks) || !w.blocks.length) return { ok: false, error: "blocks" };
    if (w.blocks.length > Plan.MAX_BLOCKS) return { ok: false, error: "blocks" };
    var isNum = function (v) { return typeof v === "number" && Math.floor(v) === v && v >= 0; };
    if (w.prep != null && !isNum(w.prep)) return { ok: false, error: "prep" };
    if (w.cool != null && !isNum(w.cool)) return { ok: false, error: "cool" };
    for (var i = 0; i < w.blocks.length; i++) {
      var b = w.blocks[i];
      if (!b || typeof b !== "object" || Plan.TYPES.indexOf(b.type) < 0) return { ok: false, error: "block" + i };
      var need = REQUIRED[b.type].slice();
      ["loops", "loopRest", "restBefore"].forEach(function (k) { if (b[k] != null) need.push(k); });
      for (var j = 0; j < need.length; j++) if (!isNum(b[need[j]])) return { ok: false, error: "block" + i + "." + need[j] };
    }
    var out = toCfg(w);
    if (!Plan.validate(out.cfg).ok) return { ok: false, error: "limits" };
    return { ok: true, name: out.name, cfg: out.cfg };
  }

  var api = { fromCfg: fromCfg, toCfg: toCfg, check: check };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WorkoutV2 = api;
})(this);
