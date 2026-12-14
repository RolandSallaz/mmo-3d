import { FACTIONS } from "../shared/factions.js";
import { joinPilot } from "./transfer.js";
import "./accounts.css";

const form = document.querySelector("#menu");
const pass = form.querySelector("#account-pass");
const confirm = form.querySelector("#confirm-pass");
const signup = form.querySelector("#signup");
const nick = form.querySelector("#nickname");
const modes = form.querySelectorAll("[data-mode]");
let mode;
function select(next) {
  mode = next;
  for (const button of modes) button.setAttribute("aria-pressed", String(mode === button.dataset.mode));
  const guest = mode === "guest";
  const register = mode === "register";
  nick.pattern = guest ? ".+" : "[\\p{L}\\p{N}][\\p{L}\\p{N} _\\-]{2,23}";
  nick.placeholder = guest ? "Ник пилота" : "3–24 символа";
  nick.title = guest ? "До 24 символов" : "От 3 до 24 символов. Начните с буквы или цифры.";
  pass.disabled = pass.hidden = form.querySelector("#pass-label").hidden = guest;
  pass.autocomplete = register ? "new-password" : "current-password";
  pass.placeholder = "Не менее 10 символов";
  signup.hidden = !register;
  signup.querySelectorAll("input").forEach(input => input.disabled = !register);
  confirm.setCustomValidity("");
  pass.value = confirm.value = "";
  form.querySelector("#guest-transfer").hidden = !guest;
  form.querySelector("#join").textContent = register ? "Создать пилота" : guest ? "Начать игру" : "Войти";
  document.querySelector("#status").textContent = "";
}
for (const button of modes) button.onclick = () => select(button.dataset.mode);
for (const input of [pass,confirm]) input.oninput = () => confirm.setCustomValidity(
  mode === "register" && pass.value !== confirm.value ? "Пароли не совпадают" : "");
select("login");

export async function joinAccount(client, endpoint, nickname) {
  if (mode === "guest") return joinPilot(client,endpoint,nickname);
  const credentials = { mode, nickname, password:pass.value, faction:form.elements.faction.value };
  const room = await client.joinOrCreate("world", credentials);
  select("login");
  return room;
}

export function showAccount(room) {
  document.querySelector("#logout").onclick = () => {
    document.querySelector("#settings").close();
    room.leave();
  };
  room.onStateChange.once(state => {
    const pilot = state.players.get(room.sessionId);
    if (!pilot) return;
    document.querySelector("#transfer").hidden = Boolean(pilot.registered);
    document.querySelector("#account-info").textContent =
      [pilot.nickname, FACTIONS[pilot.faction]?.name, pilot.registered ? "Аккаунт" : "Гость"].filter(Boolean).join(" · ");
  });
}
export function accountError(error) {
  const messages = {
    ACCOUNT_TAKEN:"Этот ник уже занят. Войдите или выберите другой.",
    ACCOUNT_DENIED:"Неверный ник или пароль.",
    ACCOUNT_BUSY:"Слишком много попыток. Попробуйте через минуту.",
    ACCOUNT_FACTION:"Выберите фракцию.",
    ACCOUNT_INPUT:"Проверьте ник и пароль. Пароль должен содержать не менее 10 символов.",
  };
  return messages[error.message];
}
