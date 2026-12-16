(() => {
  const $ = (id) => document.getElementById(id);
  let theme = matchMedia("(prefers-color-scheme: dark)").matches
    ? "night"
    : "day";
  try {
    const savedTheme = localStorage.getItem("ojt-theme");
    if (
      savedTheme === "day" ||
      savedTheme === "realistic" ||
      savedTheme === "night"
    )
      theme = savedTheme;
  } catch {
    $("themeStatus").textContent =
      "Theme preference storage is unavailable; using your system setting.";
    $("themeStatus").hidden = false;
  }
  function setTheme(value, persist = false) {
    theme = value;
    document.documentElement.dataset.themeMode = value;
    const night =
      value === "night" ||
      (value === "realistic" &&
        document.documentElement.dataset.dayPhase === "night");
    document.documentElement.dataset.theme = night ? "dark" : "light";
    $("themeDay").setAttribute("aria-pressed", String(value === "day"));
    $("themeRealistic").setAttribute(
      "aria-pressed",
      String(value === "realistic"),
    );
    $("themeNight").setAttribute("aria-pressed", String(value === "night"));
    if (!persist) return;
    try {
      localStorage.setItem("ojt-theme", value);
      $("themeStatus").hidden = true;
    } catch {
      $("themeStatus").textContent =
        "Theme changed, but this browser could not save your choice.";
      $("themeStatus").hidden = false;
    }
  }
  setTheme(theme);
  $("themeDay").onclick = () => setTheme("day", true);
  $("themeRealistic").onclick = () => setTheme("realistic", true);
  $("themeNight").onclick = () => setTheme("night", true);

  function updateSky() {
    const now = new Date(),
      hour =
        now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600,
      phase =
        hour >= 5 && hour < 7
          ? "dawn"
          : hour >= 7 && hour < 17
            ? hour >= 12
              ? "afternoon"
              : "day"
            : hour >= 17 && hour < 19
              ? "evening"
              : "night",
      daylight = hour >= 6 && hour < 18,
      progress = daylight
        ? (hour - 6) / 12
        : ((hour - 18 + 24) % 24) / 12,
      x = daylight ? 25 + progress * 50 : 75 - progress * 50,
      y = 8 - Math.sin(Math.PI * progress) * 4;
    document.documentElement.dataset.dayPhase = phase;
    $("skyOrb").style.setProperty("--sky-x", `${x}%`);
    $("skyOrb").style.setProperty("--sky-y", `${y}%`);
    if (theme === "realistic") setTheme(theme);
  }
  updateSky();
  setInterval(updateSky, 1000);

  const tabs = [...document.querySelectorAll('[role="tab"]')];
  function activateTab(tab, focus = false) {
    tabs.forEach((item) => {
      const active = item === tab;
      item.setAttribute("aria-selected", String(active));
      item.tabIndex = active ? 0 : -1;
      $(item.getAttribute("aria-controls")).hidden = !active;
    });
    if (focus) tab.focus();
  }
  tabs.forEach((tab, index) => {
    tab.onclick = () => activateTab(tab);
    tab.onkeydown = (event) => {
      const next = {
        ArrowRight: (index + 1) % tabs.length,
        ArrowLeft: (index - 1 + tabs.length) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      activateTab(tabs[next], true);
    };
  });
  document.querySelectorAll("[data-open-tab]").forEach((button) => {
    button.onclick = () => activateTab($(button.dataset.openTab));
  });
  document.querySelector(".brand").onclick = (event) => {
    event.preventDefault();
    activateTab(tabs[0]);
  };
})();
