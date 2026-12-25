import type { ProcessRunner, RunEvent } from "@arynbht/rachetari-runner";

/**
 * Refit 4.20: tell the owner when a run needs them (a card held or asking) or ends,
 * without opening the shell. A desktop notification through what the OS already has
 * (no dependency), plus an optional push to a private topic URL from
 * rachetari.json `notify.url` (for example an ntfy topic). A notifier that is missing or
 * fails never breaks the run.
 */
export interface Notice {
  title: string;
  body: string;
}

/** The events worth a notification; everything else is quiet. */
export function noticeFor(e: RunEvent): Notice | undefined {
  const first = (s: string) => s.split("\n")[0] ?? "";
  switch (e.type) {
    case "held":
      return {
        title: `Rachetari: ${e.cardId} held`,
        body: `${e.reason}: ${first(e.detail)}`,
      };
    case "question":
      return {
        title: `Rachetari: ${e.cardId} needs you`,
        body: first(e.detail),
      };
    case "run-stopped":
      return {
        title: "Rachetari: run finished",
        body:
          e.reason === "complete"
            ? "Every card ran. The report is in .rachetari/run-report.md."
            : `Stopped: ${e.reason}. The report is in .rachetari/run-report.md.`,
      };
    default:
      return undefined;
  }
}

const TOAST = [
  "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null",
  "$t = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)",
  "$x = $t.GetElementsByTagName('text')",
  "$x.Item(0).AppendChild($t.CreateTextNode($env:RACHETARI_TITLE)) > $null",
  "$x.Item(1).AppendChild($t.CreateTextNode($env:RACHETARI_BODY)) > $null",
  "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('Rachetari').Show([Windows.UI.Notifications.ToastNotification]::new($t))",
].join("; ");

/**
 * The command that shows a desktop notification on this platform. The text travels in
 * environment variables, never in the command line, so nothing in it is ever run.
 */
export function desktopCommand(
  platform: string,
  n: Notice,
): { bin: string; args: string[]; env: Record<string, string> } {
  const env = { RACHETARI_TITLE: n.title, RACHETARI_BODY: n.body };
  if (platform === "win32")
    return {
      bin: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-Command", TOAST],
      env,
    };
  if (platform === "darwin")
    return {
      bin: "osascript",
      args: [
        "-e",
        'display notification (system attribute "RACHETARI_BODY") with title (system attribute "RACHETARI_TITLE")',
      ],
      env,
    };
  return {
    bin: "notify-send",
    args: ["--app-name=Rachetari", n.title, n.body],
    env,
  };
}

export interface NotifierDeps {
  proc: ProcessRunner;
  platform: string;
  env: Readonly<Record<string, string | undefined>>;
  cwd: string;
  /** rachetari.json `notify.url`: a private topic to POST each notice to. */
  pushUrl?: string | undefined;
  fetch?: (
    url: string,
    init: { method: string; headers: Record<string, string>; body: string },
  ) => Promise<unknown>;
}

export interface Notifier {
  notify(n: Notice): void;
  event(e: RunEvent): void;
  /** Resolves when every notice sent so far has been tried. */
  flush(): Promise<void>;
}

const definedOnly = (
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(env).filter(
      (e): e is [string, string] => e[1] !== undefined,
    ),
  );

export function createNotifier(d: NotifierDeps): Notifier {
  let queue: Promise<void> = Promise.resolve();
  const quietly = (p: () => Promise<unknown>) => {
    queue = queue.then(p).then(
      () => undefined,
      () => undefined,
    );
  };
  const notify = (n: Notice) => {
    const cmd = desktopCommand(d.platform, n);
    quietly(() =>
      d.proc.run({
        bin: cmd.bin,
        args: cmd.args,
        cwd: d.cwd,
        env: { ...definedOnly(d.env), ...cmd.env },
        timeoutMs: 15_000,
      }),
    );
    const url = d.pushUrl;
    const send = d.fetch;
    if (url && send)
      quietly(() =>
        send(url, {
          method: "POST",
          headers: { Title: n.title },
          body: n.body,
        }),
      );
  };
  return {
    notify,
    event(e) {
      const n = noticeFor(e);
      if (n) notify(n);
    },
    flush: () => queue,
  };
}

/** rachetari.json `notify.url`, when it is an https URL; anything else is ignored. */
export function pushUrlOf(
  rachetariJson: string | undefined,
): string | undefined {
  try {
    const url = (
      JSON.parse(rachetariJson ?? "") as { notify?: { url?: unknown } }
    ).notify?.url;
    return typeof url === "string" && url.startsWith("https://")
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The text of `rachetari notify`: the message argument, else the `message` field of the
 * JSON a Claude Code Notification hook passes on stdin.
 */
export function hookMessage(arg: string | undefined, stdin: string): Notice {
  if (arg && arg.trim()) return { title: "Claude Code", body: arg.trim() };
  try {
    const j = JSON.parse(stdin) as { message?: unknown; title?: unknown };
    return {
      title: typeof j.title === "string" && j.title ? j.title : "Claude Code",
      body:
        typeof j.message === "string" && j.message ? j.message : "needs you",
    };
  } catch {
    return { title: "Claude Code", body: stdin.trim() || "needs you" };
  }
}

/** The real notifier for a repo: the OS's own notifier, plus its `notify.url` if set. */
export async function realNotifier(
  env: Pick<NotifierDeps, "proc" | "platform" | "env"> & {
    fs: { readText(path: string): Promise<string> };
  },
  repo: string,
): Promise<Notifier> {
  const text = await env.fs
    .readText(`${repo}/rachetari.json`)
    .catch(() => undefined);
  return createNotifier({
    proc: env.proc,
    platform: env.platform,
    env: env.env,
    cwd: repo,
    pushUrl: pushUrlOf(text),
    fetch: (url, init) => fetch(url, init),
  });
}
