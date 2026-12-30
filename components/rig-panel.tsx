"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { RigFace, lidsForOpening, restPose, type RigPose } from "@/components/rig-face";
import {
  RIG_BROWS,
  RIG_EXPRESSIONS,
  RIG_VIEWS,
  RIG_VISEMES,
  SPEAK_SEQUENCE,
  browStatus,
  eyeStatus,
  mouthStatus,
  type RigViewId,
} from "@/lib/matrix-v1";
import type { StandardRigPayload } from "@/lib/matrix-v1";

const VIEW_LABEL: Record<RigViewId, string> = {
  front: "front",
  three_quarter_left: "3/4 esquerda",
  three_quarter_right: "3/4 direita",
  profile: "perfil",
};

const GAZE_CHIPS = [
  { id: "gaze_left", gaze: "left" },
  { id: "gaze_right", gaze: "right" },
  { id: "gaze_camera", gaze: "center" },
] as const;

function Chip({
  active,
  missing,
  children,
  onClick,
  testId,
}: {
  active?: boolean;
  missing?: boolean;
  children: string;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      data-status={missing ? "missing" : "present"}
      onClick={onClick}
      className={`min-h-10 rounded-full border px-3 text-sm ${missing ? "border-red-500 text-red-500" : active ? "border-white bg-white text-black" : "border-white/15"}`}
    >
      {missing ? `${children} · missing` : children}
    </button>
  );
}

export function RigPanel() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [rig, setRig] = useState<StandardRigPayload | null>(null);
  const [error, setError] = useState("");
  const [viewId, setViewId] = useState<RigViewId>("front");
  const [pose, setPose] = useState<RigPose>(restPose());
  const [opening, setOpening] = useState(1);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    let cancel = false;
    fetch(`/api/rig/standard/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as { rig?: StandardRigPayload };
        if (!response.ok || !data.rig) throw new Error("missing");
        if (!cancel) {
          setRig(data.rig);
          setPose(restPose(data.rig.matrix.views.front));
          setViewId("front");
        }
      })
      .catch(() => {
        if (!cancel) setError("missing");
      });
    return () => {
      cancel = true;
    };
  }, [id]);

  const view = rig?.views[viewId] ?? null;
  const anchor = rig?.matrix.views[viewId];
  const shown = useMemo(() => ({ ...pose, lids: lidsForOpening(opening) }), [pose, opening]);

  useEffect(() => {
    if (!speaking || !rig) return;
    let step = 0;
    const timer = window.setInterval(() => {
      const mouth = SPEAK_SEQUENCE[step % SPEAK_SEQUENCE.length]!;
      setPose((current) => ({ ...current, mouth, expression: null }));
      step += 1;
      if (step >= SPEAK_SEQUENCE.length) {
        window.clearInterval(timer);
        setSpeaking(false);
      }
    }, 140);
    return () => window.clearInterval(timer);
  }, [speaking, rig]);

  if (error) {
    return (
      <div className="mx-auto w-full max-w-5xl px-5 py-16">
        <p className="text-sm text-red-500">missing</p>
        <Link href="/characters" className="mt-4 inline-block text-sm underline">Personagens</Link>
      </div>
    );
  }
  if (!rig) return <p className="px-5 py-16 text-sm text-muted-foreground">Carregando</p>;

  const eyesTrack = rig.matrix.eyesTrack;
  return (
    <div data-testid="rig-panel" className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-6 sm:px-8">
      <div>
        <Link href="/characters" className="text-sm text-muted-foreground">Personagens</Link>
        <h1 className="mt-2 text-3xl font-medium">{rig.name}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {rig.matrix.schema} · {rig.art === "pack" ? "pack" : "arte missing"} · {rig.matrix.ready ? "ready" : "não ready"}
        </p>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <div className="overflow-hidden rounded-[1.5rem] border border-white/10">
          <RigFace key={viewId} view={view} anchor={anchor} pose={shown} eyesTrack={eyesTrack} label={rig.name} />
        </div>
        <div className="flex flex-col gap-5">
          <section>
            <h2 className="text-sm font-medium">Vista</h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {RIG_VIEWS.map((item) => (
                <Chip
                  key={item}
                  testId={`rig-view-${item}`}
                  active={viewId === item}
                  missing={!rig.views[item] || !rig.matrix.views[item]}
                  onClick={() => {
                    setViewId(item);
                    setPose(restPose(rig.matrix.views[item]));
                  }}
                >
                  {VIEW_LABEL[item]}
                </Chip>
              ))}
            </div>
          </section>
          <section>
            <h2 className="text-sm font-medium">Bocas</h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {[...RIG_VISEMES, "smile", ...RIG_EXPRESSIONS].map((mouth) => (
                <Chip
                  key={mouth}
                  testId={`rig-mouth-${mouth}`}
                  active={pose.mouth === mouth}
                  missing={mouthStatus(view, mouth) === "missing"}
                  onClick={() => setPose((current) => ({ ...current, mouth, expression: (RIG_EXPRESSIONS as readonly string[]).includes(mouth) ? mouth as RigPose["expression"] : null }))}
                >
                  {mouth}
                </Chip>
              ))}
              <button type="button" data-testid="rig-speak" onClick={() => setSpeaking(true)} className="min-h-10 rounded-full bg-white px-4 text-sm font-medium text-black">
                falar
              </button>
            </div>
          </section>
          <section>
            <h2 className="text-sm font-medium">Olhos</h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {GAZE_CHIPS.map((item) => (
                <Chip key={item.id} testId={`rig-gaze-${item.id}`} active={pose.gaze === item.gaze} missing={eyeStatus(view, eyesTrack, "gaze") === "missing"} onClick={() => setPose((current) => ({ ...current, gaze: item.gaze }))}>
                  {item.id}
                </Chip>
              ))}
              <button
                type="button"
                data-testid="rig-blink"
                data-status={eyeStatus(view, eyesTrack, "closed") === "missing" ? "missing" : "present"}
                onClick={() => {
                  setOpening(0);
                  window.setTimeout(() => setOpening(1), 280);
                }}
                className={`min-h-10 rounded-full border px-3 text-sm ${eyeStatus(view, eyesTrack, "closed") === "missing" ? "border-red-500 text-red-500" : "border-white/15"}`}
              >
                {eyeStatus(view, eyesTrack, "closed") === "missing" ? "piscar · missing" : "piscar"}
              </button>
            </div>
            <label className="mt-3 flex items-center gap-3 text-sm">
              abertura
              <input data-testid="rig-opening" type="range" min={0} max={1} step={0.05} value={opening} onChange={(event) => setOpening(Number(event.target.value))} />
              <span data-testid="rig-lids">{shown.lids}</span>
              {eyeStatus(view, eyesTrack, shown.lids === "open" ? "open" : shown.lids) === "missing" ? <span className="text-red-500">missing</span> : null}
            </label>
          </section>
          <section>
            <h2 className="text-sm font-medium">Sobrancelhas</h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {RIG_BROWS.map((brow) => (
                <Chip
                  key={brow}
                  testId={`rig-brow-${brow}`}
                  active={pose.brow === brow && !pose.expression}
                  missing={browStatus(view, brow) === "missing"}
                  onClick={() => setPose((current) => ({ ...current, brow, expression: null }))}
                >
                  {brow}
                </Chip>
              ))}
            </div>
          </section>
          <section className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm">
              mouthScale
              <input data-testid="rig-mouth-scale" className="mt-1 w-full" type="range" min={0.7} max={1.3} step={0.01} value={pose.mouthScale} onChange={(event) => setPose((current) => ({ ...current, mouthScale: Number(event.target.value) }))} />
              <span>{pose.mouthScale.toFixed(2)}</span>
            </label>
            <label className="text-sm">
              mouthOffset x
              <input data-testid="rig-mouth-dx" className="mt-1 w-full" type="range" min={-8} max={8} step={0.5} value={pose.mouthOffset[0]} onChange={(event) => setPose((current) => ({ ...current, mouthOffset: [Number(event.target.value), current.mouthOffset[1]] }))} />
            </label>
            <label className="text-sm">
              mouthOffset y
              <input data-testid="rig-mouth-dy" className="mt-1 w-full" type="range" min={-8} max={8} step={0.5} value={pose.mouthOffset[1]} onChange={(event) => setPose((current) => ({ ...current, mouthOffset: [current.mouthOffset[0], Number(event.target.value)] }))} />
            </label>
          </section>
        </div>
      </div>
    </div>
  );
}
