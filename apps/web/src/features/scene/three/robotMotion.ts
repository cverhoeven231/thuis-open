import type { Point, RobotPose } from '@thuis/shared';

/**
 * Moves the 3D robot between the positions the server reports. Live, Home
 * Assistant redraws the robot's map about every 30 seconds while it cleans,
 * with the route driven since; the robot then drives that route at a pace
 * that brings it to the newest position about when the next one is due. So
 * it moves all the time, a little behind the real robot, along its real path.
 */
export class RobotMotion {
  x = 0;
  y = 0;
  heading = 0;
  placed = false;
  private path: Point[] = [];
  private speed = 0.3;
  private finalHeading = 0;
  private lastUpdate = 0;
  /** Seconds between reports, smoothed (live ~30, demo ~1). */
  private interval = 0;

  /** Takes a new report. `now` in seconds. */
  update(pose: RobotPose, now: number): void {
    const points: Point[] = [...(pose.trail ?? []), [pose.x, pose.y]];
    const since = this.lastUpdate ? now - this.lastUpdate : 0;
    this.lastUpdate = now;
    // A long gap is a pause (docked, offline), not the pace of the reports.
    if (since > 0 && since < 75) this.interval = this.interval ? this.interval * 0.6 + since * 0.4 : since;
    this.finalHeading = pose.heading;

    // Still driving the previous leg: carry on along it, then this one.
    const from: Point = this.path.length ? this.path[this.path.length - 1]! : [this.x, this.y];
    const first = points[0]!;
    const far = Math.hypot(first[0] - from[0], first[1] - from[1]) > (pose.trail?.length ? 2 : 4);
    if (!this.placed || (far && !pose.trail?.length)) {
      this.x = pose.x;
      this.y = pose.y;
      this.heading = pose.heading;
      this.path = [];
      this.placed = true;
      return;
    }
    let last = from;
    for (const p of points) {
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.02 || p === points[points.length - 1]) {
        this.path.push(p);
        last = p;
      }
    }
    let length = 0;
    let at: Point = [this.x, this.y];
    for (const p of this.path) {
      length += Math.hypot(p[0] - at[0], p[1] - at[1]);
      at = p;
    }
    // Arrive about when the next report is due; never crawl, never race.
    const due = this.interval || (pose.simulated ? 1 : 30);
    const duration = Math.max(0.6, Math.min(due, 60) * 0.95);
    this.speed = Math.max(0.08, Math.min(1.6, length / duration));
  }

  /** Advances by dt seconds; true while anything changed. */
  step(dt: number): boolean {
    let moved = false;
    let budget = this.speed * dt;
    while (budget > 0 && this.path.length) {
      const [tx, ty] = this.path[0]!;
      const dx = tx - this.x;
      const dy = ty - this.y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-4) this.turnTowards(Math.atan2(dy, dx), dt);
      // Turn on the spot first when the next leg goes another way, as the robot does.
      if (d > 1e-4 && Math.abs(angleDiff(Math.atan2(dy, dx), this.heading)) > 0.6) {
        moved = true;
        break;
      }
      if (d <= budget) {
        this.x = tx;
        this.y = ty;
        this.path.shift();
        budget -= d;
      } else {
        this.x += (dx / d) * budget;
        this.y += (dy / d) * budget;
        budget = 0;
      }
      moved = true;
    }
    if (!this.path.length && Math.abs(angleDiff(this.finalHeading, this.heading)) > 0.01) {
      this.turnTowards(this.finalHeading, dt);
      moved = true;
    }
    return moved;
  }

  get moving(): boolean {
    return this.path.length > 0 || Math.abs(angleDiff(this.finalHeading, this.heading)) > 0.01;
  }

  private turnTowards(target: number, dt: number) {
    const diff = angleDiff(target, this.heading);
    const max = 4 * dt; // rad/s
    this.heading += Math.abs(diff) <= max ? diff : Math.sign(diff) * max;
  }
}

function angleDiff(a: number, b: number): number {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}
