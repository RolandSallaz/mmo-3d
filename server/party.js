import { sameFaction } from "../shared/factions.js";
import { CHAT_COOLDOWN_MS, CHAT_MESSAGE_LIMIT } from "../shared/chat.js";

const PARTY_LIMIT = 5;
const INVITE_MS = 45_000;
const INVITE_COOLDOWN_MS = 700;

export class Parties {
  members = new Map();
  invitations = new Map();
  lastInvite = new Map();
  lastChat = new Map();

  constructor(room) {
    this.room = room;
  }

  player(id) {
    if (typeof id === "string" && !id.startsWith("npc:")) return this.room.state.players.get(id);
  }

  allies(a, b) {
    const party = this.members.get(a);
    return Boolean(party && party === this.members.get(b));
  }

  teammates(id) {
    return this.members.get(id)?.members ?? [];
  }

  send(id, type, payload) {
    this.room.clients.getById(id)?.send(type, payload);
  }

  snapshot(id) {
    const party = this.members.get(id);
    const describe = (member) => {
      const player = this.player(member);
      return { id: member, nickname: player.nickname, online: player.online };
    };
    this.send(id, "party:state", {
      leader: party?.leader,
      members: party ? [...party.members].map(describe) : [],
      rally: party?.rally,
      invites: [...(this.invitations.get(id)?.keys() ?? [])].map(describe),
    });
  }

  publish(party) {
    for (const id of party.members) this.snapshot(id);
  }

  removeInvite(target, leader) {
    const pending = this.invitations.get(target);
    if (!pending?.delete(leader)) return false;
    if (!pending.size) this.invitations.delete(target);
    return true;
  }

  revokeInvites(leader) {
    for (const target of this.invitations.keys()) {
      if (this.removeInvite(target, leader)) this.snapshot(target);
    }
  }

  expire(now) {
    for (const [target, pending] of this.invitations) {
      let changed = false;
      for (const [leader, until] of pending) {
        if (now >= until) changed = this.removeInvite(target, leader) || changed;
      }
      if (changed) this.snapshot(target);
    }
  }

  remove(id) {
    const party = this.members.get(id);
    if (!party) return;
    this.members.delete(id);
    party.members.delete(id);
    if (id === party.leader) {
      this.revokeInvites(id);
      party.leader = [...party.members].find((member) => this.player(member)?.online) ?? party.members.values().next().value;
    }
    this.snapshot(id);
    this.publish(party);
  }

  disconnect(id) {
    this.invitations.delete(id);
    this.remove(id);
    this.lastInvite.delete(id);
    this.lastChat.delete(id);
  }

  action(id, message, now) {
    const player = this.player(id);
    if (!player?.online || !message) return;
    const { action, target } = message;
    const fail = (text) => this.send(id, "party:notice", text);
    const party = this.members.get(id);
    if ((action === "invite" || action === "accept") && !sameFaction(player.faction, this.player(target)?.faction)) {
      return fail("В группу можно пригласить только пилотов своей фракции.");
    }
    if (action === "state") return this.snapshot(id);
    if (action === "create" && !party) {
      const next = { leader: id, members: new Set([id]) };
      this.members.set(id, next);
      this.invitations.delete(id);
      this.snapshot(id);
    } else if (action === "invite" && party?.leader === id) {
      if (now - (this.lastInvite.get(id) ?? -Infinity) < INVITE_COOLDOWN_MS) return;
      this.lastInvite.set(id, now);
      if (party.members.size >= PARTY_LIMIT) return fail("В группе уже пять пилотов.");
      if (!this.player(target)?.online || this.members.has(target)) return fail("Пилот недоступен для приглашения.");
      const pending = this.invitations.get(target) ?? new Map();
      if (pending.has(id) || pending.size >= PARTY_LIMIT) return fail("У пилота уже есть приглашение или список приглашений заполнен.");
      pending.set(id, now + INVITE_MS);
      this.invitations.set(target, pending);
      this.snapshot(target);
      fail("Приглашение отправлено.");
    } else if (action === "accept" || action === "decline") {
      const until = this.invitations.get(id)?.get(target);
      if (!this.removeInvite(id, target)) return;
      const invited = this.members.get(target);
      if (action === "decline") return this.snapshot(id);
      if (party || now >= until || invited?.leader !== target || !this.player(target)?.online ||
          invited.members.size >= PARTY_LIMIT) {
        this.snapshot(id);
        return fail("Приглашение больше недействительно.");
      }
      this.invitations.delete(id);
      this.members.set(id, invited);
      invited.members.add(id);
      for (const member of invited.members) {
        const ship = this.player(member);
        if (this.allies(member, ship.attackTarget)) ship.attackTarget = "";
      }
      this.publish(invited);
    } else if (action === "leave") {
      this.remove(id);
    } else if (party?.leader === id) {
      if (action === "kick" && target !== id && party.members.has(target)) {
        this.remove(target);
        this.send(target, "party:notice", "Вы исключены из группы.");
      } else if (action === "promote" && target !== id && party.members.has(target) && this.player(target)?.online) {
        this.revokeInvites(id);
        party.leader = target;
        this.publish(party);
      } else if (action === "rally" && player.hp && !player.landing) {
        party.rally = { x: player.x, y: player.y };
        this.publish(party);
      } else if (action === "clear-rally") {
        delete party.rally;
        this.publish(party);
      }
    }
  }

  chat(id, message, now) {
    const player = this.player(id);
    const party = this.members.get(id);
    if (!player?.online || !party || typeof message !== "string" || message.length > CHAT_MESSAGE_LIMIT) return;
    const text = message.trim();
    if (!text) return;
    if (now - (this.lastChat.get(id) ?? -Infinity) < CHAT_COOLDOWN_MS) {
      this.send(id, "party:notice", "Подождите перед следующим сообщением.");
      return;
    }
    this.lastChat.set(id, now);
    for (const member of party.members) this.send(member, "party:chat", { nickname: player.nickname, text });
  }
}
