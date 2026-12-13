/** `times` (optional): seconds from the start at each point, for trips whose legs move at different speeds (walk, wait, ride). */
export type ApproachPlan = { points: [number, number][]; startedAt: number; durationSeconds: number; times?: number[] };

export function validApproachPlan(value: unknown): value is ApproachPlan {
  if (!value || typeof value !== 'object') return false;
  const plan = value as ApproachPlan;
  return Number.isFinite(plan.startedAt) && plan.startedAt >= 0
    && Number.isFinite(plan.durationSeconds) && plan.durationSeconds >= 0 && plan.durationSeconds <= 86400
    && Array.isArray(plan.points) && plan.points.length >= 2 && plan.points.length <= 4096
    && plan.points.every((point) => Array.isArray(point) && point.length === 2 && point.every((n) => Number.isFinite(n) && Math.abs(n) <= 1_000_000))
    && (plan.times === undefined || (Array.isArray(plan.times) && plan.times.length === plan.points.length && plan.times[0] === 0
      && plan.times.every((t, i) => Number.isFinite(t) && (i === 0 || t >= plan.times![i - 1]))
      && Math.abs(plan.times[plan.times.length - 1] - plan.durationSeconds) < 1));
}

const routes = new WeakMap<ApproachPlan, { lengths: number[]; metres: number }>();
function routeLength(plan: ApproachPlan) {
  let route = routes.get(plan);
  if (!route) {
    const lengths = plan.points.slice(1).map((point, i) => Math.hypot(point[0] - plan.points[i][0], point[1] - plan.points[i][1]));
    route = { lengths, metres: lengths.reduce((sum, length) => sum + length, 0) };
    routes.set(plan, route);
  }
  return route;
}

export function createApproachPlan(points: [number, number][], seconds?: number, now = Date.now(), times?: number[]): ApproachPlan {
  const plan: ApproachPlan = { points: points.map((point) => [...point] as [number, number]), startedAt: now, durationSeconds: seconds ?? 0 };
  if (times) { plan.times = [...times]; plan.durationSeconds = times[times.length - 1]; }
  if (!validApproachPlan(plan)) throw new Error('No valid approach route is available.');
  if (!times) plan.durationSeconds = seconds ?? routeLength(plan).metres / 1.35;
  if (!validApproachPlan(plan)) throw new Error('No valid approach time is available.');
  return plan;
}

/** Wall-clock progress stays consistent across tabs, reloads and background throttling. */
export function approachAt(plan: ApproachPlan, now = Date.now()) {
  const { lengths, metres } = routeLength(plan);
  const elapsed = Math.max(0, (now - plan.startedAt) / 1000);
  if (plan.times) {
    // Timed legs: find the segment the clock is in; waiting at a stop holds position.
    const { times, points } = plan;
    const t = Math.min(elapsed, plan.durationSeconds);
    let i = 0;
    while (i < times.length - 2 && t >= times[i + 1]) i++;
    const span = times[i + 1] - times[i];
    const fraction = span > 0 ? Math.min(1, Math.max(0, (t - times[i]) / span)) : 1;
    const from = points[i], to = points[i + 1];
    let done = 0;
    for (let k = 0; k < i; k++) done += lengths[k];
    done += lengths[i] * fraction;
    const arrived = elapsed >= plan.durationSeconds;
    return { position: [from[0] + (to[0] - from[0]) * fraction, from[1] + (to[1] - from[1]) * fraction] as [number, number],
      secondsRemaining: Math.max(0, plan.durationSeconds - elapsed), metresRemaining: arrived ? 0 : Math.max(0, metres - done), arrived };
  }
  const progress = plan.durationSeconds ? Math.min(1, elapsed / plan.durationSeconds) : 1;
  let remaining = metres * progress;
  let i = 0;
  while (i < lengths.length - 1 && remaining > lengths[i]) remaining -= lengths[i++];
  const fraction = lengths[i] ? Math.min(1, remaining / lengths[i]) : 1;
  const from = plan.points[i], to = plan.points[i + 1];
  return { position: [from[0] + (to[0] - from[0]) * fraction, from[1] + (to[1] - from[1]) * fraction] as [number, number],
    secondsRemaining: Math.max(0, plan.durationSeconds - elapsed), metresRemaining: metres * (1 - progress), arrived: progress === 1 };
}
