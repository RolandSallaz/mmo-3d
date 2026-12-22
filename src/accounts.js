import { FACTIONS } from "../shared/factions.js";
import "@fontsource-variable/exo-2";
import "./accounts.css";
import "./factions.css";

const form = document.querySelector("#menu");
const pass = form.querySelector("#account-pass");
const confirm = form.querySelector("#confirm-pass");
const signup = form.querySelector("#signup");
const match = form.querySelector("#password-match");
const nick = form.querySelector("#nickname");
const modes = form.querySelectorAll("[data-mode]");
const reveal = form.querySelector("#reveal");
function showPassword(visible) {
  pass.type = visible ? "text" : "password";
  reveal.setAttribute("aria-pressed", String(visible));
  reveal.setAttribute("aria-label", visible ? "Скрыть пароль" : "Показать пароль");
}
reveal.onclick = () => showPassword(pass.type === "password");
export function setupAccountFlight(liveSpace) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let flight;
  function syncFlight() {
    if (form.classList.contains("choosing") || form.hidden || motion.matches || !liveSpace.checked) {
      flight?.abort();
      flight = undefined;
    } else if (!flight) {
      flight = new AbortController();
      const { signal } = flight;
      import("./registration-flight.js").then(module => {
        if (!signal.aborted) return module.startFlight(signal);
      }).catch(error => console.warn("Account flight unavailable", error));
    }
  }
  motion.addEventListener("change", syncFlight);
  liveSpace.addEventListener("change", syncFlight);
  new MutationObserver(syncFlight).observe(form, { attributes:true, attributeFilter:["hidden", "class"] });
  syncFlight();
}

let mode;
function select(next) {
  mode = next;
  const choosing = mode === "choose";
  form.classList.toggle("choosing", choosing);
  const login = mode === "login";
  form.querySelector("h1").tabIndex = -1;
  form.querySelector("h1").textContent = {
    login:"Вход в игру", register:"Регистрация", choose:"Выбор фракции",
  }[mode];
  form.querySelector("#credentials").hidden = choosing;
  form.querySelector("#allegiance").hidden = !choosing;
  form.querySelector("fieldset").disabled = !choosing;
  for (const radio of form.elements.faction) radio.checked = false;
  nick.readOnly = choosing;
  form.querySelector("#new-pilot").hidden = !login;
  form.querySelector("[data-mode=register]").hidden = !login;
  form.querySelector("[data-mode=login]").hidden = login;
  showPassword(false);
  const register = mode === "register";
  form.classList.toggle("registering", register);
  const steps = form.querySelector(".signup-steps");
  steps.hidden = login;
  steps.firstElementChild.setAttribute("aria-current", register ? "step" : "false");
  steps.lastElementChild.setAttribute("aria-current", choosing ? "step" : "false");
  form.querySelector("[data-mode=login]").textContent = register ? "Войти" : "Вернуться ко входу";
  nick.pattern = "[\\p{L}\\p{N}][\\p{L}\\p{N} _\\-]{2,23}";
  nick.placeholder = register ? "" : "Введите ник";
  nick.title = "От 3 до 24 символов. Начните с буквы или цифры.";
  pass.autocomplete = register ? "new-password" : "current-password";
  pass.placeholder = register ? "" : "Введите пароль";
  signup.hidden = !register;
  signup.querySelectorAll("input").forEach(input => input.disabled = !register);
  confirm.setCustomValidity("");
  match.textContent = "";
  if (choosing) {
    confirm.value = "";
  } else {
    // Reset :user-invalid on the cleared password fields but keep the pilot name.
    const nickname = nick.value;
    form.reset();
    nick.value = nickname;
  }
  form.querySelector("#join").textContent = register ? "Создать аккаунт" : choosing ? "Начать игру" : "Войти";
  document.querySelector("#status").textContent = "";
}
for (const button of modes) button.onclick = () => {
  if (form.querySelector("#join").disabled) return;
  select(button.dataset.mode);
  window.scrollTo(0, 0);
  form.querySelector("h1").focus({ preventScroll:true });
};
function checkConfirmation() {
  if (mode !== "register") return;
  const mismatch = pass.value !== confirm.value;
  confirm.setCustomValidity(mismatch ? "Пароли не совпадают" : "");
  // Allow a partial match while typing without showing a premature warning.
  const pending = document.activeElement === confirm && pass.value.startsWith(confirm.value);
  let message = "";
  if (confirm.value && !mismatch) message = "Совпадают";
  else if (confirm.value && !pending) message = "Не совпадают";
  if (match.textContent !== message) match.textContent = message;
}
for (const input of [pass, confirm]) input.addEventListener("input", checkConfirmation);
confirm.addEventListener("blur", checkConfirmation);
confirm.addEventListener("invalid", () => {
  if (confirm.value && confirm.validity.customError) match.textContent = "Не совпадают";
});
select("login");

export async function joinAccount(client, nickname) {
  const credentials = { mode, nickname, password:pass.value, damageBatches: true };
  if (mode === "choose") credentials.faction = form.elements.faction.value;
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
    document.querySelector("#account-info").textContent =
      [pilot.nickname, FACTIONS[pilot.faction]?.name, pilot.registered ? "Аккаунт" : "Гость"].filter(Boolean).join(" · ");
  });
}
export function accountError(error) {
  if (error.message === "ACCOUNT_PENDING") {
    select("choose");
    form.querySelector("h1").focus();
    return "";
  }
  if (error.message === "ACCOUNT_SELECTED") select("login");
  const messages = {
    ACCOUNT_SELECTED:"Фракция уже выбрана. Войдите в игру.",
    ACCOUNT_TAKEN:"Этот ник уже занят. Войдите или выберите другой.",
    ACCOUNT_DENIED:"Неверный ник или пароль.",
    ACCOUNT_BUSY:"Слишком много попыток. Попробуйте через минуту.",
    ACCOUNT_FACTION:"Выберите фракцию.",
    ACCOUNT_INPUT:"Проверьте ник и пароль. Пароль должен содержать не менее 10 символов.",
  };
  return messages[error.message];
}

const news = document.querySelector("#game-news");
const articles = news.querySelectorAll("article");
let current = 0;
function showNews(step) {
  current = (current + step + articles.length) % articles.length;
  articles.forEach((article, index) => article.hidden = index !== current);
  news.querySelector("#news-count").textContent = (current + 1) + " / " + articles.length;
}
for (const arrow of news.querySelectorAll("[data-step]")) {
  arrow.onclick = () => showNews(Number(arrow.dataset.step));
}
showNews(0);
