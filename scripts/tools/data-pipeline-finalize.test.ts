import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

const repoRoot = resolve(import.meta.dirname, "../..");
const temporaryDirectories: string[] = [];

function runFinalizer(
  sceneType: string,
  portraitStudio: { status: string; reason?: string },
): Record<string, unknown> {
  const outDir = mkdtempSync(join(tmpdir(), "workloom-finalize-"));
  temporaryDirectories.push(outDir);
  const resultPath = join(outDir, "preproduction-result.json");
  writeFileSync(resultPath, JSON.stringify({
    success: true,
    stages: {
      portraitStudio,
      productionEngine: {
        shots: [{
          shotId: "S1",
          duration: 4,
          sceneType,
          character: "验收角色",
          characters: ["验收角色"],
          characterRef: "PENDING_GENERATION",
          prompt: "1.【角色】验收角色\n2.【场景】验收用的室内空白背景\n3.【动作】人物走到桌边\n4.【台词】无",
        }],
      },
    },
  }));
  const run = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "scripts/tools/data-pipeline-finalize.mts",
      "--result",
      resultPath,
      "--out",
      outDir,
      "--no-dialogue",
      "--aspect",
      "9:16",
      "--resolution",
      "1080x1920",
      "--fps",
      "30",
    ],
    {
      cwd: repoRoot,
      encoding: "utf8",
      timeout: 120_000,
      env: { ...process.env, PATH: process.env.PATH ?? "" },
    },
  );
  expect(run.error, run.stderr).toBeUndefined();
  expect(run.status, run.stderr).toBe(4);
  return JSON.parse(readFileSync(join(outDir, "qualification.json"), "utf8")) as Record<string, unknown>;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("预生产结果的最终化资格", () => {
  it.each([
    {
      label: "跳过定妆照的营销镜头",
      sceneType: "marketing",
      portraitStudio: { status: "skipped", reason: "fixture-not-run" },
      expectedCode: "PORTRAIT_STAGE_SKIPPED",
    },
    {
      label: "定妆仍待绑定的叙事镜头",
      sceneType: "narrative",
      portraitStudio: { status: "completed" },
      expectedCode: "PORTRAIT_BINDING_REQUIRED",
    },
  ])("$label 的未绑定人物必须阻断 G8 资格", ({ sceneType, portraitStudio, expectedCode }) => {
    const qualification = runFinalizer(sceneType, portraitStudio);
    expect(qualification.status).toBe("blocked");
    expect(qualification.providerSubmission).toBe(false);
    expect(qualification.renderSubmitted).toBe(false);
    const characterQualification = qualification.characterQualification as {
      pass: boolean;
      issues: Array<{ code: string }>;
    };
    expect(characterQualification.pass).toBe(false);
    const codes = characterQualification.issues.map((issue) => issue.code);
    expect(codes.some((code) => code === expectedCode), `${expectedCode}: ${codes.join(",")}`).toBe(true);
  });
});
