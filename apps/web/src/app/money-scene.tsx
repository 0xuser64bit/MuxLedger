'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { SPLASH_MS } from '../components/initial-splash';
import { createGrains, type GrainRect } from '../lib/client/grains';
import { letterAddress } from '../lib/client/lettering';
import { moneyStages, rollingBlocks, type Exits } from '../lib/client/money-stages';
import styles from './money-scene.module.css';

const INTRO_SECONDS = 2.2;
const MAX_PIXEL_RATIO = 2;
/** How long each invoice's address is shown, and how much of that is the change. */
const TURN_SECONDS = 3.2;
const TURNING = 0.34;
/** The stage of the address, counted from the stream. */
const ADDRESS_STAGE = 4;

/** The number of the turn, with the move to the next one as its fraction. */
const turnAt = (seconds: number) => {
  const turns = seconds / TURN_SECONDS;
  const number = Math.floor(turns);
  return number + clamp((turns - number - 1 + TURNING) / TURNING) * 0.9999;
};

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/**
 * The landing page, with its money drawn over it. The content marks where the money
 * goes with `data-grains`. Those elements also show it by themselves, so without
 * WebGL the page is complete and only holds still.
 */
export function MoneyScene({
  counts,
  exits,
  numbers,
  children,
}: {
  /** How many grains each invoice received. */
  readonly counts: readonly number[];
  readonly exits: Exits;
  /** The end of each invoice's address, which is the part that differs. */
  readonly numbers: readonly string[];
  readonly children: ReactNode;
}) {
  const scene = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'waiting' | 'drawn' | 'still'>('waiting');

  useEffect(() => {
    const root = scene.current;
    const surface = canvas.current;
    if (!root || !surface) return undefined;
    const renderer = createGrains(surface, counts);
    if (!renderer) {
      setState('still');
      return undefined;
    }

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let height = 0;
    /** Where the middle of the window is when a stage has arrived, and when it leaves. */
    let stops: readonly { readonly arrive: number; readonly leave: number }[] = [];

    const measure = () => {
      const origin = root.getBoundingClientRect();
      const find = (name: string) =>
        Array.from(root.querySelectorAll<HTMLElement>(`[data-grains="${name}"]`));
      const rects = (name: string): GrainRect[] =>
        find(name).map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            x: rect.left - origin.left,
            y: rect.top - origin.top,
            width: rect.width,
            height: rect.height,
          };
        });
      const bars = rects('bar');
      const [pour] = rects('pour');
      const [recorded] = rects('recorded');
      const [held] = rects('held');
      const [pile] = rects('pile');
      const [accounts] = rects('accounts');
      const [contract] = rects('contract');
      const [addressElement] = find('address');
      const [address] = rects('address');
      const [kept] = rects('kept');
      const [settling] = rects('settling');
      const [refunding] = rects('refunding');
      const [rail] = rects('rail');
      const [full] = rects('full');
      const [calm] = rects('calm');
      if (!pour || !recorded || !held || !pile || !accounts || !contract) return;
      if (
        !addressElement ||
        !address ||
        !kept ||
        !settling ||
        !refunding ||
        !rail ||
        !full ||
        !calm
      )
        return;

      const view = { width: surface.clientWidth, height: surface.clientHeight };
      const pixelRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
      height = view.height;

      const middleOf = (shapes: readonly GrainRect[]) =>
        (Math.min(...shapes.map(({ y }) => y)) +
          Math.max(...shapes.map((shape) => shape.y + shape.height))) /
        2;
      const around = (middle: number) => ({
        arrive: middle - height * 0.06,
        leave: middle + height * 0.2,
      });
      const wanted = [
        { arrive: 0, leave: height * 0.56 },
        around(middleOf(bars)),
        around(middleOf([recorded, held])),
        around(middleOf([pile, accounts, contract])),
        around(middleOf([address])),
        around(middleOf([kept, settling, refunding])),
        // What the blocks roll over is below them, and belongs in view too.
        around(rail.y + rail.height + height * 0.12),
        { arrive: full.y + height * 0.1, leave: Infinity },
      ];
      // Every move gets room, also where two stages are close together.
      stops = wanted.map(({ arrive, leave }, index) => ({
        arrive,
        leave: Math.min(leave, (wanted[index + 1]?.arrive ?? Infinity) - height * 0.32),
      }));

      renderer.resize(
        {
          view,
          pour,
          stages: moneyStages(
            counts,
            exits,
            { bars, recorded, held, pile, accounts, contract, kept, rail },
            view,
            letterAddress(
              addressElement,
              numbers,
              origin,
              counts.reduce((sum, count) => sum + count, 0),
              pixelRatio,
            ),
            pixelRatio,
          ),
          settling,
          refunding,
          rail,
          blocks: rollingBlocks(rail, counts),
          calm,
          end: full.y + full.height,
        },
        pixelRatio,
      );
    };

    const canvasTop = () => surface.getBoundingClientRect().top - root.getBoundingClientRect().top;
    /** Which arrangement belongs to the middle of the window. */
    const scrolledTo = (top: number) => {
      const middle = top + height / 2;
      return stops.reduce((sum, { arrive }, index) => {
        const from = stops[index - 1]?.leave;
        return from === undefined ? sum : sum + clamp((middle - from) / (arrive - from));
      }, 0);
    };

    measure();
    let time = 4;
    // The sheet takes over from the splash. Someone who starts further down never saw it.
    const introAt = reduced || window.scrollY > 40 ? -Infinity : performance.now() + SPLASH_MS;
    // By the clock, not by frames: it covers the words, also where few frames are drawn.
    const introduced = (now: number) => clamp((now - introAt) / 1000 / INTRO_SECONDS);
    let progress = scrolledTo(canvasTop());
    let shownFor = 0;
    let waves = 0;
    let last = performance.now();
    let frame = 0;
    const pointer = { x: 0, y: 0, strength: 0, wanted: 0 };

    const draw = (now: number) => {
      const elapsed = Math.min((now - last) / 1000, 0.05);
      last = now;
      const top = canvasTop();
      const target = scrolledTo(top);
      if (reduced) {
        progress = Math.round(target);
      } else {
        time += elapsed;
        progress += (target - progress) * (1 - Math.exp(-elapsed * 7));
        // The address waits for its reader before it changes.
        if (Math.abs(progress - ADDRESS_STAGE) < 0.4) shownFor += elapsed;
        pointer.strength += (pointer.wanted - pointer.strength) * (1 - Math.exp(-elapsed * 8));
      }
      // The last section gives up its own yellow once the grains cover the window.
      const isFull = progress > stops.length - 1.01;
      root.toggleAttribute('data-full', isFull);
      waves = reduced ? Number(isFull) : clamp(waves + (isFull ? elapsed : -elapsed * 4));
      const turn = turnAt(shownFor);
      root.dataset.turn = String(Math.round(turn) % numbers.length);
      renderer.draw({ time, intro: introduced(now), progress, turn, waves, top, pointer });
      frame = requestAnimationFrame(draw);
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || reduced) return;
      const rect = surface.getBoundingClientRect();
      pointer.x = event.clientX - rect.left;
      pointer.y = event.clientY - rect.top;
      pointer.wanted = 1;
    };
    const onLeave = () => {
      pointer.wanted = 0;
    };

    // Nothing is drawn while the scene is off screen.
    const visibility = new IntersectionObserver((entries) => {
      cancelAnimationFrame(frame);
      if (entries.at(-1)?.isIntersecting) {
        last = performance.now();
        frame = requestAnimationFrame(draw);
      }
    });
    visibility.observe(root);
    let measuring = 0;
    const measureSoon = () => {
      cancelAnimationFrame(measuring);
      measuring = requestAnimationFrame(measure);
    };
    const size = new ResizeObserver(measureSoon);
    size.observe(root);
    size.observe(surface);
    // The letters can only be traced once their typeface is here.
    void document.fonts.ready.then(measureSoon);
    const onLost = () => setState('still');
    surface.addEventListener('webglcontextlost', onLost);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerleave', onLeave);

    renderer.draw({
      time,
      intro: introduced(last),
      progress,
      turn: 0,
      waves: 0,
      top: canvasTop(),
      pointer,
    });
    setState('drawn');

    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(measuring);
      visibility.disconnect();
      size.disconnect();
      surface.removeEventListener('webglcontextlost', onLost);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerleave', onLeave);
      renderer.dispose();
    };
  }, [counts, exits, numbers]);

  return (
    <div ref={scene} className={styles.scene} data-state={state} data-turn="0">
      {children}
      <div className={styles.layer} aria-hidden="true">
        <canvas ref={canvas} className={styles.canvas} />
      </div>
      <div className={styles.veil} aria-hidden="true" />
    </div>
  );
}
