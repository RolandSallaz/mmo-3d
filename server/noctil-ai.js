import { VARIANTS } from "../shared/frontier.js";
import { CRYONITE, ICE, FROST_HEART } from "../shared/cryonite.js";
import { NOCTIL_HATCHLING, NOCTIL_MATRIARCH } from "../shared/noctils.js";

const AGGRO_RANGE = 440;
const PURSUIT_RANGE = 550;
const LEASH = 600;
const PATROL_RADIUS = 85;
const AWAKE_RANGE = 850;
const TURN_OPTIONS = [0, .55, -.55, 1.1, -1.1, 1.65, -1.65, 2.2, -2.2];
const SLIME_RANGE = 220;
const MATRIARCH_RANGE = 290;
const SIGHT_CLEARANCE = 4;
const LOOKAHEAD = 82;
const TURN_CLEARANCE = 7;
const TURN_SPEED = 3;
const FIRE_ARC = .28;
const PROFILES = [
  { distance: 92, strafe: .38, speed: 108, windup: .48, recovery: 1.85 },
  { distance: 150, strafe: .92, speed: 96, windup: .62, recovery: 1.65 },
  { distance: 183, strafe: .57, speed: 87, windup: .75, recovery: 1.45 },
];
const FROST_PROFILE = { distance: 230, strafe: .42, speed: 64, windup: .98, recovery: 3.2 };
const CRYONITE_PROFILE = { distance: 170, strafe: .42, speed: 57, windup: ICE.windup, recovery: ICE.recovery };
const MATRIARCH_PROFILE = { distance: 220, strafe: .4, speed: 73, windup: .95, recovery: 2.2 };
const HATCHLING_PROFILE = { distance: 80, strafe: .6, speed: 130, windup: .55, recovery: 2.4 };

export function createNoctilBrain(x, y, index, kind, sector) {
  const profile = kind === FROST_HEART ? FROST_PROFILE : kind === CRYONITE ? CRYONITE_PROFILE : kind === NOCTIL_MATRIARCH || VARIANTS[kind]?.boss ? MATRIARCH_PROFILE
    : kind === NOCTIL_HATCHLING || VARIANTS[kind]?.species === "vespid" ? HATCHLING_PROFILE : PROFILES[index % PROFILES.length];
  return { x, y, phase: index * 2.4, turn: index % 2 ? 1 : -1, target: undefined,
    sector, obstacles: [], profile, windup: 0, recovery: 0 };
}

function hasLineOfSight(alien, ship, obstacles) {
  const dx = ship.x - alien.x;
  const dy = ship.y - alien.y;
  const lengthSquared = dx * dx + dy * dy || 1;
  return !obstacles.some((rock) => {
    const ox = rock.x - alien.x;
    const oy = rock.y - alien.y;
    const t = Math.max(0, Math.min(1, (ox * dx + oy * dy) / lengthSquared));
    return Math.hypot(ox - dx * t, oy - dy * t) < rock.radius + SIGHT_CLEARANCE;
  });
}

function headingDelta(from, to) {
  const delta = to - from;
  return Math.atan2(Math.sin(delta), Math.cos(delta));
}

export function advanceNoctil(alien, brain, pilots, asteroidGrid, seconds) {
  const boss = VARIANTS[alien.kind]?.boss || alien.kind === NOCTIL_MATRIARCH || alien.kind === FROST_HEART;
  const detection = boss ? 900 : LEASH;
  const leash = alien.kind === FROST_HEART ? 200 : alien.kind === CRYONITE ? 210 : detection;
  const pursuitRange = boss ? 840 : PURSUIT_RANGE;
  let awake = false;
  let closest;
  let nearest = alien.kind === CRYONITE ? 300 : boss ? 700 : AGGRO_RANGE;
  let locked;
  for (const pilot of pilots) {
    const { ship } = pilot;
    const homeDistanceSquared = (ship.x - brain.x) ** 2 + (ship.y - brain.y) ** 2;
    if (homeDistanceSquared > Math.max(AWAKE_RANGE, detection + 120) ** 2) continue;
    awake = true;
    if (homeDistanceSquared > detection ** 2) continue;
    const distance = Math.hypot(ship.x - alien.x, ship.y - alien.y);
    if (pilot.id === brain.target && distance < pursuitRange) locked = pilot;
    if (distance >= nearest) continue;
    closest = pilot;
    nearest = distance;
  }
  const target = locked ?? closest;
  if (brain.target !== target?.id) brain.windup = 0;
  brain.target = target?.id;
  brain.recovery = Math.max(0, brain.recovery - seconds);
  alien.charging = false;

  let x = brain.x;
  let y = brain.y;
  let speed = 54;
  if (!awake && Math.hypot(alien.x - x, alien.y - y) < 4) return;
  const fireRange = boss ? MATRIARCH_RANGE : SLIME_RANGE;
  const steeringRange = LOOKAHEAD + alien.radius + TURN_CLEARANCE;
  const obstacles = asteroidGrid.nearby(alien, Math.max(fireRange + SIGHT_CLEARANCE, steeringRange), brain.obstacles);
  if (target) {
    const dx = target.ship.x - alien.x;
    const dy = target.ship.y - alien.y;
    const distance = Math.hypot(dx, dy);
    const clear = distance < fireRange && hasLineOfSight(alien, target.ship, obstacles);
    const { profile } = brain;
    if (clear && !brain.recovery && !alien.summoning) {
      brain.windup += seconds;
      if (brain.windup >= profile.windup && Math.abs(headingDelta(alien.heading, Math.atan2(dx, -dy))) <= FIRE_ARC) {
        brain.windup = 0;
        brain.recovery = profile.recovery;
        brain.turn *= -1;
        return target;
      }
      alien.charging = true;
      x = target.ship.x;
      y = target.ship.y;
      speed = 32;
    } else {
      if (brain.windup) {
        brain.windup = 0;
        brain.recovery = .35;
      }
      const desired = !alien.kind && alien.hp <= alien.maxHp * .3 ? 200 : profile.distance;
      const forward = distance ? Math.max(-.85, Math.min(1, (distance - desired) / 82)) / distance : 0;
      const strafe = distance ? brain.turn * (clear ? profile.strafe : distance < 235 ? 1 : .12) / distance : 0;
      x = alien.x + (dx * forward - dy * strafe) * 120;
      y = alien.y + (dy * forward + dx * strafe) * 120;
      speed = distance > 190 ? profile.speed : profile.speed * .72;
    }
  } else if (awake) {
    brain.phase += seconds * .44;
    x += Math.cos(brain.phase) * PATROL_RADIUS;
    y += Math.sin(brain.phase) * PATROL_RADIUS;
  }
  const homeDistance = Math.hypot(x - brain.x, y - brain.y);
  if (homeDistance > leash) {
    x = brain.x + (x - brain.x) * leash / homeDistance;
    y = brain.y + (y - brain.y) * leash / homeDistance;
  }
  const distance = Math.hypot(x - alien.x, y - alien.y);
  if (distance < 1) return;
  const direction = Math.atan2(x - alien.x, alien.y - y);
  const turnLimit = TURN_SPEED * seconds;
  const wouldHit = (dx, dy, length) => obstacles.some((rock) => {
    const ox = rock.x - alien.x;
    const oy = rock.y - alien.y;
    const projection = ox * dx + oy * dy;
    if (projection <= 0) return false;
    const t = Math.min(length, projection);
    return Math.hypot(ox - dx * t, oy - dy * t) < rock.radius + alien.radius + TURN_CLEARANCE;
  });
  let escapeTurn;
  for (const offset of TURN_OPTIONS) {
    const heading = direction + offset;
    if (wouldHit(Math.sin(heading), -Math.cos(heading), Math.min(distance, LOOKAHEAD))) continue;
    const turn = headingDelta(alien.heading, heading);
    const steering = Math.max(-turnLimit, Math.min(turnLimit, turn));
    escapeTurn ??= steering;
    const step = Math.min(distance, speed * seconds * (.42 + .58 * Math.cos(turn / 2) ** 2));
    const midHeading = alien.heading + steering / 2;
    const dx = Math.sin(midHeading);
    const dy = -Math.cos(midHeading);
    if (wouldHit(dx, dy, step)) continue;
    const nextX = alien.x + dx * step;
    const nextY = alien.y + dy * step;
    if (Math.hypot(nextX - brain.x, nextY - brain.y) > leash + 1) continue;
    alien.x = nextX;
    alien.y = nextY;
    alien.heading += steering;
    return;
  }
  // Reorient only if an obstacle or the patrol boundary blocks the next step.
  if (escapeTurn !== undefined) alien.heading += escapeTurn;
}
