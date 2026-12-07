import {
  Sparkles,
  Scissors,
  LayoutDashboard,
  Sun,
  Moon,
  Radio,
} from "lucide-react";

export default function Navbar({
  activeTab,
  setActiveTab,
  darkMode,
  setDarkMode,
  serverOnline,
}) {
  const navItems = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "auto", label: "Auto Clips", icon: Sparkles },
    { id: "manual", label: "Manual Editor", icon: Scissors },
  ];

  return (
    <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/80 backdrop-blur-md transition-colors dark:border-slate-800/80 dark:bg-slate-950/80">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Brand Logo */}
        <button
          type="button"
          onClick={() => setActiveTab("overview")}
          className="group flex items-center gap-2.5 text-left focus:outline-none"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-amber-500 to-orange-600 text-lg font-extrabold text-white shadow-md shadow-orange-500/20 transition-transform group-hover:scale-105">
            E
          </span>
          <div>
            <span className="block text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
              Edideck
            </span>
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              AI Video Clipping & Studio
            </span>
          </div>
        </button>

        {/* Center Navigation Pills */}
        <nav
          aria-label="Workspace navigation"
          className="flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100/90 p-1 dark:border-slate-800 dark:bg-slate-900/90"
        >
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-all sm:text-sm ${
                  active
                    ? "bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Status & Theme Controls */}
        <div className="flex items-center gap-2.5">
          <div
            title={
              serverOnline
                ? "Connected to local Python backend"
                : "Static preview mode (start `edideck studio` to process videos)"
            }
            className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold sm:flex ${
              serverOnline
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
            }`}
          >
            <Radio
              className={`h-3 w-3 ${serverOnline ? "animate-pulse" : ""}`}
            />
            <span>{serverOnline ? "Engine Online" : "Demo Mode"}</span>
          </div>

          <button
            type="button"
            onClick={() => setDarkMode(!darkMode)}
            aria-label="Toggle color theme"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {darkMode ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
