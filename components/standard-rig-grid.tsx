"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { RigFace, restPose } from "@/components/rig-face";
import { RIG_VIEWS, type RigViewId, type StandardRigPayload } from "@/lib/matrix-v1";

const VIEW_LABEL: Record<RigViewId, string> = {
  front: "front",
  three_quarter_left: "3/4 esquerda",
  three_quarter_right: "3/4 direita",
  profile: "perfil",
};

export function StandardRigGrid() {
  const [rigs, setRigs] = useState<StandardRigPayload[] | null>(null);

  useEffect(() => {
    let cancel = false;
    fetch("/api/rig/standard", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : { rigs: [] }))
      .then((data: { rigs?: StandardRigPayload[] }) => {
        if (!cancel) setRigs(data.rigs ?? []);
      })
      .catch(() => {
        if (!cancel) setRigs([]);
      });
    return () => {
      cancel = true;
    };
  }, []);

  if (!rigs?.length) return null;
  return (
    <section data-testid="standard-rig-grid" className="mt-8">
      <h2 className="text-lg font-medium">Painel padrão</h2>
      <p className="mt-1 text-sm text-muted-foreground">Mesma altura de cabeça, linha dos olhos e centro, lidos de animind.matrix.v1.</p>
      <ul className="mt-4 flex flex-col gap-6">
        {rigs.map((rig) => (
          <li key={rig.id} data-testid={`standard-card-${rig.id}`} className="rounded-[1.5rem] border border-white/10 bg-black p-3">
            <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
              <Link href={`/characters/${rig.id}/rig`} className="font-medium underline-offset-4 hover:underline">
                {rig.name}
              </Link>
              <span className={`text-xs ${rig.art === "pack" ? "text-muted-foreground" : "text-red-500"}`}>{rig.art === "pack" ? rig.id : "missing"}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {RIG_VIEWS.map((view) => (
                <Link key={view} href={`/characters/${rig.id}/rig`} className="block overflow-hidden rounded-[1rem] border border-white/10">
                  <RigFace
                    view={rig.views[view]}
                    anchor={rig.matrix.views[view]}
                    pose={restPose(rig.matrix.views[view])}
                    eyesTrack={rig.matrix.eyesTrack}
                    label={`${rig.name} ${VIEW_LABEL[view]}`}
                  />
                  <p className={`px-3 py-2 text-xs ${rig.views[view] && rig.matrix.views[view] ? "text-muted-foreground" : "text-red-500"}`}>
                    {rig.views[view] && rig.matrix.views[view] ? VIEW_LABEL[view] : `${VIEW_LABEL[view]} · missing`}
                  </p>
                </Link>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
