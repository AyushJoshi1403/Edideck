import { useState, useEffect, useRef } from "react";
import {
  Sparkles,
  Upload,
  Link as LinkIcon,
  Play,
  Pause,
  Download,
  Sliders,
  CheckCircle2,
  Eye,
  Wand2,
} from "lucide-react";
import { PRESETS, fmtTime, apiFetch, pollJob } from "../utils/api";

function ClipCard({
  clip,
  index,
  videoSrc,
  isSample,
  onUpdateClip,
  onRenderedUpdate,
}) {
  const videoRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [curTime, setCurTime] = useState(clip.start);
  const [rendering, setRendering] = useState(false);

  const style = clip.style || { ...PRESETS.bold, preset: "bold" };
  const marginPct = ((style.margin || 300) / 1920) * 100;

  useEffect(() => {
    const v = videoRef.current;
    if (!v || isSample) return;
    const onLoaded = () => {
      if (v.currentTime < clip.start || v.currentTime > clip.end) {
        v.currentTime = clip.start;
      }
    };
    v.addEventListener("loadedmetadata", onLoaded);
    return () => v.removeEventListener("loadedmetadata", onLoaded);
  }, [clip.start, clip.end, isSample]);

  // Sample mode simulated clock
  useEffect(() => {
    if (!isSample || !playing) return;
    const id = setInterval(() => {
      setCurTime((prev) => {
        const next = prev + 0.1;
        return next > clip.end ? clip.start : next;
      });
    }, 100);
    return () => clearInterval(id);
  }, [isSample, playing, clip.start, clip.end]);

  const togglePlay = () => {
    if (isSample) {
      setPlaying((p) => !p);
      return;
    }
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime < clip.start || v.currentTime >= clip.end - 0.1) {
        v.currentTime = clip.start;
      }
      v.play();
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    setCurTime(v.currentTime);
    if (v.currentTime >= clip.end) {
      v.pause();
      v.currentTime = clip.start;
      setPlaying(false);
    }
  };

  // Find active face X offset (0..1)
  const activeFaceX = () => {
    const faces = clip.faces || [];
    if (!faces.length) return 0.5;
    const f = faces.find((item) => curTime >= item.t) || faces[0];
    return typeof f.x === "number" ? f.x : 0.5;
  };

  // Render active 4-word karaoke group
  const renderCaptionWords = () => {
    if (style.off) return null;
    const ws = (clip.words || []).filter((w) => w.w && w.w.trim());
    if (!ws.length) return null;
    let idx = ws.findIndex((w) => curTime < w.e);
    if (idx < 0) idx = ws.length - 1;
    if (curTime < ws[0].s - 0.2 || curTime > ws[ws.length - 1].e + 0.4)
      return null;

    const groupStart = Math.floor(idx / 4) * 4;
    const group = ws.slice(groupStart, groupStart + 4);
    return group.map((w, k) => {
      const lit = groupStart + k <= idx && curTime >= w.s;
      return (
        <span
          key={`${w.s}-${k}`}
          style={{ color: lit ? style.hi : style.base }}
          className="mx-0.5 transition-colors duration-75"
        >
          {w.w}
        </span>
      );
    });
  };

  const updateStyle = (patch) => {
    onUpdateClip(index, {
      ...clip,
      style: { ...style, ...patch },
    });
  };

  const handleSingleRender = async () => {
    if (isSample) return;
    setRendering(true);
    try {
      const res = await apiFetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: clip._source,
          clips: [clip],
          shape: clip._shape || "vertical",
          quality: clip._quality || "fhd",
          speakerMode: clip._speakerMode || "auto",
        }),
      });
      pollJob(
        res.job,
        (out) => {
          setRendering(false);
          const list = Array.isArray(out) ? out : out?.clips || [];
          if (list[0]) onRenderedUpdate(index, list[0].video);
        },
        null,
        () => setRendering(false),
      );
    } catch {
      setRendering(false);
    }
  };

  return (
    <article className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/80 dark:hover:border-slate-700">
      <div className="space-y-4">
        {/* Header Row */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <input
              type="checkbox"
              checked={clip.picked !== false}
              onChange={(e) =>
                onUpdateClip(index, { ...clip, picked: e.target.checked })
              }
              aria-label={`Select clip ${index + 1}`}
              className="h-4 w-4 accent-orange-500"
            />
            <span className="rounded-lg bg-amber-500/15 px-2 py-0.5 text-xs font-extrabold text-amber-700 dark:text-amber-300">
              #{index + 1}
            </span>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {fmtTime(clip.start)} – {fmtTime(clip.end)} (
              {(clip.end - clip.start).toFixed(1)}s)
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {clip.speakers?.dual && (
              <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-700 dark:text-sky-300">
                2 Speakers
              </span>
            )}
            {typeof clip.score === "number" && clip.score > 0 && (
              <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                Score {Math.round(clip.score)}
              </span>
            )}
          </div>
        </div>

        {/* Editable Title */}
        <input
          type="text"
          value={clip.title || ""}
          onChange={(e) =>
            onUpdateClip(index, { ...clip, title: e.target.value })
          }
          placeholder="Clip title"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-white"
        />

        {/* 9:16 Stage Preview */}
        <div className="relative mx-auto aspect-[9/16] w-full max-w-[240px] overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-inner">
          {isSample ? (
            <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-slate-800 via-slate-900 to-black p-4 text-center">
              <Sparkles className="mb-2 h-8 w-8 text-amber-400" />
              <p className="text-xs font-bold text-slate-300">
                Sample 9:16 Stage
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                Press Play below to preview live karaoke captions
              </p>
            </div>
          ) : (
            <video
              ref={videoRef}
              src={clip.renderedVideo || videoSrc}
              playsInline
              onTimeUpdate={handleTimeUpdate}
              onPause={() => setPlaying(false)}
              style={{
                objectPosition: `${Math.round(activeFaceX() * 100)}% 50%`,
              }}
              className="h-full w-full object-cover"
            />
          )}

          {/* Live Karaoke Overlay (shown when not viewing already-burned render) */}
          {!clip.renderedVideo && (
            <div
              style={{
                bottom: `${Math.min(75, Math.max(8, marginPct))}%`,
                textTransform: style.upper ? "uppercase" : "none",
              }}
              className="pointer-events-none absolute inset-x-3 text-center text-base leading-tight font-extrabold drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]"
            >
              {renderCaptionWords()}
            </div>
          )}

          {/* Play/Pause Floating Button */}
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? "Pause preview" : "Play preview"}
            className="absolute bottom-3 left-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-sm transition hover:bg-orange-500"
          >
            {playing ? (
              <Pause className="h-4 w-4" />
            ) : (
              <Play className="h-4 w-4 ml-0.5" />
            )}
          </button>
        </div>

        {/* Fine-tune Trim Inputs */}
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-950">
            <span className="font-semibold text-slate-500">Start (s)</span>
            <input
              type="number"
              step="0.5"
              min="0"
              value={clip.start}
              onChange={(e) =>
                onUpdateClip(index, {
                  ...clip,
                  start: Math.max(
                    0,
                    Math.min(Number(e.target.value) || 0, clip.end - 1),
                  ),
                  renderedVideo: null,
                })
              }
              className="w-16 bg-transparent text-right font-bold text-slate-900 focus:outline-none dark:text-white"
            />
          </label>
          <label className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-950">
            <span className="font-semibold text-slate-500">End (s)</span>
            <input
              type="number"
              step="0.5"
              min="1"
              value={clip.end}
              onChange={(e) =>
                onUpdateClip(index, {
                  ...clip,
                  end: Math.max(
                    clip.start + 1,
                    Number(e.target.value) || clip.start + 1,
                  ),
                  renderedVideo: null,
                })
              }
              className="w-16 bg-transparent text-right font-bold text-slate-900 focus:outline-none dark:text-white"
            />
          </label>
        </div>

        {/* Caption Style Controls */}
        <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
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
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="bold">Bold Yellow</option>
              <option value="clean">Clean Blue</option>
              <option value="pop">Pop (Capitals)</option>
              <option value="custom">Custom</option>
            </select>

            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 font-semibold text-slate-600 dark:text-slate-300">
                <span>Hi</span>
                <input
                  type="color"
                  value={style.hi}
                  onChange={(e) =>
                    updateStyle({ hi: e.target.value, preset: "custom" })
                  }
                  className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent"
                />
              </label>
              <label className="flex items-center gap-1 font-semibold text-slate-600 dark:text-slate-300">
                <span>Text</span>
                <input
                  type="color"
                  value={style.base}
                  onChange={(e) =>
                    updateStyle({ base: e.target.value, preset: "custom" })
                  }
                  className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent"
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={!!style.upper}
                onChange={(e) =>
                  updateStyle({ upper: e.target.checked, preset: "custom" })
                }
                className="accent-orange-500"
              />
              <span>Caps</span>
            </label>

            <label className="flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={!style.off}
                onChange={(e) => updateStyle({ off: !e.target.checked })}
                className="accent-orange-500"
              />
              <span>Captions</span>
            </label>

            <label className="flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
              <span>Y</span>
              <input
                type="range"
                min="80"
                max="700"
                step="20"
                value={style.margin || 300}
                onChange={(e) =>
                  updateStyle({
                    margin: Number(e.target.value),
                    preset: "custom",
                  })
                }
                className="w-16 accent-orange-500"
              />
            </label>
          </div>

          {/* Inline Word Editor */}
          {(clip.words || []).length > 0 && (
            <details className="pt-1">
              <summary className="cursor-pointer font-bold text-orange-600 dark:text-amber-400">
                Edit words ({clip.words.length})
              </summary>
              <div className="mt-2 flex max-h-28 flex-wrap gap-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
                {clip.words.map((w, wi) => (
                  <input
                    key={wi}
                    value={w.w}
                    onChange={(e) => {
                      const nextWords = clip.words.map((item, idx2) =>
                        idx2 === wi ? { ...item, w: e.target.value } : item,
                      );
                      onUpdateClip(index, {
                        ...clip,
                        words: nextWords,
                        renderedVideo: null,
                      });
                    }}
                    style={{ width: `${Math.max(2.5, w.w.length + 1)}ch` }}
                    className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-center font-semibold text-slate-800 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                ))}
              </div>
            </details>
          )}
        </div>
      </div>

      {/* Card Footer Actions */}
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        <button
          type="button"
          disabled={rendering || isSample}
          onClick={handleSingleRender}
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-3.5 py-1.5 text-xs font-bold text-slate-700 transition hover:border-orange-500 hover:text-orange-600 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200"
        >
          <Wand2 className="h-3.5 w-3.5" />
          <span>{rendering ? "Rendering…" : "Render Clip"}</span>
        </button>

        {clip.renderedVideo && (
          <a
            href={clip.renderedVideo}
            download={`clip_${index + 1}.mp4`}
            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download MP4</span>
          </a>
        )}
      </div>
    </article>
  );
}

export default function AutoClips({
  project,
  setProject,
  onSaveProject,
  onLoadSample,
}) {
  const [url, setUrl] = useState("");
  const [clipCount, setClipCount] = useState(5);
  const [focusPrompt, setFocusPrompt] = useState("");
  const [llmInfo, setLlmInfo] = useState({ available: false, model: "" });
  const [shape, setShape] = useState("vertical");

  useEffect(() => {
    fetch("/api/llm-status")
      .then((r) =>
        (r.headers.get("content-type") || "").includes("application/json")
          ? r.json()
          : null,
      )
      .then((d) => {
        if (d) setLlmInfo(d);
      })
      .catch(() => {});
  }, []);
  const [quality, setQuality] = useState("fhd");
  const [speakerMode, setSpeakerMode] = useState("auto");
  const [statusMsg, setStatusMsg] = useState("");
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef(null);

  const clips = project?.clips || [];
  const isSample = !!project?.isSample;
  const videoSrc = project?.videoUrl || "/api/video?mode=auto";

  const handleAnalyzeUrl = async (e) => {
    e.preventDefault();
    if (!url.trim()) return;
    setBusy(true);
    setProgress(5);
    setStatusMsg("Starting download & analysis…");
    try {
      const res = await apiFetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: url.trim(),
          count: clipCount,
          prompt: focusPrompt.trim(),
          model: llmInfo.model,
        }),
      });
      pollJob(
        res.job,
        (data) => {
          setBusy(false);
          setProgress(100);
          setStatusMsg(`Found ${(data.clips || []).length} clips.`);
          setProject({
            ...data,
            videoUrl: `/api/video?mode=auto&t=${Date.now()}`,
          });
        },
        (msg, pct) => {
          setStatusMsg(msg);
          setProgress(pct);
        },
        (err) => {
          setBusy(false);
          setStatusMsg(`Error: ${err}`);
        },
      );
    } catch (err) {
      setBusy(false);
      setStatusMsg(err.message);
    }
  };

  const handleFileUpload = async (file) => {
    if (!file) return;
    if (/\.json$/i.test(file.name)) {
      const text = await file.text();
      const parsed = JSON.parse(text);
      setProject({
        ...parsed,
        videoUrl: `/api/video?mode=auto&t=${Date.now()}`,
      });
      setStatusMsg(`Loaded ${file.name}`);
      return;
    }
    setBusy(true);
    setProgress(5);
    setStatusMsg(`Uploading ${file.name}…`);
    try {
      const qs = new URLSearchParams({
        count: String(clipCount),
        prompt: focusPrompt.trim(),
        model: llmInfo.model,
      });
      const res = await apiFetch(`/api/analyze?${qs.toString()}`, {
        method: "POST",
        body: file,
        headers: {
          "X-Name": encodeURIComponent(file.name),
          "X-N": String(clipCount),
          "X-Prompt": encodeURIComponent(focusPrompt.trim()),
          "X-Model": encodeURIComponent(llmInfo.model),
        },
      });
      pollJob(
        res.job,
        (data) => {
          setBusy(false);
          setProgress(100);
          setStatusMsg(`Found ${(data.clips || []).length} clips.`);
          setProject({
            ...data,
            videoUrl: `/api/video?mode=auto&t=${Date.now()}`,
          });
        },
        (msg, pct) => {
          setStatusMsg(msg);
          setProgress(pct);
        },
        (err) => {
          setBusy(false);
          setStatusMsg(`Error: ${err}`);
        },
      );
    } catch (err) {
      setBusy(false);
      setStatusMsg(err.message);
    }
  };

  const handleUpdateClip = (idx, updatedClip) => {
    const nextClips = clips.map((c, i) => (i === idx ? updatedClip : c));
    const nextProj = { ...project, clips: nextClips };
    setProject(nextProj);
    if (!isSample) onSaveProject(nextProj);
  };

  const handleRenderedUpdate = (idx, videoPath) => {
    const nextClips = clips.map((c, i) =>
      i === idx ? { ...c, renderedVideo: `${videoPath}?t=${Date.now()}` } : c,
    );
    setProject({ ...project, clips: nextClips });
  };

  const handleRenderSelected = async () => {
    const picked = clips.filter((c) => c.picked !== false);
    if (!picked.length) {
      setStatusMsg("Select at least one clip to render.");
      return;
    }
    if (isSample) {
      setStatusMsg(
        "Sample mode previews styles live. Start `edideck studio` locally to export MP4s.",
      );
      return;
    }
    setBusy(true);
    setProgress(10);
    setStatusMsg(`Rendering ${picked.length} selected clip(s)…`);
    try {
      const res = await apiFetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: project?.source,
          clips: picked,
          shape,
          quality,
          speakerMode,
        }),
      });
      pollJob(
        res.job,
        (out) => {
          setBusy(false);
          setProgress(100);
          const renderedList = Array.isArray(out) ? out : out?.clips || [];
          const byId = new Map(renderedList.map((r) => [r.id, r.video]));
          const nextClips = clips.map((c) =>
            byId.has(c.id)
              ? { ...c, renderedVideo: `${byId.get(c.id)}?t=${Date.now()}` }
              : c,
          );
          setProject({ ...project, clips: nextClips });
          setStatusMsg(
            `Rendered ${renderedList.length} clip(s) into edideck-work/auto/clips.`,
          );
        },
        (msg, pct) => {
          setStatusMsg(msg);
          setProgress(pct);
        },
        (err) => {
          setBusy(false);
          setStatusMsg(`Render error: ${err}`);
        },
      );
    } catch (err) {
      setBusy(false);
      setStatusMsg(err.message);
    }
  };

  return (
    <div className="space-y-6 py-4">
      {/* Input / Upload Workbench Card */}
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <div>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Auto Clips Generator
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Analyze a video link or local recording to extract captioned
              short-form highlights.
            </p>
          </div>
          <button
            type="button"
            onClick={onLoadSample}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-3.5 py-1.5 text-xs font-bold text-amber-700 transition hover:bg-amber-500/20 dark:text-amber-300"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Load Sample Clips</span>
          </button>
        </div>

        {/* AI Focus Prompt Bar (Ollama / Local LLM) */}
        <div className="mb-4 flex flex-col gap-2 rounded-2xl border border-amber-500/25 bg-amber-500/5 p-3.5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2 text-xs font-extrabold text-amber-700 dark:text-amber-300">
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>AI Focus Prompt</span>
          </div>
          <input
            type="text"
            value={focusPrompt}
            onChange={(e) => setFocusPrompt(e.target.value)}
            placeholder="Optional: e.g. 'actionable coding tips', 'funny moments', 'strongest hooks'..."
            className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-white"
          />
          <span className="shrink-0 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
            {llmInfo.available
              ? `Ollama: ${llmInfo.model}`
              : "Heuristic Scorer"}
          </span>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          {/* URL Form */}
          <form
            onSubmit={handleAnalyzeUrl}
            className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
          >
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              Paste Video URL (YouTube, X, etc.)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <LinkIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-5 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50"
              >
                Find Clips
              </button>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
              <label className="flex items-center gap-2 font-semibold">
                <span>Target clip count:</span>
                <input
                  type="number"
                  min="1"
                  max="15"
                  value={clipCount}
                  onChange={(e) => setClipCount(Number(e.target.value) || 5)}
                  className="w-14 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </label>
            </div>
          </form>

          {/* Local File Dropzone */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files[0])
                handleFileUpload(e.dataTransfer.files[0]);
            }}
            onClick={() => fileInputRef.current?.click()}
            className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/50 p-6 text-center transition hover:border-orange-500 hover:bg-orange-500/5 dark:border-slate-700 dark:bg-slate-950/40"
          >
            <Upload className="mb-2 h-6 w-6 text-orange-500" />
            <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
              Drop a local video or saved{" "}
              <code className="text-orange-500">clips.json</code>
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              MP4, MOV, MKV, WEBM · Click to browse
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,.json"
              className="hidden"
              onChange={(e) => {
                if (e.target.files[0]) handleFileUpload(e.target.files[0]);
                e.target.value = "";
              }}
            />
          </div>
        </div>

        {/* Status & Progress Bar */}
        {(statusMsg || busy) && (
          <div className="mt-4 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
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

      {/* Global Export Toolbar & Clip Grid */}
      {clips.length > 0 && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
              <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                <Sliders className="h-4 w-4 text-orange-500" />
                <span>Export Settings:</span>
              </span>

              <select
                value={shape}
                onChange={(e) => setShape(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="vertical">9:16 Vertical</option>
                <option value="original">Original Shape</option>
              </select>

              <select
                value={quality}
                onChange={(e) => setQuality(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="fhd">1080p Full HD</option>
                <option value="source">Source Quality</option>
              </select>

              <select
                value={speakerMode}
                onChange={(e) => setSpeakerMode(e.target.value)}
                aria-label="Speaker framing mode"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="auto">Smart Speaker Framing (Auto)</option>
                <option value="single">Single Speaker Center</option>
                <option value="split">Podcast Split-Screen (2 Speakers)</option>
              </select>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleRenderSelected}
              className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-500 to-orange-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-md shadow-orange-500/20 transition hover:brightness-110 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Render Selected Clips</span>
            </button>
          </div>

          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {clips.map((clip, idx) => (
              <ClipCard
                key={clip.id || idx}
                clip={{
                  ...clip,
                  _source: project?.source,
                  _shape: shape,
                  _quality: quality,
                  _speakerMode: speakerMode,
                }}
                index={idx}
                videoSrc={videoSrc}
                isSample={isSample}
                onUpdateClip={handleUpdateClip}
                onRenderedUpdate={handleRenderedUpdate}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
