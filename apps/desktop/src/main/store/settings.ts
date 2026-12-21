// Personal settings (theme). Lives in `app.getPath('userData')`, never the repo,
// per the plan's state split.
//
// Older files may still carry `defaultOrg`, `aiPreferApiKey` or
// `autoCheckUpdates`, settings this shell no longer has. The schema drops keys
// it doesn't know, so those files load as before and the keys are gone after the
// next save.
import { join } from "node:path";

import { app } from "electron";

import { Settings, type SettingsSaveRequest } from "../../shared/ipc";
import { readStore, saveStore } from "./json-file";

/** The defaults a fresh install starts from (and the fallback for a bad file). */
const DEFAULTS: Settings = {
  theme: "dark",
};

function storePath(): string {
  return join(app.getPath("userData"), "settings.json");
}

/** Merge a partial over a base, ignoring undefined fields (keeps every key set). */
function merge(base: Settings, patch: SettingsSaveRequest): Settings {
  return {
    theme: patch.theme ?? base.theme,
  };
}

// Serialize read-modify-write so two concurrent saves can't clobber each other.
let writeChain: Promise<unknown> = Promise.resolve();
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeChain.then(fn, fn);
  writeChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

// Merged over the defaults, so a partial or older file still yields every field.
async function readSettings() {
  return readStore(storePath(), Settings.partial(), () => ({}));
}

/** The saved settings; a missing or unreadable file reads as the defaults. */
export async function loadSettings(): Promise<Settings> {
  return merge(DEFAULTS, (await readSettings()).value);
}

/** Apply a partial update and persist; returns the full, saved settings. */
export function saveSettings(patch: SettingsSaveRequest): Promise<Settings> {
  return withLock(async () => {
    const read = await readSettings();
    const next = merge(merge(DEFAULTS, read.value), patch);
    await saveStore(storePath(), read, next);
    return next;
  });
}
