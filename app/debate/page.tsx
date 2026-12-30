import type { Metadata } from "next";
import { DebateStage } from "@/components/debate-stage";

export const metadata: Metadata = { title: "Debate stage" };

export default function DebatePage() {
  return <DebateStage />;
}
