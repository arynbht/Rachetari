import type { Readable, Writable } from "node:stream";

type Params = Record<string, unknown>;

interface Message {
  id?: number;
  method?: string;
  params?: Params;
  sessionId?: string;
  result?: Params;
  error?: { message: string };
}

const ANSWER_MS = 30_000;

/**
 * Chrome's own remote control (the DevTools protocol) over the two pipes it was started
 * with. No port is opened, so nothing else on the machine can join in.
 */
export class DevTools {
  #next = 1;
  #waiting = new Map<number, (m: Message) => void>();
  #listeners = new Map<string, (params: Params) => void>();
  #rest = "";

  constructor(
    private readonly to: Writable,
    from: Readable,
  ) {
    from.setEncoding("utf8");
    from.on("data", (text: string) => this.#receive(text));
    from.on("close", () => this.#failAll("the browser closed"));
    to.on("error", () => this.#failAll("the browser closed"));
  }

  send(
    method: string,
    params: Params = {},
    sessionId?: string,
  ): Promise<Params> {
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      const late = setTimeout(() => {
        this.#waiting.delete(id);
        reject(new Error(`the browser did not answer ${method}`));
      }, ANSWER_MS);
      this.#waiting.set(id, (m) => {
        clearTimeout(late);
        if (m.error) reject(new Error(`${method}: ${m.error.message}`));
        else resolve(m.result ?? {});
      });
      this.to.write(
        `${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`,
      );
    });
  }

  on(sessionId: string, method: string, run: (params: Params) => void): void {
    this.#listeners.set(`${sessionId} ${method}`, run);
  }

  #receive(text: string): void {
    const parts = (this.#rest + text).split("\0");
    this.#rest = parts.pop() ?? "";
    for (const part of parts) {
      const m = JSON.parse(part) as Message;
      if (m.id !== undefined) {
        this.#waiting.get(m.id)?.(m);
        this.#waiting.delete(m.id);
      } else
        this.#listeners.get(`${m.sessionId} ${m.method}`)?.(m.params ?? {});
    }
  }

  #failAll(message: string): void {
    for (const answer of this.#waiting.values()) answer({ error: { message } });
    this.#waiting.clear();
  }
}
