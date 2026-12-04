/*
 * TabatAle - "Describe a workout" proxy (Cloudflare Worker)
 * Receives a short text from the app, asks Claude to turn it into a workout in the v2 format
 * (see js/workout-v2.js) and sends the JSON back. The API key never reaches the app: it is a
 * secret of this Worker (Settings > Variables and Secrets > ANTHROPIC_API_KEY).
 *
 * Optional settings (Variables), nothing to set for the defaults:
 *   ALLOWED_ORIGINS  extra sites, comma separated (the test site *.tabatale-beta*.pages.dev and
 *                    https://aleboc87.github.io are always allowed)
 *   DAILY_LIMIT      requests per IP per day (best effort, default 20)
 * The real cost limit is the monthly spend limit set on the Anthropic Console.
 */

const MODEL = "claude-haiku-5-5";
const MAX_TEXT = 1000;
// the test site on Cloudflare Pages (also its preview addresses) and the published app
const ORIGIN_OK = /^https:\/\/(?:[a-z0-9-]+\.)?tabatale-beta(?:-[a-z0-9]+)?\.pages\.dev$|^https:\/\/aleboc87\.github\.io$/;

const SYSTEM = `You turn a spoken or written description of an interval workout into JSON.
The person may write in Italian or English. Keep exercise names as the person said them (short, max 30 characters).
Workout parts:
- prep: "Get ready" seconds before starting (1-60), or null when the person says there is none. Default 10.
- cool: cool down seconds at the end (1-1800), or null. Default null.
- blocks (1 to 10), in order. Each block is one of:
  - interval: work seconds (1-600), rest seconds (0-600), rounds per loop (1-50), loops (1-20), loopRest seconds between loops (0-600, only when loops > 1). Classic Tabata = 20 s work, 10 s rest, 8 rounds.
  - emom: a new round starts every "every" seconds (10-600, usually 60), rounds (1-50).
  - amrap: one countdown of "dur" seconds (10-3600).
  - restBefore: seconds of rest before the block (0-600). Set 0 on the first block.
Use null for fields a block type does not use.
When something is not said, use the defaults above and mention it in "understood".
"understood" is one short sentence in the language of the person that says what you built, e.g. "Tabata classico: 8 round 20/10, 2 loop con 1 minuto di pausa".
If the text is not a workout description, set workout to null and explain in "understood".`;

const INT_OR_NULL = { anyOf: [{ type: "integer" }, { type: "null" }] };
const STR_OR_NULL = { anyOf: [{ type: "string" }, { type: "null" }] };
const BLOCK = {
  type: "object",
  additionalProperties: false,
  required: ["type", "name", "work", "rest", "rounds", "loops", "loopRest", "every", "dur", "restBefore"],
  properties: {
    type: { type: "string", enum: ["interval", "emom", "amrap"] },
    name: STR_OR_NULL,
    work: INT_OR_NULL, rest: INT_OR_NULL, rounds: INT_OR_NULL, loops: INT_OR_NULL, loopRest: INT_OR_NULL,
    every: INT_OR_NULL, dur: INT_OR_NULL, restBefore: INT_OR_NULL
  }
};
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["understood", "workout"],
  properties: {
    understood: { type: "string" },
    workout: {
      anyOf: [
        { type: "null" },
        {
          type: "object",
          additionalProperties: false,
          required: ["name", "prep", "cool", "blocks"],
          properties: { name: { type: "string" }, prep: INT_OR_NULL, cool: INT_OR_NULL, blocks: { type: "array", items: BLOCK } }
        }
      ]
    }
  }
};

/** Drops the null fields Claude fills in, so the app gets a plain v2 workout. */
function toV2(w) {
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== ""));
  return { v: 2, name: String(w.name || "").slice(0, 30), prep: w.prep, cool: w.cool, blocks: (w.blocks || []).slice(0, 10).map(clean) };
}

const hits = new Map(); // ip|day -> count (per Worker instance: a soft limit)

function cors(origin) {
  return { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" };
}
function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: Object.assign({ "Content-Type": "application/json" }, headers) });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!ORIGIN_OK.test(origin) && !allowed.includes(origin)) return json({ error: "origin" }, 403, {});
    const h = cors(origin);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    if (request.method !== "POST") return json({ error: "method" }, 405, h);

    const ip = request.headers.get("CF-Connecting-IP") || "?";
    const key = ip + "|" + new Date().toISOString().slice(0, 10);
    const n = (hits.get(key) || 0) + 1;
    hits.set(key, n);
    if (n > Number(env.DAILY_LIMIT || 20)) return json({ error: "limit" }, 429, h);

    let text = "";
    try { text = String((await request.json()).text || "").trim(); } catch (e) { /* bad body */ }
    if (!text || text.length > MAX_TEXT) return json({ error: "text" }, 400, h);

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2026-10-21" },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 2000,
        output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
        system: SYSTEM,
        messages: [{ role: "user", content: text }]
      })
    });
    if (!r.ok) {
      // 402/403 or a spend-limit error: the monthly cap was reached
      return json({ error: r.status === 429 ? "busy" : "ai" }, 502, h);
    }
    const msg = await r.json();
    if (msg.stop_reason !== "end_turn") return json({ error: "ai" }, 502, h);
    const block = (msg.content || []).find((b) => b.type === "text");
    let out;
    try { out = JSON.parse(block.text); } catch (e) { return json({ error: "ai" }, 502, h); }
    return json({ understood: out.understood, workout: out.workout ? toV2(out.workout) : null }, 200, h);
  }
};
