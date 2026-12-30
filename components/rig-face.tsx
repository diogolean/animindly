"use client";

import { useEffect, useRef, useState } from "react";
import { composeSeparable, gazeVector, separableGaze } from "@/lib/eye-rig";
import {
  BROW_POSES,
  EXPRESSION_RECIPES,
  layerNamed,
  lidsForOpening,
  type MatrixViewRecord,
  type RigBrow,
  type RigExpression,
  type RigGaze,
  type RigLayer,
  type RigLids,
  type RigView,
} from "@/lib/matrix-v1";
import type { Raster } from "@/lib/png-rgba";
import { placeRig, RIG_STAGE } from "@/lib/rig-frame";

export interface RigPose {
  mouth: string;
  lids: RigLids;
  gaze: RigGaze;
  brow: RigBrow;
  expression: RigExpression | null;
  mouthScale: number;
  mouthOffset: [number, number];
}

const images = new Map<string, Promise<HTMLImageElement>>();

function loadImage(url: string): Promise<HTMLImageElement> {
  const cached = images.get(url);
  if (cached) return cached;
  const pending = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(url));
    image.src = url;
  });
  images.set(url, pending);
  return pending;
}

function rasterOf(image: HTMLImageElement): Raster {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth || image.width;
  canvas.height = image.naturalHeight || image.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return { width: canvas.width, height: canvas.height, data: new Uint8ClampedArray(canvas.width * canvas.height * 4) };
  context.drawImage(image, 0, 0);
  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, data: frame.data };
}

function canvasFrom(raster: Raster): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = raster.width;
  canvas.height = raster.height;
  canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(raster.data), raster.width, raster.height), 0, 0);
  return canvas;
}

function mouthLayer(view: RigView, pose: RigPose): RigLayer | undefined {
  if (pose.mouth === "smile") return view.visemes.smile ?? layerNamed(view, "mouth_smile") ?? layerNamed(view, "smile");
  if (view.visemes[pose.mouth]) return view.visemes[pose.mouth];
  if (view.expressions[pose.mouth]) return view.expressions[pose.mouth];
  return undefined;
}

function browPose(pose: RigPose, side: "left" | "right"): { raise: number; innerDrop: number } {
  if (pose.expression) return EXPRESSION_RECIPES[pose.expression][side];
  const shared = BROW_POSES[pose.brow];
  return shared;
}

async function paint(view: RigView, anchor: MatrixViewRecord | undefined, pose: RigPose, eyesTrack: boolean): Promise<HTMLCanvasElement | null> {
  const place = placeRig(anchor);
  if (!place) return null;
  const mouth = mouthLayer(view, pose);
  const lids = pose.lids;
  const skip = new Set(["scenery", "eye_socket", "brows"]);
  if (lids !== "open") {
    skip.add("eyes");
    skip.add("iris");
    skip.add("eye_white");
  }
  if (layerNamed(view, "brow_left") || layerNamed(view, "brow_right")) {
    skip.add("brows");
    skip.add("brow_left");
    skip.add("brow_right");
  }
  if (lids === "open") {
    skip.add("eyes_half");
    skip.add("eyes_closed");
  }
  if (lids === "half") skip.add("eyes_closed");
  if (lids === "closed") skip.add("eyes_half");
  if (mouth) skip.add(mouth.name);

  const parts = view.layers.filter((layer) => !skip.has(layer.name) && !layer.name.startsWith("mouth_") && !layer.name.startsWith("expression_"));
  const urls = new Set(parts.map((layer) => layer.url));
  if (mouth) urls.add(mouth.url);
  const plate = layerNamed(view, "eye_white") ?? layerNamed(view, "eyes");
  const iris = layerNamed(view, "iris");
  const socket = layerNamed(view, "eye_socket");
  const gazeOn = eyesTrack && lids === "open" && separableGaze(view.layers) && plate && iris && socket;
  if (gazeOn && plate && iris && socket) {
    urls.add(plate.url);
    urls.add(iris.url);
    urls.add(socket.url);
  }
  for (const side of ["brow_left", "brow_right"] as const) {
    const brow = layerNamed(view, side);
    if (brow) urls.add(brow.url);
  }
  const loaded = new Map<string, HTMLImageElement>();
  await Promise.all([...urls].map(async (url) => loaded.set(url, await loadImage(url))));

  const canvas = document.createElement("canvas");
  canvas.width = RIG_STAGE.width;
  canvas.height = RIG_STAGE.height;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  context.fillStyle = "#000";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.save();
  context.translate(place.dx, place.dy);
  context.scale(place.scale, place.scale);

  const draw = (layer: RigLayer) => {
    const image = loaded.get(layer.url);
    if (image) context.drawImage(image, layer.x, layer.y, layer.w, layer.h);
  };
  for (const layer of [...parts].sort((a, b) => a.z - b.z)) draw(layer);

  if (gazeOn && plate && iris && socket) {
    const plateIm = loaded.get(plate.url);
    const irisIm = loaded.get(iris.url);
    const socketIm = loaded.get(socket.url);
    if (plateIm && irisIm && socketIm) {
      const shift = view.eyeRig?.maxShift ?? [8, 4];
      const [vx, vy] = gazeVector(pose.gaze);
      const composed = composeSeparable({
        plate: rasterOf(plateIm),
        iris: rasterOf(irisIm),
        socket: rasterOf(socketIm),
        plateOrigin: [plate.x, plate.y],
        irisOrigin: [iris.x, iris.y],
        socketOrigin: [socket.x, socket.y],
        offset: [vx * shift[0], vy * shift[1]],
      });
      context.drawImage(canvasFrom(composed), socket.x, socket.y);
    }
  } else if (lids === "open") {
    const eyes = layerNamed(view, "eyes");
    if (eyes) draw(eyes);
  }
  if (lids === "half") {
    const half = layerNamed(view, "eyes_half");
    if (half) draw(half);
  }
  if (lids === "closed") {
    const shut = layerNamed(view, "eyes_closed");
    if (shut) draw(shut);
  }

  const face = anchor?.face ?? 0;
  for (const side of ["left", "right"] as const) {
    const brow = layerNamed(view, `brow_${side}`);
    const image = brow ? loaded.get(brow.url) : undefined;
    if (!brow || !image) continue;
    const recipe = browPose(pose, side);
    const turn = ((side === "left" ? -recipe.innerDrop : recipe.innerDrop) * Math.PI) / 180;
    const cx = brow.x + brow.w / 2;
    const cy = brow.y + brow.h / 2 - recipe.raise * face;
    context.save();
    context.translate(cx, cy);
    context.rotate(turn);
    context.drawImage(image, -brow.w / 2, -brow.h / 2, brow.w, brow.h);
    context.restore();
  }

  if (mouth) {
    const image = loaded.get(mouth.url);
    if (image) {
      const faceWidth = anchor?.eyes.length
        ? Math.max(...anchor.eyes.map((box) => box[2])) - Math.min(...anchor.eyes.map((box) => box[0]))
        : (anchor?.face ?? mouth.w);
      const dx = (pose.mouthOffset[0] / 100) * faceWidth;
      const dy = (pose.mouthOffset[1] / 100) * faceWidth;
      const cx = mouth.x + mouth.w / 2 + dx;
      const cy = mouth.y + mouth.h / 2 + dy;
      context.save();
      context.translate(cx, cy);
      context.scale(pose.mouthScale, pose.mouthScale);
      context.drawImage(image, -mouth.w / 2, -mouth.h / 2, mouth.w, mouth.h);
      context.restore();
    }
  }
  const mustache = layerNamed(view, "mustache");
  if (mustache) draw(mustache);
  context.restore();
  return canvas;
}

export function RigFace({
  view,
  anchor,
  pose,
  eyesTrack,
  label,
}: {
  view: RigView | null;
  anchor: MatrixViewRecord | undefined;
  pose: RigPose;
  eyesTrack: boolean;
  label: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const placeable = Boolean(view && placeRig(anchor));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancel = false;
    if (!view || !placeRig(anchor)) return;
    void paint(view, anchor, pose, eyesTrack)
      .then((painted) => {
        if (cancel) return;
        const target = canvasRef.current;
        const context = target?.getContext("2d");
        if (!painted || !target || !context) {
          setFailed(true);
          return;
        }
        target.width = painted.width;
        target.height = painted.height;
        context.drawImage(painted, 0, 0);
        setFailed(false);
      })
      .catch(() => {
        if (!cancel) setFailed(true);
      });
    return () => {
      cancel = true;
    };
  }, [view, anchor, pose, eyesTrack]);

  if (!placeable || failed) {
    return (
      <div data-testid="rig-missing" className="flex aspect-[4/5] w-full items-center justify-center bg-black text-sm font-medium text-red-500">
        missing
      </div>
    );
  }
  return (
    <canvas
      ref={canvasRef}
      data-testid="rig-face"
      data-mouth={pose.mouth}
      data-lids={pose.lids}
      data-gaze={pose.gaze}
      aria-label={label}
      className="block aspect-[4/5] w-full bg-black"
      width={RIG_STAGE.width}
      height={RIG_STAGE.height}
    />
  );
}

export function restPose(anchor?: MatrixViewRecord): RigPose {
  return {
    mouth: "X",
    lids: "open",
    gaze: "center",
    brow: "neutral",
    expression: null,
    mouthScale: anchor?.mouthScale ?? 1,
    mouthOffset: anchor?.mouthOffset ?? [0, 0],
  };
}

export { lidsForOpening };
