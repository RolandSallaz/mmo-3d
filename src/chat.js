import { CHAT_COOLDOWN_MS, CHAT_MESSAGE_LIMIT } from "../shared/chat.js";

import { enableHudDrag, keepHudWindowOnscreen } from "./hud-window.js";
import { createToolbarFold } from "./toolbar-fold.js";

const VISIBLE_MESSAGE_LIMIT = 60;

export function setupChat() {
  const panel = document.querySelector("#world-chat");
  const openButton = document.querySelector("#chat-open");
  const closeButton = document.querySelector("#chat-close");
  const setVisibility = createToolbarFold(panel, openButton);
  enableHudDrag(panel, panel.querySelector(".chat-window-header"));
  window.addEventListener("resize", () => keepHudWindowOnscreen(panel));
  const form = document.querySelector("#chat-form");
  const log = document.querySelector("#chat-log");
  const input = document.querySelector("#chat-input");
  const send = document.querySelector("#chat-send");
  const status = document.querySelector("#chat-status");
  input.maxLength = CHAT_MESSAGE_LIMIT;
  let room;
  let open = false;
  let nextSendAt = -Infinity;

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!room || input.disabled || !text) return;
    const now = performance.now();
    if (now < nextSendAt) {
      status.textContent = "Подождите перед отправкой следующего сообщения.";
      return;
    }
    nextSendAt = now + CHAT_COOLDOWN_MS;
    status.textContent = "";
    room.send("chat:send", text);
    input.value = "";
    input.focus();
  });

  closeButton.addEventListener("click", () => {
    open = false;
    setVisibility(Boolean(room), open, true);
    openButton.focus();
  });
  openButton.addEventListener("click", () => {
    open = true;
    openButton.removeAttribute("data-unread");
    setVisibility(Boolean(room), open);
    keepHudWindowOnscreen(panel);
    log.scrollTop = log.scrollHeight;
    closeButton.focus();
  });

  return {
    bind(nextRoom) {
      room = nextRoom;
      nextSendAt = -Infinity;
      setVisibility(Boolean(room), open);
      keepHudWindowOnscreen(panel);
      status.textContent = "";
      input.value = "";
      input.disabled = send.disabled = !room;
      log.replaceChildren();
      openButton.removeAttribute("data-unread");
      if (!room) return;

      const current = room;
      room.onMessage("chat:message", ({ nickname, text }) => {
        if (room !== current) return;
        if (!open) openButton.setAttribute("data-unread", "");
        const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 12;
        const line = document.createElement("li");
        const name = document.createElement("strong");
        name.textContent = nickname;
        line.append(name, document.createTextNode(text));
        log.append(line);
        if (log.children.length > VISIBLE_MESSAGE_LIMIT) log.firstElementChild.remove();
        if (atBottom) log.scrollTop = log.scrollHeight;
      });
      room.onMessage("chat:slow", () => {
        if (room === current) status.textContent = "Подождите перед отправкой следующего сообщения.";
      });
      room.onDrop(() => {
        if (room !== current) return;
        input.disabled = send.disabled = true;
        status.textContent = "Переподключение…";
      });
      room.onReconnect(() => {
        if (room !== current) return;
        input.disabled = send.disabled = false;
        status.textContent = "";
      });
    },
  };
}
