import type { Lettering } from './money-stages';

/**
 * Finds the points that spell an address where the page shows it. `element` has two
 * children: the part that every address shares, and the part that differs. `own`
 * lists that second part for each invoice, all of one length.
 */
export function letterAddress(
  element: HTMLElement,
  own: readonly string[],
  origin: { readonly left: number; readonly top: number },
  grains: number,
  pixelRatio: number,
): Lettering {
  const box = element.getBoundingClientRect();
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(box.width * pixelRatio));
  canvas.height = Math.max(1, Math.ceil(box.height * pixelRatio));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const [sharedPart, ownPart] = element.children;
  if (!context || !sharedPart || !ownPart) return { shared: [], own: own.map(() => []), size: 1 };

  const style = getComputedStyle(ownPart);
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } =
    context.measureText('X');

  /** Draws `text` over the letters that `part` shows, and returns the pixels it covers. */
  const cover = (part: Element, text: string): Uint8ClampedArray => {
    context.clearRect(0, 0, box.width, box.height);
    const node = part.firstChild;
    const range = document.createRange();
    if (node) {
      Array.from(text).forEach((letter, index) => {
        if (index >= (node.textContent?.length ?? 0)) return;
        range.setStart(node, index);
        range.setEnd(node, index + 1);
        const rect = range.getBoundingClientRect();
        const baseline = rect.top + (rect.height - ascent - descent) / 2 + ascent;
        context.fillText(letter, rect.left - box.left, baseline - box.top);
      });
    }
    return context.getImageData(0, 0, canvas.width, canvas.height).data;
  };
  const isInk = (pixels: Uint8ClampedArray, x: number, y: number) =>
    (pixels[(y * canvas.width + x) * 4 + 3] ?? 0) > 110;
  const inkOf = (pixels: Uint8ClampedArray) => {
    let ink = 0;
    for (let index = 3; index < pixels.length; index += 4) if ((pixels[index] ?? 0) > 110) ink += 1;
    return ink;
  };

  const shared = cover(sharedPart, sharedPart.textContent ?? '');
  const parts = own.map((text) => cover(ownPart, text));
  const ink = inkOf(shared) + Math.max(0, ...parts.map(inkOf));
  // Rounded up: a few points get two grains, where fewer grains would leave holes.
  const pitch = Math.max(1, Math.ceil(Math.sqrt(ink / grains)));

  const points = (pixels: Uint8ClampedArray) => {
    const found: { x: number; y: number }[] = [];
    const half = Math.floor(pitch / 2);
    for (let y = half; y < canvas.height; y += pitch) {
      for (let x = half; x < canvas.width; x += pitch) {
        if (!isInk(pixels, x, y)) continue;
        found.push({
          x: box.left - origin.left + x / pixelRatio,
          y: box.top - origin.top + y / pixelRatio,
        });
      }
    }
    return found;
  };
  return {
    shared: points(shared),
    own: parts.map(points),
    size: Math.max(1, pitch > 2 ? pitch - 1 : pitch) / pixelRatio,
  };
}
