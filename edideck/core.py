"""Edideck core: transcribe -> pick -> caption -> frame -> render."""
from __future__ import annotations
import json, os, re, statistics, subprocess, sys, urllib.request
from dataclasses import dataclass, field
from pathlib import Path

class Cancelled(Exception):
    """Raised when the user presses Cancel in the Studio."""

HOOKS = {"secret", "mistake", "never", "always", "truth", "why", "how", "nobody",
         "biggest", "stop", "real", "wrong", "best", "worst", "free", "need"}


@dataclass
class Word:
    w: str
    s: float
    e: float


@dataclass
class Clip:
    id: int
    start: float
    end: float
    score: float
    title: str
    words: list = field(default_factory=list)
    track: list = field(default_factory=list)  # [[seconds, face position 0..1], ...]


def _add_cuda_dlls():
    """Let Windows find the pip-installed NVIDIA libraries (cuBLAS and cuDNN)."""
    import os
    from pathlib import Path
    try:
        import nvidia
    except ImportError:
        return
    for root in list(nvidia.__path__):
        for lib in ("cublas", "cudnn"):
            d = Path(root) / lib / "bin"
            if d.is_dir():
                os.environ["PATH"] = str(d) + os.pathsep + os.environ.get("PATH", "")
                if hasattr(os, "add_dll_directory"):
                    os.add_dll_directory(str(d))


def transcribe(path, model="small", device="auto", progress=None):
    """Speech to word timestamps. Uses the GPU if it works, otherwise the CPU.
    progress(f) is called with f from 0 to 1 as the audio is processed."""
    try:
        import numpy as np
        _add_cuda_dlls()
        from faster_whisper import WhisperModel
    except ImportError:
        raise SystemExit("Speech support missing: pip install 'edideck[asr]'")
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", "16000",
                        "-f", "f32le", "-"], capture_output=True)
    if r.returncode:
        raise RuntimeError("ffmpeg could not read the audio: " + r.stderr.decode(errors="ignore")[-300:])
    audio = np.frombuffer(r.stdout, dtype=np.float32)
    total = max(len(audio) / 16000, 1.0)
    attempts = ([("cuda", "float16"), ("cpu", "int8")] if device == "auto"
                else [(device, "float16" if device == "cuda" else "int8")])
    for dev, compute in attempts:
        try:
            print(f"Speech recognition running on {dev}")
            segs, _ = WhisperModel(model, device=dev, compute_type=compute).transcribe(
                audio, word_timestamps=True, vad_filter=True)
            words = []
            for s in segs:
                words += [Word(x.word.strip(), x.start, x.end) for x in (s.words or [])]
                if progress:
                    progress(min(1.0, s.end / total))
            return words
        except Cancelled:
            raise  # must not be mistaken for a GPU failure
        except Exception as e:
            if (dev, compute) == attempts[-1]:
                raise
            print(f"GPU failed ({e}). Falling back to the CPU.")


def sentences(words):
    out, cur = [], []
    for i, w in enumerate(words):
        cur.append(w)
        gap = words[i + 1].s - w.e if i + 1 < len(words) else 9
        if re.search(r"[.?!]$", w.w) or gap > 0.8:
            out.append(cur)
            cur = []
    return out + ([cur] if cur else [])


def score(ws):
    dur = ws[-1].e - ws[0].s
    if dur <= 0:
        return 0.0
    toks = [re.sub(r"\W", "", w.w.lower()) for w in ws]
    pause = sum(max(0, b.s - a.e) for a, b in zip(ws, ws[1:])) / dur
    value = (min(len(ws) / dur, 4) * 10 + sum(t in HOOKS for t in toks) * 3
             + sum("?" in w.w for w in ws) * 4 + sum(any(c.isdigit() for c in w.w) for w in ws) * 2
             + sum(t in HOOKS for t in toks[:12]) * 2 - pause * 40)
    return round(value, 2)


def pick(words, n=5, lo=20, hi=55):
    sents, cands = sentences(words), []
    for i in range(len(sents)):
        ws = []
        for j in range(i, len(sents)):
            ws = ws + sents[j]
            d = ws[-1].e - ws[0].s
            if d > hi:
                break
            if d >= lo:
                cands.append((score(ws), ws))
    cands.sort(key=lambda c: -c[0])
    chosen = []
    for sc, ws in cands:
        if all(ws[-1].e <= c.start or ws[0].s >= c.end for c in chosen):
            chosen.append(Clip(len(chosen) + 1, ws[0].s, ws[-1].e, sc,
                               " ".join(w.w for w in ws[:7]), [w.__dict__ for w in ws]))
        if len(chosen) == n:
            break
    return chosen


def download(url, dest):
    """Fetch a video from a link (YouTube and many other sites) with yt-dlp."""
    dest = Path(dest)
    for old in dest.glob("source.*"):
        old.unlink()
    r = subprocess.run([sys.executable, "-m", "yt_dlp", "-f", f"bv*[height<={os.environ.get('EDIDECK_MAX_HEIGHT', '1080')}]+ba/b", "--merge-output-format",
                        "mp4", "--no-playlist", "-o", str(dest / "source.%(ext)s"), url], capture_output=True, text=True)
    files = sorted(dest.glob("source.*"))
    if r.returncode or not files:
        raise RuntimeError("Download failed: " + (r.stderr.strip()[-900:] or "no details from yt-dlp"))
    return files[0]


def proxy(video, dest):
    """Small browser-friendly MP4 so any input format (MOV, MKV, ...) can be previewed."""
    subprocess.run(["ffmpeg", "-y", "-i", str(video), "-vf", "scale=-2:720", "-c:v", "libx264", "-preset",
                    "veryfast", "-crf", "28", "-c:a", "aac", "-movflags", "+faststart", str(dest)],
                   capture_output=True, check=True)


def detect_ollama(base_url="http://127.0.0.1:11434"):
    """Return the first available local Ollama model name, or None if Ollama isn't running."""
    try:
        req = urllib.request.Request(base_url.rstrip("/") + "/api/tags")
        with urllib.request.urlopen(req, timeout=2) as resp:
            models = json.load(resp).get("models") or []
            if models:
                return models[0].get("name")
    except Exception:
        return None
    return None


def rerank(clips, base_url, model, key="none", focus_prompt=""):
    """Ask any OpenAI-compatible model (e.g. local Ollama) to score relevance/hook 1-10 and title each clip."""
    focus = (focus_prompt or "").strip()
    focus_rule = (
        f"The creator specifically wants clips matching this focus: '{focus}'. "
        "Rate 1-10 how well this transcript matches that focus AND works as a standalone short video. "
        if focus
        else "Rate 1-10 how strong this transcript is as a standalone short video (hook, clarity, payoff). "
    )
    for c in clips:
        text = " ".join(w["w"] for w in c.words)[:1500]
        prompt = (
            f"{focus_rule}"
            'Respond ONLY with valid JSON like {"score": 8.5, "title": "Short punchy hook title"}.\n\n'
            f"Transcript:\n{text}"
        )
        body = json.dumps({
            "model": model,
            "temperature": 0.2,
            "messages": [{"role": "user", "content": prompt}],
        }).encode()
        req = urllib.request.Request(
            base_url.rstrip("/") + "/chat/completions",
            body,
            {"Content-Type": "application/json", "Authorization": "Bearer " + key},
        )
        try:
            raw = json.load(urllib.request.urlopen(req, timeout=90))["choices"][0]["message"]["content"].strip()
            m_json = re.search(r"\{.*\}", raw, re.S)
            if m_json:
                parsed = json.loads(m_json.group())
                sc = float(parsed.get("score", 0))
                if sc > 0:
                    c.score = round(sc * 10 + c.score * 0.25, 2)
                ai_title = str(parsed.get("title") or "").strip().strip('"')
                if ai_title:
                    c.title = ai_title[:80]
            else:
                m_num = re.search(r"\d+(\.\d+)?", raw)
                if m_num:
                    c.score = round(float(m_num.group()) * 10 + c.score * 0.25, 2)
        except Exception:
            pass  # model unreachable: keep the rule-based score and title
    return sorted(clips, key=lambda c: -c.score)


def choose(words, n=5, llm=None, focus_prompt=""):
    if not llm:
        env_url = os.environ.get("EDIDECK_LLM_URL")
        if env_url:
            llm = (env_url, os.environ.get("EDIDECK_LLM_MODEL", "llama3.2"), os.environ.get("EDIDECK_LLM_KEY", "none"))
        else:
            local_model = detect_ollama()
            if local_model:
                llm = ("http://127.0.0.1:11434/v1", local_model, "ollama")
    pool = pick(words, n * 3 if llm else n)
    if llm:
        base_url, model = llm[0], llm[1]
        key = llm[2] if len(llm) > 2 else "none"
        pool = rerank(pool, base_url, model, key=key, focus_prompt=focus_prompt)[:n]
    for i, c in enumerate(pool, 1):
        c.id = i
    return pool


STYLES = {"bold": (78, "33C9FF", "FFFFFF", 300, False), "clean": (60, "FFB347", "FFFFFF", 220, False),
          "pop": (92, "FF3CAC", "FFFFFF", 400, True)}  # size, highlight (BGR), base (BGR), margin, uppercase


def _head(styles):
    fmt = ("Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,"
           "StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding")
    return ("[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n\n[V4+ Styles]\nFormat: " + fmt +
            "\n" + styles + "\n[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n")


def _style(name, size, hi, base, mv, align=2):
    return f"Style: {name},Arial,{size},&H00{hi},&H00{base},&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,6,0,{align},60,60,{mv},1\n"


def _bgr(h, default):
    """'#rrggbb' from the colour picker -> 'BBGGRR' as ASS expects."""
    h = str(h or "").lstrip("#")
    if not re.fullmatch(r"[0-9a-fA-F]{6}", h):
        h = default
    return (h[4:6] + h[2:4] + h[0:2]).upper()


def ass(words, start, end, style="bold", watermark="", group=4):
    """Karaoke captions: the spoken word fills with the highlight colour as it is said."""
    if isinstance(style, dict):
        size, mv, upper = int(style.get("size", 78)), int(style.get("margin", 300)), bool(style.get("upper"))
        hi, base = _bgr(style.get("hi"), "ffc933"), _bgr(style.get("base"), "ffffff")
    else:
        size, hi, base, mv, upper = STYLES.get(style, STYLES["bold"])

    def t(x):
        x = max(0.0, x - start)
        return f"{int(x // 3600)}:{int(x % 3600 // 60):02d}:{x % 60:05.2f}"
    ws = [x for x in words if x.s >= start - 0.05 and x.e <= end + 0.05]
    if isinstance(style, dict) and style.get("off"):
        ws = []  # captions switched off for this clip
    rows = []
    for i in range(0, len(ws), group):
        c = ws[i:i + group]
        text = "".join(f"{{\\k{max(1, round((x.e - x.s) * 100))}}}{x.w.upper() if upper else x.w} " for x in c).strip()
        rows.append(f"Dialogue: 0,{t(c[0].s)},{t(c[-1].e)},K,,0,0,0,,{text}")
    if watermark:
        rows.append(f"Dialogue: 1,0:00:00.00,9:59:00.00,W,,0,0,0,,{{\\an9\\pos(1020,70)}}{watermark}")
    return _head(_style("K", size, hi, base, mv) + _style("W", 44, "FFFFFF", "FFFFFF", 0, 9)) + "\n".join(rows) + "\n"


def track_speakers(video, start, end, step=1.5):
    """Detect primary face trajectory plus dual-speaker left/right centers when 2+ speakers appear."""
    try:
        import cv2
    except ImportError:
        return {"single": [], "dual": False, "left": 0.28, "right": 0.72}
    cap = cv2.VideoCapture(str(video))
    W, H = cap.get(cv2.CAP_PROP_FRAME_WIDTH), cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
    det = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    pts, lefts, rights, dual_frames, total_frames, t, last = [], [], [], 0, 0, start, None
    while t < end:
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
        ok, frame = cap.read()
        if not ok:
            break
        total_frames += 1
        found = det.detectMultiScale(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), 1.2, 5,
                                     minSize=(int(H * 0.1), int(H * 0.1)))
        if len(found):
            x, _, w, _ = max(found, key=lambda b: b[2] * b[3])
            f = (x + w / 2) / W
            last = f if last is None else last * 0.6 + f * 0.4
            if len(found) >= 2:
                top2 = sorted(found, key=lambda b: b[2] * b[3], reverse=True)[:2]
                top2.sort(key=lambda b: b[0])
                lx = (top2[0][0] + top2[0][2] / 2) / W
                rx = (top2[1][0] + top2[1][2] / 2) / W
                if rx - lx >= 0.22:
                    dual_frames += 1
                    lefts.append(lx)
                    rights.append(rx)
        if last is not None:
            pts.append([round(t - start, 2), round(last, 3)])
        t += step
    cap.release()
    is_dual = total_frames > 0 and (dual_frames / total_frames) >= 0.35 and len(lefts) > 0
    return {
        "single": pts,
        "dual": is_dual,
        "left": round(statistics.median(lefts), 3) if lefts else 0.28,
        "right": round(statistics.median(rights), 3) if rights else 0.72,
    }


def track(video, start, end, step=1.5):
    """Backwards-compatible single-face trajectory helper."""
    return track_speakers(video, start, end, step=step)["single"]


def _crop_x(pts):
    """ffmpeg expression that glides the crop window along the face track."""
    if not pts:
        return "(iw-ow)/2"
    expr = f"{pts[-1][1]}*iw-ow/2"
    for (t0, f0), (t1, f1) in reversed(list(zip(pts, pts[1:]))):
        expr = f"if(lt(t\\,{t1})\\,({f0}+({f1}-{f0})*(t-{t0})/{t1 - t0})*iw-ow/2\\,{expr})"
    return f"max(0\\,min(iw-ow\\,{expr}))"


def render(video, clip, out_dir, crf=18, style="bold", watermark="", bgm=None, thumb=True, quality="source", speaker_mode="auto"):
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    n = clip["id"]
    (out / f"clip{n}.ass").write_text(ass([Word(**x) for x in clip["words"]], clip["start"], clip["end"],
                                        clip.get("style") or style, watermark), encoding="utf-8")
    speakers = clip.get("speakers") or {}
    use_split = speaker_mode == "split" or (speaker_mode == "auto" and bool(speakers.get("dual")))
    cmd = ["ffmpeg", "-y", "-ss", f"{clip['start']:.3f}", "-i", str(Path(video).resolve())]
    if bgm:
        cmd += ["-stream_loop", "-1", "-i", str(Path(bgm).resolve())]
    cmd += ["-t", f"{clip['end'] - clip['start']:.3f}"]

    if use_split:
        lx = float(speakers.get("left", 0.28))
        rx = float(speakers.get("right", 0.72))
        half_crop = "crop=trunc(min(iw/2\\,ih*9/8)/2)*2:trunc(ih/2)*2"
        fc = (
            f"[0:v]split=2[top_in][bot_in];"
            f"[top_in]{half_crop}:max(0\\,min(iw-ow\\,{lx}*iw-ow/2)):0,scale=1080:960[top];"
            f"[bot_in]{half_crop}:max(0\\,min(iw-ow\\,{rx}*iw-ow/2)):0,scale=1080:960[bot];"
            f"[top][bot]vstack=inputs=2,ass=clip{n}.ass[v]"
        )
        if bgm:
            fc += ";[0:a]volume=1[a0];[1:a]volume=0.12[a1];[a0][a1]amix=inputs=2:duration=first:dropout_transition=0[a]"
            cmd += ["-filter_complex", fc, "-map", "[v]", "-map", "[a]"]
        else:
            cmd += ["-filter_complex", fc, "-map", "[v]", "-map", "0:a?"]
    else:
        scale = ",scale=1080:1920" if quality == "fhd" else ""
        vf = (f"crop=trunc(min(iw\\,ih*9/16)/2)*2:trunc(ih/2)*2:{_crop_x(clip.get('track') or [])}:0"
              f"{scale},ass=clip{n}.ass")
        if bgm:
            cmd += ["-filter_complex", f"[0:v]{vf}[v];[0:a]volume=1[a0];[1:a]volume=0.12[a1];"
                    "[a0][a1]amix=inputs=2:duration=first:dropout_transition=0[a]", "-map", "[v]", "-map", "[a]"]
        else:
            cmd += ["-vf", vf]
    cmd += ["-c:v", "libx264", "-crf", str(crf), "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", f"clip{n}.mp4"]
    r = subprocess.run(cmd, cwd=out, capture_output=True, text=True)
    if r.returncode:
        (out / f"clip{n}.log").write_text(r.stderr, encoding="utf-8")
        raise RuntimeError(f"ffmpeg failed for clip {n}; see {out}/clip{n}.log")
    if thumb:
        (out / f"thumb{n}.ass").write_text(_head(_style("T", 96, "33C9FF", "FFFFFF", 700)) +
                                           f"Dialogue: 0,0:00:00.00,0:00:10.00,T,,0,0,0,,{clip['title']}\n", encoding="utf-8")
        subprocess.run(["ffmpeg", "-y", "-i", f"clip{n}.mp4", "-ss", "1", "-frames:v", "1", "-vf", f"ass=thumb{n}.ass",
                        f"thumb{n}.jpg"], cwd=out, capture_output=True)
    return out / f"clip{n}.mp4"


def duration(video):
    """Length of a video in seconds (0.0 if it cannot be read)."""
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(video)],
                       capture_output=True, text=True)
    try:
        return float(r.stdout.strip())
    except ValueError:
        return 0.0


def cut(video, start, end, out_file, vertical=False, crf=18, quality="source", focus=0.5):
    """Cut one part of a video. Every part is encoded the same way so parts can be joined later."""
    vf = []
    if vertical:
        vf.append(f"crop=trunc(min(iw\\,ih*9/16)/2)*2:trunc(ih/2)*2:max(0\\,min(iw-ow\\,{focus}*iw-ow/2)):0")
        if quality == "fhd":
            vf.append("scale=1080:1920")
    cmd = ["ffmpeg", "-y", "-ss", f"{start:.3f}", "-i", str(Path(video).resolve()), "-t", f"{end - start:.3f}"]
    if vf:
        cmd += ["-vf", ",".join(vf)]
    cmd += ["-c:v", "libx264", "-crf", str(crf), "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "aac",
            "-b:a", "192k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart", str(out_file)]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError("ffmpeg failed while cutting: " + r.stderr[-300:])


def join(files, out_file):
    """Join already-matching parts into one video without re-encoding."""
    lst = Path(out_file).with_suffix(".txt")
    lst.write_text("".join(f"file '{Path(f).resolve().as_posix()}'\n" for f in files), encoding="utf-8")
    r = subprocess.run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy",
                        "-movflags", "+faststart", str(out_file)], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError("ffmpeg failed while joining: " + r.stderr[-300:])