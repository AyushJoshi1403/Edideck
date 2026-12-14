# Edideck

**Local-first AI video clipping and short-form editing studio.** Turn long-form videos, podcasts, and tutorials into vertical 9:16 shorts with word-by-word karaoke captions, active speaker tracking, and local LLM highlight ranking—running 100% on your own hardware with zero cloud fees.

**Live Studio Preview (Sample Mode):** [https://ayushjoshi1403.github.io/Edideck/](https://ayushjoshi1403.github.io/Edideck/)

---

## Key Features

- **AI Highlight Extraction & Focus Prompts:** Transcribes speech with `faster-whisper` (CUDA GPU or CPU) and ranks standalone hooks using heuristic scoring or any local **Ollama** model steered by a natural-language **Focus Prompt** (e.g., *"only actionable coding tips"* or *"funny moments"*).
- **Smart Single & Dual-Speaker 9:16 Framing:** Uses OpenCV face detection to keep solo speakers centered dynamically, or automatically stacks two speakers into a `1080x1920` split-screen layout for podcasts and interviews.
- **Live Karaoke Captions:** Renders customizable word-by-word highlighted `.ass` subtitles (`Bold Yellow`, `Clean Blue`, `Pop Capitals`, or custom colors/heights) with an inline transcript word editor.
- **Precision Manual Editor:** Mark, reorder, trim, caption, and join or batch-export custom video segments on an interactive timeline.
- **Zero-Dependency Python Server + React 19 UI:** Powered by a lightweight threaded Python HTTP server (`edideck/server.py`) and a React 19 + Tailwind CSS v4 + Vite Studio interface (`frontend/`).

---

## Tech Stack

- **Frontend:** React 19, Vite, Tailwind CSS v4, Lucide Icons
- **Backend:** Python 3.10+, FFmpeg, `faster-whisper`, OpenCV (`opencv-python-headless`), `yt-dlp`
- **Local AI (Optional):** Ollama (`http://127.0.0.1:11434`) for prompt-guided clip scoring and auto-titling
- **CI/CD:** GitHub Actions (Oxlint + Vite build + automated GitHub Pages deployment)

---

## Quick Start (Local Installation)

### 1. Prerequisites
- **Python 3.10+** and **Node.js 20+**
- **FFmpeg** installed and available on your system `PATH`
- *(Optional)* **Ollama** running locally for AI Focus Prompt scoring

### 2. Install Backend & Build Studio Frontend
```bash
git clone [https://github.com/AyushJoshi1403/Edideck.git](https://github.com/AyushJoshi1403/Edideck.git)
cd Edideck

# Set up Python virtual environment
python -m venv .venv
.venv\Scripts\activate      # Windows
# source .venv/bin/activate   # macOS / Linux

pip install -e ".[asr]"

# Build the React Studio UI
cd frontend
npm install
npm run build
cd ..