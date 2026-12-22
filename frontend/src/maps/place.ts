// Placing a catalogue tile on the map: walls on a chosen edge (high or
// low), multi-cell objects as all their parts, everything else in its slot.
import { inBounds, place, type MapData, type Slot } from './model';
import { slotFor, tileById, type TileDef } from './tiles';

export interface PlaceOpts {
  wallSlot?: 'wallN' | 'wallW';
  low?: boolean;
}

/** offset (du,dv) turned by rot quarter turns, matching Pen's rotation */
export function turn(du: number, dv: number, rot: number): [number, number] {
  let a = du;
  let b = dv;
  for (let i = 0; i < ((rot % 4) + 4) % 4; i++) [a, b] = [-b, a];
  return [a, b];
}

export function placeTile(m: MapData, def: TileDef, at: { x: number; y: number; z: number }, rot: number, o: PlaceOpts): MapData {
  if (def.parts?.length) {
    const cells = def.parts.map((p) => {
      const [dx, dy] = turn(p.du, p.dv, rot);
      return { x: at.x + dx, y: at.y + dy, z: at.z, slot: 'object' as Slot, tile: p.tile, rot };
    });
    // all or nothing: half a car is worse than no car
    if (!cells.every((c) => inBounds(m, c.x, c.y, c.z, c.slot) && tileById(c.tile))) return m;
    return cells.reduce((acc, c) => place(acc, c), m);
  }
  if (def.slot === 'wall') {
    return place(m, { ...at, slot: o.wallSlot ?? 'wallN', tile: def.id, rot, ...(o.low ? { low: true } : {}) });
  }
  return place(m, { ...at, slot: slotFor(def, 'wallN'), tile: def.id, rot });
}
