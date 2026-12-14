import { WORLD_SIZE } from "../shared/world.js";

const CELL = 512;
// One cell per asteroid center. Expand lookups by the largest radius so that
// large rocks straddling a cell boundary are found exactly once.
const STRIDE = Math.ceil(WORLD_SIZE / CELL) + 2;

export class AsteroidGrid {
  cells = new Map();
  maxRadius = 0;

  constructor(asteroids) {
    for (const rock of asteroids) {
      this.maxRadius = Math.max(this.maxRadius, rock.radius);
      const key = Math.floor(rock.x / CELL) * STRIDE + Math.floor(rock.y / CELL);
      let bucket = this.cells.get(key);
      if (!bucket) this.cells.set(key, bucket = []);
      bucket.push(rock);
    }
  }

  nearby(point, range, result = []) {
    result.length = 0;
    const reach = range + this.maxRadius;
    const minX = Math.floor((point.x - reach) / CELL);
    const maxX = Math.floor((point.x + reach) / CELL);
    const minY = Math.floor((point.y - reach) / CELL);
    const maxY = Math.floor((point.y + reach) / CELL);
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        const bucket = this.cells.get(x * STRIDE + y);
        if (!bucket) continue;
        for (const rock of bucket) {
          if ((point.x - rock.x) ** 2 + (point.y - rock.y) ** 2 <= (range + rock.radius) ** 2) {
            result.push(rock);
          }
        }
      }
    }
    return result;
  }
}
