export const PRESETS = {
  bold: { hi: "#ffe548", base: "#ffffff", upper: false, margin: 300 },
  clean: { hi: "#5ecbff", base: "#ffffff", upper: false, margin: 260 },
  pop: { hi: "#ff9640", base: "#ffffff", upper: true, margin: 340 },
};

export function fmtTime(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const r = String(s % 60).padStart(2, "0");
  return `${m}:${r}`;
}

export async function apiFetch(url, opts = {}) {
  const res = await fetch(url, opts);
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("application/json")) {
    throw new Error(
      "Backend server is offline. Run `edideck studio` locally or try Sample Mode.",
    );
  }
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || res.statusText);
  }
  return data;
}

export function pollJob(jobId, onDone, onProgress, onError) {
  const tick = async () => {
    try {
      const j = await apiFetch(`/api/job/${encodeURIComponent(jobId)}`);
      if (onProgress) {
        onProgress(j.msg || j.message || "", j.pct ?? j.progress ?? 0);
      }
      if (j.status === "done") {
        if (onDone) onDone(j.result ?? j.data);
      } else if (j.status === "error" || j.status === "cancelled") {
        if (onError) onError(j.msg || j.error || "Processing failed.");
      } else {
        setTimeout(tick, 700);
      }
    } catch (err) {
      if (onError) onError(err.message);
    }
  };
  tick();
}
