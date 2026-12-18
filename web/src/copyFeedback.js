// The state behind a copy button: idle → copied (for feedbackMs) → idle.
// A copy is async, so a result can arrive after the button no longer shows
// the text it copied (the text prop changed) or after it unmounted; reset()
// and dispose() bump a generation so such a late result is dropped instead
// of flashing "Copied" for the wrong text or setting state on an unmounted
// component.
export function createCopyFeedback({
  copy,
  onChange,
  feedbackMs = 1500,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let generation = 0;
  let timer = null;
  let copied = false;
  let disposed = false;

  const set = (value) => {
    if (copied === value) return;
    copied = value;
    onChange?.(value);
  };
  const stopTimer = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };

  return {
    get copied() {
      return copied;
    },
    async copy(text) {
      if (disposed) return false;
      const mine = ++generation;
      let ok = false;
      try {
        ok = Boolean(await copy(text));
      } catch {
        ok = false;
      }
      if (disposed || mine !== generation) return false;
      if (!ok) return false;
      stopTimer();
      set(true);
      timer = setTimer(() => {
        timer = null;
        if (!disposed && mine === generation) set(false);
      }, feedbackMs);
      return true;
    },
    // The copied text no longer matches what is shown: drop any pending result
    // and clear the feedback.
    reset() {
      generation++;
      stopTimer();
      if (!disposed) set(false);
    },
    dispose() {
      disposed = true;
      generation++;
      stopTimer();
    },
  };
}
