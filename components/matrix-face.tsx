"use client";

import { useEffect, useRef, useState } from "react";
import type { CharacterView, Layer } from "@/lib/contract";
import { frownBrowLayer, raisedBrowLayer, smileMouth, type MatrixPose } from "@/lib/character-matrix";
import { composeSeparable, fitTravel, gazeVector, separableGaze } from "@/lib/eye-rig";
import { stageMouth } from "@/lib/pack-voice";
import type { Raster } from "@/lib/png-rgba";
import { stageFrame } from "@/lib/stage-frame";

const imageCache = new Map<string, Promise<HTMLImageElement>>();

function loadImage(url: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(url);
  if (cached) return cached;
  const pending = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(url));
    image.src = url;
  });
  imageCache.set(url, pending);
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

function canvasFromRaster(raster: Raster): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = raster.width;
  canvas.height = raster.height;
  const context = canvas.getContext("2d");
  context?.putImageData(new ImageData(new Uint8ClampedArray(raster.data), raster.width, raster.height), 0, 0);
  return canvas;
}

function keep(layer: Layer, pose: MatrixPose, separable: boolean): boolean {
  if (layer.name === "scenery" || layer.name === "eye_socket") return false;
  if (layer.name === "eyes_closed") return pose.lids === "closed";
  if (layer.name === "eyes_half") return pose.lids === "half";
  if (pose.lids !== "open" && (layer.name === "eyes" || layer.name === "iris" || layer.name === "eye_white")) return false;
  if (separable && pose.lids === "open" && (layer.name === "eyes" || layer.name === "iris" || layer.name === "eye_white")) return false;
  if (pose.brow !== "neutral" && (layer.name === "brows" || layer.name === "brow_left" || layer.name === "brow_right")) return false;
  return true;
}

function mouthFor(view: CharacterView, pose: MatrixPose): Layer | undefined {
  const viseme = pose.viseme;
  if (viseme === "smile") return smileMouth(view);
  if (pose.emotion !== "rest" && pose.emotion !== "neutral" && pose.emotion !== "") {
    return stageMouth(view, pose.emotion, null).layer;
  }
  if (pose.emotion === "neutral") return stageMouth(view, "neutral", viseme).layer;
  return stageMouth(view, "rest", viseme ?? "X").layer;
}

async function paint(view: CharacterView, pose: MatrixPose): Promise<HTMLCanvasElement> {
  const separable = separableGaze(view.layers);
  const mouth = mouthFor(view, pose);
  const extra = pose.brow === "raised_max" ? raisedBrowLayer(view) : pose.brow === "frown" ? frownBrowLayer(view) : undefined;
  const parts = [...view.layers.filter((layer) => keep(layer, pose, separable)), ...(mouth ? [{ ...mouth, name: mouth.name || "mouth" }] : []), ...(extra ? [extra] : [])].sort(
    (a, b) => a.z - b.z,
  );
  const urls = new Set(parts.map((layer) => layer.url));
  const plateLayer = view.layers.find((layer) => layer.name === "eye_white") ?? view.layers.find((layer) => layer.name === "eyes");
  const irisLayer = view.layers.find((layer) => layer.name === "iris");
  const socketLayer = view.layers.find((layer) => layer.name === "eye_socket");
  if (separable && pose.lids === "open" && plateLayer && irisLayer && socketLayer) {
    urls.add(plateLayer.url);
    urls.add(irisLayer.url);
    urls.add(socketLayer.url);
  }
  const images = new Map<string, HTMLImageElement>();
  await Promise.all([...urls].map(async (url) => images.set(url, await loadImage(url))));
  const frame = stageFrame(view, "close");
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, frame.w);
  canvas.height = Math.max(1, frame.h);
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  context.clearRect(0, 0, canvas.width, canvas.height);

  let eyes: { raster: Raster; x: number; y: number } | null = null;
  if (separable && pose.lids === "open" && plateLayer && irisLayer && socketLayer) {
    const plateIm = images.get(plateLayer.url);
    const irisIm = images.get(irisLayer.url);
    const socketIm = images.get(socketLayer.url);
    if (plateIm && irisIm && socketIm) {
      const plate = rasterOf(plateIm);
      const iris = rasterOf(irisIm);
      const socket = rasterOf(socketIm);
      const travel = fitTravel(socket, iris, irisLayer.x - socketLayer.x, irisLayer.y - socketLayer.y, [8, 4]);
      if (travel) {
        const [vx, vy] = gazeVector(pose.gaze);
        eyes = {
          raster: composeSeparable({
            plate,
            iris,
            socket,
            plateOrigin: [plateLayer.x, plateLayer.y],
            irisOrigin: [irisLayer.x, irisLayer.y],
            socketOrigin: [socketLayer.x, socketLayer.y],
            offset: [vx * travel[0], vy * travel[1]],
          }),
          x: socketLayer.x,
          y: socketLayer.y,
        };
      }
    }
  }

  for (const layer of parts) {
    const image = images.get(layer.url);
    if (!image) continue;
    context.drawImage(image, layer.x - frame.x, layer.y - frame.y, layer.w, layer.h);
  }
  if (eyes) context.drawImage(canvasFromRaster(eyes.raster), eyes.x - frame.x, eyes.y - frame.y);
  return canvas;
}

/** Layered head composite for one matrix cell. The raw sprite is never shown alone. */
export function MatrixFace({ view, pose }: { view: CharacterView; pose: MatrixPose }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
      },
      { rootMargin: "240px" },
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancel = false;
    void paint(view, pose)
      .then((painted) => {
        if (cancel) return;
        const target = canvasRef.current;
        const context = target?.getContext("2d");
        if (!target || !context) return;
        target.width = painted.width;
        target.height = painted.height;
        context.clearRect(0, 0, target.width, target.height);
        context.drawImage(painted, 0, 0);
        setFailed(false);
      })
      .catch(() => {
        if (!cancel) setFailed(true);
      });
    return () => {
      cancel = true;
    };
  }, [visible, view, pose]);

  return (
    <div ref={hostRef} className="aspect-[4/5] w-full bg-black">
      <canvas
        ref={canvasRef}
        data-testid="matrix-face"
        data-template="face"
        className="block h-full w-full bg-black object-contain"
        style={{ visibility: failed ? "hidden" : "visible" }}
      />
    </div>
  );
}
