import { useEffect, useRef } from 'react';
import { getScenePicture, inDesktopApp } from './lib';
import type { SceneLook } from './scenes';
import { isSeen } from './seen';

/** The previews move a little slower than the modules, which is enough for the eye. */
const PAUSE = 80;

interface Running { look: SceneLook; canvas: HTMLCanvasElement; painters: Set<() => void>; /** Somebody shows it large. */ moves: boolean; drawn: boolean }
const running = new Map<string, Running>();
let timer = 0;

async function paint(item: Running): Promise<void> {
  const { width, height } = item.look;
  const context = item.canvas.getContext('2d')!;
  if (inDesktopApp()) context.putImageData(new ImageData(new Uint8ClampedArray(await getScenePicture(item.look, !item.moves)), width, height), 0, 0);
  else {
    // A browser has no scenes, so it shows only their colors.
    const colors = context.createLinearGradient(0, 0, width, height);
    colors.addColorStop(0, item.look.color);
    colors.addColorStop(1, item.look.color2);
    context.fillStyle = colors;
    context.fillRect(0, 0, width, height);
  }
  item.drawn = true;
  for (const draw of item.painters) draw();
}

function tick() {
  const due = !isSeen() ? [] : [...running.values()].filter((item) => item.moves || !item.drawn);
  void Promise.allSettled(due.map(paint)).then(() => { timer = running.size ? window.setTimeout(tick, PAUSE) : 0; });
}

function show(look: SceneLook, moves: boolean, draw: (picture: HTMLCanvasElement) => void): () => void {
  const key = JSON.stringify([look, moves]);
  let item = running.get(key);
  if (!item) {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [look.width, look.height];
    running.set(key, item = { look, canvas, painters: new Set(), moves, drawn: false });
  }
  const { canvas, painters } = item;
  const painter = () => draw(canvas);
  painters.add(painter);
  if (item.drawn) painter();
  timer ||= window.setTimeout(tick, 0);
  return () => { painters.delete(painter); if (!painters.size && running.get(key)?.painters === painters) running.delete(key); };
}

/** A canvas with a part of the scene. Small ones stand still. */
export function useScene(look: SceneLook, { x, y, moves }: { x: number; y: number; moves: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify(look);
  useEffect(() => show(JSON.parse(key) as SceneLook, moves, (picture) => ref.current?.getContext('2d')!.drawImage(picture, -x, -y)), [key, x, y, moves]);
  return ref;
}
