import { describe, expect, it } from "vitest";

import type { ProcessSpec, RunEvent } from "@arynbht/rachetari-runner";

import {
  createNotifier,
  desktopCommand,
  hookMessage,
  noticeFor,
  pushUrlOf,
} from "./notify.js";

const ok = { code: 0, stdout: "", stderr: "", timedOut: false };

describe("notifications (refit 4.20)", () => {
  it("notifies on a hold, a question and the run's end, and on nothing else", () => {
    const events: RunEvent[] = [
      { type: "card-started", cardId: "T-1" },
      {
        type: "held",
        cardId: "T-1",
        reason: "checks-failed-twice",
        detail: "tests\nmore",
      },
      { type: "question", cardId: "T-2", detail: "which table?" },
      { type: "merged", cardId: "T-3", sha: "abc" },
      { type: "run-stopped", reason: "complete" },
    ];
    expect(events.map((e) => noticeFor(e)?.title)).toEqual([
      undefined,
      "Rachetari: T-1 held",
      "Rachetari: T-2 needs you",
      undefined,
      "Rachetari: run finished",
    ]);
    expect(noticeFor(events[1]!)?.body).toBe("checks-failed-twice: tests");
  });

  it("uses each OS's own notifier and keeps the text out of the command line", () => {
    const n = { title: "T; rm -rf", body: "$(boom)" };
    for (const platform of ["win32", "darwin", "linux"]) {
      const c = desktopCommand(platform, n);
      expect(c.env).toEqual({
        RACHETARI_TITLE: n.title,
        RACHETARI_BODY: n.body,
      });
      if (platform !== "linux") expect(c.args.join(" ")).not.toContain("boom");
    }
    expect(desktopCommand("win32", n).bin).toBe("powershell.exe");
    expect(desktopCommand("darwin", n).bin).toBe("osascript");
    expect(desktopCommand("linux", n)).toMatchObject({
      bin: "notify-send",
      args: ["--app-name=Rachetari", n.title, n.body],
    });
  });

  it("sends each notice once, to the desktop and the push URL, and survives both failing", async () => {
    const ran: ProcessSpec[] = [];
    const posted: Array<{ url: string; body: string }> = [];
    const n = createNotifier({
      proc: {
        run: (s) => {
          ran.push(s);
          return Promise.reject(new Error("notify-send: not found"));
        },
      },
      platform: "linux",
      env: { PATH: "/bin", EMPTY: undefined },
      cwd: "/r",
      pushUrl: "https://ntfy.example/topic",
      fetch: (url, init) => {
        posted.push({ url, body: init.body });
        return Promise.reject(new Error("offline"));
      },
    });
    n.event({ type: "question", cardId: "T-2", detail: "which table?" });
    n.event({ type: "note", cardId: "T-2", detail: "quiet" });
    await expect(n.flush()).resolves.toBeUndefined();
    expect(ran).toHaveLength(1);
    expect(ran[0]?.env).toMatchObject({
      PATH: "/bin",
      RACHETARI_BODY: "which table?",
    });
    expect(ran[0]?.env && "EMPTY" in ran[0].env).toBe(false);
    expect(posted).toEqual([
      { url: "https://ntfy.example/topic", body: "which table?" },
    ]);
  });

  it("pushes nowhere without an https notify.url", () => {
    expect(pushUrlOf('{"notify":{"url":"https://ntfy.sh/x"}}')).toBe(
      "https://ntfy.sh/x",
    );
    expect(pushUrlOf('{"notify":{"url":"http://ntfy.sh/x"}}')).toBeUndefined();
    expect(pushUrlOf("not json")).toBeUndefined();
    expect(pushUrlOf(undefined)).toBeUndefined();
    void ok;
  });

  it("reads a Claude Code Notification hook's message from stdin", () => {
    expect(
      hookMessage(undefined, '{"message":"Claude needs your permission"}'),
    ).toEqual({
      title: "Claude Code",
      body: "Claude needs your permission",
    });
    expect(hookMessage("done", "")).toEqual({
      title: "Claude Code",
      body: "done",
    });
    expect(hookMessage(undefined, "plain text")).toEqual({
      title: "Claude Code",
      body: "plain text",
    });
  });
});
