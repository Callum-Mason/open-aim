import { pathBlocked } from "./drill.js";

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// A lightweight player-style route generator. It uses the replay for movement pace, then
// searches the map's real walkable and solid geometry for cover/peek pairs. The result is a
// new editable patrol route; the game still runs its normal rank-based shooter behavior.
export function generatePlayerLikeRoute(drill, map, bot, samples = []) {
  if (!map || typeof map.blocksSight !== "function" || typeof map.standAt !== "function") return null;
  const start = { x: bot.x, y: bot.y || 0, z: bot.z };
  const target = drill.start;
  const levels = (x, z) => map.levelsAt(x, z);
  const floorPoint = (x, z, nearY = start.y) => {
    const ys = map.standAt(x, z);
    if (!ys.length) return null;
    const y = ys.reduce((best, v) => Math.abs(v - nearY) < Math.abs(best - nearY) ? v : best, ys[0]);
    return { x: Math.round(x * 10) / 10, y, z: Math.round(z * 10) / 10 };
  };
  const clearPath = (a, b) => !pathBlocked(drill, levels, a, b);
  const hidden = (p) => map.blocksSight({ x: p.x, y: p.y + 1.35, z: p.z }, { x: target.x, y: (target.y || 0) + 1.35, z: target.z });
  const seesTarget = (p) => !map.blocksSight({ x: p.x, y: p.y + 1.35, z: p.z }, { x: target.x, y: (target.y || 0) + 1.35, z: target.z });

  const coverPoints = [];
  // Sample the nearby playable floor. The line-of-sight test finds genuine map geometry
  // between a candidate and the player's start, while pathBlocked rejects walls and gaps.
  for (let dx = -10; dx <= 10; dx += 1.5) for (let dz = -10; dz <= 10; dz += 1.5) {
    if (Math.hypot(dx, dz) > 11) continue;
    const p = floorPoint(start.x + dx, start.z + dz);
    if (!p || !clearPath(start, p) || !hidden(p)) continue;
    coverPoints.push(p);
  }

  const pairs = [];
  for (const cover of coverPoints) {
    for (const radius of [1.2, 2]) for (let i = 0; i < 8; i++) {
      const angle = Math.PI * 2 * i / 8;
      const peek = floorPoint(cover.x + Math.cos(angle) * radius, cover.z + Math.sin(angle) * radius, cover.y);
      if (!peek || distance(cover, peek) < 0.7 || !clearPath(cover, peek) || !seesTarget(peek)) continue;
      pairs.push({ cover, peek, reach: distance(start, cover) });
    }
  }
  if (!pairs.length) {
    // Some arenas have sparse collision metadata. Still make a fresh, walkable route there;
    // the map-aware cover search above is preferred whenever it finds usable cover.
    const route = [];
    for (let attempt = 0; attempt < 60 && route.length < 3; attempt++) {
      const angle = Math.random() * Math.PI * 2, radius = 2.5 + Math.random() * 5.5;
      const p = floorPoint(start.x + Math.cos(angle) * radius, start.z + Math.sin(angle) * radius);
      const previous = route.length ? route[route.length - 1] : start;
      if (!p || distance(previous, p) < 2 || !clearPath(previous, p) || (route.length && !clearPath(p, start))) continue;
      route.push({ ...p, wait: 0.5 + Math.random() });
    }
    if (route.length < 2 || !clearPath(route[route.length - 1], route[0])) return null;
    return { move: "patrol", route, track: null, speed: "run", speedScale: 1, aiMovement: "generated-route-v1" };
  }

  const route = [];
  let cursor = start, firstCover = null;
  const used = [];
  for (let i = 0; i < 3; i++) {
    const available = pairs.filter((p) => distance(p.cover, cursor) > 0.4 &&
      !used.some((q) => distance(q.cover, p.cover) < 2.5) && clearPath(cursor, p.cover) &&
      (i === 0 || clearPath(p.peek, firstCover)));
    if (!available.length) break;
    // Favor cover changes with a few metres of travel; pick among nearby scores so each
    // generated drill gets a slightly different route instead of the same shortest path.
    available.sort((a, b) => Math.abs(distance(cursor, a.cover) - 5) - Math.abs(distance(cursor, b.cover) - 5));
    const chosen = available[Math.floor(Math.random() * Math.min(8, available.length))];
    if (!firstCover) firstCover = chosen.cover;
    used.push(chosen);
    route.push({ ...chosen.cover, wait: 0.7 + Math.random() * 0.9 }, { ...chosen.peek, wait: 0.25 + Math.random() * 0.55 });
    cursor = chosen.peek;
  }
  if (route.length < 2 || !clearPath(route[route.length - 1], route[0])) return null;

  const seconds = Math.max(0.25, ((samples.at(-1)?.time_ms || 0) - (samples[0]?.time_ms || 0)) / 1000);
  let moved = 0, jumps = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    moved += Math.hypot(b.x - a.x, b.z - a.z);
    if (b.y - a.y > 0.28) jumps++;
  }
  const pace = clamp((moved / seconds) / 5.4, 0.78, 1.12);
  const result = {
    move: "patrol", route, track: null, speed: pace < 0.9 ? "walk" : "run", speedScale: pace,
    crouchRandom: true, crouchStill: true, crouchMin: 0.5, crouchMax: 1.1,
    crouchGapMin: 2.2, crouchGapMax: 4.5,
    aiMovement: "cover-route-v1",
  };
  if (jumps / Math.max(1, samples.length - 1) > 0.012) Object.assign(result, { jump: true, jumpMin: 3, jumpMax: 6 });
  return result;
}
