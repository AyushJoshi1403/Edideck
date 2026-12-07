import {
  Sparkles,
  Scissors,
  Play,
  Captions,
  Cpu,
  FolderOpen,
  ArrowRight,
  Zap,
} from "lucide-react";

export default function LandingHero({
  onSelectTab,
  onTrySample,
  autoSaved,
  onResumeAuto,
  manualSaved,
  onResumeManual,
}) {
  return (
    <div className="space-y-12 py-6">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-br from-white via-amber-50/40 to-orange-50/60 p-8 shadow-sm dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 sm:p-12">
        <div className="max-w-2xl space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">
            <Zap className="h-3.5 w-3.5" />
            <span>Local-First AI Studio · Whisper + OpenCV + FFmpeg</span>
          </div>

          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-5xl sm:leading-[1.1]">
            Turn long videos into{" "}
            <span className="bg-gradient-to-r from-amber-500 to-orange-600 bg-clip-text text-transparent">
              viral vertical shorts
            </span>{" "}
            in minutes.
          </h1>

          <p className="text-base leading-relaxed text-slate-600 dark:text-slate-300 sm:text-lg">
            Automatically detect high-retention highlights, track active faces
            in 9:16, burn word-by-word karaoke captions, or fine-tune custom
            cuts in the Manual Editor—all running locally on your hardware with
            zero cloud fees.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onSelectTab("auto")}
              className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-500 to-orange-600 px-6 py-3 text-sm font-extrabold text-white shadow-lg shadow-orange-500/25 transition hover:brightness-110"
            >
              <Sparkles className="h-4 w-4" />
              <span>Launch Auto Clips</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => onSelectTab("manual")}
              className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-800 transition hover:border-slate-400 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <Scissors className="h-4 w-4 text-orange-500" />
              <span>Open Manual Editor</span>
            </button>

            <button
              type="button"
              onClick={onTrySample}
              className="inline-flex items-center gap-2 rounded-full px-4 py-3 text-sm font-bold text-slate-600 transition hover:text-orange-600 dark:text-slate-300 dark:hover:text-amber-400"
            >
              <Play className="h-4 w-4" />
              <span>Try Interactive Sample</span>
            </button>
          </div>
        </div>
      </section>

      {/* Saved Projects Banner (if available) */}
      {(autoSaved || manualSaved) && (
        <section className="space-y-3">
          <h2 className="text-xs font-extrabold tracking-wider text-slate-500 uppercase dark:text-slate-400">
            Continue Where You Left Off
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {autoSaved && (
              <div className="flex items-center justify-between gap-4 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 dark:bg-amber-500/10">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-300">
                    <FolderOpen className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {autoSaved.title || "Saved Auto Project"}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Auto Clips · {(autoSaved.clips || []).length} clips ready
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onResumeAuto}
                  className="shrink-0 rounded-full bg-amber-500 px-4 py-2 text-xs font-extrabold text-slate-950 transition hover:bg-amber-400"
                >
                  Resume
                </button>
              </div>
            )}

            {manualSaved && (
              <div className="flex items-center justify-between gap-4 rounded-2xl border border-orange-500/30 bg-orange-500/5 p-4 dark:bg-orange-500/10">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-500/20 text-orange-600 dark:text-orange-300">
                    <Scissors className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {manualSaved.title || "Saved Manual Project"}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Manual Editor ·{" "}
                      {(manualSaved.segments || manualSaved.parts || []).length}{" "}
                      segments
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onResumeManual}
                  className="shrink-0 rounded-full bg-orange-500 px-4 py-2 text-xs font-extrabold text-white transition hover:bg-orange-400"
                >
                  Resume
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Feature Highlights Grid */}
      <section className="grid gap-5 md:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <Sparkles className="h-5 w-5" />
          </div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            AI Highlight Discovery
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Paste a video link or upload a local recording. Edideck transcribes
            speech with Faster-Whisper and ranks the strongest hooks and
            takeaways automatically.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-orange-500/15 text-orange-600 dark:text-orange-400">
            <Captions className="h-5 w-5" />
          </div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            Live Karaoke Captions
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Customize word-by-word highlight colors, text styling,
            capitalization, and screen height with instant live preview and
            inline word correction.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
            <Cpu className="h-5 w-5" />
          </div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            Smart 9:16 Framing & Cuts
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Keep speakers centered automatically using OpenCV face tracking, or
            switch to the Manual Editor to mark, reorder, and join exact
            segments.
          </p>
        </div>
      </section>
    </div>
  );
}
