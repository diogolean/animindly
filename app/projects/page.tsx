import type { Metadata } from "next";
import { ProjectsBoard } from "@/components/projects";

export const metadata: Metadata = { title: "Projects" };

export default function ProjectsPage() {
  return <ProjectsBoard />;
}
