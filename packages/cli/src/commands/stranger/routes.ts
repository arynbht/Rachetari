import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

/** An address the project answers, read from its files. `[id]` marks a changing part. */
export interface Route {
  path: string;
  kind: "page" | "api";
}

const SKIP = /^(node_modules|dist|build|out|coverage|\..*)$/;
const MOST_FILES = 4000;

function filesUnder(dir: string): string[] {
  const found: string[] = [];
  const queue = [dir];
  for (let at = queue.shift(); at; at = queue.shift()) {
    let entries;
    try {
      entries = readdirSync(at, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.isDirectory() && !SKIP.test(e.name)) queue.push(join(at, e.name));
      if (e.isFile()) found.push(join(at, e.name).replaceAll("\\", "/"));
    }
    if (found.length > MOST_FILES) break;
  }
  return found;
}

const CODE = /\.(tsx?|jsx?|mjs|svelte|vue)$/;

/** `app/(shop)/notes/[id]/page.tsx` is `/notes/[id]`: groups and slots aren't addresses. */
const address = (folder: string): string =>
  `/${folder
    .split("/")
    .filter((part) => part && !/^\(.*\)$|^@/.test(part))
    .join("/")}`;

/** Next.js (both routers), SvelteKit, and Vercel's `api/` folder: a file is an address. */
function fileRoute(file: string): Route | undefined {
  const next = /^(?:src\/)?app\/(.*?)\/?(page|route)\.[jt]sx?$/.exec(file);
  if (next)
    return {
      path: address(next[1] ?? ""),
      kind: next[2] === "route" ? "api" : "page",
    };
  const svelte = /^src\/routes\/(.*?)\/?\+(page\.svelte|server\.[jt]s)$/.exec(
    file,
  );
  if (svelte)
    return {
      path: address(svelte[1] ?? ""),
      kind: svelte[2] === "page.svelte" ? "page" : "api",
    };
  const page = /^(?:src\/)?(pages|api)\/(.+)\.[jt]sx?$/.exec(file);
  const rest = page?.[2] ?? "";
  if (!page || /(^|\/)_|\.test$|\.d$/.test(rest)) return undefined;
  const path = `/${page[1] === "api" ? "api/" : ""}${rest}`.replace(
    /\/index$/,
    "",
  );
  return { path: path || "/", kind: path.startsWith("/api/") ? "api" : "page" };
}

const SERVER_ROUTE =
  /\b(?:app|router|server|fastify)\.(?:get|post|put|patch)\(\s*["'`](\/[\w\-/:.]*)["'`]/g;
const REACT_ROUTE = /<Route\b[^>]*?\bpath=["'](\/[\w\-/:]*)["']/g;

const withBrackets = (path: string): string => path.replace(/:(\w+)/g, "[$1]");

/** Express, Hono, Fastify and React Router say their addresses in the code. */
function codeRoutes(text: string): Route[] {
  const found = (shape: RegExp, kind: Route["kind"]) =>
    [...text.matchAll(shape)].map((m) => ({
      path: withBrackets(m[1] ?? "/"),
      kind,
    }));
  return [...found(SERVER_ROUTE, "api"), ...found(REACT_ROUTE, "page")];
}

export function findRoutes(project: string): Route[] {
  const files = filesUnder(project).map((full) => ({
    full,
    name: relative(project, full).replaceAll("\\", "/"),
  }));
  const routes = files.flatMap(({ full, name }) => {
    if (!CODE.test(name) || /\.(test|spec)\./.test(name)) return [];
    const route = fileRoute(name);
    return route ? [route] : codeRoutes(readFileSync(full, "utf8"));
  });
  const byPath = new Map(routes.map((r) => [r.path, r]));
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}

/** Tables the project's own SQL creates, as Supabase migrations do. */
export function findTables(project: string): string[] {
  const sql = filesUnder(join(project, "supabase"))
    .filter((f) => f.endsWith(".sql"))
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
  const created =
    /create table\s+(?:if not exists\s+)?(?:"?public"?\.)?"?(\w+)"?\s*\(/gi;
  return [...new Set([...sql.matchAll(created)].map((m) => m[1] ?? ""))];
}
