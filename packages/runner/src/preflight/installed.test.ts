import { describe, expect, it } from "vitest";

import { fakeDeps } from "./fakes.js";
import { checkInstalled } from "./installed.js";

const REPO = "E:/Projects/app";
const lock = (packages: Record<string, object>) =>
  JSON.stringify({ lockfileVersion: 3, packages });
const npm = (want: Record<string, object>, have?: Record<string, object>) =>
  checkInstalled(
    fakeDeps({
      files: {
        [`${REPO}/package-lock.json`]: lock({ "": { name: "app" }, ...want }),
        ...(have
          ? { [`${REPO}/node_modules/.package-lock.json`]: lock(have) }
          : {}),
      },
    }),
    REPO,
  );

describe("checkInstalled (workstep-trial-findings F30)", () => {
  const react = { "node_modules/react": { version: "19.2.0" } };

  it("passes when every locked package is installed at its version", async () => {
    expect(await npm(react, react)).toMatchObject({ status: "pass" });
  });

  it("fails on a missing or older package, naming one and the command", async () => {
    const auth = { "node_modules/better-auth": { version: "1.4.0" } };
    const missing = await npm({ ...react, ...auth }, react);
    expect(missing?.status).toBe("fail");
    expect(missing?.reason).toMatch(/1 package.*better-auth.*npm ci/);
    const old = await npm(react, {
      "node_modules/react": { version: "18.0.0" },
    });
    expect(old?.status).toBe("fail");
  });

  it("ignores packages for other platforms and workspace links", async () => {
    const want = {
      ...react,
      "node_modules/@esbuild/linux-x64": { version: "1.0.0", optional: true },
      "node_modules/ui": { resolved: "packages/ui", link: true },
      "packages/ui": { version: "0.0.0" },
    };
    expect(await npm(want, react)).toMatchObject({ status: "pass" });
  });

  it("only warns when nothing is installed: commands.setup may install", async () => {
    expect(await npm(react)).toMatchObject({ status: "warn" });
  });

  it("warns when pnpm's record of what it installed differs from the lockfile", async () => {
    const pnpm = (installed: string) =>
      checkInstalled(
        fakeDeps({
          files: {
            [`${REPO}/pnpm-lock.yaml`]: "a: 1\r\n",
            [`${REPO}/node_modules/.pnpm/lock.yaml`]: installed,
          },
        }),
        REPO,
      );
    expect(await pnpm("a: 1\n")).toMatchObject({ status: "pass" });
    expect(await pnpm("a: 0\n")).toMatchObject({ status: "warn" });
  });

  it("says nothing without a lockfile, or with one it can't read", async () => {
    expect(await checkInstalled(fakeDeps(), REPO)).toBeUndefined();
    const broken = fakeDeps({ files: { [`${REPO}/package-lock.json`]: "{" } });
    expect(await checkInstalled(broken, REPO)).toBeUndefined();
  });
});
