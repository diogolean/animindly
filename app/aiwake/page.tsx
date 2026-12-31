import type { Metadata } from "next";
import { AiwakeStudio } from "@/components/aiwake-studio";

export const metadata: Metadata = { title: "Aiwake" };

export default function AiwakePage() {
  return <AiwakeStudio />;
}
