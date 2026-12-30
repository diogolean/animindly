import type { MatrixViewRecord } from "./matrix-v1";

/**
 * One stage for every character and every view.
 * F is the contract face height, eye line to chin. The same F, eye line, and center
 * are used on the rig panel and on the /characters grid.
 */
export const RIG_STAGE = {
  width: 400,
  height: 500,
  eyeLine: 0.46,
  faceFill: 0.4,
} as const;

export interface RigPlacement {
  scale: number;
  dx: number;
  dy: number;
  centerX: number;
  eyeLine: number;
  face: number;
}

export function faceCenter(view: MatrixViewRecord): number | null {
  if (view.eyes.length) {
    const xs = view.eyes.map((box) => (box[0] + box[2]) / 2);
    return xs.reduce((sum, x) => sum + x, 0) / xs.length;
  }
  return view.mouth ? view.mouth[0] : null;
}

/** Null when the contract record has no eye line or face height. Nothing is guessed. */
export function placeRig(view: MatrixViewRecord | null | undefined): RigPlacement | null {
  if (!view || view.eyeLine === null || view.face === null || view.face <= 0) return null;
  const centerX = faceCenter(view);
  if (centerX === null) return null;
  const scale = (RIG_STAGE.height * RIG_STAGE.faceFill) / view.face;
  return {
    scale,
    dx: RIG_STAGE.width / 2 - centerX * scale,
    dy: RIG_STAGE.height * RIG_STAGE.eyeLine - view.eyeLine * scale,
    centerX,
    eyeLine: view.eyeLine,
    face: view.face,
  };
}

/** Screen position of a canvas point after the shared placement. */
export function projectRig(place: RigPlacement, x: number, y: number): { x: number; y: number } {
  return { x: x * place.scale + place.dx, y: y * place.scale + place.dy };
}
