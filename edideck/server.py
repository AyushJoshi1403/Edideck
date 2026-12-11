"""Local HTTP server backing the Edideck Studio page."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse
import json
import os
import re
import shutil
import subprocess
import threading
import time
import uuid
import webbrowser

from . import core

ROOT_DIR = Path(__file__).resolve().parent.parent
REACT_DIST = ROOT_DIR / "frontend" / "dist"
STUDIO = ROOT_DIR / "studio" / "index.html"
WORK_ROOT = Path("edideck-work").resolve()
JOBS: dict[str, dict] = {}


def work_dir(mode: str) -> Path:
    sub = "manual" if mode == "manual" else "auto"
    d = WORK_ROOT / sub
    d.mkdir(parents=True, exist_ok=True)
    return d


def proj_file(mode: str) -> Path:
    return work_dir(mode) / "project.json"


def step(job, msg, pct):
    """Report progress; stop on Cancel; wait here while paused."""
    if job.get("cancel"):
        raise core.Cancelled()
    if job.get("pause"):
        job["paused"] = True
        while job.get("pause") and not job.get("cancel"):
            time.sleep(0.3)
        job["paused"] = False
        if job.get("cancel"):
            raise core.Cancelled()
    job.update(msg=msg, pct=int(pct))


def new_job(fn):
    jid = uuid.uuid4().hex[:10]
    JOBS[jid] = {"status": "running", "msg": "Starting…", "pct": 0}

    def run():
        try:
            res = fn(JOBS[jid])
            JOBS[jid].update(status="done", pct=100, msg="Done", data=res, result=res)
        except core.Cancelled:
            JOBS[jid].update(status="cancelled", msg="Cancelled.")
        except Exception as e:
            JOBS[jid].update(status="error", msg=str(e))

    threading.Thread(target=run, daemon=True).start()
    return jid


def analyze_video(job, src: Path, n: int, title: str = "", prompt: str = "", model: str = ""):
    wdir = work_dir("auto")
    step(job, "Preparing a preview…", 12)
    prev = wdir / "preview.mp4"
    core.proxy(src, prev)
    step(job, "Listening to the audio…", 25)
    words = core.transcribe(
        src,
        progress=lambda f: step(job, f"Listening to the audio… {int(f * 100)}%", 25 + f * 60),
    )
    llm_cfg = None
    if model:
        base = os.environ.get("EDIDECK_LLM_URL", "http://127.0.0.1:11434/v1")
        llm_cfg = (base, model, os.environ.get("EDIDECK_LLM_KEY", "ollama"))
    step(job, "Ranking highlights with AI…" if (prompt or llm_cfg or core.detect_ollama()) else "Finding highlights…", 88)
    raw_clips = core.choose(words, n, llm=llm_cfg, focus_prompt=prompt)
    step(job, "Tracking faces…", 92)
    clips = []
    for i, c in enumerate(raw_clips):
        step(job, f"Tracking faces ({i + 1} of {len(raw_clips)})…", 92 + (i / max(len(raw_clips), 1)) * 7)
        cd = c.to_dict() if hasattr(c, "to_dict") else (dict(c) if isinstance(c, dict) else {
            "id": getattr(c, "id", i + 1),
            "start": c.start,
            "end": c.end,
            "score": getattr(c, "score", 0),
            "title": getattr(c, "title", f"Clip {i + 1}"),
            "words": [
                w if isinstance(w, dict) else {"w": w.w, "s": w.s, "e": w.e}
                for w in getattr(c, "words", [])
            ],
        })
        sp = core.track_speakers(src, cd["start"], cd["end"])
        cd["track"] = sp["single"]
        cd["speakers"] = sp
        clips.append(cd)
    payload = {
        "source": str(src),
        "title": title or src.name,
        "clips": clips,
    }
    proj_file("auto").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload


def _save_upload(rfile, length: int, wdir: Path, raw_name: str) -> Path:
    ext = Path(raw_name).suffix[:8] or ".mp4"
    for old in wdir.glob("source.*"):
        old.unlink()
    src = wdir / f"source{ext}"
    with src.open("wb") as f:
        left = length
        while left > 0:
            chunk = rfile.read(min(65536, left))
            if not chunk:
                break
            f.write(chunk)
            left -= len(chunk)
    return src


def _ffmpeg(cmd: list[str]):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError("FFmpeg error: " + (r.stderr.strip()[-400:] or "unknown error"))


def _manual_cut(
    src: Path,
    start: float,
    end: float,
    out_path: Path,
    fit: str = "original",
    quality: str = "source",
    words: list | None = None,
    style: dict | str | None = None,
):
    """Cut a segment in original or 9:16 shape, optionally burning in karaoke captions."""
    vf = []
    if fit == "vertical":
        vf.append("crop=ih*9/16:ih")
        if quality == "fhd":
            vf.append("scale=1080:1920")

    ass_path = None
    if words and style and not (isinstance(style, dict) and style.get("off")):
        seg_words = [
            core.Word(w["w"], max(0.0, float(w["s"]) - start), float(w["e"]) - start)
            for w in words
            if float(w["e"]) > start and float(w["s"]) < end and str(w.get("w", "")).strip()
        ]
        if seg_words:
            ass_path = out_path.with_suffix(".ass")
            clip_obj = core.Clip(
                id=1,
                start=0.0,
                end=max(0.1, end - start),
                score=0.0,
                title="",
                words=seg_words,
            )
            ass_text = core.ass(clip_obj, style=style)
            if fit != "vertical":
                # Keep 16:9 horizontal PlayRes readable for non-vertical videos
                ass_text = ass_text.replace("PlayResX: 1080\nPlayResY: 1920", "PlayResX: 1920\nPlayResY: 1080")
            ass_path.write_text(ass_text, encoding="utf-8")
            esc_ass = ass_path.resolve().as_posix().replace(":", r"\:")
            vf.append(f"ass='{esc_ass}'")

    cmd = ["ffmpeg", "-y", "-v", "error", "-ss", str(start), "-to", str(end), "-i", str(src)]
    if vf:
        cmd += ["-vf", ",".join(vf)]
    cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "128k", str(out_path)]
    try:
        _ffmpeg(cmd)
    finally:
        if ass_path:
            ass_path.unlink(missing_ok=True)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _json(self, data, code=200):
        body = json.dumps(data).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _mode(self, parsed) -> str:
        qs = parse_qs(parsed.query)
        m = (qs.get("mode") or [self.headers.get("X-Mode", "auto")])[0].lower()
        return "manual" if m == "manual" else "auto"

    def _file(self, path: Path, ctype: str, download=False):
        if not path.is_file():
            return self.send_error(404)
        size = path.stat().st_size
        rng = self.headers.get("Range")
        if rng and rng.startswith("bytes="):
            a, _, b = rng[6:].partition("-")
            start = int(a) if a else 0
            end = int(b) if b else size - 1
            end = min(end, size - 1)
            length = max(0, end - start + 1)
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            start, length = 0, size
            self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        if download:
            self.send_header("Content-Disposition", f'attachment; filename="{path.name}"')
        self.end_headers()
        with path.open("rb") as f:
            f.seek(start)
            left = length
            while left > 0:
                chunk = f.read(min(65536, left))
                if not chunk:
                    break
                self.wfile.write(chunk)
                left -= len(chunk)

    def do_GET(self):
        parsed = urlparse(self.path)
        p = parsed.path

        if p in ("/", "/index.html"):
            target = (REACT_DIST / "index.html") if (REACT_DIST / "index.html").is_file() else STUDIO
            if not target.is_file():
                return self.send_error(404, "Studio frontend missing")
            body = target.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            return self.wfile.write(body)

        if p.startswith("/assets/") and (REACT_DIST / p.lstrip("/")).is_file():
            asset = REACT_DIST / p.lstrip("/")
            ctype = (
                "application/javascript; charset=utf-8" if asset.suffix == ".js"
                else "text/css; charset=utf-8" if asset.suffix == ".css"
                else "image/svg+xml" if asset.suffix == ".svg"
                else "application/octet-stream"
            )
            return self._file(asset, ctype)

        if p == "/api/llm-status":
            detected = core.detect_ollama()
            env_model = os.environ.get("EDIDECK_LLM_MODEL")
            active_model = env_model or detected or ""
            return self._json({"available": bool(active_model), "model": active_model})

        if p.startswith("/api/job/"):
            jid = p.split("/")[-1]
            return self._json(JOBS.get(jid, {"status": "error", "msg": "Unknown job"}))

        if p in ("/api/project", "/api/manual-project"):
            mode = "manual" if p == "/api/manual-project" else self._mode(parsed)
            pf = proj_file(mode)
            if not pf.is_file():
                return self._json({"exists": False})
            try:
                data = json.loads(pf.read_text(encoding="utf-8"))
                src = Path(data.get("source", ""))
                prev = work_dir(mode) / "preview.mp4"
                if not src.is_file() or not prev.is_file():
                    return self._json({"exists": False})
                return self._json({"exists": True, "data": data, "project": data})
            except Exception:
                return self._json({"exists": False})

        # Video preview route (/api/video?mode=auto or /api/video?mode=manual)
        if p == "/api/video":
            mode = self._mode(parsed)
            return self._file(work_dir(mode) / "preview.mp4", "video/mp4")

        # Rendered output files (/clips/... and /edits/...)
        m_clip = re.fullmatch(r"/clips/([A-Za-z0-9_.-]+\.(?:mp4|jpg))", p)
        if m_clip:
            fp = work_dir("auto") / "clips" / m_clip.group(1)
            ctype = "image/jpeg" if fp.suffix == ".jpg" else "video/mp4"
            return self._file(fp, ctype, download=fp.suffix == ".mp4")

        m_edit = re.fullmatch(r"/edits/([A-Za-z0-9_.-]+\.mp4)", p)
        if m_edit:
            fp = work_dir("manual") / "edits" / m_edit.group(1)
            return self._file(fp, "video/mp4", download=True)

        self.send_error(404)

    def do_POST(self):
        parsed = urlparse(self.path)
        p = parsed.path

        if p.startswith("/api/cancel/"):
            job = JOBS.get(p.split("/")[-1])
            if job:
                job["cancel"] = True
            return self._json({"ok": bool(job)})

        if p.startswith(("/api/pause/", "/api/resume/")):
            job = JOBS.get(p.split("/")[-1])
            if job:
                job["pause"] = p.startswith("/api/pause/")
            return self._json({"ok": bool(job)})

        # Manual editor upload (/api/upload?mode=manual)
        if p == "/api/upload":
            mode = self._mode(parsed)
            wdir = work_dir(mode)
            raw_name = unquote(self.headers.get("X-Name", "video.mp4"))
            length = int(self.headers.get("Content-Length", "0"))
            src = _save_upload(self.rfile, length, wdir, raw_name)

            def work_manual(job):
                step(job, "Preparing preview…", 35)
                prev = wdir / "preview.mp4"
                core.proxy(src, prev)
                payload = {
                    "source": str(src),
                    "title": raw_name,
                    "segments": [],
                    "parts": [],
                }
                proj_file("manual").write_text(json.dumps(payload, indent=2), encoding="utf-8")
                return payload

            return self._json({"job": new_job(work_manual)})

        # Auto clips analyze (accepts either raw video upload or JSON {url, count/n, prompt, model})
        if p == "/api/analyze":
            wdir = work_dir("auto")
            ctype = self.headers.get("Content-Type", "")
            length = int(self.headers.get("Content-Length", "0"))
            if "application/json" in ctype:
                body = json.loads(self.rfile.read(length) or b"{}")
                url = (body.get("url") or "").strip()
                n = max(1, min(15, int(body.get("count") or body.get("n") or 5)))
                prompt = str(body.get("prompt") or "").strip()
                model = str(body.get("model") or "").strip()
                if not url:
                    return self._json({"error": "No URL"}, 400)

                def work_url(job):
                    step(job, "Downloading video…", 5)
                    src = core.download(url, wdir)
                    return analyze_video(job, src, n, url, prompt=prompt, model=model)

                return self._json({"job": new_job(work_url)})
            else:
                qs = parse_qs(parsed.query)
                n = max(1, min(15, int((qs.get("count") or [self.headers.get("X-N", "5")])[0])))
                prompt = unquote((qs.get("prompt") or [self.headers.get("X-Prompt", "")])[0]).strip()
                model = unquote((qs.get("model") or [self.headers.get("X-Model", "")])[0]).strip()
                raw_name = unquote(self.headers.get("X-Name", "video.mp4"))
                src = _save_upload(self.rfile, length, wdir, raw_name)
                return self._json({"job": new_job(lambda j: analyze_video(j, src, n, raw_name, prompt=prompt, model=model))})

        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length) or b"{}")

        if p in ("/api/project", "/api/manual-project"):
            mode = "manual" if p == "/api/manual-project" else self._mode(parsed)
            pf = proj_file(mode)
            cur = json.loads(pf.read_text(encoding="utf-8")) if pf.is_file() else {}
            cur.update(body)
            pf.write_text(json.dumps(cur, indent=2), encoding="utf-8")
            return self._json({"ok": True})

        if p == "/api/render":
            wdir = work_dir("auto")
            out = wdir / "clips"
            if out.exists():
                shutil.rmtree(out)
            out.mkdir(parents=True)
            proj = body.get("data") or body
            opts = body.get("opts") or body
            src = Path(proj["source"])
            clips = proj["clips"]
            style = opts.get("style", "bold")
            wm = opts.get("watermark", "")
            bgm = Path(opts["bgm"]) if opts.get("bgm") else None
            quality = opts.get("quality", "source")
            speaker_mode = opts.get("speakerMode") or ("auto" if opts.get("track", True) else "single")

            def work(job):
                res = []
                for i, c in enumerate(clips, 1):
                    cid = c.get("id", i)
                    step(job, f"Rendering clip {i} of {len(clips)}…", ((i - 1) / max(len(clips), 1)) * 95)
                    mp4 = out / f"clip{cid}.mp4"
                    core.render(
                        src, c, out, style=style, watermark=wm, bgm=bgm,
                        quality=quality, speaker_mode=speaker_mode,
                    )
                    res.append({
                        "id": cid,
                        "title": c.get("title", f"Clip {cid}"),
                        "video": f"/clips/clip{cid}.mp4",
                        "thumb": f"/clips/thumb{cid}.jpg" if (out / f"thumb{cid}.jpg").is_file() else "",
                    })
                return res

            return self._json({"job": new_job(work)})

        if p == "/api/manual-transcribe":
            wdir = work_dir("manual")
            pf = proj_file("manual")
            cur = json.loads(pf.read_text(encoding="utf-8")) if pf.is_file() else {}
            src_str = body.get("source") or cur.get("source")
            if not src_str or not Path(src_str).is_file():
                return self._json({"error": "Upload a video first."}, 400)
            src = Path(src_str)

            def work_transcribe(job):
                step(job, "Listening to the audio…", 15)
                raw_words = core.transcribe(
                    src,
                    progress=lambda f: step(job, f"Listening to the audio… {int(f * 100)}%", 15 + f * 80),
                )
                words_list = [{"w": w.w, "s": round(w.s, 2), "e": round(w.e, 2)} for w in raw_words]
                if pf.is_file():
                    saved = json.loads(pf.read_text(encoding="utf-8"))
                    saved["words"] = words_list
                    pf.write_text(json.dumps(saved, indent=2), encoding="utf-8")
                return {"words": words_list}

            return self._json({"job": new_job(work_transcribe)})

        if p == "/api/edit":
            wdir = work_dir("manual")
            out = wdir / "edits"
            if out.exists():
                shutil.rmtree(out)
            out.mkdir(parents=True)
            src_str = body.get("source")
            if not src_str and proj_file("manual").is_file():
                src_str = json.loads(proj_file("manual").read_text(encoding="utf-8")).get("source")
            src = Path(src_str)
            segs = body.get("segments") or body.get("parts") or []
            mode = body.get("mode", "join")
            fit = body.get("fit", "original")
            quality = body.get("quality", "source")
            words = body.get("words") or []
            style = body.get("style")

            def work(job):
                if not segs:
                    raise RuntimeError("No parts selected.")
                if mode == "join":
                    parts_files = []
                    for i, pt in enumerate(segs, 1):
                        step(job, f"Cutting part {i} of {len(segs)}…", ((i - 1) / len(segs)) * 75)
                        seg_mp4 = out / f"_part{i}.mp4"
                        _manual_cut(
                            src, pt["start"], pt["end"], seg_mp4,
                            fit=fit, quality=quality, words=words, style=style,
                        )
                        parts_files.append(seg_mp4)
                    step(job, "Joining parts…", 85)
                    mp4 = out / "edited.mp4"
                    lst = out / "concat.txt"
                    lst.write_text("\n".join(f"file '{s.resolve().as_posix()}'" for s in parts_files), encoding="utf-8")
                    _ffmpeg([
                        "ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0",
                        "-i", str(lst), "-c", "copy", str(mp4)
                    ])
                    for s in parts_files:
                        s.unlink(missing_ok=True)
                    lst.unlink(missing_ok=True)
                    return [{"name": "edited.mp4", "video": "/edits/edited.mp4"}]
                else:
                    res = []
                    for i, pt in enumerate(segs, 1):
                        step(job, f"Exporting part {i} of {len(segs)}…", ((i - 1) / len(segs)) * 90)
                        mp4 = out / f"part{i}.mp4"
                        _manual_cut(
                            src, pt["start"], pt["end"], mp4,
                            fit=fit, quality=quality, words=words, style=style,
                        )
                        res.append({"name": f"part{i}.mp4", "video": f"/edits/part{i}.mp4"})
                    return res

            return self._json({"job": new_job(work)})

        self.send_error(404)


def serve(port=8765, host="127.0.0.1", open_browser=True):
    WORK_ROOT.mkdir(parents=True, exist_ok=True)
    srv = ThreadingHTTPServer((host, port), Handler)
    url = f"http://{host}:{port}"
    print(f"Edideck Studio running at {url}  (Ctrl+C to stop)")
    if open_browser:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")