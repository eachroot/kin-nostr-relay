"use strict";

const byId = (id) => document.getElementById(id);
const zh = document.documentElement.lang === "zh-CN";
const menu = byId("menu");
const closeNav = () => menu.setAttribute("aria-expanded", "false");
const narrow = window.matchMedia("(max-width: 800px)");

function adaptNav() {
  closeNav();
  menu.hidden = !narrow.matches;
}
adaptNav();
narrow.addEventListener("change", adaptNav);
menu.addEventListener("click", () => {
  menu.setAttribute("aria-expanded", String(menu.getAttribute("aria-expanded") !== "true"));
});
document.addEventListener("click", (event) => {
  if (!menu.contains(event.target)) closeNav();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    closeNav();
    menu.focus();
  }
});

const language = byId("language");
function syncLocation() {
  const fragment = location.hash.slice(1);
  language.hash = ["guide", "how", "faq", "demo"].includes(fragment) ? fragment : "";
  if (fragment === "demo") byId("demo").open = true;
}
window.addEventListener("hashchange", syncLocation);
syncLocation();

const copy = byId("copy");
const source = byId("source");
const notice = byId("notice");
copy.hidden = false;
let reset;
copy.addEventListener("click", async () => {
  clearTimeout(reset);
  try {
    await navigator.clipboard.writeText(source.textContent);
    notice.textContent = zh ? "已复制" : "Copied to clipboard";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(source);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    notice.textContent = zh ? "已选中，请手动复制。" : "Text selected. Copy it manually.";
  }
  reset = setTimeout(() => { notice.textContent = ""; }, 4500);
});

const demo = byId("demo");
const statusText = byId("demo-state");
const retry = byId("retry");
function loadComments() {
  if (!demo.open || demo.querySelector("script")) return;
  statusText.textContent = zh ? "正在加载评论…" : "Loading comments…";
  retry.hidden = true;
  const script = document.createElement("script");
  script.src = "https://cdn.eachroot.com/kintalk/v1/comments.js";
  script.dataset.theme = "light";
  script.dataset.lang = document.documentElement.lang;
  script.dataset.relay = "wss://kintalk.eachroot.com/";
  // Keep both languages on the original public demo thread.
  // Stable thread identifier. The relay and script use separate service URLs.
  script.dataset.topic = "https://comments.ethna.me/69f57512-9393-41fe-b2a3-0546c4ca4f52/";
  script.onload = () => { statusText.textContent = ""; };
  script.onerror = () => {
    script.remove();
    statusText.textContent = zh ? "无法加载评论组件。" : "Could not load the widget.";
    retry.hidden = false;
  };
  demo.append(script);
}
demo.addEventListener("toggle", loadComments);
retry.addEventListener("click", loadComments);
document.querySelector('a[href="#demo"]').addEventListener("click", () => {
  demo.open = true;
});
loadComments();
