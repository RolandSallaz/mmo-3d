import { CHAT_MESSAGE_LIMIT } from "../shared/chat.js";
import { enableHudDrag, keepHudWindowOnscreen } from "./hud-window.js";
import { createToolbarFold } from "./toolbar-fold.js";

export const PARTY_RALLY = "party-rally";
export const PARTY_COLOR = "#86f2a9";

export function setupParty(onChange, showRally) {
  const get = (id) => document.getElementById(id);
  const panel = get("party-panel");
  const openButton = get("party-open");
  const inventoryButton = get("inventory-party");
  const closeButton = get("party-close");
  const create = get("party-create");
  const session = get("party-session");
  const invitations = get("party-invitations");
  const roster = get("party-members");
  const inviteForm = get("party-invite-form");
  const inviteTarget = get("party-invite-target");
  const inviteButton = inviteForm.querySelector("button");
  const rally = get("party-rally");
  const rallyMap = get("party-rally-map");
  const clearRally = get("party-rally-clear");
  const leave = get("party-leave");
  const status = get("party-status");
  const log = get("party-chat-log");
  const input = get("party-chat-input");
  const chatForm = get("party-chat-form");
  const setVisibility = createToolbarFold(panel, openButton);
  enableHudDrag(panel, panel.querySelector("header"));
  input.maxLength = CHAT_MESSAGE_LIMIT;

  let room;
  let players;
  let connected = false;
  let open = false;
  let state = { members: [], invites: [] };
  let members = new Set();
  let rosterKey;
  let inviteKey;

  const send = (action, target) => {
    if (connected) room.send("party:action", { action, target });
  };
  const leader = () => state.leader === room?.sessionId && members.size > 0;

  function actionButton(label, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "console-action";
    button.textContent = label;
    button.disabled = !connected;
    button.addEventListener("click", action);
    return button;
  }

  function updatePlayers(next) {
    players = next;
    if (!open) return;
    const rows = state.members.map((member) => {
      const ship = players?.get(member.id);
      return { ...member, hp: ship?.hp, maxHp: ship?.maxHp, landing: ship?.landing };
    });
    const key = JSON.stringify([state.leader, connected, rows]);
    if (key !== rosterKey) {
      rosterKey = key;
      const focused = document.activeElement?.dataset.partyControl;
      roster.replaceChildren(...rows.map((member) => {
        const row = document.createElement("li");
        const name = document.createElement("strong");
        name.textContent = member.id === state.leader ? `${member.nickname} · лидер` : member.nickname;
        const detail = document.createElement("span");
        detail.textContent = !member.online ? "Не в сети" : member.hp === 0 ? "Возрождение" :
          member.landing === "landed" ? "В порту" : member.hp === undefined ? "" : `${member.hp}/${member.maxHp} HP`;
        row.append(name, detail);
        if (leader() && member.id !== room.sessionId) {
          const promote = actionButton("Передать лидерство", () => send("promote", member.id));
          const kick = actionButton("Исключить", () => send("kick", member.id));
          promote.disabled ||= !member.online;
          promote.dataset.partyControl = `promote:${member.id}`;
          kick.dataset.partyControl = `kick:${member.id}`;
          row.append(promote, kick);
        }
        return row;
      }));
      if (focused) [...roster.querySelectorAll("button")].find((button) => button.dataset.partyControl === focused)?.focus();
    }
    const candidates = [];
    if (leader()) for (const [id, player] of room?.state?.roster ?? players ?? []) {
      if (members.has(id) || id.startsWith("npc:")) continue;
      const factions = room?.state?.rosterFactions;
      if (factions && factions.get(id) !== factions.get(room.sessionId)) continue;
      if (typeof player === "string") candidates.push([id, player]);
      else if (player.online) candidates.push([id, player.nickname]);
    }
    const nextKey = JSON.stringify(candidates);
    if (nextKey !== inviteKey) {
      inviteKey = nextKey;
      const selected = inviteTarget.value;
      inviteTarget.replaceChildren(...candidates.map(([id, nickname]) => new Option(nickname, id)));
      if (candidates.some(([id]) => id === selected)) inviteTarget.value = selected;
    }
    const local = players?.get(room?.sessionId);
    inviteTarget.disabled = inviteButton.disabled = !connected || !candidates.length || members.size >= 5;
    rally.disabled = !connected || !local?.hp || Boolean(local.landing);
  }

  function render() {
    invitations.replaceChildren(...state.invites.map(({ id, nickname }) => {
      const row = document.createElement("li");
      const name = document.createElement("strong");
      name.textContent = nickname;
      row.append(name, actionButton("Принять", () => send("accept", id)), actionButton("Отклонить", () => send("decline", id)));
      return row;
    }));
    invitations.hidden = !state.invites.length;
    openButton.classList.toggle("has-invite", state.invites.length > 0);
    openButton.setAttribute("aria-label", state.invites.length ? "Открыть приглашения в группу" : "Открыть группу");
    inventoryButton.textContent = state.invites.length ? "Группа · приглашение" : "Группа";
    create.hidden = Boolean(members.size);
    session.hidden = !members.size;
    inviteForm.hidden = rally.hidden = !leader();
    clearRally.hidden = !leader() || !state.rally;
    rallyMap.hidden = !state.rally;
    create.disabled = leave.disabled = input.disabled = clearRally.disabled = !connected;
    chatForm.querySelector("button").disabled = !connected;
    updatePlayers(players);
  }

  function openPanel() {
    open = true;
    setVisibility(Boolean(room), open);
    render();
    keepHudWindowOnscreen(panel);
    closeButton.focus();
  }
  openButton.addEventListener("click", openPanel);
  closeButton.addEventListener("click", () => {
    open = false;
    setVisibility(Boolean(room), open, true);
    openButton.focus();
  });
  window.addEventListener("resize", () => keepHudWindowOnscreen(panel));
  create.addEventListener("click", () => send("create"));
  leave.addEventListener("click", () => send("leave"));
  rally.addEventListener("click", () => send("rally"));
  clearRally.addEventListener("click", () => send("clear-rally"));
  rallyMap.addEventListener("click", () => showRally(PARTY_RALLY));
  inviteForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (inviteTarget.value) send("invite", inviteTarget.value);
  });
  chatForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!connected || !members.size || !text) return;
    room.send("party:chat", text);
    input.value = "";
  });

  return {
    open: openPanel,
    isAlly: (id) => members.has(id) && id !== room?.sessionId,
    get rallyPoint() {
      return state.rally && { ...state.rally, id: PARTY_RALLY, label: "Точка сбора группы", color: PARTY_COLOR };
    },
    updatePlayers,
    bind(nextRoom) {
      room = nextRoom;
      connected = Boolean(room);
      inventoryButton.hidden = !room;
      players = undefined;
      state = { members: [], invites: [] };
      members = new Set();
      log.replaceChildren();
      status.textContent = "";
      input.value = "";
      setVisibility(Boolean(room), open);
      render();
      if (!room) return;
      const current = room;
      room.onMessage("party:state", (next) => {
        if (room !== current) return;
        if (!next.members.length || !state.members.length) log.replaceChildren();
        state = next;
        members = new Set(next.members.map(({ id }) => id));
        render();
        onChange();
      });
      room.onMessage("party:notice", (message) => {
        if (room === current) status.textContent = message;
      });
      room.onMessage("party:chat", ({ nickname, text }) => {
        if (room !== current) return;
        const row = document.createElement("li");
        const name = document.createElement("strong");
        name.textContent = nickname;
        row.append(name, document.createTextNode(` ${text}`));
        log.append(row);
        if (log.children.length > 40) log.firstElementChild.remove();
        log.scrollTop = log.scrollHeight;
      });
      room.onDrop(() => {
        if (room !== current) return;
        connected = false;
        status.textContent = "Переподключение…";
        render();
      });
      room.onReconnect(() => {
        if (room !== current) return;
        connected = true;
        status.textContent = "";
        send("state");
        render();
      });
      send("state");
    },
  };
}
