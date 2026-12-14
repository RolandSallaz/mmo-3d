export function setupSettings(dialog, button, audio, onOpen) {
  const preferences = audio.preferences;
  const enabled = dialog.querySelector("#settings-enabled");
  enabled.checked = !preferences.muted;
  enabled.addEventListener("change", () => {
    audio.setPreferences({ muted: !enabled.checked });
    audio.savePreferences();
  });

  for (const slider of dialog.querySelectorAll("[data-volume]")) {
    const channel = slider.dataset.volume;
    const output = slider.parentElement.querySelector("output");
    const showLevel = () => {
      output.value = `${slider.value}%`;
      slider.setAttribute("aria-valuetext", output.value);
      slider.style.setProperty("--volume", output.value);
    };
    slider.value = preferences[channel];
    showLevel();
    slider.addEventListener("input", () => {
      audio.setPreferences({ [channel]: slider.valueAsNumber });
      showLevel();
    });
    slider.addEventListener("change", audio.savePreferences);
  }

  button.addEventListener("click", () => {
    onOpen();
    audio.unlock();
    dialog.showModal();
  });
  dialog.addEventListener("close", audio.savePreferences);
}

export function setupGraphicsSettings(dialog, graphics, refresh) {
  const quality = dialog.querySelector("#settings-quality");
  const space = dialog.querySelector("#settings-space");
  space.checked = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const stats = dialog.querySelector("#settings-metrics");
  const metrics = document.querySelector("#flight-metrics");
  const storageKey = "mmo.graphics.v1";
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    graphics.select(saved?.quality);
    space.checked = saved?.space ?? space.checked;
    stats.checked = saved?.metrics === true;
  } catch {
    // Browsers can disable storage even when the game is playable.
  }
  quality.value = graphics.mode;
  metrics.hidden = !stats.checked;
  function save() {
    metrics.hidden = !stats.checked;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ quality: graphics.mode, metrics: stats.checked, space: space.checked }));
    } catch { /* Keep this session's values. */ }
    refresh();
  }
  quality.addEventListener("change", () => {
    graphics.select(quality.value);
    save();
  });
  space.addEventListener("change", save);
  stats.addEventListener("change", save);
}
