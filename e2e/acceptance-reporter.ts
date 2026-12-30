import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FullConfig, Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import {
  buildAcceptanceProof,
  redactSecrets,
  type AcceptanceEpisodeRecord,
  type AcceptanceTestRecord,
} from "./acceptance-proof";
import { readAcceptanceEpisodes } from "./acceptance-state";

function acceptanceOutPath(): string {
  return process.env.ANIMINDLY_ACCEPTANCE_OUT?.trim() ?? "";
}

function baseUrlFrom(config: FullConfig | undefined): string {
  const fromEnv = process.env.ANIMINDLY_E2E_BASE_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  const projectUrl = config?.projects.find((project) => project.use.baseURL)?.use.baseURL;
  if (typeof projectUrl === "string" && projectUrl) return projectUrl.replace(/\/$/, "");
  return "https://animindly.com";
}

function projectName(test: TestCase): string {
  return test.parent.project()?.name ?? "";
}

function errorText(result: TestResult): string | null {
  const raw = result.error?.message ?? result.errors.map((item) => item.message).filter(Boolean).join("\n");
  if (!raw) return result.status === "passed" ? null : result.status;
  return redactSecrets(raw, [process.env.ANIMINDLY_E2E_EMAIL, process.env.ANIMINDLY_E2E_PASSWORD]);
}

export default class AcceptanceReporter implements Reporter {
  private config: FullConfig | undefined;
  private readonly tests: AcceptanceTestRecord[] = [];
  private readonly screenshots = new Set<string>();

  onBegin(config: FullConfig) {
    this.config = config;
  }

  onTestEnd(test: TestCase, result: TestResult) {
    this.tests.push({
      title: test.title,
      project: projectName(test),
      status: result.status,
      error: errorText(result),
    });
    for (const attachment of result.attachments) {
      if (!attachment.path) continue;
      if (attachment.contentType.startsWith("image/") || attachment.path.endsWith(".png")) {
        this.screenshots.add(attachment.path);
      }
    }
  }

  async onEnd() {
    const out = acceptanceOutPath();
    if (!out) return;
    const episodes = (await readAcceptanceEpisodes()) as AcceptanceEpisodeRecord[];
    const proof = buildAcceptanceProof({
      baseUrl: baseUrlFrom(this.config),
      tests: this.tests,
      screenshots: [...this.screenshots],
      runAt: new Date().toISOString(),
      episodes,
    });
    await mkdir(path.dirname(path.resolve(out)), { recursive: true });
    await writeFile(out, `${JSON.stringify(proof, null, 2)}\n`, "utf8");
  }
}
