/*
 * TabatAle - Saved workouts
 * Up to 10 Tabata setups, each with a name, kept on this device only.
 * The store takes a storage object (localStorage in the app, a fake one in tests).
 * Since 2.0 the workouts are kept in the v2 format (key ".v2"). The 1.x list (".v1") is read once,
 * copied to ".v2" and then left untouched, so going back to 1.8 still finds it.
 */
(function (root) {
  "use strict";

  var V2 = typeof module !== "undefined" && module.exports ? require("./workout-v2.js") : root.WorkoutV2;
  var KEY = "tabatale.workouts.v2";
  var OLD_KEY = "tabatale.workouts.v1";
  var MAX = 10;
  var NAME_MAX = 30;

  /** Lower case, no accents, single spaces: used to compare and search names. */
  function fold(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  }

  function cleanName(s) {
    return String(s || "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
  }

  function WorkoutStore(storage, clock) {
    this.storage = storage;
    this.clock = clock || function () { return Date.now(); };
    this.items = this._read();
  }

  function parse(raw) {
    try { var list = raw ? JSON.parse(raw) : null; return Array.isArray(list) ? list : null; }
    catch (e) { return null; }
  }

  WorkoutStore.prototype._read = function () {
    var st = this.storage;
    var get = function (k) { try { return st ? st.getItem(k) : null; } catch (e) { return null; } };
    var list = parse(get(KEY));
    if (list) {
      return list.filter(function (it) { return it && typeof it.id === "string" && it.w && typeof it.w === "object"; }).slice(0, MAX).map(function (it) {
        var out = V2.toCfg(it.w);
        return { id: it.id, name: out.name || "Workout", cfg: out.cfg, createdAt: it.createdAt, usedAt: it.usedAt };
      });
    }
    // first start of 2.0: take over the 1.x list
    var old = (parse(get(OLD_KEY)) || []).filter(function (w) { return w && typeof w.id === "string" && typeof w.name === "string" && w.cfg; }).slice(0, MAX);
    this.items = old.map(function (w) { return { id: w.id, name: w.name, cfg: V2.toCfg(V2.fromCfg(w.name, w.cfg)).cfg, createdAt: w.createdAt, usedAt: w.usedAt }; });
    if (this.items.length) this._write();
    return this.items;
  };

  WorkoutStore.prototype._write = function () {
    var list = this.items.map(function (w) { return { id: w.id, w: V2.fromCfg(w.name, w.cfg), createdAt: w.createdAt, usedAt: w.usedAt }; });
    try { if (this.storage) this.storage.setItem(KEY, JSON.stringify(list)); return true; }
    catch (e) { return false; }
  };

  WorkoutStore.prototype.count = function () { return this.items.length; };
  WorkoutStore.prototype.isFull = function () { return this.items.length >= MAX; };

  WorkoutStore.prototype.get = function (id) {
    for (var i = 0; i < this.items.length; i++) if (this.items[i].id === id) return this.items[i];
    return null;
  };

  WorkoutStore.prototype.findByName = function (name) {
    var f = fold(name);
    for (var i = 0; i < this.items.length; i++) if (fold(this.items[i].name) === f) return this.items[i];
    return null;
  };

  /** Most recently used (or saved) first. */
  WorkoutStore.prototype.list = function () {
    return this.items.slice().sort(function (a, b) { return (b.usedAt || 0) - (a.usedAt || 0); });
  };

  /** Workouts whose name contains the text, ignoring case and accents. */
  WorkoutStore.prototype.search = function (text) {
    var q = fold(text);
    var all = this.list();
    if (!q) return all;
    return all.filter(function (w) { return fold(w.name).indexOf(q) >= 0; });
  };

  /**
   * Saves a setup under a name.
   * Returns { ok: true, workout } or { ok: false, error: "empty" | "exists" | "full", existing? }.
   * With replace: true, a workout with the same name is overwritten.
   */
  WorkoutStore.prototype.save = function (name, cfg, opts) {
    opts = opts || {};
    var n = cleanName(name);
    if (!n) return { ok: false, error: "empty" };
    var existing = this.findByName(n);
    var now = this.clock();
    if (existing) {
      if (!opts.replace) return { ok: false, error: "exists", existing: existing };
      existing.name = n;
      existing.cfg = JSON.parse(JSON.stringify(cfg));
      existing.usedAt = now;
      this._write();
      return { ok: true, workout: existing };
    }
    if (this.isFull()) return { ok: false, error: "full" };
    var w = {
      id: "w" + now.toString(36) + Math.random().toString(36).slice(2, 7),
      name: n,
      cfg: JSON.parse(JSON.stringify(cfg)),
      createdAt: now,
      usedAt: now
    };
    this.items.push(w);
    this._write();
    return { ok: true, workout: w };
  };

  /** Renames. Returns { ok } or { ok: false, error: "empty" | "exists" | "missing" }. */
  WorkoutStore.prototype.rename = function (id, name) {
    var w = this.get(id);
    if (!w) return { ok: false, error: "missing" };
    var n = cleanName(name);
    if (!n) return { ok: false, error: "empty" };
    var other = this.findByName(n);
    if (other && other.id !== id) return { ok: false, error: "exists", existing: other };
    w.name = n;
    this._write();
    return { ok: true, workout: w };
  };

  WorkoutStore.prototype.remove = function (id) {
    var before = this.items.length;
    this.items = this.items.filter(function (w) { return w.id !== id; });
    this._write();
    return this.items.length < before;
  };

  WorkoutStore.prototype.markUsed = function (id) {
    var w = this.get(id);
    if (!w) return;
    w.usedAt = this.clock();
    this._write();
  };

  WorkoutStore.MAX = MAX;
  WorkoutStore.KEY = KEY;
  WorkoutStore.OLD_KEY = OLD_KEY;
  WorkoutStore.NAME_MAX = NAME_MAX;
  WorkoutStore.fold = fold;

  if (typeof module !== "undefined" && module.exports) module.exports = WorkoutStore;
  else root.WorkoutStore = WorkoutStore;
})(this);
