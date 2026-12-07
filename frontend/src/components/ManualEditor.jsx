import { useState, useRef } from "react";
import {
  Scissors,
  Upload,
  Play,
  ArrowUp,
  ArrowDown,
  Trash2,
  Captions,
  Download,
  Flag,
  Plus,
} from "lucide-react";
import { PRESETS, fmtTime, apiFetch, pollJob } from "../utils/api";

export default function ManualEditor({ project, setProject, onSaveManual }) {
  const videoRef = useRef(null);
  const timelineRef = useRef(null);
  const fileInputRef = useRef(null);

  const [markStart, setMarkStart] = useState(null);
  const [stopAt, setStopAt] = useState(null);
  const [curTime, setCurTime] = useState(0);
  const [statusMsg, setStatusMsg] = useState("");
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);

  const [exportMode, setExportMode] = useState("join");
  const [fitShape, setFitShape] = useState("original");
  const [quality, setQuality] = useState("source");
  const [outputs, setOutputs] = useState([]);

  const segs = project?.segments || project?.parts || [];
  const words = project?.words || [];
  const style = project?.style || { ...PRESETS.bold, preset: "bold" };
  const duration = project?.duration || 0;
  const marginPct = ((style.margin || 300) / 1920) * 100;

  const updateProject = (patch, shouldSave = true) => {
    const next = { ...project, ...patch };
    setProject(next);
    if (shouldSave && next.source) {
      onSaveManual(next);
    }
  };

  const handleUpload = async (file) => {
    if (!file) return;
    if (/\.json$/i.test(file.name)) {
      setStatusMsg(
        "Choose a video file here. JSON files belong in Auto Clips.",
      );
      return;
    }
    setBusy(true);
    setProgress(10);
    setStatusMsg(`Uploading ${file.name}…`);
    setOutputs([]);
    try {
      const res = await apiFetch("/api/upload?mode=manual", {
        method: "POST",
        body: file,
        headers: { "X-Name": encodeURIComponent(file.name) },
      });
      pollJob(
        res.job,
        (d) => {
          setBusy(false);
          setProgress(100);
          const fresh = {
            source: d?.source || "manual",
            title: file.name,
            duration: d?.duration || 0,
            segments: [],
            parts: [],
            words: [],
            style: { ...PRESETS.bold, preset: "bold" },
            videoUrl: `/api/video?mode=manual&t=${Date.now()}`,
          };
          setProject(fresh);
          onSaveManual(fresh);
          setStatusMsg(
            "Video ready. Mark segments on the timeline or generate captions.",
          );
        },
        (msg, pct) => {
          setStatusMsg(msg);
          setProgress(pct);
        },
        (err) => {
          setBusy(false);
          setStatusMsg(`Upload error: ${err}`);
        },
      );
    } catch (err) {
      setBusy(false);
      setStatusMsg(err.message);
    }
  };

  const handleGenerateCaptions = async () => {
    if (!project?.source) return;
    setBusy(true);
    setProgress(15);
    setStatusMsg("Generating captions with Whisper…");
    try {
      const res = await apiFetch("/api/manual-transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: project.source }),
      });
      pollJob(
        res.job,
        (data) => {
          setBusy(false);
          setProgress(100);
          const newWords = data?.words || [];
          updateProject({ words: newWords });
          setStatusMsg(
            newWords.length
              ? `Captions ready (${newWords.length} words).`
              : "No speech detected in video.",
          );
        },
        (msg, pct) => {
          setStatusMsg(msg);
          setProgress(pct);
        },
        (err) => {
          setBusy(false);
          setStatusMsg(`Caption error: ${err}`);
        },
      );
    } catch (err) {
      setBusy(false);
      setStatusMsg(err.message);
    }
  };

  const handleTimelineClick = (e) => {
    const v = videoRef.current;
    const tl = timelineRef.current;
    const dur = duration || v?.duration || 0;
    if (!v || !tl || !dur) return;
    const rect = tl.getBoundingClientRect();
    const target = Math.max(
      0,
      Math.min(dur, ((e.clientX - rect.left) / rect.width) * dur),
    );
    v.currentTime = target;
    setCurTime(target);
  };

  const handleMarkStart = () => {
    const t = Number((videoRef.current?.currentTime || 0).toFixed(1));
    setMarkStart(t);
    setStatusMsg(
      `Start marked at ${fmtTime(t)}. Scrub to end and click Add Segment.`,
    );
  };

  const handleAddSegment = () => {
    if (markStart === null) {
      setStatusMsg('Click "Mark Start" first.');
      return;
    }
    const end = Number((videoRef.current?.currentTime || 0).toFixed(1));
    if (end < markStart + 0.2) {
      setStatusMsg(`End must be after start (${fmtTime(markStart)}).`);
      return;
    }
    const nextSegs = [...segs, { start: markStart, end }];
    setMarkStart(null);
    updateProject({ segments: nextSegs, parts: nextSegs });
    setStatusMsg("Segment added.");
  };

  const handleExport = async () => {
    if (!segs.length) {
      setStatusMsg("Add at least one segment before exporting.");
      return;
    }
    setBusy(true);
    setProgress(10);
    setStatusMsg("Exporting manual edit…");
    try {
      const res = await apiFetch("/api/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: project.source,
          segments: segs,
          parts: segs,
          mode: exportMode,
          join: exportMode === "join",
          fit: fitShape,
          quality,
          words,
          style,
        }),
      });
      pollJob(
        res.job,
        (resData) => {
          setBusy(false);
          setProgress(100);
          const list = Array.isArray(resData)
            ? resData
            : resData?.outputs || [];
          setOutputs(
            list.map((x) => ({ ...x, video: `${x.video}?t=${Date.now()}` })),
          );
          setStatusMsg(
            `Exported ${list.length} file(s) into edideck-work/manual/edits.`,
          );
        },
        (msg, pct) => {
          setStatusMsg(msg);
          setProgress(pct);
        },
        (err) => {
          setBusy(false);
          setStatusMsg(`Export error: ${err}`);
        },
      );
    } catch (err) {
      setBusy(false);
      setStatusMsg(err.message);
    }
  };

  const renderLiveCaptions = () => {
    if (style.off || !words.length) return null;
    const ws = words.filter((w) => w.w && w.w.trim());
    if (!ws.length) return null;
    let idx = ws.findIndex((w) => curTime < w.e);
    if (idx < 0) idx = ws.length - 1;
    if (curTime < ws[0].s - 0.2 || curTime > ws[ws.length - 1].e + 0.4)
      return null;
    const g = Math.floor(idx / 4) * 4;
    return ws.slice(g, g + 4).map((w, k) => {
      const lit = g + k <= idx && curTime >= w.s;
      return (
        <span
          key={`${w.s}-${k}`}
          style={{ color: lit ? style.hi : style.base }}
          className="mx-1"
        >
          {w.w}
        </span>
      );
    });
  };

  const updateStyle = (patch) => {
    updateProject({ style: { ...style, ...patch } });
  };

  const totalSelectedDur = segs.reduce((acc, s) => acc + (s.end - s.start), 0);

  return (
    <div className="space-y-6 py-4">
      {/* Upload Bar */}
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Manual Precision Editor
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {project?.title
                ? `Active project: ${project.title}`
                : "Upload any video to cut, reorder, caption, and join segments."}
            </p>
          </div>

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files[0])
                handleUpload(e.dataTransfer.files[0]);
            }}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-extrabold text-slate-800 transition hover:border-orange-500 hover:text-orange-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <Upload className="h-4 w-4 text-orange-500" />
            <span>{project?.source ? "Replace Video" : "Upload Video"}</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files[0]) handleUpload(e.target.files[0]);
                e.target.value = "";
              }}
            />
          </div>
        </div>

        {(statusMsg || busy) && (
          <div className="mt-4 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
            <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
              <span>{statusMsg}</span>
              {busy && <span>{Math.round(progress)}%</span>}
            </div>
            {busy && (
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  style={{ width: `${Math.min(100, Math.max(5, progress))}%` }}
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-600 transition-all duration-300"
                />
              </div>
            )}
          </div>
        )}
      </section>

      {/* Main NLE Studio Grid */}
      {project?.source && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left 7 Cols: Video Monitor + Timeline + Caption Controls */}
          <div className="space-y-4 lg:col-span-7">
            <div className="relative overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 shadow-lg">
              <video
                ref={videoRef}
                src={project.videoUrl || "/api/video?mode=manual"}
                controls
                playsInline
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (isFinite(d) && d > 0 && d !== duration) {
                    updateProject({ duration: d });
                  }
                }}
                onTimeUpdate={(e) => {
                  const t = e.currentTarget.currentTime;
                  setCurTime(t);
                  if (stopAt !== null && t >= stopAt) {
                    e.currentTarget.pause();
                    setStopAt(null);
                  }
                }}
                className="max-h-[420px] w-full bg-black"
              />

              {/* Live Caption Preview Overlay */}
              <div
                style={{
                  bottom: `${Math.min(75, Math.max(12, marginPct))}%`,
                  textTransform: style.upper ? "uppercase" : "none",
                }}
                className="pointer-events-none absolute inset-x-4 text-center text-lg leading-tight font-extrabold drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] sm:text-2xl"
              >
                {renderLiveCaptions()}
              </div>
            </div>

            {/* Interactive Segment Timeline */}
            <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>
                  Timeline ({fmtTime(curTime)} / {fmtTime(duration)})
                </span>
                <span>Click bar to seek</span>
              </div>

              <div
                ref={timelineRef}
                onClick={handleTimelineClick}
                className="relative h-7 w-full cursor-pointer overflow-hidden rounded-xl bg-slate-200 dark:bg-slate-800"
              >
                {segs.map((s, i) => {
                  const d = duration || 1;
                  const left = (s.start / d) * 100;
                  const width = Math.max(0.8, ((s.end - s.start) / d) * 100);
                  return (
                    <div
                      key={i}
                      style={{ left: `${left}%`, width: `${width}%` }}
                      className="absolute inset-y-0 rounded bg-gradient-to-r from-amber-500 to-orange-600 opacity-90"
                    />
                  );
                })}
                {duration > 0 && (
                  <div
                    style={{ left: `${(curTime / duration) * 100}%` }}
                    className="absolute inset-y-0 w-0.5 bg-white shadow"
                  />
                )}
              </div>

              {/* Marker & Caption Action Buttons */}
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleMarkStart}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-3.5 py-1.5 text-xs font-bold text-slate-800 transition hover:border-orange-500 dark:border-slate-700 dark:text-slate-100"
                >
                  <Flag className="h-3.5 w-3.5 text-amber-500" />
                  <span>
                    {markStart !== null
                      ? `Start: ${fmtTime(markStart)}`
                      : "Mark Start"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleAddSegment}
                  className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-600 px-4 py-1.5 text-xs font-extrabold text-white shadow-sm transition hover:brightness-110"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Mark End & Add</span>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGenerateCaptions}
                  className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-3.5 py-1.5 text-xs font-bold text-amber-700 transition hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
                >
                  <Captions className="h-3.5 w-3.5" />
                  <span>
                    {words.length ? "Regenerate Captions" : "Generate Captions"}
                  </span>
                </button>
              </div>
            </div>

            {/* Manual Caption Styling & Word Editor */}
            {words.length > 0 && (
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center gap-3">
                  <select
                    value={style.preset || "custom"}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val !== "custom") {
                        updateStyle({ ...PRESETS[val], preset: val });
                      } else {
                        updateStyle({ preset: "custom" });
                      }
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="bold">Bold Yellow</option>
                    <option value="clean">Clean Blue</option>
                    <option value="pop">Pop (Capitals)</option>
                    <option value="custom">Custom</option>
                  </select>

                  <label className="flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
                    <span>Highlight</span>
                    <input
                      type="color"
                      value={style.hi}
                      onChange={(e) =>
                        updateStyle({ hi: e.target.value, preset: "custom" })
                      }
                      className="h-6 w-6 cursor-pointer rounded bg-transparent"
                    />
                  </label>

                  <label className="flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
                    <span>Text</span>
                    <input
                      type="color"
                      value={style.base}
                      onChange={(e) =>
                        updateStyle({ base: e.target.value, preset: "custom" })
                      }
                      className="h-6 w-6 cursor-pointer rounded bg-transparent"
                    />
                  </label>

                  <label className="flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={!!style.upper}
                      onChange={(e) =>
                        updateStyle({
                          upper: e.target.checked,
                          preset: "custom",
                        })
                      }
                      className="accent-orange-500"
                    />
                    <span>Capitals</span>
                  </label>

                  <label className="flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={!style.off}
                      onChange={(e) => updateStyle({ off: !e.target.checked })}
                      className="accent-orange-500"
                    />
                    <span>Show</span>
                  </label>

                  <label className="flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
                    <span>Height</span>
                    <input
                      type="range"
                      min="60"
                      max="700"
                      step="10"
                      value={style.margin || 300}
                      onChange={(e) =>
                        updateStyle({
                          margin: Number(e.target.value),
                          preset: "custom",
                        })
                      }
                      className="w-20 accent-orange-500"
                    />
                  </label>
                </div>

                <details>
                  <summary className="cursor-pointer font-bold text-orange-600 dark:text-amber-400">
                    Edit transcribed words ({words.length})
                  </summary>
                  <div className="mt-2 flex max-h-36 flex-wrap gap-1 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
                    {words.map((w, wi) => (
                      <input
                        key={wi}
                        value={w.w}
                        onChange={(e) => {
                          const nextWords = words.map((item, idx2) =>
                            idx2 === wi ? { ...item, w: e.target.value } : item,
                          );
                          updateProject({ words: nextWords });
                        }}
                        style={{ width: `${Math.max(2.5, w.w.length + 1)}ch` }}
                        className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-center font-semibold text-slate-800 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    ))}
                  </div>
                </details>
              </div>
            )}
          </div>

          {/* Right 5 Cols: Cut List & Export Inspector */}
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between pb-3">
                <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
                  <Scissors className="h-4 w-4 text-orange-500" />
                  <span>Cut Segments ({segs.length})</span>
                </h2>
                <span className="text-xs font-bold text-slate-500">
                  Total: {totalSelectedDur.toFixed(1)}s
                </span>
              </div>

              {segs.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                  No segments marked yet. Play the video, click{" "}
                  <strong>Mark Start</strong>, then{" "}
                  <strong>Mark End & Add</strong>.
                </p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {segs.map((s, i) => (
                    <div
                      key={i}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-500/20 font-extrabold text-amber-700 dark:text-amber-300">
                          {i + 1}
                        </span>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          value={s.start}
                          onChange={(e) => {
                            const next = segs.map((item, idx) =>
                              idx === i
                                ? {
                                    ...item,
                                    start: Math.max(
                                      0,
                                      Math.min(
                                        Number(e.target.value) || 0,
                                        item.end - 0.2,
                                      ),
                                    ),
                                  }
                                : item,
                            );
                            updateProject({ segments: next, parts: next });
                          }}
                          className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                        <span className="text-slate-400">to</span>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          value={s.end}
                          onChange={(e) => {
                            const next = segs.map((item, idx) =>
                              idx === i
                                ? {
                                    ...item,
                                    end: Math.max(
                                      item.start + 0.2,
                                      Number(e.target.value) ||
                                        item.start + 0.2,
                                    ),
                                  }
                                : item,
                            );
                            updateProject({ segments: next, parts: next });
                          }}
                          className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          title="Preview segment"
                          onClick={() => {
                            if (!videoRef.current) return;
                            videoRef.current.currentTime = s.start;
                            setStopAt(s.end);
                            videoRef.current.play();
                          }}
                          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <Play className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Move up"
                          onClick={() => {
                            if (i === 0) return;
                            const next = [...segs];
                            [next[i - 1], next[i]] = [next[i], next[i - 1]];
                            updateProject({ segments: next, parts: next });
                          }}
                          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Move down"
                          onClick={() => {
                            if (i === segs.length - 1) return;
                            const next = [...segs];
                            [next[i + 1], next[i]] = [next[i], next[i + 1]];
                            updateProject({ segments: next, parts: next });
                          }}
                          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Remove segment"
                          onClick={() => {
                            const next = segs.filter((_, idx) => idx !== i);
                            updateProject({ segments: next, parts: next });
                          }}
                          className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Export Settings */}
              <div className="mt-5 space-y-3 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1">
                    <span className="block font-bold text-slate-500">Mode</span>
                    <select
                      value={exportMode}
                      onChange={(e) => setExportMode(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="join">Joined Video</option>
                      <option value="separate">Separate Clips</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="block font-bold text-slate-500">
                      Shape
                    </span>
                    <select
                      value={fitShape}
                      onChange={(e) => setFitShape(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="original">Original</option>
                      <option value="vertical">9:16 Vertical</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="block font-bold text-slate-500">
                      Quality
                    </span>
                    <select
                      value={quality}
                      onChange={(e) => setQuality(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="source">Source</option>
                      <option value="fhd">1080p (9:16)</option>
                    </select>
                  </label>
                </div>

                <button
                  type="button"
                  disabled={busy || !segs.length}
                  onClick={handleExport}
                  className="w-full rounded-full bg-gradient-to-r from-amber-500 to-orange-600 py-3 text-sm font-extrabold text-white shadow-md shadow-orange-500/20 transition hover:brightness-110 disabled:opacity-50"
                >
                  Export Edit
                </button>
              </div>
            </div>

            {/* Rendered Outputs */}
            {outputs.length > 0 && (
              <div className="space-y-3 rounded-3xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                <h3 className="text-xs font-extrabold tracking-wider text-emerald-700 uppercase dark:text-emerald-300">
                  Exported Files
                </h3>
                <div className="grid gap-3">
                  {outputs.map((o, idx) => (
                    <div
                      key={idx}
                      className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <video
                        src={o.video}
                        controls
                        playsInline
                        className="max-h-48 w-full rounded-xl bg-black"
                      />
                      <a
                        href={o.video}
                        download={o.name || `edit_${idx + 1}.mp4`}
                        className="mt-2 inline-flex items-center gap-1.5 text-xs font-extrabold text-orange-600 hover:underline dark:text-amber-400"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download {o.name || `edit_${idx + 1}.mp4`}</span>
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
