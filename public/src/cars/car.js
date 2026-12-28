/** Meters, seconds and radians. */
export const LENGTH = 4.4;
export const WIDTH = 1.9;
export const TOP_SPEED = 14;

const WHEELBASE = 2.7;
const MOST_STEERING = 0.6;
/** Turning the wheel from one side to the other takes about half a second. */
const STEERING_SPEED = 2.4;
const ACCELERATION = 4;
const BRAKES = 9;
/** Tires hold the car in a bend up to this sideways acceleration. Beyond it, the car slides wide. */
const GRIP = 6;

/** A car that can only do what a real one could: roll, steer, speed up and brake. */
export class Car {
  /**
   * @param {number} x
   * @param {number} y
   * @param {number} heading
   */
  constructor(x, y, heading) {
    this.x = x;
    this.y = y;
    this.heading = heading;
    this.speed = 0;
    /** The angle of the front wheels. Positive is left. */
    this.steering = 0;
    /** How much the tires are sliding, from 0. */
    this.slide = 0;
  }

  /**
   * @param {number} wheel from -1, all the way right, to 1, all the way left
   * @param {number} pedal from -1, full brake, to 1, full throttle
   * @param {number} seconds
   */
  move(wheel, pedal, seconds) {
    const wanted = wheel * MOST_STEERING - this.steering;
    const reach = STEERING_SPEED * seconds;
    this.steering += Math.min(reach, Math.max(-reach, wanted));

    const push = pedal > 0 ? pedal * ACCELERATION * (1 - this.speed / TOP_SPEED) : pedal * BRAKES;
    this.speed = Math.max(0, this.speed + (push - 0.05 * this.speed) * seconds);

    const wantedTurn = (this.speed * Math.tan(this.steering)) / WHEELBASE;
    const mostTurn = GRIP / Math.max(this.speed, 0.1);
    const turn = Math.min(mostTurn, Math.max(-mostTurn, wantedTurn));
    this.slide = Math.max(0, Math.abs(wantedTurn) - mostTurn);

    const middle = this.heading + (turn * seconds) / 2;
    this.x += Math.cos(middle) * this.speed * seconds;
    this.y += Math.sin(middle) * this.speed * seconds;
    this.heading += turn * seconds;
  }

  /**
   * How far the worst corner of the car is beyond the edge of the road.
   *
   * @param {import("../roads/surface.js").Surface} surface
   */
  overhang(surface) {
    const cos = Math.cos(this.heading);
    const sin = Math.sin(this.heading);
    let worst = Number.NEGATIVE_INFINITY;
    for (const along of [LENGTH / 2 - 0.2, 0.2 - LENGTH / 2]) {
      for (const across of [WIDTH / 2, -WIDTH / 2]) {
        const x = this.x + cos * along - sin * across;
        const y = this.y + sin * along + cos * across;
        worst = Math.max(worst, surface.at(x, y));
      }
    }
    return worst;
  }

  /**
   * True when a wheel drops into a pothole. Brushing its edge is fine.
   *
   * @param {{ x: number, y: number, radius: number }} hole
   */
  drivesOver(hole) {
    const dx = hole.x - this.x;
    const dy = hole.y - this.y;
    if (dx * dx + dy * dy > 9) return false;
    const cos = Math.cos(this.heading);
    const sin = Math.sin(this.heading);
    const across = Math.abs(dy * cos - dx * sin);
    return Math.abs(dx * cos + dy * sin) < LENGTH / 2 && across < (WIDTH + hole.radius) / 2;
  }
}

/**
 * True when two cars touch. Each one counts as three discs in a row.
 *
 * @param {{ x: number, y: number, heading: number }} a
 * @param {{ x: number, y: number, heading: number }} b
 */
export function collide(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx * dx + dy * dy > LENGTH * LENGTH) return false;
  const [ax, ay] = [Math.cos(a.heading), Math.sin(a.heading)];
  const [bx, by] = [Math.cos(b.heading), Math.sin(b.heading)];
  for (let i = -1; i <= 1; i++) {
    for (let k = -1; k <= 1; k++) {
      const gapX = dx + (bx * k - ax * i) * DISC_GAP;
      const gapY = dy + (by * k - ay * i) * DISC_GAP;
      if (gapX * gapX + gapY * gapY < 4 * DISC * DISC) return true;
    }
  }
  return false;
}

/** The discs that stand for a car: their radius and the distance between them. */
export const DISC = 0.95;
export const DISC_GAP = 1.25;
