import "./transfer.css";

const codeInput = document.querySelector("#transfer-code");
const generate = document.querySelector("#transfer-generate");
const output = document.querySelector("#transfer-output");
const note = document.querySelector("#transfer-note");
const exit = document.querySelector("#transfer-exit");
let current;

generate.addEventListener("click", () => {
  if (!current) return;
  generate.disabled = true;
  current.send("pilot:transfer");
});
exit.addEventListener("click", () => {
  document.querySelector("#settings").close();
  current?.leave();
});

function clearCode() {
  output.hidden = exit.hidden = true;
  output.value = "";
  note.textContent = "";
  generate.disabled = false;
}

export function bindTransfer(room) {
  current = room;
  codeInput.value = "";
  clearCode();
  room.onMessage("pilot:code", ({ code, nickname, error }) => {
    if (room !== current) return;
    clearCode();
    if (error) {
      note.textContent = error;
      return;
    }
    output.hidden = exit.hidden = false;
    output.value = code;
    note.textContent = `Скопируйте код и выйдите из игры. В течение 5 минут введите ник «${nickname}» и код на новом устройстве.`;
    output.focus();
    output.select();
  });
  room.onLeave(() => {
    if (room !== current) return;
    clearCode();
    current = undefined;
    document.querySelector("#settings").close();
  });
}

function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),
    (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function joinPilot(client, endpoint, nickname) {
  const key = `mmo-character:${endpoint}:${nickname.normalize("NFC").toLowerCase()}`;
  const transferCode = codeInput.value.trim().toLowerCase();
  const existing = localStorage.getItem(key);
  const pending = "mmo-transfer:" + key;
  const candidate = localStorage.getItem(pending);
  if (transferCode && existing && !window.confirm(
    "Здесь уже есть запись с таким ником. Заменить её после успешного переноса? Для другого пилота используйте отдельный профиль браузера.",
  )) throw new Error("Transfer cancelled");
  // If the server already rotated the credential, a normal login must
  // recover it even after a dropped response, without the spent code.
  if (transferCode || candidate) {
    const inventoryToken = candidate ?? "v2-" + randomToken();
    let room;
    if (candidate) {
      try {
        room = await client.joinOrCreate("world", { damageBatches: true, nickname, inventoryToken });
      } catch (error) {
        // Only a rejected credential allows a fresh login. Keep pending on network errors.
        if (!error.message?.includes("Invalid or expired character transfer")) throw error;
      }
    }
    if (!room && transferCode) {
      localStorage.setItem(pending, inventoryToken);
      room = await client.joinOrCreate("world", { damageBatches: true, nickname, inventoryToken, transferCode });
    }
    if (room) {
      if (existing && existing !== inventoryToken) localStorage.setItem("mmo-previous:" + key, existing);
      localStorage.setItem(key, inventoryToken);
      localStorage.removeItem(pending);
      return room;
    }
  }
  const inventoryToken = existing ?? randomToken();
  if (!existing) localStorage.setItem(key, inventoryToken);
  return client.joinOrCreate("world", { damageBatches: true, nickname, inventoryToken });
}
