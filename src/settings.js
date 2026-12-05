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
