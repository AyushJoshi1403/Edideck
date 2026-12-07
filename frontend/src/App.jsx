import { useState, useEffect, useRef } from "react";
import Navbar from "./components/Navbar";
import LandingHero from "./components/LandingHero";
import AutoClips from "./components/AutoClips";
import ManualEditor from "./components/ManualEditor";
import { PRESETS } from "./utils/api";

const SAMPLE_PROJECT = {
  isSample: true,
  title: "Sample Podcast Highlights (Interactive Demo)",
  clips: [
    {
      id: 1,
      title: "Why local AI tools beat cloud subscriptions",
      start: 0,
      end: 8,
      score: 94,
      picked: true,
      style: { ...PRESETS.bold, preset: "bold" },
      words: [
        { w: "Running", s: 0.2, e: 0.9 },
        { w: "AI", s: 0.9, e: 1.4 },
        { w: "locally", s: 1.4, e: 2.2 },
        { w: "means", s: 2.2, e: 2.9 },
        { w: "zero", s: 3.1, e: 3.8 },
        { w: "monthly", s: 3.8, e: 4.5 },
        { w: "fees", s: 4.5, e: 5.2 },
        { w: "ever.", s: 5.2, e: 6.2 },
      ],
    },
    {
      id: 2,
      title: "How active face tracking keeps speakers centered",
      start: 0,
      end: 7,
      score: 89,
      picked: true,
      style: { ...PRESETS.pop, preset: "pop" },
      words: [
        { w: "OpenCV", s: 0.2, e: 1.1 },
        { w: "tracks", s: 1.1, e: 1.8 },
        { w: "your", s: 1.8, e: 2.3 },
        { w: "speaker", s: 2.3, e: 3.1 },
        { w: "in", s: 3.3, e: 3.7 },
        { w: "crisp", s: 3.7, e: 4.5 },
        { w: "vertical", s: 4.5, e: 5.3 },
        { w: "9:16!", s: 5.3, e: 6.3 },
      ],
    },
  ],
};

export default function App() {
  const [activeTab, setActiveTab] = useState("overview");
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem("edideck_theme");
    return saved ? saved === "dark" : true;
  });
  const [serverOnline, setServerOnline] = useState(false);

  const [autoProject, setAutoProject] = useState(null);
  const [autoSaved, setAutoSaved] = useState(null);

  const [manualProject, setManualProject] = useState(null);
  const [manualSaved, setManualSaved] = useState(null);

  const autoSaveTimer = useRef(null);
  const manualSaveTimer = useRef(null);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add("dark");
      localStorage.setItem("edideck_theme", "dark");
    } else {
      root.classList.remove("dark");
      localStorage.setItem("edideck_theme", "light");
    }
  }, [darkMode]);

  // Check backend status & saved projects on boot
  useEffect(() => {
    fetch("/api/project")
      .then((r) => {
        const ct = r.headers.get("content-type") || "";
        if (ct.includes("application/json")) {
          setServerOnline(true);
          return r.json();
        }
        return null;
      })
      .then((j) => {
        if (j?.exists && j?.project) {
          setAutoSaved(j.project);
        }
      })
      .catch(() => setServerOnline(false));

    fetch("/api/manual-project")
      .then((r) => {
        const ct = r.headers.get("content-type") || "";
        return ct.includes("application/json") ? r.json() : null;
      })
      .then((j) => {
        const d = j?.data || j?.project;
        if ((j?.exists || d) && d?.source) {
          setManualSaved(d);
        }
      })
      .catch(() => {});
  }, []);

  const handleSaveAuto = (proj) => {
    if (!proj || proj.isSample) return;
    clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(() => {
      fetch("/api/project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(proj),
      }).catch(() => {});
    }, 500);
  };

  const handleSaveManual = (proj) => {
    if (!proj?.source) return;
    clearTimeout(manualSaveTimer.current);
    manualSaveTimer.current = setTimeout(() => {
      fetch("/api/manual-project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(proj),
      }).catch(() => {});
    }, 500);
  };

  const handleTrySample = () => {
    setAutoProject(SAMPLE_PROJECT);
    setActiveTab("auto");
  };

  const handleResumeAuto = () => {
    if (!autoSaved) return;
    setAutoProject({
      ...autoSaved,
      videoUrl: `/api/video?mode=auto&t=${Date.now()}`,
    });
    setActiveTab("auto");
  };

  const handleResumeManual = () => {
    if (!manualSaved) return;
    setManualProject({
      ...manualSaved,
      videoUrl: `/api/video?mode=manual&t=${Date.now()}`,
    });
    setActiveTab("manual");
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        darkMode={darkMode}
        setDarkMode={setDarkMode}
        serverOnline={serverOnline}
      />

      <main className="mx-auto max-w-6xl px-4 pb-16 pt-4 sm:px-6">
        {activeTab === "overview" && (
          <LandingHero
            onSelectTab={setActiveTab}
            onTrySample={handleTrySample}
            autoSaved={autoSaved}
            onResumeAuto={handleResumeAuto}
            manualSaved={manualSaved}
            onResumeManual={handleResumeManual}
          />
        )}

        {activeTab === "auto" && (
          <AutoClips
            project={autoProject}
            setProject={setAutoProject}
            onSaveProject={handleSaveAuto}
            onLoadSample={handleTrySample}
          />
        )}

        {activeTab === "manual" && (
          <ManualEditor
            project={manualProject}
            setProject={setManualProject}
            onSaveManual={handleSaveManual}
          />
        )}
      </main>
    </div>
  );
}
