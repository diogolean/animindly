import type { Metadata } from "next";
import { RigPanel } from "@/components/rig-panel";

export const metadata: Metadata = { title: "Rig" };

export default function CharacterRigPage() {
  return <RigPanel />;
}
