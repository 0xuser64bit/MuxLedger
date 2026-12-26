import {
  IN_WINDOW,
  pack,
  randomSource,
  REFUNDING,
  RESTLESS,
  ROLLING,
  SETTLING,
  shuffle,
  SPOT_SIZE,
  STILL,
  WHITE,
  type GrainRect,
  type GrainStage,
} from './grains';

/** How the money left the contract, in grains. The three add up to all of it. */
export interface Exits {
  readonly settled: number;
  readonly refunded: number;
  readonly kept: number;
  /** The invoice that was overpaid. The refund takes its last grains. */
  readonly refundedInvoice: number;
}

/** Where the page wants its money. Rectangles are relative to the scene. */
export interface StageRects {
  readonly bars: readonly GrainRect[];
  readonly recorded: GrainRect;
  readonly held: GrainRect;
  readonly pile: GrainRect;
  readonly accounts: GrainRect;
  readonly contract: GrainRect;
  readonly kept: GrainRect;
  readonly rail: GrainRect;
}

/** Points inside the letters of an address, on an even grid. */
export interface Lettering {
  /** The part that every address shares. */
  readonly shared: readonly GrainPoint[];
  /** The part that differs, for each invoice. */
  readonly own: readonly (readonly GrainPoint[])[];
  readonly size: number;
}

interface GrainPoint {
  readonly x: number;
  readonly y: number;
}

/** In the accounts picture. */
const ACCOUNTS = { columns: 6, rows: 4 };
/** Settled grains overlap a little, so that a full shape is solid. */
const OVERLAP = 1.8;

type Spot = readonly [x: number, y: number, order: number, tint: number, kind: number];

/** The smallest step, in whole pixels, at which the grains still cover the window. */
export function sheetPitch(
  view: { readonly width: number; readonly height: number },
  total: number,
  pixelRatio: number,
): number {
  let pixels = Math.max(1, Math.floor(Math.sqrt((view.width * view.height) / total) * pixelRatio));
  const needed = () =>
    Math.ceil((view.width * pixelRatio) / pixels) * Math.ceil((view.height * pixelRatio) / pixels);
  while (needed() > total) pixels += 1;
  return pixels / pixelRatio;
}

export function rollingBlocks(rail: GrainRect, counts: readonly number[]): number[] {
  // The largest still fits when it stands on its corner.
  const largest = rail.height / Math.SQRT2;
  const most = Math.max(...counts);
  return counts.map((count) => largest * Math.sqrt(count / most));
}

/**
 * The stages after the stream, in the order of the page: the invoices, the books,
 * three ways to be paid, the address, the ways out, the rolling payments, and the
 * sheet that ends the page as it began.
 */
export function moneyStages(
  counts: readonly number[],
  exits: Exits,
  rects: StageRects,
  view: { readonly width: number; readonly height: number },
  lettering: Lettering,
  pixelRatio: number,
): GrainStage[] {
  const total = counts.reduce((sum, count) => sum + count, 0);
  const random = randomSource(345_25);

  // Within an invoice the grains are mixed, so that the stream thins out evenly
  // while each shape fills from one side. `slots` is a grain's place in that shape.
  const slots = new Uint32Array(total);
  const invoiceOf = new Uint8Array(total);
  const starts: number[] = [];
  let start = 0;
  counts.forEach((count, invoice) => {
    starts.push(start);
    const first = start;
    shuffle(count, random).forEach((place, index) => {
      slots[first + index] = first + place;
      invoiceOf[first + index] = invoice;
    });
    start += count;
  });

  const arrange = (spot: (slot: number, invoice: number) => Spot): Float32Array => {
    const spots = new Float32Array(total * SPOT_SIZE);
    slots.forEach((slot, grain) => {
      spots.set(spot(slot, invoiceOf[grain] ?? 0), grain * SPOT_SIZE);
    });
    return spots;
  };
  const inInvoice = (slot: number, invoice: number) => slot - (starts[invoice] ?? 0);

  // The invoices.
  const bars = counts.map((count, invoice) => pack(rects.bars[invoice] ?? rects.held, count));
  const invoices: GrainStage = {
    spots: arrange((slot, invoice) => {
      const place = inInvoice(slot, invoice);
      const { x, y } = bars[invoice]?.at(place) ?? { x: 0, y: 0 };
      return [x, y, place / (counts[invoice] ?? 1), 0, STILL];
    }),
    size: Math.max(...bars.map(({ cell }) => cell)) + OVERLAP,
  };

  // The books.
  const count = (rect: GrainRect, tint: number) => {
    const packed = pack(rect, total);
    return {
      cell: packed.cell,
      spots: arrange((slot) => {
        const { x, y } = packed.at(slot);
        return [x, y, slot / total, tint, STILL];
      }),
    };
  };
  const held = count(rects.held, 0);
  const recorded = count(rects.recorded, WHITE);
  const books: GrainStage = {
    spots: held.spots,
    copy: recorded.spots,
    size: Math.max(held.cell, recorded.cell) + OVERLAP,
  };

  // Three ways to be paid, with a third of the money in each. In every picture the
  // same money covers the same area.
  const third = Math.ceil(total / 3);
  const side = Math.min(rects.contract.width, rects.contract.height) * 0.86;
  const centre = ({ x, y, width, height }: GrainRect) => ({ x: x + width / 2, y: y + height / 2 });
  // All three start at the left edge, like the words below them.
  const pileAt = { ...centre(rects.pile), x: rects.pile.x + side * 0.6 + 6 };
  const contractAt = { ...centre(rects.contract), x: rects.contract.x + side / 2 };
  const boxes = ACCOUNTS.columns * ACCOUNTS.rows;
  const cellWidth = rects.accounts.width / ACCOUNTS.columns;
  const cellHeight = rects.accounts.height / ACCOUNTS.rows;
  const boxSide = Math.min(side / Math.sqrt(boxes), cellWidth * 0.68, cellHeight * 0.68);
  const accounts = Array.from({ length: boxes }, (_, box) =>
    pack(
      {
        x:
          rects.accounts.x +
          (box % ACCOUNTS.columns) * cellWidth +
          (0.15 + random() * 0.7) * (cellWidth - boxSide),
        y:
          rects.accounts.y +
          Math.floor(box / ACCOUNTS.columns) * cellHeight +
          (0.15 + random() * 0.7) * (cellHeight - boxSide),
        width: boxSide,
        height: boxSide,
      },
      Math.ceil(third / boxes),
    ),
  );
  const gap = 5;
  let blockX = contractAt.x - side / 2;
  const blocks = counts.map((grains) => {
    const width = ((side - gap * (counts.length - 1)) * grains) / total;
    const rect = { x: blockX, y: contractAt.y - side / 2, width, height: side };
    blockX += width + gap;
    return pack(rect, Math.ceil(grains / 3));
  });
  const ways: GrainStage = {
    spots: arrange((slot, invoice) => {
      const place = Math.floor(slot / 3);
      if (slot % 3 === 0) {
        const angle = random() * Math.PI * 2;
        const radius = Math.sqrt(random()) * side * 0.6;
        return [
          pileAt.x + Math.cos(angle) * radius,
          pileAt.y + Math.sin(angle) * radius,
          random(),
          random() * 0.75,
          RESTLESS,
        ];
      }
      if (slot % 3 === 1) {
        const box = Math.min(boxes - 1, Math.floor(place / Math.ceil(third / boxes)));
        const { x, y } = accounts[box]?.at(place - box * Math.ceil(third / boxes)) ?? pileAt;
        return [x, y, box / boxes, 0, STILL];
      }
      const own = Math.floor(inInvoice(slot, invoice) / 3);
      const { x, y } = blocks[invoice]?.at(own) ?? contractAt;
      return [x, y, place / third, 0, STILL];
    }),
    size: side / Math.sqrt(third) + 1.2,
  };

  // The address. Its shared part keeps the same grains when the number changes.
  const longest = Math.max(...lettering.own.map(({ length }) => length));
  const inShared = Math.round(
    (total * lettering.shared.length) / (lettering.shared.length + longest || 1),
  );
  const spread = shuffle(total, random);
  const turns = lettering.own.map((own) =>
    arrange((slot) => {
      const index = spread[slot] ?? 0;
      const isShared = index < inShared;
      const points = isShared ? lettering.shared : own;
      const place = isShared ? index / inShared : (index - inShared) / (total - inShared);
      const { x, y } = points[Math.floor(place * points.length)] ?? contractAt;
      return [x, y, x / view.width, isShared ? 0.4 : 0, STILL];
    }),
  );
  const address: GrainStage = {
    spots: turns[0] ?? new Float32Array(total * SPOT_SIZE),
    turns,
    size: lettering.size,
  };

  // The ways out. The refund is made of the very grains that were too many.
  const refundEnd = (starts[exits.refundedInvoice] ?? 0) + (counts[exits.refundedInvoice] ?? 0);
  const keptRect = pack(rects.kept, exits.kept);
  const leaving: GrainStage = {
    spots: arrange((slot) => {
      if (slot >= refundEnd - exits.refunded && slot < refundEnd) {
        const along = random();
        return [along, random() * 2 - 1, 0.4 + along * 0.6, 0, REFUNDING];
      }
      if (slot >= total - exits.kept) {
        const { x, y } = keptRect.at(slot - (total - exits.kept));
        return [x, y, 0, 0, STILL];
      }
      const along = random();
      return [along, random() * 2 - 1, along, random() ** 3 * 0.6, SETTLING];
    }),
    size: keptRect.cell + 1,
  };

  // The payments again, each a block that rolls past.
  const sides = rollingBlocks(rects.rail, counts);
  const inBlock = counts.map((grains) => pack({ x: -0.5, y: -0.5, width: 1, height: 1 }, grains));
  const rolling: GrainStage = {
    spots: arrange((slot, invoice) => {
      const { x, y } = inBlock[invoice]?.at(inInvoice(slot, invoice)) ?? { x: 0, y: 0 };
      return [x, y, random() * 0.6 + invoice * 0.1, 0, ROLLING + invoice];
    }),
    size: Math.max(...inBlock.map(({ cell }, invoice) => cell * (sides[invoice] ?? 0))) + OVERLAP,
  };

  // The window fills from the bottom, where the last section rises.
  const pitch = sheetPitch(view, total, pixelRatio);
  const columns = Math.ceil(view.width / pitch);
  const places = columns * Math.ceil(view.height / pitch);
  const anywhere = shuffle(total, random);
  const full: GrainStage = {
    spots: arrange((slot) => {
      const place = (anywhere[slot] ?? 0) % places;
      const x = ((place % columns) + 0.5) * pitch;
      const y = (Math.floor(place / columns) + 0.5) * pitch;
      return [x, y, 1 - y / view.height, 0, IN_WINDOW];
    }),
    size: pitch,
  };

  return [invoices, books, ways, address, leaving, rolling, full];
}
