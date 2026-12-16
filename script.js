(() => {
  const $ = (id) => document.getElementById(id);
  const { worked, overlaps } = window.OjtTimeUtils;
  let entries = [],
    cfg = { req: 486, week: 5 },
    store,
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
  const iso = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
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
    const breakMs = Math.max(0, Number(live.brk) || 0) * 60000;
    const deducted = Math.min(breakMs, Math.max(0, elapsed - 4 * 60 * 60000));
    return Math.max(0, (elapsed - deducted) / 60000);
  };
  const breakRemaining = () => {
    if (!live) return 0;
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
      : pause
        ? `Break in progress. Timer resumes in ${hms(pause / 60000)}.`
        : `Timed in at ${new Date(live.start).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" })}. On duty for ${hms((Date.now() - live.start) / 60000)}.`;
    updateEstimate();
    if (!busy) {
      $("clockIn").disabled = !!live;
      $("clockOut").disabled = !live;
    }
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
      selectedWeek = recordWeek.value;
    recordWeek.textContent = "";
    weekOptions.forEach((week, i) =>
      recordWeek.add(new Option(`Week ${i + 1} (from ${nice(week)})`, week)),
    );
    recordWeek.value = weekOptions.includes(selectedWeek)
      ? selectedWeek
      : monday(today());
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
        p.textContent = `${e.tin} to ${e.tout}, ${e.brk} min break`;
        div.append(a, p);
        const did = [...tasksOf(e.date), e.note].filter(Boolean).join(", ");
        if (did) {
          const t = document.createElement("p");
          t.className = "mute";
          t.textContent = did;
          div.append(t);
        }
        const has = e.photo || !!photoOf(e.date);
        if (e.photo !== undefined || has) {
          const ph = document.createElement("p");
          ph.className = has ? "mute" : "warn";
          ph.textContent = has ? "Photo taken" : "No photo yet";
          div.append(ph);
          if (!has && e.photo === false) {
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
              e.photo === false &&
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
    $("photoTip").hidden = $("photo").checked;
  };
  function edit(e) {
    editing = e.id;
    for (const k of ["date", "tin", "tout", "brk"]) $(k).value = e[k];
    tasks().forEach((c) => (c.checked = tasksOf(e.date).includes(c.value)));
    $("photo").checked = !!e.photo;
    tip();
    $("formTitle").textContent = "Edit duty day";
    $("save").textContent = "Save changes";
    $("cancel").hidden = false;
    $("msg").textContent = "";
    $("f").scrollIntoView({ block: "center" });
  }
  function reset() {
    editing = null;
    $("date").value = iso(new Date());
    tasks().forEach((c) => (c.checked = false));
    $("photo").checked = false;
    tip();
    $("formTitle").textContent = "Log a duty day";
    $("save").textContent = "Add hours";
    $("cancel").hidden = true;
  }
  async function run(fn) {
    try {
      $("msg").textContent = "";
      await fn();
      return true;
    } catch (err) {
      $("msg").textContent =
        "That change was not saved. Check your connection and try again.";
      return false;
    }
  }
  $("cancel").onclick = reset;
  const clockTime = (d) =>
    `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  async function toggle() {
    const now = new Date();
    $("glass").classList.toggle("flip");
    if (!live)
      return run(() =>
        store.put("live", {
          start: now.getTime(),
          brk: Math.max(0, Number($("brk").value) || 0),
        }),
      );
    const start = new Date(live.start),
      mine = !editing;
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
    if (now - start >= 864e5) {
      await run(() => store.del("live"));
      $("msg").textContent =
        "That timer ran over 24 hours, so it was not saved. Log the day by hand below.";
      return;
    }
    if (gross < 1) {
      await run(() => store.del("live"));
      $("msg").textContent =
        "Less than a minute on duty, so nothing was saved.";
      return;
    }
    e.brk = Math.min(live.brk, Math.max(0, gross - 240));
    if (entries.some((x) => overlaps(e, x))) {
      $("msg").textContent =
        "This shift overlaps another logged entry, so it was not saved.";
      return;
    }
    if (
      worked(e) > 16 * 60 &&
      !confirm("This shift is over 16 hours. Save it anyway?")
    )
      return;
    if (await run(() => store.put("e" + live.start.toString(36), e))) {
      await run(() => store.del("live"));
      if (mine) reset();
    }
  }
  $("clockIn").onclick = $("clockOut").onclick = async () => {
    busy = true;
    $("clockIn").disabled = $("clockOut").disabled = true;
    await toggle();
    busy = false;
    paint();
  };
  setInterval(tick, 1000);
  $("photo").onchange = tip;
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
      photo: $("photo").checked,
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
    if (e.brk < 0 || worked(e) <= 0) {
      $("msg").textContent =
        "Time worked must be more than zero. Check your times and break.";
      return;
    }
    if (entries.some((x) => x.id !== editing && overlaps(e, x))) {
      $("msg").textContent =
        "This shift overlaps another logged entry. Check the date and times.";
      return;
    }
    if (
      worked(e) > 16 * 60 &&
      !confirm("This shift is over 16 hours. Save it anyway?")
    )
      return;
    const id =
      editing ||
      "e" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    $("save").disabled = true;
    if (old && old.date !== e.date && cfg.auto && old.date >= cfg.since)
      await saveSettings({ skip: [...cfg.skip, old.date] });
    if (await run(() => store.put(id, e))) {
      if (photoStore && media.some((m) => m.id === "tasks-" + e.date))
        await run(() => photoStore.del("tasks-" + e.date));
      reset();
    }
    $("save").disabled = false;
  };
  const saveCfg = () => {
    const r = Number($("req").value);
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
    stored = docs.find((d) => d.id === "live") || null;
    live = stored || autoLive();
    entries = docs.filter((d) => d.id !== "settings" && d.id !== "live");
    for (const k of ["save", "req", "week"]) $(k).disabled = false;
    render();
  }
  function local() {
    const K = "ojt-hours";
    let m = {};
    try {
      m = JSON.parse(localStorage.getItem(K)) || {};
    } catch (_) {}
    const flush = () => {
      localStorage.setItem(K, JSON.stringify(m));
      apply(Object.entries(m).map(([id, v]) => ({ ...v, id })));
    };
    store = {
      put: async (id, v) => {
        m[id] = v;
        flush();
      },
      del: async (id) => {
        delete m[id];
        flush();
      },
    };
    setupBackup();
    const req = indexedDB.open("ojt-docs", 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore("m", { keyPath: "id" });
    req.onsuccess = () => {
      const idb = req.result;
      const load = () => {
        const g = idb.transaction("m").objectStore("m").getAll();
        g.onsuccess = () => {
          media = g.result;
          render();
        };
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
    req.onerror = () => {
      $("backupMessage").textContent =
        "IndexedDB could not be opened. Backups cannot include photos, descriptions, task labels, or the journal form.";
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
        return [key, localStorage.getItem(key)];
      }),
    );
  function showLastBackup() {
    const value = localStorage.getItem(BACKUP_DATE_KEY),
      reminder = $("backupReminder");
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
    localStorage.clear();
    for (const [key, value] of Object.entries(values))
      localStorage.setItem(key, value);
  }
  // ---- Documentation: photos, day labels, descriptions, Google Docs export ----
  let media = [],
    photoStore = null;
  const PHRASE = {
    "Tech Support": "provided tech support",
    "Project: Mobile POS": "worked on the Mobile POS project",
    Learning: "spent time learning",
    "On-site Maintenance": "did on-site maintenance",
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
  function describe(d) {
    const t = tasksOf(d).map((x) => PHRASE[x] || x);
    if (!t.length) return "";
    const list =
      t.length < 3
        ? t.join(" and ")
        : t.slice(0, -1).join(", ") + ", and " + t.at(-1);
    const m = entries
      .filter((e) => e.date === d)
      .reduce((a, e) => a + worked(e), 0);
    return (
      `I ${list}. ` +
      (m
        ? `I rendered ${hm(m)} of OJT while carrying out ${t.length > 1 ? "these activities" : "this activity"}.`
        : `This was part of my OJT duties for the day.`)
    );
  }
  const textFor = (d) =>
    media.find((m) => m.id === "desc-" + d)?.text ?? describe(d);
  // a week's journal opens on Friday once that day's shift has ended
  function ready(week) {
    const now = new Date(),
      fri = new Date(week + "T17:00");
    fri.setDate(fri.getDate() + 4);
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
    all.forEach((w, i) =>
      sel.add(new Option(`Week ${i + 1} (from ${nice(w)})`, w)),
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
          l.append(c, t);
          checks.append(l);
        }
        const area = make("textarea", {
          rows: 3,
          maxLength: 600,
          value: textFor(d),
          placeholder: "Tick what you did to get a 2-sentence description.",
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
        const p = photoOf(d);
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
  async function shrink(file) {
    const url = URL.createObjectURL(file),
      img = new Image();
    img.src = url;
    try {
      await img.decode();
    } finally {
      URL.revokeObjectURL(url);
    }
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
      if (data.length < 200000) return { data, w: c.width, h: c.height };
    }
  }
  async function addPhoto(d, file) {
    if (!file) return;
    $("docMsg").textContent = "";
    document.activeElement.blur();
    try {
      const p = await shrink(file);
      await photoStore.put(
        "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        { kind: "photo", date: d, ...p },
      );
    } catch (_) {
      $("docMsg").textContent =
        `${file.name} was not added. Use a JPG or PNG photo, and check your storage and connection.`;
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
  const makeDocx = () =>
    window.OjtDocxExport({
      days,
      label,
      tasksOf,
      textFor,
      media,
      photoCaption,
    });
  $("export").onclick = async () => {
    $("docMsg").textContent = "";
    try {
      const f = formFile();
      await dl.save(
        f
          ? await fillForm(f, $("week2").value)
          : { filename: "ojt-documentation.docx", data: makeDocx() },
      );
    } catch (e) {
      if (e?.code !== "declined")
        $("docMsg").textContent =
          "The file was not downloaded. Check your connection and try again.";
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
      no = weeks().indexOf(week) + 1;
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
          : "That form was not loaded. Choose your weekly journal .docx file.";
    }
  };
  // ---- Automatic shifts, Monday to Friday ----
  let stored = null,
    filling = false;
  const weekday = (d) => {
    const n = new Date(d + "T00:00").getDay();
    return n > 0 && n < 6;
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
      ? { start: at(d, start).getTime(), brk: 60, end }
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
        store.put("live", { start: at(d, start).getTime(), brk: 60, end }),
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
          e.brk = Math.min(stored.brk, Math.max(0, worked(e) - 240));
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
  }
  const changeAuto = (checkbox, shift) =>
    saveSettings(
      checkbox.checked
        ? { auto: true, shift, since: iso(new Date()) }
        : { auto: false },
    );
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
