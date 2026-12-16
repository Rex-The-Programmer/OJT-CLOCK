(() => {
  const mins = (time) => {
    const [hours, minutes] = time.split(":").map(Number);
    return hours * 60 + minutes;
  };
  const range = (entry) => {
    const start =
      Date.parse(`${entry.date}T00:00:00Z`) / 60000 + mins(entry.tin);
    let end = Date.parse(`${entry.date}T00:00:00Z`) / 60000 + mins(entry.tout);
    if (end <= start) end += 1440;
    return { start, end };
  };
  window.OjtTimeUtils = {
    worked(entry) {
      let minutes = mins(entry.tout) - mins(entry.tin);
      if (minutes < 0) minutes += 1440;
      return minutes - entry.brk;
    },
    overlaps(a, b) {
      const first = range(a),
        second = range(b);
      return first.start < second.end && second.start < first.end;
    },
  };
})();
