import { isCatchAll, isOk } from "../answers.js";
import type { Send } from "../client.js";
import { isPageSignIn } from "../config.js";
import type { Context } from "../context.js";
import { attempt, brokeIn, CantTry, held, notTried } from "../outcome.js";
import type { Check } from "./check.js";

const SETTINGS = /NODE_ENV|DATABASE_URL|process\.env|"env"\s*:\s*\{/;
const API_DOCS = /"(openapi|swagger)"\s*:\s*"|swagger-ui|redoc/i;

const PAGES: ReadonlyArray<[path: string, looksLike: RegExp]> = [
  ["/debug", SETTINGS],
  ["/api/debug", SETTINGS],
  ["/api/env", SETTINGS],
  ["/actuator/env", /propertySources/],
  ["/phpinfo.php", /phpinfo\(\)|PHP Version/],
  ["/server-status", /Apache Server Status/],
  ["/_profiler", /Symfony Profiler/],
  ["/telescope", /Laravel Telescope/],
  ["/metrics", /^# (HELP|TYPE) /m],
  ["/api-docs", API_DOCS],
  ["/docs", API_DOCS],
  ["/swagger", API_DOCS],
  ["/swagger.json", API_DOCS],
  ["/openapi.json", API_DOCS],
  ["/api/openapi.json", API_DOCS],
  ["/graphiql", /graphiql/i],
];

export const debugPages: Check = {
  id: "sec.exposed.debug",
  title: "Debug and API-docs pages left open",
  run: (ctx) =>
    attempt(async () => {
      const open = [];
      for (const [path, looksLike] of PAGES) {
        const answer = await ctx.client.open(ctx.at(path));
        if (
          isOk(answer) &&
          !isCatchAll(answer, ctx.nonsense) &&
          looksLike.test(answer.body)
        )
          open.push(brokeIn(`Anyone can open ${path}.`, answer.repeat));
      }
      return open.length > 0
        ? open
        : held(
            `None of ${PAGES.length} usual debug and API-docs pages is open.`,
          );
    }),
};

/** Lines only the inside of a program writes. */
const INSIDE = [
  /\bat .{1,99}\(?(?:file:\/\/)?\/?[\w./\\:@-]+\.[cm]?[jt]sx?:\d+:\d+/,
  /Traceback \(most recent call last\)/,
  /File "[^"]+", line \d+/,
  /node_modules\//,
  /SQLSTATE|PrismaClient\w*Error|syntax error at or near/,
];

const showsInside = (body: string): boolean => INSIDE.some((r) => r.test(body));

function badRequests(ctx: Context): Send[] {
  const requests: Send[] = [
    { url: ctx.at("/%E0%A4%A") },
    { url: ctx.at("/api/%E0%A4%A") },
    { url: ctx.at("/api?id[]=%00&id[x]=1") },
  ];
  const signIn = ctx.config.accounts?.a?.signIn;
  const json = [
    ...(signIn && !isPageSignIn(signIn) ? [signIn.request] : []),
    ...(ctx.config.ai ? [ctx.config.ai.request] : []),
  ];
  for (const request of json) {
    const [method = "POST", address = "/"] = request.split(" ");
    if (method === "GET" || address.includes("<")) continue;
    requests.push({
      url: ctx.at(address),
      method,
      headers: { "content-type": "application/json" },
      body: '{"broken',
      changes: false,
    });
  }
  return requests;
}

export const errorPages: Check = {
  id: "sec.exposed.debug",
  title: "What an error gives away",
  run: (ctx) =>
    attempt(async () => {
      if (ctx.devServer)
        return notTried(
          "this is the development server, which shows its errors on purpose. Build the app and start that one.",
        );
      const answers = [...ctx.nonsense];
      const skipped = [];
      for (const request of badRequests(ctx)) {
        try {
          answers.push(await ctx.client.send(request));
        } catch (e) {
          if (!(e instanceof CantTry)) throw e;
          skipped.push(notTried(e.message));
        }
      }
      const open = answers
        .filter((a) => showsInside(a.body))
        .map((a) =>
          brokeIn(
            `An error at ${a.url.pathname} shows a stranger where your code is and how it failed.`,
            a.repeat,
          ),
        );
      return open.length > 0
        ? open
        : [
            held(
              `${answers.length} broken requests gave nothing away about the inside.`,
            ),
            ...skipped,
          ];
    }),
};
