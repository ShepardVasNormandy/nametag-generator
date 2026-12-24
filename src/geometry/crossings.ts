import type { Vec2 } from './types';

export type Edge = [from: Vec2, to: Vec2];

const CELLS = 256;
const MAX_CROSSINGS = 200_000;
const NEIGHBOURS = 4;
const MAX_COMPARISONS = 30_000_000;

const side = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
  Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));

export class CrossingBudget {
  private readonly cells: number[][] = Array.from({ length: CELLS * CELLS }, () => []);
  private readonly edges: number[] = [];
  private readonly comparedWith: number[] = [];
  private readonly step: Vec2;
  private crossings = 0;
  private comparisons = 0;

  constructor(private readonly min: Vec2, max: Vec2) {
    this.step = [(max[0] - min[0]) / CELLS || 1, (max[1] - min[1]) / CELLS || 1];
  }

  // Edges next to each other in the list may share a corner, so they never count as crossing.
  accepts(edges: Edge[], weight: number): boolean {
    const touched: number[][] = [];
    const edgesBefore = this.edges.length;
    const crossingsBefore = this.crossings;
    const fits = edges.every(([from, to]) => this.add(from, to, weight, touched));
    if (!fits) {
      for (const cell of touched) cell.pop();
      this.edges.length = edgesBefore;
      this.comparedWith.length = edgesBefore / 4;
      this.crossings = crossingsBefore;
    }
    return fits;
  }

  private add([ax, ay]: Vec2, [bx, by]: Vec2, weight: number, touched: number[][]): boolean {
    if (!Number.isFinite(ax + ay + bx + by)) return false;
    const { edges, comparedWith } = this;
    const id = edges.length / 4;
    edges.push(ax, ay, bx, by);
    comparedWith.push(-1);

    for (const cell of this.cellsAlong(ax, ay, bx, by)) {
      this.comparisons += cell.length + 1;
      if (this.comparisons > MAX_COMPARISONS) return false;
      for (const other of cell) {
        if (comparedWith[other] === id || id - other < NEIGHBOURS) continue;
        comparedWith[other] = id;
        const [cx, cy, dx, dy] = [edges[other * 4], edges[other * 4 + 1], edges[other * 4 + 2], edges[other * 4 + 3]];
        if (side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0
          && side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0) this.crossings += weight;
      }
      if (this.crossings > MAX_CROSSINGS) return false;
      cell.push(id);
      touched.push(cell);
    }
    return true;
  }

  private *cellsAlong(ax: number, ay: number, bx: number, by: number): Generator<number[]> {
    const [left, leftY, right, rightY] = ax <= bx ? [ax, ay, bx, by] : [bx, by, ax, ay];
    const slope = right > left ? (rightY - leftY) / (right - left) : 0;
    const first = this.cellAt(left, 0);
    const last = this.cellAt(right, 0);
    for (let column = first; column <= last; column += 1) {
      const enter = column === first ? leftY : leftY + slope * (this.min[0] + column * this.step[0] - left);
      const leave = column === last ? rightY : leftY + slope * (this.min[0] + (column + 1) * this.step[0] - left);
      const top = this.cellAt(Math.max(enter, leave), 1);
      for (let row = this.cellAt(Math.min(enter, leave), 1); row <= top; row += 1) yield this.cells[column * CELLS + row];
    }
  }

  private cellAt(value: number, axis: 0 | 1): number {
    return Math.min(CELLS - 1, Math.max(0, Math.floor((value - this.min[axis]) / this.step[axis])));
  }
}
