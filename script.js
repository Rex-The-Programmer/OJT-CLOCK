(() => {
  const $ = (id) => document.getElementById(id);
  const { worked, overlaps } = window.OjtTimeUtils;
  const overviewMessage = (text = "") => {
    $("overviewMsg").textContent = text;
  };
  const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/;
  const timePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;
  const validDate = (value) => {
    if (typeof value !== "string" || !datePattern.test(value)) return false;
    const [year, month, day] = value.split("-").map(Number);
    const d = new Date(year, month - 1, day);
    return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
  };
  const validRecord = (value) =>
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    validDate(value.date) &&
    typeof value.tin === "string" &&
    timePattern.test(value.tin) &&
    typeof value.tout === "string" &&
    timePattern.test(value.tout) &&
    typeof value.brk === "number" &&
    Number.isFinite(value.brk) &&
    value.brk >= 0;
  const recordProblem = (value) => {
    if (!value || typeof value !== "object" || Array.isArray(value))
      return "malformed record";
    const problems = [];
    if (!validDate(value.date)) problems.push("invalid date");
    if (typeof value.tin !== "string" || !timePattern.test(value.tin))
      problems.push("invalid time in");
    if (typeof value.tout !== "string" || !timePattern.test(value.tout))
      problems.push("invalid time out");
    if (
      typeof value.brk !== "number" ||
      !Number.isFinite(value.brk) ||
      value.brk < 0
    )
      problems.push("invalid break");
    return problems.join(", ") || "invalid record";
  };
  let entries = [],
    cfg = { req: 486, week: 5 },
    store,
    overviewCorruption = "",
    editing = null,
    armed = null,
    live = null,
    lastEstimateAt = 0,
    busy = false,
    dl = {
      save: async ({ filename, data }) => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(
          data instanceof Blob ? data : new Blob([data], { type: "text/csv" }),
        );
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      },
    };
  let lastWidgetSignature = "";
  const iso = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const clockMinutes = (time) => {
    const [h, m] = time.split(":").map(Number);
    return h * 60 + m;
  };
  const entryShift = (entry) =>
    entry.shift ||
    (entry.tin === "10:00" && entry.tout === "19:00" ? "10-7" : null);
  const tenSevenEntry = (entry) => entryShift(entry) === "10-7";
  const tenSevenLive = (timer) =>
    timer &&
    (timer.shift === "10-7" ||
      (timer.end === 19 && cfg.shift === "10-7"));
  const overlapMinutes = (start, end, windowStart = 720, windowEnd = 780) =>
    Math.max(0, Math.min(end, windowEnd) - Math.max(start, windowStart));
  const entryTenSevenBreak = (entry) => {
    let start = clockMinutes(entry.tin),
      end = clockMinutes(entry.tout);
    if (end <= start) end += 1440;
    return overlapMinutes(start, end);
  };
  const automaticBreak = (entry, timer = null) => {
    if (tenSevenEntry(entry) || tenSevenLive(timer)) return entryTenSevenBreak(entry);
    const gross = worked(entry);
    return Math.min(timer?.brk || 0, Math.max(0, gross - 240));
  };
  const liveTenSevenBreakMinutes = (timer, now = Date.now()) => {
    if (!tenSevenLive(timer)) return 0;
    const day = new Date(timer.start);
    const windowStart = new Date(day);
    windowStart.setHours(12, 0, 0, 0);
    const windowEnd = new Date(day);
    windowEnd.setHours(13, 0, 0, 0);
    const overlap = Math.max(
      0,
      Math.min(now, windowEnd.getTime()) -
        Math.max(timer.start, windowStart.getTime()),
    );
    return overlap / 60000;
  };
  const hm = (m) => {
    const h = Math.floor(m / 60),
      r = Math.round(m % 60);
    return r ? `${h}h ${r}m` : `${h}h`;
  };
  const nice = (s) =>
    new Date(s + "T00:00").toLocaleDateString("en-PH", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  function finish(left, avg) {
    if (!(avg > 0) || left <= 0) return new Date();

    let remaining = left;
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    const todayDate = iso(d);
    if (
      live &&
      iso(new Date(live.start)) === todayDate &&
      duty(d) &&
      !cfg.skip.includes(todayDate)
    ) {
      const workedToday =
        entries
          .filter((entry) => entry.date === todayDate)
          .reduce((sum, entry) => sum + worked(entry), 0) +
        running();
      remaining -= Math.max(0, avg - workedToday);
      if (remaining <= 0) return d;
    }

    for (let i = 0; i < 3650 && remaining > 0; i++) {
      d.setDate(d.getDate() + 1);
      if (!duty(d) || cfg.skip.includes(iso(d))) continue;
      remaining -= avg;
    }
    return remaining <= 0 ? d : null;
  }
  const duty = (d) => d.getDay() !== 0 && (cfg.week === 6 || d.getDay() !== 6);
  const running = () => {
    if (!live) return 0;
    const elapsed = Math.max(0, Date.now() - live.start);
    if (tenSevenLive(live))
      return Math.max(0, (elapsed - liveTenSevenBreakMinutes(live) * 60000) / 60000);
    const breakMs = Math.max(0, Number(live.brk) || 0) * 60000;
    const deducted = Math.min(breakMs, Math.max(0, elapsed - 4 * 60 * 60000));
    return Math.max(0, (elapsed - deducted) / 60000);
  };
  const breakRemaining = () => {
    if (!live) return 0;
    if (tenSevenLive(live)) {
      const now = new Date();
      const minutes = now.getHours() * 60 + now.getMinutes();
      if (minutes >= 720 && minutes < 780)
        return Math.max(0, 780 - minutes) * 60000;
      return 0;
    }
    const elapsed = Math.max(0, Date.now() - live.start);
    const breakMs = Math.max(0, Number(live.brk) || 0) * 60000;
    if (!breakMs || elapsed < 4 * 60 * 60000) return 0;
    return Math.max(0, breakMs - (elapsed - 4 * 60 * 60000));
  };
  const hms = (m) => {
    const t = Math.floor(m * 60);
    return `${Math.floor(t / 3600)}h ${String(Math.floor(t / 60) % 60).padStart(2, "0")}m ${String(t % 60).padStart(2, "0")}s`;
  };
  function averageCompletedDay() {
    const activeDate = live ? iso(new Date(live.start)) : null;
    const byDate = new Map();
    entries.forEach((entry) => {
      byDate.set(entry.date, (byDate.get(entry.date) || 0) + worked(entry));
    });
    const recent = [...byDate]
      .filter(([date, minutes]) => date !== activeDate && minutes > 0)
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, 20)
      .map(([, minutes]) => minutes)
      .sort((a, b) => a - b);
    if (!recent.length) return 480;
    const middle = Math.floor(recent.length / 2);
    return recent.length % 2
      ? recent[middle]
      : (recent[middle - 1] + recent[middle]) / 2;
  }
  function paint() {
    const total = entries.reduce((a, e) => a + worked(e), 0) + running(),
      need = cfg.req * 60,
      left = Math.max(0, need - total);
    const done = Math.min(1, total / need);
    const day = iso(live ? new Date(live.start) : new Date());
    const today =
      entries.filter((e) => e.date === day).reduce((a, e) => a + worked(e), 0) +
      running();
    const fill = Math.min(1, today / 480),
      h = fill ? Math.max(0.04, fill) * 63 : 0;
    $("today").textContent =
      fill >= 1
        ? `Full day done! ${hms(480)} of ${hms(480)}`
        : `${hms(today)} of 8h done, ${hms(Math.max(0, 480 - today))} to go`;
    $("glass").setAttribute("aria-label", $("today").textContent);
    $("left").textContent = hms(left);
    $("bar").style.width = done * 100 + "%";
    $("sum").textContent =
      `${hms(total)} of ${cfg.req}h rendered (${Math.floor(done * 100)}%)`;
    $("sandTop").setAttribute("y", 12 + h);
    $("sandTop").setAttribute("height", 63 - h);
    $("sandBot").setAttribute("y", 138 - h);
    $("sandBot").setAttribute("height", h);
    $("stream").setAttribute("y2", 138 - h);
    $("glass").classList.toggle("on", !!live && fill < 1);
    const pause = breakRemaining();
    $("duty").textContent = !live
      ? "You are off duty."
      : pause && tenSevenLive(live)
        ? `On break until 1:00 PM (${Math.ceil(pause / 60000)} min left).`
        : pause
          ? `Break in progress. Timer resumes in ${hms(pause / 60000)}.`
          : `Timed in at ${new Date(live.start).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" })}. On duty for ${hms((Date.now() - live.start) / 60000)}.`;
    updateEstimate();
    publishWidgetSummary(left, $("eta").textContent);
    if (!busy) {
      $("clockIn").disabled = !!live;
      $("clockOut").disabled = !live;
    }
    $("discardTimer").hidden = !live;
  }
  function publishWidgetSummary(left, etaText) {
    const minutes = Math.ceil(left),
      remaining = `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`,
      finish = etaText.startsWith("Estimated finish: ")
        ? etaText.slice("Estimated finish: ".length).split(", based on ")[0]
        : etaText === "You have completed your required hours."
          ? "Completed"
          : "Not available yet";
    $("summaryRemaining").textContent = remaining;
    $("summaryFinish").textContent = finish;
    const signature = JSON.stringify({ remaining, finish }),
      plugin = window.Capacitor?.Plugins?.OjtWidget;
    if (!plugin?.updateSummary || signature === lastWidgetSignature) return;
    lastWidgetSignature = signature;
    plugin.updateSummary({ remaining, finish }).then(
      () => {
        $("widgetStatus").hidden = true;
        $("widgetStatus").textContent = "";
      },
      () => {
        lastWidgetSignature = "";
        $("widgetStatus").hidden = false;
        $("widgetStatus").textContent =
          "Home-screen widget could not refresh. Reopen the app to retry.";
      },
    );
  }
  function updateEstimate() {
    const now = Date.now();
    if (now - lastEstimateAt < 60000) return;
    lastEstimateAt = now;
    const total = entries.reduce((a, e) => a + worked(e), 0) + running(),
      left = Math.max(0, cfg.req * 60 - total),
      days = new Set([
        ...entries.map((e) => e.date),
        ...(live ? [iso(new Date(live.start))] : []),
      ]).size;
    const avg = averageCompletedDay(),
      estimatedFinish = finish(left, avg);
    $("eta").textContent = !days
      ? "Log your first day to see an estimated finish date."
      : !left
        ? "You have completed your required hours."
        : estimatedFinish
          ? `Estimated finish: ${nice(iso(estimatedFinish))}, based on ${hm(avg)} per duty day from recent completed days. Holidays and absences are not counted.`
          : "Estimated finish is unavailable because the remaining hours are beyond the forecast range.";
  }
  function render() {
    if ($("date")) syncTimePhoto();
    lastEstimateAt = 0;
    paint();
    $("headerDate").textContent = new Date().toLocaleDateString("en-PH", {
      weekday: "long",
      month: "short",
      day: "numeric",
    });
    if (document.activeElement !== $("req")) $("req").value = cfg.req;
    $("week").value = cfg.week;
    const ul = $("list");
    const recordWeek = $("recordWeek"),
      weekOptions = recordWeeks(),
      selectedWeek = pendingRecordWeek || recordWeek.value;
    recordWeek.textContent = "";
    weekOptions.forEach((week) =>
      recordWeek.add(new Option(`Week ${weekNumber(week)} (from ${nice(week)})`, week)),
    );
    if (weekOptions.includes(selectedWeek)) {
      recordWeek.value = selectedWeek;
      if (pendingRecordWeek) pendingRecordWeek = null;
    } else recordWeek.value = monday(today());
    recordWeek.disabled = !store;
    const visibleEntries = entries.filter(
      (entry) => monday(entry.date) === recordWeek.value,
    );
    ul.textContent = "";
    [...visibleEntries]
      .sort((a, b) => (b.date + b.tin).localeCompare(a.date + a.tin))
      .forEach((e) => {
        const li = document.createElement("li"),
          div = document.createElement("div"),
          s = document.createElement("strong");
        const a = document.createElement("span");
        a.textContent = nice(e.date);
        const p = document.createElement("p");
        p.className = "mute";
        p.textContent =
          tenSevenEntry(e)
            ? `${e.tin} to ${e.tout}, Break: 12:00 PM - 1:00 PM`
            : `${e.tin} to ${e.tout}, ${e.brk} min break`;
        div.append(a, p);
        const did = [...tasksOf(e.date), e.note].filter(Boolean).join(", ");
        if (did) {
          const t = document.createElement("p");
          t.className = "mute";
          t.textContent = did;
          div.append(t);
        }
        const has = !!photoOf(e.date);
        const ph = document.createElement("p");
        ph.className = has ? "mute" : "warn";
        ph.textContent = has ? "Photo added" : "No photo yet";
        div.append(ph);
        if (!has) {
          if (e.photoReminderNotified) {
            const status = document.createElement("p");
            status.className = "mute";
            status.textContent = "Photo reminder acknowledged";
            div.append(status);
          } else {
            const notified = document.createElement("button");
            notified.type = "button";
            notified.className = "photo-notified";
            notified.textContent = "I was notified";
            notified.setAttribute(
              "aria-label",
              `Acknowledge photo reminder for ${nice(e.date)}`,
            );
            notified.onclick = () =>
              run(() =>
                store.put(e.id, { ...e, photoReminderNotified: true }),
              );
            div.append(notified);
          }
        }
        s.textContent = hm(worked(e));
        const ed = document.createElement("button");
        ed.textContent = "Edit";
        ed.onclick = () => edit(e);
        const rm = document.createElement("button");
        rm.textContent = armed === e.id ? "Confirm delete" : "Delete";
        rm.onclick = async () => {
          if (armed !== e.id) {
            armed = e.id;
            render();
            return;
          }
          armed = null;
          if (editing === e.id) reset();
          if (cfg.auto && e.date >= cfg.since && !cfg.skip.includes(e.date))
            await saveSettings({ skip: [...cfg.skip, e.date] });
          await run(() => store.del(e.id));
        };
        const act = document.createElement("span");
        act.append(ed, " ", rm);
        li.append(div, s, act);
        ul.append(li);
      });
    const no = [
      ...new Set(
        entries
          .filter(
            (e) =>
              !e.photoReminderNotified &&
              !photoOf(e.date),
          )
          .map((e) => e.date),
      ),
    ].sort();
    $("missing").hidden = !no.length;
    $("missing").textContent =
      `Photo reminder: ${no.length} logged ${no.length > 1 ? "days have" : "day has"} no photo yet (${no.slice(-3).map(nice).join("; ")}${no.length > 3 ? "; and earlier" : ""}). Add it under Weekly journal.`;
    $("empty").hidden = visibleEntries.length > 0;
    $("empty").textContent = entries.length
      ? "No days logged for this week."
      : "Your logged days will appear here.";
    $("csv").hidden = !(dl && entries.length);
    renderDocs();
    renderAuto();
  }
  const tasks = () => [...document.querySelectorAll("[name=task]")];
  const tip = () => {
    $("photoTip").hidden = !!photoOf($("date").value);
  };
  function syncTimePhoto() {
    const date = $("date").value,
      hasPhoto = !!photoOf(date);
    $("photo").checked = hasPhoto;
    $("photo").disabled = hasPhoto || !photoStore;
    $("timePhotoFile").disabled = !photoStore;
    $("timePhotoStatus").textContent = !photoStore
      ? "Photo storage is unavailable."
      : hasPhoto
        ? "Photo added"
        : "No photo yet";
    $("removeTimePhoto").hidden = !hasPhoto;
    if (hasPhoto && !$("timePhotoFile").files?.length) {
      $("timePhotoPreview").src = photoOf(date).data;
      $("timePhotoPreview").hidden = false;
    } else if (!hasPhoto && !$("timePhotoFile").files?.length) {
      $("timePhotoPreview").hidden = true;
      $("timePhotoPreview").removeAttribute("src");
    }
  }
  function photoCheckboxChanged() {
    if ($("photo").checked && !photoOf($("date").value)) {
      $("photo").checked = false;
      $("msg").textContent =
        "Add the picture below so it appears in your Weekly journal.";
    }
  }
  function edit(e) {
    editing = e.id;
    for (const k of ["date", "tin", "tout", "brk"]) $(k).value = e[k];
    tasks().forEach((c) => (c.checked = tasksOf(e.date).includes(c.value)));
    tip();
    syncTimePhoto();
    $("timePhotoFile").value = "";
    syncTimePhoto();
    $("formTitle").textContent = "Edit duty day";
    $("save").textContent = "Save changes";
    $("cancel").hidden = false;
    $("msg").textContent = "";
    $("f").scrollIntoView({ block: "center" });
  }
  function reset() {
    editing = null;
    $("date").value = iso(new Date());
    $("tin").value = "08:00";
    $("tout").value = "17:00";
    $("brk").value = "60";
    tasks().forEach((c) => (c.checked = false));
    tip();
    $("timePhotoFile").value = "";
    syncTimePhoto();
    $("formTitle").textContent = "Log a duty day";
    $("save").textContent = "Add hours";
    $("cancel").hidden = true;
  }
  async function run(fn) {
    try {
      $("msg").textContent = "";
      overviewMessage();
      await fn();
      return true;
    } catch (err) {
      const message =
        "That change was not saved. Check your connection and try again.";
      $("msg").textContent = message;
      overviewMessage(message);
      return false;
    }
  }
  $("cancel").onclick = reset;
  let pendingManual = null,
    confirmedOvernight = false,
    confirmedManualOver16 = false,
    pendingRecordWeek = null;
  const clockTime = (d) =>
    `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  let pendingTimerEntry = null;
  async function saveTimerEntry(e) {
    if (entries.some((x) => overlaps(e, x))) {
      const message =
        "This shift overlaps another logged entry, so it was not saved.";
      $("msg").textContent = message;
      overviewMessage(message);
      return;
    }
    if (await run(() => store.put("e" + live.start.toString(36), e))) {
      await run(() => store.del("live"));
      if (pendingTimerEntry?.mine) reset();
      pendingTimerEntry = null;
      $("longTimerPrompt").hidden = true;
      $("over16Prompt").hidden = true;
    }
  }
  async function toggle() {
    const now = new Date();
    $("glass").classList.toggle("flip");
    if (!live)
      return run(() =>
        store.put("live", {
          start: now.getTime(),
          brk: Math.max(0, Number($("brk").value) || 0),
          shift: cfg.shift,
        }),
      );
    const start = new Date(live.start),
      mine = !editing;
    if (now - start >= 864e5) {
      const shiftEnd =
        Number.isFinite(Number(live.end)) && Number(live.end) >= 0
          ? `${String(live.end).padStart(2, "0")}:00`
          : "17:00";
      $("longTimerOut").value = shiftEnd;
      $("longTimerPrompt").hidden = false;
      pendingTimerEntry = { mine };
      overviewMessage(
        "This timer has been running over 24 hours. Enter your real time out below.",
      );
      return;
    }
    const e = {
      date: iso(start),
      tin: clockTime(start),
      tout: clockTime(now),
      brk: 0,
      tasks: mine
        ? tasks()
            .filter((c) => c.checked)
            .map((c) => c.value)
        : [],
      photo: mine && $("photo").checked,
    };
    const gross = worked(e);
    if (gross < 1) {
      await run(() => store.del("live"));
      const message = "Less than a minute on duty, so nothing was saved.";
      $("msg").textContent = message;
      overviewMessage(message);
      return;
    }
    e.brk = tenSevenLive(live)
      ? entryTenSevenBreak({ ...e, shift: "10-7" })
      : Math.min(live.brk, Math.max(0, gross - 240));
    if (entries.some((x) => overlaps(e, x))) {
      const message =
        "This shift overlaps another logged entry, so it was not saved.";
      $("msg").textContent = message;
      overviewMessage(message);
      return;
    }
    if (worked(e) > 16 * 60) {
      pendingTimerEntry = { entry: e, mine };
      $("over16Prompt").hidden = false;
      return;
    }
    await saveTimerEntry(e);
  }
  $("saveLongTimer").onclick = async () => {
    if (!live || !pendingTimerEntry) return;
    const out = $("longTimerOut").value,
      start = new Date(live.start);
    if (!timePattern.test(out)) {
      overviewMessage("Enter a valid real time out.");
      return;
    }
    const e = {
      date: iso(start),
      tin: clockTime(start),
      tout: out,
      brk: 0,
      tasks: pendingTimerEntry.mine
        ? tasks()
            .filter((c) => c.checked)
            .map((c) => c.value)
        : [],
      photo: pendingTimerEntry.mine && $("photo").checked,
    };
    const gross = worked(e);
    if (gross < 1) {
      overviewMessage("The entered time out must be after time in.");
      return;
    }
    e.brk = tenSevenLive(live)
      ? entryTenSevenBreak({ ...e, shift: "10-7" })
      : Math.min(live.brk || 0, Math.max(0, gross - 240));
    if (worked(e) > 16 * 60) {
      pendingTimerEntry.entry = e;
      $("over16Prompt").hidden = false;
      return;
    }
    await saveTimerEntry(e);
  };
  $("cancelLongTimer").onclick = () => {
    $("longTimerPrompt").hidden = true;
    pendingTimerEntry = null;
    overviewMessage();
  };
  $("confirmOver16").onclick = async () => {
    if (pendingTimerEntry?.entry) await saveTimerEntry(pendingTimerEntry.entry);
    $("over16Prompt").hidden = true;
  };
  $("cancelOver16").onclick = () => {
    $("over16Prompt").hidden = true;
    pendingTimerEntry = null;
  };
  $("capOver16").onclick = async () => {
    if (pendingTimerEntry?.entry) {
      const excess = worked(pendingTimerEntry.entry) - 16 * 60;
      if (excess > 0)
        pendingTimerEntry.entry.brk = Math.max(
          0,
          Number(pendingTimerEntry.entry.brk) + excess,
        );
      await saveTimerEntry(pendingTimerEntry.entry);
    }
    $("over16Prompt").hidden = true;
  };
  $("confirmOvernight").onclick = () => {
    $("overnightPrompt").hidden = true;
  };
  $("cancelOvernight").onclick = () => {
    $("overnightPrompt").hidden = true;
  };
  $("clockIn").onclick = $("clockOut").onclick = async () => {
    busy = true;
    $("clockIn").disabled = $("clockOut").disabled = true;
    await toggle();
    busy = false;
    paint();
  };
  $("discardTimer").onclick = () => {
    $("discardConfirm").hidden = false;
  };
  $("cancelDiscard").onclick = () => {
    $("discardConfirm").hidden = true;
  };
  $("confirmDiscard").onclick = async () => {
    if (await run(() => store.del("live"))) {
      live = null;
      stored = null;
      $("discardConfirm").hidden = true;
      paint();
    }
  };
  setInterval(tick, 1000);
  $("photo").onchange = photoCheckboxChanged;
  $("date").onchange = () => {
    $("timePhotoFile").value = "";
    syncTimePhoto();
  };
  $("timePhotoFile").onchange = () => {
    const file = $("timePhotoFile").files[0];
    if (!file) {
      syncTimePhoto();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      $("timePhotoPreview").src = reader.result;
      $("timePhotoPreview").hidden = false;
      $("removeTimePhoto").hidden = false;
    };
    reader.readAsDataURL(file);
  };
  $("removeTimePhoto").onclick = async () => {
    const date = $("date").value,
      existing = media.filter((m) => m.kind === "photo" && m.date === date);
    if (existing.length) {
      for (const m of existing) await run(() => photoStore.del(m.id));
      media = media.filter(
        (m) => !(m.kind === "photo" && m.date === date),
      );
    }
    $("timePhotoFile").value = "";
    $("timePhotoPreview").hidden = true;
    $("timePhotoPreview").removeAttribute("src");
    syncTimePhoto();
  };
  $("f").onsubmit = async (ev) => {
    ev.preventDefault();
    if (!store) return;
    const e = {
      date: $("date").value,
      tin: $("tin").value,
      tout: $("tout").value,
      brk: Number($("brk").value) || 0,
      tasks: tasks()
        .filter((c) => c.checked)
        .map((c) => c.value),
      photo: !!photoOf($("date").value),
    };
    const old = entries.find((x) => x.id === editing);
    if (old?.note) e.note = old.note;
    if (old?.photoReminderNotified)
      e.photoReminderNotified = old.photoReminderNotified;
    if (!e.date || !e.tin || !e.tout) {
      $("msg").textContent = "Fill in the date, time in and time out.";
      return;
    }
    if (e.date > iso(new Date())) {
      $("msg").textContent = "You cannot log a duty day in the future.";
      return;
    }
    const pendingPhoto = $("timePhotoFile").files[0];
    if (pendingPhoto && photoStore) {
      if (!(await addPhoto(e.date, pendingPhoto))) return;
      $("timePhotoFile").value = "";
      syncTimePhoto();
    }
    e.photo = !!photoOf(e.date);
    const rawMinutes = (() => {
      let m = $("tout").value.split(":").map(Number);
      const out = m[0] * 60 + m[1];
      m = $("tin").value.split(":").map(Number);
      const start = m[0] * 60 + m[1];
      return out >= start ? out - start : out + 1440 - start;
    })();
    if (cfg.shift !== "10-7") e.brk = rawMinutes > 240 ? e.brk : 0;
    if (cfg.shift === "10-7") e.shift = "10-7";
    if (e.brk < 0 || rawMinutes - e.brk <= 0) {
      $("msg").textContent =
        "Time worked must be more than zero. Check your times and break.";
      return;
    }
    if (
      e.date === iso(new Date()) &&
      new Date(`${e.date}T${e.tout}:00`).getTime() > Date.now()
    ) {
      $("msg").textContent =
        "For today, time out cannot be later than the current time.";
      return;
    }
    if (
      $("tout").value < $("tin").value &&
      !confirmedOvernight
    ) {
      pendingManual = e;
      $("manualOvernightPrompt").hidden = false;
      return;
    }
    confirmedOvernight = false;
    if (entries.some((x) => x.id !== editing && overlaps(e, x))) {
      $("msg").textContent =
        "This shift overlaps another logged entry. Check the date and times.";
      return;
    }
    if (live) {
      const manualStart = new Date(`${e.date}T${e.tin}:00`).getTime();
      const manualEnd = new Date(`${e.date}T${e.tout}:00`).getTime();
      const timerStart = Number(live.start);
      const timerEnd = Date.now();
      if (
        Number.isFinite(manualStart) &&
        Number.isFinite(manualEnd) &&
        manualStart < timerEnd &&
        manualEnd > timerStart
      ) {
        const message =
          "This manual entry overlaps the running timer. Adjust the entry or discard the timer first.";
        $("msg").textContent = message;
        overviewMessage(message);
        return;
      }
    }
    if (worked(e) > 16 * 60 && !confirmedManualOver16) {
      pendingManual = e;
      $("manualOver16Prompt").hidden = false;
      return;
    }
    confirmedManualOver16 = false;
    const id =
      editing ||
      "e" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    $("save").disabled = true;
    pendingRecordWeek = monday(e.date);
    if (old && old.date !== e.date && cfg.auto && old.date >= cfg.since)
      await saveSettings({ skip: [...cfg.skip, old.date] });
    const saved = await run(() => store.put(id, e));
    if (saved) {
      if (photoStore && media.some((m) => m.id === "tasks-" + e.date))
        await run(() => photoStore.del("tasks-" + e.date));
      render();
      reset();
    } else pendingRecordWeek = null;
    $("save").disabled = false;
  };
  $("manualConfirmOvernight").onclick = () => {
    if (!pendingManual) return;
    $("manualOvernightPrompt").hidden = true;
    pendingManual = null;
    confirmedOvernight = true;
    $("f").dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  };
  $("manualCancelOvernight").onclick = () => {
    $("manualOvernightPrompt").hidden = true;
    pendingManual = null;
  };
  $("manualConfirmOver16").onclick = () => {
    if (!pendingManual) return;
    $("manualOver16Prompt").hidden = true;
    pendingManual = null;
    confirmedManualOver16 = true;
    $("f").dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  };
  $("manualCancelOver16").onclick = () => {
    $("manualOver16Prompt").hidden = true;
    pendingManual = null;
  };
  const saveCfg = () => {
    const entered = Number($("req").value);
    const r = Math.min(2000, Math.max(1, Number.isFinite(entered) ? entered : cfg.req));
    $("req").value = r;
    if (!(r > 0)) {
      $("req").value = cfg.req;
      return;
    }
    saveSettings({ req: r, week: Number($("week").value) });
  };
  $("req").onchange = saveCfg;
  $("week").onchange = saveCfg;
  $("csv").onclick = async () => {
    const q = (v) =>
      '"' +
      String(v)
        .replace(/^[=+\-@]/, "'$&")
        .replace(/"/g, '""') +
      '"';
    const rows = [
      [
        "Date",
        "Time in",
        "Time out",
        "Break (min)",
        "Hours",
        "Tasks",
        "Photo",
        "Note",
      ],
      ...[...entries]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((e) => [
          e.date,
          e.tin,
          e.tout,
          e.brk,
          (worked(e) / 60).toFixed(2),
          tasksOf(e.date).join("; "),
          e.photo || photoOf(e.date) ? "Yes" : "No",
          e.note || "",
        ]),
    ];
    try {
      await dl.save({
        filename: "ojt-time-record.csv",
        data: rows.map((r) => r.map(q).join(",")).join("\n"),
      });
    } catch (_) {}
  };
  function apply(docs) {
    cfg = {
      req: 486,
      week: 5,
      auto: false,
      shift: "8-5",
      since: "",
      skip: [],
      ...docs.find((d) => d.id === "settings"),
    };
    cfg.req = Math.min(
      2000,
      Math.max(1, Number.isFinite(Number(cfg.req)) ? Number(cfg.req) : 486),
    );
    stored = docs.find((d) => d.id === "live") || null;
    live = stored || autoLive();
    const invalid = [];
    entries = docs.filter((d) => {
      if (d.id === "settings" || d.id === "live") return false;
      if (validRecord(d)) return true;
      invalid.push(`${d.id || "(unknown)"}: ${recordProblem(d)}`);
      return false;
    });
    $("overviewWarning").textContent =
      (overviewCorruption ? overviewCorruption + " " : "") +
      (invalid.length
        ? "Invalid attendance records were skipped: " + invalid.join("; ")
        : "");
    $("overviewWarning").hidden = !$("overviewWarning").textContent;
    if (invalid.length) {
      $("overviewWarning").hidden = false;
    }
    for (const k of ["save", "req", "week"]) $(k).disabled = false;
    render();
  }
  function local() {
    const K = "ojt-hours";
    const readLocal = () => {
      let raw;
      try {
        raw = localStorage.getItem(K);
      } catch (e) {
        overviewCorruption =
          "Local storage could not be read: " + (e?.message || "storage error.");
        overviewMessage("Local storage is unavailable.");
        return {};
      }
      if (raw === null) return {};
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
          throw new Error("root value is not an object");
        overviewCorruption = "";
        return parsed;
      } catch (_) {
        const key = "ojt-hours-corrupt-" + Date.now();
        try {
          localStorage.setItem(key, raw);
          localStorage.removeItem(K);
        } catch (e) {
          overviewCorruption =
            "Corrupted data could not be preserved: " +
            (e?.message || "storage error.");
        }
        overviewCorruption =
          (overviewCorruption ? overviewCorruption + " " : "") +
          "Corrupted ojt-hours data was kept under " +
          key +
          " and removed from the active key.";
        return {};
      }
    };
    let m = readLocal();
    const applyLocal = () => {
      m = readLocal();
      apply(Object.entries(m).map(([id, v]) => ({ ...v, id })));
    };
    const flush = (next) => {
      try {
        localStorage.setItem(K, JSON.stringify(next));
        apply(Object.entries(next).map(([id, v]) => ({ ...v, id })));
      } catch (e) {
        overviewMessage(
          "Local storage could not be written: " +
            (e?.message || "storage error."),
        );
        throw e;
      }
    };
    store = {
      put: async (id, v) => {
        const latest = readLocal();
        latest[id] = v;
        flush(latest);
        m = latest;
      },
      del: async (id) => {
        const latest = readLocal();
        delete latest[id];
        flush(latest);
        m = latest;
      },
    };
    window.addEventListener("storage", (event) => {
      if (event.key === K || event.key === null) applyLocal();
    });
    setupBackup();
    let req;
    try {
      req = indexedDB.open("ojt-docs", 1);
    } catch (e) {
      const message =
        "IndexedDB could not be opened: " + (e?.message || "storage error.");
      $("backupMessage").textContent = message;
      $("docMsg").textContent =
        "Photos and journal storage are unavailable because IndexedDB could not be opened.";
      $("sum").textContent = "Loading your log… could not complete.";
      overviewMessage(message);
      apply(Object.entries(m).map(([id, v]) => ({ ...v, id })));
      return;
    }
    req.onupgradeneeded = () =>
      req.result.createObjectStore("m", { keyPath: "id" });
    req.onsuccess = () => {
      const idb = req.result;
      const load = () => {
        try {
          const g = idb.transaction("m").objectStore("m").getAll();
          g.onerror = () => {
            $("sum").textContent =
              "Loading your log… could not complete: IndexedDB read failed.";
            overviewMessage("IndexedDB could not read your saved data.");
            $("docMsg").textContent =
              "Photos and journal storage are unavailable because IndexedDB could not be read.";
          };
          g.onsuccess = () => {
            media = g.result;
            render();
          };
        } catch (e) {
          $("sum").textContent =
            "Loading your log… could not complete: " +
            (e?.message || "IndexedDB read failed.");
          overviewMessage("IndexedDB could not read your saved data.");
          $("docMsg").textContent =
            "Photos and journal storage are unavailable because IndexedDB could not be read.";
        }
      };
      const tx = (fn) =>
        new Promise((ok, no) => {
          const t = idb.transaction("m", "readwrite");
          fn(t.objectStore("m"));
          t.oncomplete = () => {
            load();
            ok();
          };
          t.onerror = t.onabort = () => no(t.error);
        });
      photoStore = {
        put: (id, v) => tx((o) => o.put({ ...v, id })),
        del: (id) => tx((o) => o.delete(id)),
        all: () =>
          new Promise((ok, no) => {
            const t = idb.transaction("m");
            let result;
            t.objectStore("m").getAll().onsuccess = (e) => {
              result = e.target.result;
            };
            t.oncomplete = () => ok(result);
            t.onerror = t.onabort = () => no(t.error);
          }),
        replace: (items) =>
          new Promise((ok, no) => {
            const t = idb.transaction("m", "readwrite");
            const o = t.objectStore("m");
            o.clear();
            items.forEach((item) => o.put(item));
            t.oncomplete = () => {
              load();
              ok();
            };
            t.onerror = t.onabort = () => no(t.error);
          }),
      };
      load();
      $("exportBackup").disabled = false;
      $("backupFile").disabled = false;
    };
    req.onerror = req.onblocked = () => {
      const message =
        "IndexedDB could not be opened. Backups cannot include photos, descriptions, task labels, or the journal form.";
      $("backupMessage").textContent = message;
      $("docMsg").textContent =
        "Photos and journal storage are unavailable because IndexedDB could not be opened.";
      overviewMessage(message);
      $("sum").textContent = "Loading your log… could not complete.";
    };
    $("where").textContent =
      "Saved in this browser only. Clearing browser data will erase it.";
    apply(Object.entries(m).map(([id, v]) => ({ ...v, id })));
  }
  const BACKUP_FORMAT = "ojt-clock-backup",
    BACKUP_VERSION = 1,
    BACKUP_DATE_KEY = "ojt-backup-last";
  let pendingBackup = null;
  const snapshotLocalStorage = () =>
    Object.fromEntries(
      Array.from({ length: localStorage.length }, (_, i) => {
        const key = localStorage.key(i);
        return key === "ojt-ai" ? null : [key, localStorage.getItem(key)];
      }).filter(Boolean),
    );
  function showLastBackup() {
    let value;
    try {
      value = localStorage.getItem(BACKUP_DATE_KEY);
    } catch (e) {
      $("backupLast").textContent =
        "Backup data could not be read: " + (e?.message || "storage error.");
      $("backupMessage").textContent =
        "Local storage is unavailable. Your log may not be saved.";
      overviewMessage("Local storage is unavailable.");
      $("sum").textContent =
        "Loading your log… could not complete: local storage unavailable.";
      return;
    }
    const reminder = $("backupReminder");
    if (!value) {
      $("backupLast").textContent = "No backup has been made yet.";
      reminder.textContent = "Make a backup now, and repeat at least every 7 days.";
      reminder.hidden = false;
      return;
    }
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) {
      $("backupLast").textContent = "The saved backup date could not be read.";
      reminder.textContent = "Export a new backup to update the backup date.";
      reminder.hidden = false;
      return;
    }
    $("backupLast").textContent =
      "Last backup: " +
      date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
    const old = Date.now() - date.getTime() > 7 * 24 * 60 * 60 * 1000;
    reminder.hidden = !old;
    reminder.textContent = old
      ? "Your last backup is over 7 days old. Export a new backup."
      : "";
  }
  function setupBackup() {
    showLastBackup();
    $("backupFile").disabled = true;
    $("exportBackup").onclick = async () => {
      $("backupMessage").textContent = "";
      $("exportBackup").disabled = true;
      try {
        const createdAt = new Date().toISOString(),
          data = {
            format: BACKUP_FORMAT,
            version: BACKUP_VERSION,
            createdAt,
            localStorage: snapshotLocalStorage(),
            indexedDB: await photoStore.all(),
          };
        inspectBackup(data);
        await dl.save({
          filename: `ojt-clock-backup-${createdAt.slice(0, 10)}.json`,
          data: new Blob([JSON.stringify(data, null, 2)], {
            type: "application/json",
          }),
        });
        localStorage.setItem(BACKUP_DATE_KEY, createdAt);
        showLastBackup();
        $("backupPreview").textContent = "";
      } catch (e) {
        $("backupMessage").textContent =
          "Backup export failed: " + (e?.message || "storage or download error.");
      } finally {
        $("exportBackup").disabled = !photoStore;
      }
    };
    $("backupFile").onchange = async () => {
      pendingBackup = null;
      $("importBackup").disabled = true;
      $("backupMessage").textContent = "";
      $("backupPreview").textContent = "";
      const file = $("backupFile").files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text()),
          summary = inspectBackup(data);
        pendingBackup = data;
        $("backupPreview").textContent =
          `${file.name} (${new Date(data.createdAt).toLocaleString()}): ` +
          `${summary.records} attendance records; ` +
          `${summary.hasSettings ? "settings included" : "no settings"}; ` +
          `${summary.photos} photos; ${summary.descriptions} descriptions; ` +
          `${summary.taskLabels} task-label sets; ` +
          `${summary.hasJournalForm ? "journal form included" : "no journal form"}; ` +
          `${summary.localStorageKeys} local storage items.`;
        $("importBackup").disabled = false;
      } catch (e) {
        $("backupMessage").textContent =
          "This file is not a valid OJT Clock backup: " +
          (e?.message || "the file could not be read.");
      }
    };
    $("importBackup").onclick = async () => {
      if (!pendingBackup || !photoStore) return;
      if (
        !confirm(
          "Import this backup and replace all data currently saved in this browser? This cannot be undone.",
        )
      )
        return;
      $("importBackup").disabled = true;
      $("backupMessage").textContent = "";
      let oldLocal, oldMedia;
      try {
        oldLocal = snapshotLocalStorage();
        oldMedia = await photoStore.all();
        await photoStore.replace(pendingBackup.indexedDB);
        replaceLocalStorage(pendingBackup.localStorage);
        localStorage.setItem(BACKUP_DATE_KEY, pendingBackup.createdAt);
        window.location.reload();
      } catch (e) {
        if (!oldLocal || !oldMedia) {
          $("backupMessage").textContent =
            "Import could not start: " +
            (e?.message || "the current data could not be read.");
          $("importBackup").disabled = false;
          return;
        }
        try {
          await photoStore.replace(oldMedia);
          replaceLocalStorage(oldLocal);
        } catch (rollbackError) {
          $("backupMessage").textContent =
            "Import failed: " +
            (e?.message || "storage error.") +
            " Restoring the previous data also failed: " +
            (rollbackError?.message || "storage error.");
          $("importBackup").disabled = false;
          return;
        }
        $("backupMessage").textContent =
          "Import failed; your previous data was restored. " +
          (e?.message || "Check available storage and try again.");
        $("importBackup").disabled = false;
      }
    };
    if (navigator.storage?.persist) {
      Promise.resolve()
        .then(() => navigator.storage.persist())
        .then((granted) => {
          $("persistenceStatus").textContent = granted
            ? "This browser granted persistent storage."
            : "The browser did not grant persistent storage; it may clear this data when space is low.";
        })
        .catch((e) => {
          $("persistenceStatus").textContent =
            "Could not request persistent storage: " +
            (e?.message || "the browser reported an error.");
        });
    } else {
      $("persistenceStatus").textContent =
        "Persistent storage is not supported by this browser.";
    }
  }
  function inspectBackup(data) {
    if (
      !data ||
      typeof data !== "object" ||
      data.format !== BACKUP_FORMAT ||
      data.version !== BACKUP_VERSION ||
      typeof data.createdAt !== "string" ||
      !Number.isFinite(new Date(data.createdAt).getTime()) ||
      !data.localStorage ||
      typeof data.localStorage !== "object" ||
      Array.isArray(data.localStorage) ||
      !Array.isArray(data.indexedDB)
    )
      throw new Error("backup format or version is unsupported.");
    for (const [key, value] of Object.entries(data.localStorage)) {
      if (!key || typeof value !== "string")
        throw new Error("local storage data is malformed.");
    }
    const ids = new Set();
    for (const item of data.indexedDB) {
      if (
        !item ||
        typeof item !== "object" ||
        Array.isArray(item) ||
        typeof item.id !== "string" ||
        !item.id ||
        ids.has(item.id)
      )
        throw new Error("IndexedDB data is malformed or contains duplicate IDs.");
      ids.add(item.id);
    }
    let records = {};
    if (data.localStorage["ojt-hours"] !== undefined) {
      try {
        records = JSON.parse(data.localStorage["ojt-hours"]);
      } catch (_) {
        throw new Error("attendance records could not be read.");
      }
      if (!records || typeof records !== "object" || Array.isArray(records))
        throw new Error("attendance records are malformed.");
    }
    for (const [id, value] of Object.entries(records)) {
      if (!id || !value || typeof value !== "object" || Array.isArray(value))
        throw new Error("an attendance record or setting is malformed.");
      if (
        id !== "settings" &&
        id !== "live" &&
        !validRecord(value)
      )
        throw new Error(
          `attendance record ${id} is invalid: ${recordProblem(value)}.`,
        );
    }
    const media = data.indexedDB,
      knownKinds = new Set(["photo", "desc", "tasks", "tpl"]),
      otherItems = media.filter((item) => !knownKinds.has(item.kind)).length;
    if (otherItems)
      throw new Error("IndexedDB contains an unsupported data type.");
    for (const item of media) {
      if (
        item.kind === "photo" &&
        (typeof item.data !== "string" ||
          !item.data.startsWith("data:image/") ||
          !(item.w > 0) ||
          !(item.h > 0) ||
          typeof item.date !== "string")
      )
        throw new Error("a saved photo is malformed.");
      if (
        item.kind === "desc" &&
        (typeof item.text !== "string" || typeof item.date !== "string")
      )
        throw new Error("a day description is malformed.");
      if (
        item.kind === "tasks" &&
        (typeof item.date !== "string" ||
          !Array.isArray(item.list) ||
          item.list.some((task) => typeof task !== "string"))
      )
        throw new Error("a task-label set is malformed.");
      if (
        item.kind === "tpl" &&
        (typeof item.data !== "string" ||
          typeof item.name !== "string" ||
          !Number.isInteger(item.v) ||
          !Number.isInteger(item.i) ||
          !Number.isInteger(item.n) ||
          item.i < 0 ||
          item.n < 1 ||
          item.i >= item.n)
      )
        throw new Error("the journal form is malformed.");
    }
    const templates = media.filter((item) => item.kind === "tpl"),
      versions = new Map();
    templates.forEach((item) => {
      const version = versions.get(item.v) || [];
      version.push(item);
      versions.set(item.v, version);
    });
    for (const [version, parts] of versions) {
      const expected = parts[0].n;
      if (
        parts.some((part) => part.n !== expected || part.name !== parts[0].name) ||
        parts.length !== expected ||
        new Set(parts.map((part) => part.i)).size !== expected
      )
        throw new Error(`journal form version ${version} is incomplete.`);
    }
    return {
      records: Object.keys(records).filter(
        (id) => id !== "settings" && id !== "live",
      ).length,
      hasSettings: !!records.settings,
      photos: media.filter((item) => item.kind === "photo").length,
      descriptions: media.filter((item) => item.kind === "desc").length,
      taskLabels: media.filter((item) => item.kind === "tasks").length,
      hasJournalForm: templates.length > 0,
      localStorageKeys: Object.keys(data.localStorage).length,
    };
  }
  function replaceLocalStorage(values) {
    const ai = localStorage.getItem("ojt-ai");
    localStorage.clear();
    for (const [key, value] of Object.entries(values))
      if (key !== "ojt-ai") localStorage.setItem(key, value);
    if (ai !== null) localStorage.setItem("ojt-ai", ai);
  }
  const aiConfig = () => {
    try {
      const value = JSON.parse(localStorage.getItem("ojt-ai") || "null");
      return value &&
        typeof value.key === "string" &&
        typeof value.model === "string"
        ? value
        : null;
    } catch (_) {
      return null;
    }
  };
  const aiModelPattern = /^[A-Za-z0-9._-]{1,60}$/;
  const aiStatus = $("aiStatus");
  const aiKeyInput = $("aiKey");
  const aiModelInput = $("aiModel");
  const savedAi = aiConfig();
  if (savedAi) {
    aiModelInput.value = savedAi.model;
    aiStatus.textContent = "AI key saved in this browser.";
  } else {
    aiModelInput.value = "gemini-2.5-flash";
    aiStatus.textContent = "AI descriptions are not configured.";
  }
  $("aiSave").onclick = () => {
    const key = aiKeyInput.value;
    const model = aiModelInput.value.trim();
    if (!key) {
      aiStatus.textContent = "Enter an API key.";
      return;
    }
    if (!aiModelPattern.test(model)) {
      aiStatus.textContent = "Use a valid model name.";
      return;
    }
    try {
      localStorage.setItem("ojt-ai", JSON.stringify({ key, model }));
      aiKeyInput.value = "";
      aiStatus.textContent = "AI key saved in this browser.";
      renderDocs();
    } catch (_) {
      aiStatus.textContent = "AI settings could not be saved.";
    }
  };
  $("aiRemove").onclick = () => {
    try {
      localStorage.removeItem("ojt-ai");
      aiKeyInput.value = "";
      aiModelInput.value = "gemini-2.5-flash";
      aiStatus.textContent = "AI descriptions are not configured.";
      renderDocs();
    } catch (_) {
      aiStatus.textContent = "AI settings could not be removed.";
    }
  };
  // ---- Documentation: photos, day labels, descriptions, Google Docs export ----
  let media = [],
    photoStore = null;
  const aiMessages = new Map(),
    aiRejectedCandidates = new Map(),
    aiLastAngles = new Map();
  const PHRASE = {
    "Tech Support": [
      "provided tech support",
      "assisted users with technical issues",
      "helped resolve reported technical concerns",
    ],
    "Project: Mobile POS": [
      "worked on the Mobile POS project",
      "carried out tasks for the Mobile POS project",
      "performed project duties for the Mobile POS work",
    ],
    Learning: [
      "spent time learning",
      "studied assigned tasks and procedures",
      "reviewed work-related material to improve my understanding",
    ],
    "On-site Maintenance": [
      "did on-site maintenance",
      "performed assigned maintenance duties on site",
      "completed on-site maintenance tasks",
    ],
    "QA Testing": [
      "tested the application for errors",
      "checked that the features worked as expected",
      "reported the issues I found during testing",
    ],
  };
  const today = () => iso(new Date());
  const days = () =>
    [
      ...new Set([
        ...entries.map((e) => e.date),
        ...media.filter((m) => m.kind === "photo").map((m) => m.date),
      ]),
    ].sort();
  const label = (d, all) => `Day ${all.indexOf(d) + 1}: ${nice(d)}`;
  const photoCaption = (d) => tasksOf(d).join(", ") || "OJT duty";
  const entryTasks = (d) => [
    ...new Set(
      entries.filter((e) => e.date === d).flatMap((e) => e.tasks || []),
    ),
  ];
  const tasksOf = (d) =>
    media.find((m) => m.id === "tasks-" + d)?.list ?? entryTasks(d);
  const photoOf = (d) => media.find((m) => m.kind === "photo" && m.date === d);
  const hashSeed = (value) => {
    let hash = 2166136261;
    for (const char of value) {
      hash ^= char.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  };
  function describe(d) {
    const tasks = tasksOf(d);
    const seed = hashSeed(d + "|" + [...tasks].sort().join("|"));
    const t = tasksOf(d).map((x) => {
      const phrase = PHRASE[x];
      if (Array.isArray(phrase))
        return phrase[(seed + x.length) % phrase.length];
      return phrase || x;
    });
    if (!t.length) return "";
    const list =
      t.length < 3
        ? t.join(" and ")
        : t.slice(0, -1).join(", ") + ", and " + t.at(-1);
    const m = entries
      .filter((e) => e.date === d)
      .reduce((a, e) => a + worked(e), 0);
    const openings = [
      "I began my OJT duties",
      "I started the day's assigned OJT work",
      "I carried out my scheduled OJT responsibilities",
      "I worked through the duties assigned for the day",
    ];
    const middles = [
      `I ${list}.`,
      `During the day, I ${list}.`,
      `My assigned work included activities where I ${list}.`,
      `I focused on my responsibilities, including work where I ${list}.`,
    ];
    const closings = [
      m ? `I rendered ${hm(m)} of OJT while completing these duties.` : "I completed the assigned duties for the day.",
      m ? `I recorded ${hm(m)} of OJT while carrying out my responsibilities.` : "I finished the duties assigned for my OJT schedule.",
      m ? `My work for the day totaled ${hm(m)} of OJT.` : "I completed the work planned for my OJT duties.",
      m ? `I completed ${hm(m)} of OJT duties during the day.` : "I carried out and completed the assigned OJT work.",
    ];
    const previous = [...days()].filter((day) => day < d).sort().slice(-3);
    const previousTexts = previous.map((day) =>
      media.find((item) => item.id === "desc-" + day)?.text,
    ).filter(Boolean);
    const previousStarts = previousTexts.map((text) =>
      text.match(/^[^.!?]+/)?.[0],
    ).filter(Boolean);
    const openingIndex = seed % openings.length;
    let opening = openings[openingIndex];
    for (
      let i = 1;
      i < openings.length &&
      previousStarts.some((start) => start.startsWith(opening));
      i++
    )
      opening = openings[(openingIndex + i) % openings.length];
    const closingSeed = (seed >>> 3) % closings.length;
    let closing = closings[closingSeed];
    const previousClosings = new Set(previous.map((day) => {
      const saved = media.find((item) => item.id === "desc-" + day)?.text;
      return saved ? saved.match(/[^.!?]+[.!?]$/)?.[0] : null;
    }).filter(Boolean));
    for (let i = 1; i < closings.length && previousClosings.has(closing); i++)
      closing = closings[(closingSeed + i) % closings.length];
    const middle = middles[(seed >>> 5) % middles.length];
    const openingText = `${opening} and completed the activities planned for that day.`;
    const transition = [
      "Throughout the day, I remained focused on completing the work assigned to me.",
      "I handled each responsibility carefully and followed the OJT requirements.",
      "I continued my work according to the duties assigned for that day.",
    ][(seed >>> 7) % 3];
    const count = (seed >>> 9) % 2 ? 4 : 3;
    return count === 4
      ? `${openingText} ${middle} ${transition} ${closing}`
      : `${openingText} ${middle} ${closing}`;
  }
  const textFor = (d) =>
    media.find((m) => m.id === "desc-" + d)?.text ?? describe(d);
  const cleanAiText = (text) => {
    let cleaned = String(text || "")
      .replace(/```/g, "")
      .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
      .replace(/^[ \t]*[-+*][ \t]+/gm, "")
      .replace(/(\*\*|__|\*|_|~~|`)/g, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/^\s*[>]+\s?/gm, "")
      .trim();
    cleaned = cleaned.replace(/^(["'\u201c\u201d\u2018\u2019]+)([\s\S]*)(["'\u201c\u201d\u2018\u2019]+)$/u, "$2").trim();
    const sentences = cleaned
      .match(/[^.!?]+[.!?]+(?:\s+|$)/g)
      ?.map((sentence) => sentence.trim())
      .filter(Boolean) || [];
    if (sentences.length < 3 || sentences.length > 4 || cleaned.length > 900)
      return null;
    return cleaned;
  };
  const previousDescriptions = (d) =>
    media
      .filter(
        (m) => m.kind === "desc" && m.date < d && typeof m.text === "string",
      )
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
      .slice(0, 5)
      .map((m) => m.text)
      .join(" ");
  // a week's journal opens on Friday once that day's shift has ended
  function ready(week) {
    const now = new Date(),
      end = shiftHours().end,
      fri = new Date(week + `T${String(end).padStart(2, "0")}:00`);
    fri.setDate(fri.getDate() + 4);
    if (live) return false;
    if (now >= fri) return true;
    return (
      iso(now) === iso(fri) && !live && entries.some((e) => e.date === iso(now))
    );
  }
  function renderDocs() {
    const logged = days(),
      all = [...new Set([...logged.map(monday), monday(today())])].sort(),
      sel = $("week2");
    const keep = sel.value;
    sel.textContent = "";
    all.forEach((w) =>
      sel.add(new Option(`Week ${weekNumber(w)} (from ${nice(w)})`, w)),
    );
    sel.value = all.includes(keep) ? keep : monday(today());
    const week = sel.value,
      mine = logged.filter((d) => monday(d) === week);
    const show = new Set(mine);
    for (let i = 0; i < 5; i++) {
      const x = new Date(week + "T00:00");
      x.setDate(x.getDate() + i);
      if (iso(x) <= today()) show.add(iso(x));
    }
    const box = $("slots");
    const active = document.activeElement;
    const activeSlot = box.contains(active)
      ? active.closest(".slot")?.dataset.date
      : null;
    const activeTask =
      active?.matches?.('input[type="checkbox"][data-task]') &&
      active.dataset.task;
    const activeTag = active?.tagName;
    if (
      !box.contains(document.activeElement) ||
      document.activeElement.tagName !== "TEXTAREA"
    ) {
      box.textContent = "";
      const make = (tag, props) =>
        Object.assign(document.createElement(tag), props);
      [...show].sort().forEach((d) => {
        const n = mine.indexOf(d),
          card = make("div", { className: "slot" });
        card.dataset.date = d;
        card.append(
          make("strong", {
            textContent:
              n < 0
                ? `${nice(d)} (not logged yet)`
                : `Day ${n + 1}: ${nice(d)}`,
          }),
        );
        const checks = make("div", { className: "checks" });
        for (const t of Object.keys(PHRASE)) {
          const l = make("label", { className: "chk" }),
            c = make("input", {
              type: "checkbox",
              value: t,
              checked: tasksOf(d).includes(t),
              disabled: !photoStore,
            });
          c.onchange = () =>
            run(() =>
              photoStore.put("tasks-" + d, {
                kind: "tasks",
                date: d,
                list: [...checks.querySelectorAll("input:checked")].map(
                  (x) => x.value,
                ),
              }),
            );
          c.dataset.date = d;
          c.dataset.task = t;
          l.append(c, t);
          checks.append(l);
        }
        const area = make("textarea", {
          rows: 5,
          maxLength: 900,
          value: textFor(d),
          placeholder: "Tick what you did to get a 3-4 sentence description.",
          disabled: !photoStore,
        });
        area.setAttribute("aria-label", "Description for " + nice(d));
        area.onchange = () => {
          const t = area.value.trim();
          run(() =>
            t && t !== describe(d)
              ? photoStore.put("desc-" + d, {
                  kind: "desc",
                  date: d,
                  text: t,
                })
              : photoStore.del("desc-" + d),
          );
        };
        card.append(checks, area);
        const ai = aiConfig();
        if (ai && ai.key && [...checks.querySelectorAll("input:checked")].length) {
          const aiButton = make("button", {
            type: "button",
            textContent: "Write with AI",
          });
          aiButton.dataset.aiDesc = d;
          const aiMessage = make("p", { className: "mute", role: "status" });
          aiMessage.textContent = aiMessages.get(d) || "";
          aiButton.onclick = async () => {
            const initialText = area.value;
            const setStatus = (text) => {
              aiMessages.set(d, text);
              const currentSlot = box.querySelector(
                `.slot[data-date="${d}"]`,
              );
              const currentMessage = currentSlot?.querySelector(
                '[role="status"]',
              );
              if (currentMessage) currentMessage.textContent = text;
            };
            aiButton.disabled = true;
            aiButton.textContent = "Writing…";
            setStatus("");
            const finishRequest = () => {
              aiButton.disabled = false;
              aiButton.textContent = "Write with AI";
            };
            const checkedTasks = [...checks.querySelectorAll("input:checked")].map(
              (x) => x.value,
            );
            const hours = entries
              .filter((e) => e.date === d)
              .reduce((total, e) => total + worked(e), 0);
            const angles = [
              "what I learned",
              "a problem I solved",
              "teamwork",
              "accuracy",
              "time management",
            ];
            const previousAngle = aiLastAngles.get(d);
            const availableAngles = angles.filter(
              (candidate) => candidate !== previousAngle,
            );
            const angle =
              availableAngles[Math.floor(Math.random() * availableAngles.length)];
            aiLastAngles.set(d, angle);
            const rejectedCandidates = aiRejectedCandidates.get(d) || [];
            const avoidDescriptions = [
              previousDescriptions(d),
              ...rejectedCandidates,
            ]
              .filter(Boolean)
              .join(" ");
            const prompt =
              "Write between 3 and 4 sentences in first person, past tense, for an on-the-job training journal. Do not reuse any sentence, opening words or closing phrase from the previous descriptions. Activities done today: " +
              checkedTasks.join(", ") +
              ". Hours rendered: " +
              hm(hours) +
              ". Previous descriptions and rejected drafts to avoid: " +
              (avoidDescriptions || "none") +
              ". Lean on this angle without inventing facts: " +
              angle +
              ".";
            const controller = new AbortController();
            let timedOut = false;
            const timer = setTimeout(() => {
              timedOut = true;
              controller.abort();
            }, 60000);
            try {
              const response = await fetch(
                "https://generativelanguage.googleapis.com/v1beta/models/" +
                  encodeURIComponent(ai.model) +
                  ":generateContent",
                {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "x-goog-api-key": ai.key,
                  },
                  body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: { temperature: 1.0, topP: 0.95 },
                  }),
                  signal: controller.signal,
                },
              );
              if (!response.ok) {
                clearTimeout(timer);
                setStatus(
                  [400, 401, 403].includes(response.status)
                    ? "Check your API key and model name in Settings."
                    : response.status === 404
                      ? "Model not found. Change the Model name in Settings."
                      : response.status === 429
                        ? "Too many requests. Wait a minute and try again."
                        : `Request failed (${response.status}).`,
                );
                finishRequest();
                return;
              }
              let data;
              try {
                data = await response.json();
                clearTimeout(timer);
              } catch (_) {
                clearTimeout(timer);
                setStatus("AI reply was not usable.");
                finishRequest();
                return;
              }
              const parts = data?.candidates?.[0]?.content?.parts;
              const text = Array.isArray(parts)
                ? parts.map((part) => part?.text || "").join("")
                : "";
              const cleaned = cleanAiText(text);
              if (!cleaned) {
                setStatus("AI reply was not 3 to 4 sentences.");
                finishRequest();
                return;
              }
              const normalized = (value) =>
                value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
              const resultSentences = cleaned
                .match(/[^.!?]+[.!?]+(?:\s+|$)/g)
                ?.map((sentence) => normalized(sentence))
                .filter(Boolean) || [];
              const priorSentences = avoidDescriptions
                .match(/[^.!?]+[.!?]+(?:\s+|$)/g)
                ?.map((sentence) => normalized(sentence))
                .filter(Boolean) || [];
              const identical = resultSentences.filter((sentence) =>
                priorSentences.includes(sentence),
              ).length;
              if (resultSentences.length && identical > resultSentences.length / 2) {
                const rejected = aiRejectedCandidates.get(d) || [];
                rejected.push(cleaned);
                aiRejectedCandidates.set(d, rejected.slice(-5));
                setStatus("Too similar to an earlier day, press Write with AI again.");
                finishRequest();
                return;
              }
              const latestArea = box.querySelector(
                `.slot[data-date="${d}"] textarea`,
              );
              if ((latestArea?.value ?? area.value) !== initialText) {
                setStatus(
                  "Your description changed while AI was writing. Your text was kept.",
                );
                finishRequest();
                return;
              }
              try {
                await photoStore.put("desc-" + d, {
                  kind: "desc",
                  date: d,
                  text: cleaned,
                });
                aiRejectedCandidates.delete(d);
                const currentArea = box.querySelector(
                  `.slot[data-date="${d}"] textarea`,
                );
                if (currentArea) currentArea.value = cleaned;
                setStatus("Description written.");
                finishRequest();
              } catch (_) {
                setStatus("Could not save AI description.");
                finishRequest();
              }
            } catch (_) {
              clearTimeout(timer);
              setStatus(timedOut ? "Request timed out." : "Network error.");
              finishRequest();
            }
          };
          card.append(aiButton, aiMessage);
        }
        const p = photoOf(d);
        card.append(
          make("p", {
            className: p ? "mute" : "warn",
            textContent: p ? "Photo added" : "No photo yet",
          }),
        );
        if (p) {
          const x = make("button", {
            type: "button",
            textContent: "Remove photo",
          });
          x.onclick = () => {
            if (x.textContent !== "Confirm remove") {
              x.textContent = "Confirm remove";
              return;
            }
            run(async () => {
              for (const m of media.filter(
                (m) => m.kind === "photo" && m.date === d,
              ))
                await photoStore.del(m.id);
            });
          };
          card.append(
            make("img", { src: p.data, alt: "Photo for " + nice(d) }),
            x,
          );
        } else {
          const l = make("label", { textContent: "Photo for this day" }),
            f = make("input", {
              type: "file",
              accept: "image/*",
              disabled: !photoStore,
            });
          f.onchange = () => addPhoto(d, f.files[0]);
          l.append(f);
          card.append(l);
        }
        box.append(card);
      });
      if (activeSlot && activeTask) {
        const restore = [...box.querySelectorAll("[data-task]")]
          .find((c) => c.dataset.date === activeSlot && c.dataset.task === activeTask);
        restore?.focus();
      } else if (activeSlot && activeTag === "BUTTON") {
        [...box.querySelectorAll("button")]
          .find((button) =>
            button.closest(".slot")?.dataset.date === activeSlot &&
            (active.dataset.aiDesc ? button.dataset.aiDesc : true),
          )
          ?.focus();
      }
    }
    const open = $("testing").checked || ready(week),
      f = formFile(),
      none = mine.filter((d) => !photoOf(d)).length;
    $("formName").textContent = f
      ? "Saved form: " + f.name
      : "No form loaded. The download uses a plain layout.";
    $("form").disabled = !photoStore;
    $("export").disabled = !(dl && mine.length && open);
    $("export").textContent = open
      ? "Download weekly journal"
      : "Ready Friday after your shift";
    $("ready").textContent = !mine.length
      ? ""
      : (ready(week) ? "This week's journal is ready. " : "") +
        (none
          ? `${none} ${none > 1 ? "days have" : "day has"} no photo yet.`
          : "All logged days have a photo.");
  }
  async function addPhoto(d, file) {
    if (!file) return;
    $("docMsg").textContent = "";
    document.activeElement.blur();
    try {
      const url = URL.createObjectURL(file),
        img = new Image();
      img.src = url;
      try {
        await img.decode();
      } finally {
        URL.revokeObjectURL(url);
      }
      let p;
      for (let max = 1000; ; max *= 0.8) {
        const k = Math.min(1, max / Math.max(img.width, img.height)),
          c = document.createElement("canvas");
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        const g = c.getContext("2d");
        g.fillStyle = "#fff";
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        const data = c.toDataURL("image/jpeg", 0.75);
        if (data.length < 200000) {
          p = { data, w: c.width, h: c.height };
          break;
        }
      }
      const id =
        "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await photoStore.put(id, { kind: "photo", date: d, ...p });
      if (!media.some((m) => m.kind === "photo" && m.date === d))
        media.push({ id, kind: "photo", date: d, ...p });
      return true;
    } catch (_) {
      $("docMsg").textContent =
        `${file.name} was not added. Use a JPG or PNG photo, and check your storage and connection.`;
      return false;
    }
  }
  $("week2").onchange = () => renderDocs();
  $("recordWeek").onchange = () => render();
  try {
    $("testing").checked = localStorage.getItem("ojt-testing") === "on";
  } catch (_) {}
  $("testing").onchange = () => {
    try {
      localStorage.setItem("ojt-testing", $("testing").checked ? "on" : "off");
    } catch (_) {}
    renderDocs();
  };
  $("testingWrap").hidden = !location.hash.includes("debug");
  const makeDocx = (week) =>
    window.OjtDocxExport({
      days,
      label,
      tasksOf,
      textFor,
      media,
      photoCaption,
      week,
      monday,
    });
  $("export").onclick = async () => {
    $("docMsg").textContent = "";
    try {
      const f = formFile();
      await dl.save(
        f
          ? await fillForm(f, $("week2").value)
          : {
              filename: `ojt-documentation-Wk${String(weekNumber($("week2").value)).padStart(2, "0")}.docx`,
              data: makeDocx($("week2").value),
            },
      );
    } catch (e) {
      if (e?.code !== "declined")
        $("docMsg").textContent =
          e?.message === "zip" || !window.JSZip
            ? "The Word export needs an internet connection the first time"
            : "The file was not downloaded. Check your connection and try again.";
    }
  };
  // ---- Fill the user's own weekly journal form ----
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  function formFile() {
    const parts = media.filter((m) => m.kind === "tpl");
    if (!parts.length) return null;
    const v = Math.max(...parts.map((p) => p.v)),
      mine = parts.filter((p) => p.v === v).sort((a, b) => a.i - b.i);
    return mine.length === mine[0].n
      ? { name: mine[0].name, data: mine.map((p) => p.data).join("") }
      : null;
  }
  const monday = (d) => {
    const x = new Date(d + "T00:00");
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return iso(x);
  };
  const weekNumber = (mondayISO) => {
    const loggedMondays = entries.map((entry) => monday(entry.date)).sort();
    const first = loggedMondays[0] || monday(today());
    return (
      Math.floor(
        (new Date(mondayISO + "T00:00") - new Date(first + "T00:00")) /
          (7 * 86400000),
      ) + 1
    );
  };
  const recordWeeks = () => {
    const current = monday(today()),
      dates = entries
        .map((entry) => monday(entry.date))
        .filter((week) => week <= current),
      first = dates.length ? dates.sort()[0] : current,
      result = [];
    for (
      const week = new Date(first + "T00:00");
      iso(week) <= current;
      week.setDate(week.getDate() + 7)
    )
      result.push(iso(week));
    return result;
  };
  const weeks = () => [...new Set(days().map(monday))];
  const kids = (el, n) => [...el.children].filter((c) => c.localName === n);
  const text = (el) =>
    [...el.getElementsByTagNameNS(W, "t")].map((t) => t.textContent).join("");
  function findTables(doc) {
    const t = [...doc.getElementsByTagNameNS(W, "tbl")];
    const log = t.find((x) => /Time-?\s?In/i.test(text(x))),
      shots = t.find((x) => /Day\s*1/.test(text(x)) && x !== log);
    if (!log || !shots || kids(log, "tr").length < 3) throw new Error("form");
    return { log, shots };
  }
  function write(doc, cell, value, center) {
    const ps = kids(cell, "p");
    ps.slice(1).forEach((p) => p.remove());
    const p = ps[0] || cell.appendChild(doc.createElementNS(W, "w:p"));
    if (!center && value.length > 180) {
      const sentences = value.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) || [value];
      const createTextParagraph = (text) => {
        const paragraph = doc.createElementNS(W, "w:p");
        const pPr = doc.createElementNS(W, "w:pPr");
        const spacing = doc.createElementNS(W, "w:spacing");
        spacing.setAttributeNS(W, "w:before", "0");
        spacing.setAttributeNS(W, "w:after", "0");
        spacing.setAttributeNS(W, "w:line", "180");
        spacing.setAttributeNS(W, "w:lineRule", "auto");
        pPr.appendChild(spacing);
        paragraph.appendChild(pPr);
        const run = doc.createElementNS(W, "w:r");
        const runPr = doc.createElementNS(W, "w:rPr");
        const sz = doc.createElementNS(W, "w:sz");
        sz.setAttributeNS(W, "w:val", "16");
        runPr.appendChild(sz);
        run.appendChild(runPr);
        const textNode = doc.createElementNS(W, "w:t");
        textNode.setAttribute("xml:space", "preserve");
        textNode.textContent = text;
        run.appendChild(textNode);
        paragraph.appendChild(run);
        return paragraph;
      };
      [...p.parentNode.children].filter((child) =>
        child !== p && child.localName === "p",
      ).forEach((child) => child.remove());
      [...p.children].forEach((child) => child.remove());
      sentences.forEach((sentence) => p.parentNode.insertBefore(
        createTextParagraph(sentence),
        p,
      ));
      p.remove();
      return;
    }
    [...p.children]
      .filter((c) => c.localName !== "pPr")
      .forEach((c) => c.remove());
    const el = (parent, n, v) => {
      const e = parent.appendChild(doc.createElementNS(W, "w:" + n));
      if (v !== undefined) e.setAttributeNS(W, "w:val", v);
      return e;
    };
    const r = el(p, "r"),
      pr = el(r, "rPr");
    const font = [
      ...doc
        .getElementsByTagNameNS(W, "tbl")[0]
        .getElementsByTagNameNS(W, "rFonts"),
    ].find((f) => f.parentNode.parentNode.localName === "r");
    if (font) pr.appendChild(font.cloneNode(true));
    el(pr, "sz", "18");
    el(pr, "szCs", "18");
    const t = el(r, "t");
    t.textContent = value;
    t.setAttribute("xml:space", "preserve");
    {
      const q =
        kids(p, "pPr")[0] ||
        p.insertBefore(doc.createElementNS(W, "w:pPr"), p.firstChild);
      kids(q, "spacing").forEach((x) => x.remove());
      const sp = doc.createElementNS(W, "w:spacing");
      for (const [k, v] of [
        ["before", "0"],
        ["after", "0"],
        ["line", "240"],
        ["lineRule", "auto"],
      ])
        sp.setAttributeNS(W, "w:" + k, v);
      q.insertBefore(
        sp,
        [...q.children].find((c) =>
          ["ind", "jc", "rPr"].includes(c.localName),
        ) || null,
      );
    }
    if (center) {
      const pp =
        kids(p, "pPr")[0] ||
        p.insertBefore(doc.createElementNS(W, "w:pPr"), p.firstChild);
      kids(pp, "jc").forEach((j) => j.remove());
      const jc = doc.createElementNS(W, "w:jc");
      jc.setAttributeNS(W, "w:val", "center");
      pp.insertBefore(jc, kids(pp, "rPr")[0] || null);
    }
  }
  const clock12 = (t) => {
    const [h, m] = t.split(":").map(Number);
    return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  };
  async function fillForm(f, week) {
    if (!window.JSZip) throw new Error("zip");
    const z = await JSZip.loadAsync(f.data, { base64: true });
    const doc = new DOMParser().parseFromString(
      await z.file("word/document.xml").async("string"),
      "application/xml",
    );
    const { log, shots } = findTables(doc);
    const list = days().filter((d) => monday(d) === week),
      no = weekNumber(week);
    // attendance rows sit between the heading row and the "Week No" row
    let rows = kids(log, "tr");
    const foot = rows.find((r, i) => i && /Week\s*No/i.test(text(r)));
    let body = rows.slice(1, foot ? rows.indexOf(foot) : rows.length);
    while (body.length < list.length) {
      const c = body.at(-1).cloneNode(true);
      log.insertBefore(c, foot || null);
      body.push(c);
    }
    body.forEach((row, i) => {
      const d = list[i],
        mine = entries
          .filter((e) => e.date === d)
          .sort((a, b) => a.tin.localeCompare(b.tin));
      const total = mine.reduce((a, e) => a + worked(e), 0);
      const values = !d
        ? ["", "", "", "", ""]
        : [
            new Date(d + "T00:00").toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            }),
            mine.length ? clock12(mine[0].tin) : "",
            mine.length ? clock12(mine.at(-1).tout) : "",
            mine.length ? hm(total) : "",
            textFor(d) || tasksOf(d).join(", "),
          ];
      kids(row, "tc").forEach((c, j) => write(doc, c, values[j] || "", j < 4));
    });
    if (foot) {
      const c = kids(foot, "tc");
      if (c[1]) write(doc, c[1], String(no), true);
    }
    // photo spaces: one photo per day
    let grid = kids(shots, "tr");
    while (grid.reduce((a, r) => a + kids(r, "tc").length, 0) < list.length) {
      const c = grid.at(-1).cloneNode(true);
      shots.appendChild(c);
      let n = grid.reduce((a, r) => a + kids(r, "tc").length, 0);
      kids(c, "tc").forEach((cell) => {
        ++n;
        write(doc, cell, n <= list.length ? `Day ${n}:` : "", true);
      });
      grid.push(c);
    }
    const cells = grid.flatMap((r) => kids(r, "tc")),
      rels = [];
    cells.slice(list.length).forEach((cell) => write(doc, cell, "", true));
    list.forEach((d, i) => {
      const m = media.find((x) => x.kind === "photo" && x.date === d);
      if (!m || !cells[i]) return;
      const id = "ojtImg" + i,
        k = Math.min(2468880 / m.w, (list.length > 4 ? 822960 : 1371600) / m.h),
        cx = Math.round(m.w * k),
        cy = Math.round(m.h * k),
        ns = "http://schemas.openxmlformats.org/";
      z.file(`word/media/ojt${i}.jpg`, m.data.split(",")[1], {
        base64: true,
      });
      rels.push(
        `<Relationship Id="${id}" Type="${ns}officeDocument/2006/relationships/image" Target="media/ojt${i}.jpg"/>`,
      );
      const xml = `<w:p xmlns:w="${W}" xmlns:r="${ns}officeDocument/2006/relationships" xmlns:wp="${ns}drawingml/2006/wordprocessingDrawing" xmlns:a="${ns}drawingml/2006/main" xmlns:pic="${ns}drawingml/2006/picture"><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${900 + i}" name="OJT photo ${i + 1}"/><a:graphic><a:graphicData uri="${ns}drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${900 + i}" name="ojt${i}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
      const p = doc.importNode(
        new DOMParser().parseFromString(xml, "application/xml").documentElement,
        true,
      );
      const first = kids(cells[i], "p")[0];
      cells[i].insertBefore(p, first ? first.nextSibling : null);
      const caption = doc.createElementNS(W, "w:p"),
        pPr = doc.createElementNS(W, "w:pPr"),
        align = doc.createElementNS(W, "w:jc"),
        run = doc.createElementNS(W, "w:r"),
        runPr = doc.createElementNS(W, "w:rPr"),
        italic = doc.createElementNS(W, "w:i"),
        size = doc.createElementNS(W, "w:sz"),
        captionText = doc.createElementNS(W, "w:t");
      align.setAttributeNS(W, "w:val", "center");
      size.setAttributeNS(W, "w:val", "18");
      captionText.textContent = photoCaption(d);
      captionText.setAttribute("xml:space", "preserve");
      pPr.appendChild(align);
      runPr.append(italic, size);
      run.append(runPr, captionText);
      caption.append(pPr, run);
      cells[i].insertBefore(caption, p.nextSibling);
    });
    z.file("word/document.xml", new XMLSerializer().serializeToString(doc));
    const rp = "word/_rels/document.xml.rels";
    z.file(
      rp,
      (await z.file(rp).async("string")).replace(
        "</Relationships>",
        rels.join("") + "</Relationships>",
      ),
    );
    const tp = "[Content_Types].xml";
    let types = await z.file(tp).async("string");
    if (!/Extension="jpg"/i.test(types))
      z.file(
        tp,
        types.replace(
          "</Types>",
          '<Default Extension="jpg" ContentType="image/jpeg"/></Types>',
        ),
      );
    const wk = "Wk" + String(no).padStart(2, "0");
    const name = /Wk\d+/i.test(f.name)
      ? f.name.replace(/Wk\d+/i, wk).replace(/_fixed(?=\.docx$)/i, "")
      : `OJT_${wk}_Weekly_Journal.docx`;
    return {
      filename: name,
      data: await z.generateAsync({
        type: "blob",
        compression: "DEFLATE",
      }),
    };
  }
  $("form").onchange = async () => {
    const file = $("form").files[0];
    $("form").value = "";
    $("docMsg").textContent = "";
    if (!file) return;
    try {
      if (file.size > 2e6) throw new Error("big");
      const url = await new Promise((ok, no) => {
        const r = new FileReader();
        r.onload = () => ok(r.result);
        r.onerror = no;
        r.readAsDataURL(file);
      });
      const data = url.split(",")[1],
        z = await JSZip.loadAsync(data, { base64: true });
      findTables(
        new DOMParser().parseFromString(
          await z.file("word/document.xml").async("string"),
          "application/xml",
        ),
      );
      const old = media.filter((m) => m.kind === "tpl").map((m) => m.id),
        v = Date.now(),
        size = 180000,
        n = Math.ceil(data.length / size);
      for (let i = 0; i < n; i++)
        await photoStore.put(`tpl-${v}-${i}`, {
          kind: "tpl",
          v,
          i,
          n,
          name: file.name,
          data: data.slice(i * size, (i + 1) * size),
        });
      for (const id of old) await photoStore.del(id);
    } catch (e) {
      $("docMsg").textContent =
        e.message === "big"
          ? "That file is over 2 MB. Save a blank copy of the form and try again."
          : e.message === "zip" || !window.JSZip
            ? "The Word export needs an internet connection the first time"
          : "That form was not loaded. Choose your weekly journal .docx file.";
    }
  };
  // ---- Automatic shifts, Monday to Friday ----
  let stored = null,
    filling = false;
  const weekday = (d) => {
    const n = new Date(d + "T00:00").getDay();
    return n !== 0 && (Number(cfg.week) === 6 || n !== 6);
  };
  const at = (d, h) => new Date(`${d}T${String(h).padStart(2, "0")}:00`);
  const shiftHours = () =>
    cfg.shift === "10-7" ? { start: 10, end: 19 } : { start: 8, end: 17 };
  const autoDay = (d) =>
    cfg.auto &&
    d >= cfg.since &&
    weekday(d) &&
    !cfg.skip.includes(d) &&
    !entries.some((e) => e.date === d);
  function autoLive() {
    const d = iso(new Date()),
      now = new Date(),
      { start, end } = shiftHours();
    return autoDay(d) && now >= at(d, start) && now < at(d, end)
      ? { start: at(d, start).getTime(), brk: 60, end, shift: cfg.shift }
      : null;
  }
  const saveSettings = (patch) => {
    const { req, week, auto, shift, since, skip } = { ...cfg, ...patch };
    return run(() =>
      store.put("settings", { req, week, auto, shift, since, skip }),
    );
  };
  async function ensureAutoLive() {
    if (!store || filling || busy || stored || !cfg.auto) return;

    const d = iso(new Date()),
      now = new Date(),
      { start, end } = shiftHours();
    if (autoDay(d) && now >= at(d, start) && now < at(d, end)) {
      await run(() =>
        store.put("live", {
          start: at(d, start).getTime(),
          brk: 60,
          end,
          shift: cfg.shift,
        }),
      );
    }
  }
  async function autoFill() {
    if (!store || filling || busy || !cfg.auto) return;
    filling = true;
    try {
      const now = new Date();
      if (stored) {
        const s = new Date(stored.start),
          end = at(iso(s), stored.end || shiftHours().end);
        if (s < end && now >= end) {
          const e = {
            date: iso(s),
            tin: clockTime(s),
            tout: clockTime(end),
            brk: 0,
            tasks: [],
            photo: !!photoOf(iso(s)),
          };
          e.shift = tenSevenLive(stored) ? "10-7" : undefined;
          e.brk = tenSevenLive(stored)
            ? entryTenSevenBreak(e)
            : Math.min(stored.brk, Math.max(0, worked(e) - 240));
          const id = "e" + stored.start.toString(36);
          if (worked(e) > 0 && !(await run(() => store.put(id, e)))) return;
          await run(() => store.del("live"));
        }
      }
      const { start, end } = shiftHours();
      const d = new Date(cfg.since + "T00:00");
      for (; iso(d) <= iso(now); d.setDate(d.getDate() + 1)) {
        const day = iso(d);
        if (
          autoDay(day) &&
          now >= at(day, end) &&
          !(stored && iso(new Date(stored.start)) === day)
        )
          if (
            !(await run(() =>
              store.put("a" + day, {
                date: day,
                tin: `${String(start).padStart(2, "0")}:00`,
                tout: `${String(end).padStart(2, "0")}:00`,
                brk: 60,
                shift: cfg.shift,
                tasks: [],
                photo: !!photoOf(day),
              }),
            ))
          )
            return;
      }
    } finally {
      filling = false;
    }
  }
  function renderAuto() {
    const d = iso(new Date()),
      off = cfg.skip.includes(d);
    const late = cfg.shift === "10-7";
    $("auto").checked = !!cfg.auto && !late;
    $("autoLate").checked = !!cfg.auto && late;
    $("auto").disabled = $("autoLate").disabled = !store;
    $("absent").hidden = !(
      cfg.auto &&
      weekday(d) &&
      !entries.some((e) => e.date === d)
    );
    $("absent").textContent = off ? "Undo absent today" : "I am absent today";
    renderDaysOff();
  }
  function renderDaysOff() {
    const list = $("daysOffList");
    if (!list) return;
    list.textContent = "";
    [...new Set(cfg.skip || [])].sort().forEach((date) => {
      const li = document.createElement("li");
      li.textContent = nice(date) + " ";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.onclick = () =>
        saveSettings({ skip: cfg.skip.filter((d) => d !== date) }).then(renderDaysOff);
      li.append(remove);
      list.append(li);
    });
  }
  $("addDayOff").onclick = () => {
    const date = $("dayOffDate").value;
    if (!date || cfg.skip.includes(date)) return;
    saveSettings({ skip: [...cfg.skip, date] }).then(renderDaysOff);
  };
  const changeAuto = async (checkbox, shift) => {
    if (checkbox.checked) {
      await saveSettings({ auto: true, shift, since: iso(new Date()) });
      return;
    }
    const timer = stored || live;
    await saveSettings({ auto: false });
    if (timer && timer.end !== undefined) {
      const start = new Date(timer.start),
        end = new Date(start);
      end.setHours(Number(timer.end), 0, 0, 0);
      if (end > start) {
        const e = {
          date: iso(start),
          tin: clockTime(start),
          tout: clockTime(end),
          brk: tenSevenLive(timer) ? entryTenSevenBreak({
            date: iso(start),
            tin: clockTime(start),
            tout: clockTime(end),
            brk: 0,
          }) : Math.min(timer.brk || 0, Math.max(0, worked({
            date: iso(start),
            tin: clockTime(start),
            tout: clockTime(end),
            brk: 0,
          }) - 240)),
          shift: tenSevenLive(timer) ? "10-7" : undefined,
          tasks: [],
          photo: false,
        };
        if (worked(e) > 0)
          await run(() => store.put("e" + timer.start.toString(36), e));
      }
    }
    if (timer) await run(() => store.del("live"));
  };
  $("auto").onchange = () => changeAuto($("auto"), "8-5");
  $("autoLate").onchange = () => changeAuto($("autoLate"), "10-7");
  $("absent").onclick = async () => {
    const d = iso(new Date()),
      off = cfg.skip.includes(d);
    await saveSettings({
      skip: off ? cfg.skip.filter((x) => x !== d) : [...cfg.skip, d],
    });
    if (!off && stored && iso(new Date(stored.start)) === d)
      await run(() => store.del("live"));
  };
  // on Friday, once the shift is over, download the journal one time
  let offering = false,
    offeredWeek = "";
  async function offerJournal() {
    const week = monday(today());
    if (
      offering ||
      offeredWeek === week ||
      !cfg.auto ||
      !dl ||
      !formFile() ||
      new Date().getDay() !== 5 ||
      !ready(week) ||
      !entries.some((e) => e.date === today())
    )
      return;
    try {
      if (localStorage.getItem("ojt-journal") === week) return;
    } catch (_) {
      return;
    }
    offering = true;
    try {
      await dl.save(await fillForm(formFile(), week));
      offeredWeek = week;
    } catch (_) {
      $("docMsg").textContent =
        "Your weekly journal is ready. Tap Download weekly journal.";
      offering = false;
      return;
    }
    try {
      localStorage.setItem("ojt-journal", week);
    } catch (_) {
      $("docMsg").textContent =
        "Journal downloaded, but this browser could not remember that it was offered.";
    }
    offering = false;
  }
  let lastState = "";
  async function tick() {
    if (!store || $("save").disabled) return;
    await ensureAutoLive();
    live = stored || autoLive();
    paint();
    await autoFill();
    const state = [today(), !!live, ready(monday(today()))].join();
    if (state !== lastState) {
      lastState = state;
      render();
    }
    offerJournal();
  }
  function start() {
    reset();
    local();
  }
  start();
})();
