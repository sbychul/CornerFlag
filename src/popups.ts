// Dropdown menu (design 3.1) and About window (design 8).
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import wordmark from "../src-tauri/icons/logo-wordmark.svg?raw";
import { ICON, REPO, esc, fmtDate, fmtTime, load, newerRelease, popup, read } from "./common.ts";
import type { Settings } from "./common.ts";

const win = getCurrentWindow();
type Status = { cooldown: number; lastOk: Record<string, number> }; // from the widget's tell()

export async function menu() {
  document.body.innerHTML = `<div class="menu surface">
    <button data-a="settings">${ICON.settings}<span>Settings</span></button>
    <button data-a="refresh">${ICON.reload}<span>Refresh now</span><em></em></button>
    <button data-a="about">${ICON.about}<span>About</span></button>
    <hr>
    <button data-a="quit">${ICON.quit}<span>Quit</span></button>
  </div>`;
  const refresh = document.querySelector<HTMLButtonElement>('[data-a="refresh"]')!;
  // The widget writes when manual refresh is allowed again (5 s cooldown or rate limit), and sends it: on macOS this
  // window sees the write late (issue #1).
  let sent = 0;
  listen<Status>("status", ({ payload }) => (sent = payload.cooldown));
  const paint = () => {
    const left = Math.ceil((Math.max(sent, read<number>("cf.cooldown") ?? 0) - Date.now()) / 1000);
    refresh.disabled = left > 0;
    refresh.querySelector("em")!.textContent = left > 0 ? `${left}s` : "";
  };
  setInterval(paint, 250);

  document.body.addEventListener("click", async (e) => {
    const a = (e.target as Element).closest<HTMLButtonElement>("button:enabled")?.dataset.a;
    if (!a) return;
    await win.hide();
    if (a === "quit") invoke("quit");
    else if (a === "refresh") emit("refresh");
    else emit("open", a); // the window places and shows itself, see popup()
  });
  await win.onFocusChanged(({ payload }) => (payload ? paint() : win.hide()));
}

/** Compare with the latest GitHub release and link to it. */
async function checkUpdate(version: string) {
  const box = document.querySelector<HTMLElement>(".update")!;
  const show = (state: string, text: string) => {
    box.className = `update ${state}`;
    box.querySelector("span")!.textContent = text;
  };
  try {
    const latest = await newerRelease(version);
    if (latest) {
      show("available", `Update available: v${latest}`);
      box.querySelector("button")!.onclick = () => openUrl(`${REPO}/releases/latest`);
    } else show("ok", "Up to date");
  } catch {
    show("unknown", "Couldn't check for updates");
  }
}

export async function about() {
  const version = await getVersion();
  document.body.innerHTML = `<div class="window surface about">
    <div class="title" data-tauri-drag-region><span data-tauri-drag-region>About</span><button class="close" title="Close">${ICON.close}</button></div>
    <div class="app">${wordmark}<span>Version ${esc(version)}</span></div>
    <div class="update"><i></i><span>Checking for updates…</span><button>Download ${ICON.arrow}</button></div>
    <hr>
    <dl><dt>Your team</dt><dd class="v-team"></dd><dt>Last updated</dt><dd class="v-last"></dd>
      <dt>Data</dt><dd>ESPN (unofficial API)</dd><dt>License</dt><dd>MIT</dd></dl>
    <div class="links"><button class="link" data-url="${REPO}">View on GitHub ${ICON.arrow}</button>
      <button class="link" data-url="${REPO}/issues/new">Report a bug ${ICON.arrow}</button></div>
  </div>`;
  document.querySelectorAll<HTMLElement>(".link").forEach((b) => b.addEventListener("click", () => openUrl(b.dataset.url!)));
  // From the settings event once Settings changes them: on macOS this window sees that localStorage write late (issue #1).
  let s = load();
  let sent: Status["lastOk"] = {};
  listen<Settings>("settings", ({ payload }) => ((s = payload), fill()));
  listen<Status>("status", ({ payload }) => ((sent = payload.lastOk), fill()));
  const fill = () => {
    // The oldest team's last success: how stale the widget can be.
    const { teams } = s;
    const oks = teams.map((t) => Math.max(sent[t.id] ?? 0, read<number>(`cf.lastOk.${t.id}`) ?? 0));
    const last = oks.length ? Math.min(...oks) : 0;
    document.querySelector(".v-team")!.textContent = teams[0] ? teams[0].short + (teams.length > 1 ? ` +${teams.length - 1}` : "") : "—";
    document.querySelector(".v-last")!.textContent = last ? `${fmtDate(new Date(last))} ${fmtTime(new Date(last), s.h24)}` : "—";
  };
  await document.fonts.ready;
  const { close } = popup(360, () => document.querySelector<HTMLElement>(".about")!.offsetHeight);
  document.querySelector(".close")!.addEventListener("click", close);
  // Re-check at most hourly: the About page lives as long as the app (GitHub allows 60 unauthenticated calls/h).
  let checked = 0;
  const refreshAll = () => {
    fill();
    if (Date.now() - checked > 3_600_000) (checked = Date.now()), checkUpdate(version);
  };
  refreshAll();
  await win.onFocusChanged(({ payload }) => payload && refreshAll());
}
