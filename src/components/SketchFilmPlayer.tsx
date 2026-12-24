import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { HarbourGuitarEngine } from '../audio/harbourGuitarEngine';
import { JazzWaltzEngine } from '../audio/jazzWaltzEngine';
import { renderBoilLayer } from '../sketch/boilLayer';
import { SketchCompositor } from '../sketch/compositor';
import {
  evaluateFilmCamera,
  FILM_CATALOG,
  type FilmId,
  getFilmActiveAct,
  getFilmInkProgress,
  getFilmMeta,
  getFilmWashProgress,
  getHarbourPenActivity,
} from '../sketch/films';
import { renderHarbourBoilLayer } from '../sketch/harbourBoil';
import { bakeHarbourScene } from '../sketch/harbourPainter';
import { bakeFullScene, type BakedScene } from '../sketch/scenePainter';
import { type LayerMode } from '../sketch/timeline';

const SPEEDS = [0.75, 1, 1.5] as const;
const LAYER_MODES: LayerMode[] = ['combined', 'ink', 'wash'];

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function SketchFilmPlayer() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const boilCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Cache baked scenes so switching back to an already-visited film is instantaneous!
  const sceneCacheRef = useRef<Partial<Record<FilmId, BakedScene>>>({});
  const compositorRef = useRef<SketchCompositor | null>(null);
  const cafeAudioRef = useRef<JazzWaltzEngine | null>(null);
  const harbourAudioRef = useRef<HarbourGuitarEngine | null>(null);

  const timeRef = useRef(0);
  const filmIdRef = useRef<FilmId>('cafe');
  const playingRef = useRef(false);
  const speedRef = useRef<number>(1);
  const layerRef = useRef<LayerMode>('combined');
  const reducedMotionRef = useRef(false);
  const lastUiSyncRef = useRef(0);
  const idleTimerRef = useRef<number | null>(null);
  const pendingAutoPlayRef = useRef(false);

  const [filmId, setFilmId] = useState<FilmId>('cafe');
  const [ready, setReady] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [displayTime, setDisplayTime] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const [layerMode, setLayerMode] = useState<LayerMode>('combined');
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.72);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [filmsOpen, setFilmsOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeFilm = getFilmMeta(filmId);
  const nextFilm = FILM_CATALOG[(FILM_CATALOG.findIndex((f) => f.id === filmId) + 1) % FILM_CATALOG.length];

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    layerRef.current = layerMode;
  }, [layerMode]);

  useEffect(() => {
    filmIdRef.current = filmId;
  }, [filmId]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = mq.matches;
    const onChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const wakeControls = useCallback(() => {
    setControlsVisible(true);
    if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
    if (playingRef.current) {
      idleTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
        setFilmsOpen(false);
      }, 2800);
    }
  }, []);

  // Load & mount the active film's deterministic sketchbook plates (cached after first bake!)
  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setErrorMsg(null);

    const timer = window.setTimeout(() => {
      try {
        let scene = sceneCacheRef.current[filmId];
        if (!scene) {
          scene = filmId === 'cafe' ? bakeFullScene() : bakeHarbourScene();
          sceneCacheRef.current[filmId] = scene;
        }
        if (cancelled) return;

        // Rebind WebGL compositor cleanly to the new film's baked textures
        compositorRef.current?.dispose();
        compositorRef.current = null;
        if (glCanvasRef.current) {
          compositorRef.current = new SketchCompositor(glCanvasRef.current, scene);
        }

        if (!cafeAudioRef.current) cafeAudioRef.current = new JazzWaltzEngine();
        if (!harbourAudioRef.current) harbourAudioRef.current = new HarbourGuitarEngine();

        cafeAudioRef.current.setMuted(isMuted);
        harbourAudioRef.current.setMuted(isMuted);
        cafeAudioRef.current.setVolume(volume);
        harbourAudioRef.current.setVolume(volume);

        timeRef.current = 0;
        setDisplayTime(0);
        cafeAudioRef.current.resetTriggersForSeek(0);
        harbourAudioRef.current.resetTriggersForSeek(0);
        setReady(true);

        if (pendingAutoPlayRef.current) {
          pendingAutoPlayRef.current = false;
          playingRef.current = true;
          setIsPlaying(true);
          wakeControls();
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Could not initialize sketchbook renderer.');
        }
      }
    }, 40);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [filmId]);

  // Cleanup audio & WebGL on unmount
  useEffect(() => {
    return () => {
      compositorRef.current?.dispose();
      compositorRef.current = null;
      cafeAudioRef.current?.dispose();
      harbourAudioRef.current?.dispose();
    };
  }, []);

  // Draw one frame for whichever film is active
  const drawFrame = useCallback((t: number) => {
    const compositor = compositorRef.current;
    const boilCanvas = boilCanvasRef.current;
    const container = containerRef.current;
    if (!compositor || !boilCanvas || !container) return;

    const id = filmIdRef.current;
    const rect = container.getBoundingClientRect();
    const viewW = Math.max(1, rect.width);
    const viewH = Math.max(1, rect.height);
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const cam = evaluateFilmCamera(id, t, reducedMotionRef.current);
    const inkProg = getFilmInkProgress(id, t);
    const washProg = getFilmWashProgress(id, t);

    compositor.render(viewW, viewH, dpr, cam, inkProg, washProg, layerRef.current);

    const bpw = Math.max(1, Math.round(viewW * dpr));
    const bph = Math.max(1, Math.round(viewH * dpr));
    if (boilCanvas.width !== bpw || boilCanvas.height !== bph) {
      boilCanvas.width = bpw;
      boilCanvas.height = bph;
    }
    const bctx = boilCanvas.getContext('2d');
    if (bctx) {
      if (id === 'cafe') {
        renderBoilLayer(bctx, viewW, viewH, dpr, cam, t, layerRef.current, washProg);
      } else {
        const meta = getFilmMeta('harbour');
        renderHarbourBoilLayer(bctx, viewW, viewH, dpr, cam, t, layerRef.current, washProg, meta.notes);
      }
    }
  }, []);

  // Main 60 fps playback loop
  useEffect(() => {
    if (!ready) return;
    let rafId = 0;
    let prev = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - prev) / 1000));
      prev = now;

      const id = filmIdRef.current;
      const meta = getFilmMeta(id);

      if (playingRef.current) {
        let nextT = timeRef.current + dt * speedRef.current;
        if (nextT >= meta.duration) {
          nextT = meta.duration;
          playingRef.current = false;
          setIsPlaying(false);
          setControlsVisible(true);
        }
        timeRef.current = nextT;

        if (id === 'cafe') {
          cafeAudioRef.current?.update(nextT, dt, true, speedRef.current);
          harbourAudioRef.current?.update(nextT, dt, false, speedRef.current, 0);
        } else {
          cafeAudioRef.current?.update(nextT, dt, false, speedRef.current);
          harbourAudioRef.current?.update(nextT, dt, true, speedRef.current, getHarbourPenActivity(nextT));
        }
      } else {
        cafeAudioRef.current?.update(timeRef.current, dt, false, speedRef.current);
        harbourAudioRef.current?.update(timeRef.current, dt, false, speedRef.current, 0);
      }

      drawFrame(timeRef.current);

      if (now - lastUiSyncRef.current > 80) {
        lastUiSyncRef.current = now;
        setDisplayTime(timeRef.current);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [ready, drawFrame]);

  const initActiveAudio = useCallback((id: FilmId) => {
    if (id === 'cafe') cafeAudioRef.current?.init();
    else harbourAudioRef.current?.init();
  }, []);

  const togglePlay = useCallback(() => {
    if (!ready) return;
    initActiveAudio(filmIdRef.current);
    setHasStarted(true);
    setFilmsOpen(false);

    const dur = getFilmMeta(filmIdRef.current).duration;
    if (timeRef.current >= dur - 0.05) {
      timeRef.current = 0;
      setDisplayTime(0);
      cafeAudioRef.current?.resetTriggersForSeek(0);
      harbourAudioRef.current?.resetTriggersForSeek(0);
    }

    const next = !playingRef.current;
    playingRef.current = next;
    setIsPlaying(next);

    if (next) {
      cafeAudioRef.current?.resetTriggersForSeek(timeRef.current);
      harbourAudioRef.current?.resetTriggersForSeek(timeRef.current);
      wakeControls();
    } else {
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      setControlsVisible(true);
    }
  }, [ready, initActiveAudio, wakeControls]);

  const switchFilm = useCallback(
    (nextId: FilmId, autoPlay = false) => {
      if (nextId === filmIdRef.current) {
        setFilmsOpen(false);
        return;
      }
      playingRef.current = false;
      setIsPlaying(false);
      setFilmsOpen(false);
      setHasStarted(autoPlay);
      timeRef.current = 0;
      setDisplayTime(0);
      setFilmId(nextId);

      if (autoPlay) {
        initActiveAudio(nextId);
        pendingAutoPlayRef.current = true;
      } else {
        pendingAutoPlayRef.current = false;
        setControlsVisible(true);
      }
    },
    [initActiveAudio, wakeControls]
  );

  const seekTo = useCallback(
    (target: number) => {
      const dur = getFilmMeta(filmIdRef.current).duration;
      const clamped = Math.max(0, Math.min(dur, target));
      timeRef.current = clamped;
      setDisplayTime(clamped);
      setHasStarted(true);
      cafeAudioRef.current?.resetTriggersForSeek(clamped);
      harbourAudioRef.current?.resetTriggersForSeek(clamped);
      drawFrame(clamped);
      wakeControls();
    },
    [drawFrame, wakeControls]
  );

  const restartFilm = useCallback(() => {
    initActiveAudio(filmIdRef.current);
    timeRef.current = 0;
    setDisplayTime(0);
    setHasStarted(true);
    setFilmsOpen(false);
    playingRef.current = true;
    setIsPlaying(true);
    cafeAudioRef.current?.resetTriggersForSeek(0);
    harbourAudioRef.current?.resetTriggersForSeek(0);
    wakeControls();
  }, [initActiveAudio, wakeControls]);

  const toggleMute = useCallback(() => {
    initActiveAudio(filmIdRef.current);
    setIsMuted((prev) => {
      const next = !prev;
      cafeAudioRef.current?.setMuted(next);
      harbourAudioRef.current?.setMuted(next);
      return next;
    });
  }, [initActiveAudio]);

  const handleVolumeChange = useCallback(
    (v: number) => {
      initActiveAudio(filmIdRef.current);
      setVolume(v);
      cafeAudioRef.current?.setVolume(v);
      harbourAudioRef.current?.setVolume(v);
      if (v > 0 && isMuted) {
        setIsMuted(false);
        cafeAudioRef.current?.setMuted(false);
        harbourAudioRef.current?.setMuted(false);
      }
    },
    [initActiveAudio, isMuted]
  );

  const cycleSpeed = useCallback(() => {
    setSpeed((prev) => {
      const idx = SPEEDS.indexOf(prev as (typeof SPEEDS)[number]);
      return SPEEDS[(idx + 1) % SPEEDS.length];
    });
  }, []);

  const cycleLayer = useCallback(() => {
    setLayerMode((prev) => {
      const idx = LAYER_MODES.indexOf(prev);
      return LAYER_MODES[(idx + 1) % LAYER_MODES.length];
    });
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      void el.requestFullscreen?.();
    } else {
      void document.exitFullscreen?.();
    }
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement) {
        if (e.code !== 'Space') return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seekTo(timeRef.current + 5);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seekTo(timeRef.current - 5);
      } else if (e.key === 'm' || e.key === 'M') {
        toggleMute();
      } else if (e.key === 'l' || e.key === 'L') {
        cycleLayer();
      } else if (e.key === 'r' || e.key === 'R') {
        restartFilm();
      } else if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
      } else if (e.key === 'Escape') {
        setFilmsOpen(false);
      } else if (e.key >= '1' && e.key <= '4') {
        const idx = Number(e.key) - 1;
        const meta = getFilmMeta(filmIdRef.current);
        if (meta.acts[idx]) seekTo(meta.acts[idx].start);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, seekTo, toggleMute, cycleLayer, restartFilm, toggleFullscreen]);

  // Scrubber pointer drag handling
  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const scrubbingRef = useRef(false);

  const seekFromClientX = useCallback(
    (clientX: number) => {
      const el = scrubberRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      seekTo(frac * getFilmMeta(filmIdRef.current).duration);
    },
    [seekTo]
  );

  const onScrubDown = (e: React.PointerEvent<HTMLDivElement>) => {
    scrubbingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    seekFromClientX(e.clientX);
  };
  const onScrubMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    seekFromClientX(e.clientX);
  };
  const onScrubUp = () => {
    scrubbingRef.current = false;
  };

  const activeAct = getFilmActiveAct(activeFilm, displayTime);
  const progressPct = (displayTime / activeFilm.duration) * 100;
  const isFinished = displayTime >= activeFilm.duration - 0.1;

  const layerLabel =
    layerMode === 'combined' ? 'Line + Wash' : layerMode === 'ink' ? 'Ink Only' : 'Wash Only';

  return (
    <div
      ref={containerRef}
      onPointerMove={wakeControls}
      onPointerDown={wakeControls}
      className="relative w-full h-full bg-[#1c1815] overflow-hidden"
    >
      {/* Full-bleed WebGL Sketchbook Compositor */}
      <canvas
        ref={glCanvasRef}
        className="absolute inset-0 w-full h-full block"
        aria-label={`${activeFilm.title} animated pen and wash sketchbook film`}
      />

      {/* Camera-synced 12 fps Boiling Overlay */}
      <canvas
        ref={boilCanvasRef}
        onClick={() => {
          if (filmsOpen) setFilmsOpen(false);
          else togglePlay();
        }}
        className="absolute inset-0 w-full h-full block cursor-pointer"
      />

      {/* Subtle top & bottom gradient scrims for effortless chrome contrast */}
      <div
        className={`pointer-events-none fixed inset-x-0 top-0 h-20 bg-gradient-to-b from-[#16120f]/75 via-[#16120f]/30 to-transparent transition-opacity duration-200 transition-chrome ${
          controlsVisible || !isPlaying ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div
        className={`pointer-events-none fixed inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#16120f]/82 via-[#16120f]/38 to-transparent transition-opacity duration-200 transition-chrome ${
          controlsVisible || !isPlaying ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* 3-Zone Top Bar Contract */}
      <header
        className={`fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-8 px-6 md:px-10 h-14 transition-opacity duration-200 transition-chrome ${
          controlsVisible || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Zone 1: Single-line display wordmark */}
        <button
          type="button"
          onClick={() => seekTo(0)}
          className="focus-sketch font-[family-name:var(--font-display)] text-lg md:text-xl font-semibold tracking-tight text-[#f4ede0] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {activeFilm.title}
        </button>

        {/* Zone 2: Four unboxed single-line chapter links for the active film */}
        <nav aria-label="Film chapters" className="hidden md:flex items-center gap-7">
          {activeFilm.acts.map((act) => {
            const active = activeAct.id === act.id;
            return (
              <button
                key={act.id}
                type="button"
                onClick={() => seekTo(act.start)}
                className={`focus-sketch relative py-1 text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active ? 'text-[#f4ede0]' : 'text-[#f4ede0]/65 hover:text-[#f4ede0]'
                }`}
              >
                {act.label}
                <span
                  aria-hidden="true"
                  className={`absolute left-0 right-0 -bottom-0.5 h-[1.5px] bg-[#c9644c] transition-opacity duration-150 ${
                    active ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            disabled={!ready}
            onClick={isFinished ? () => switchFilm(nextFilm.id, true) : togglePlay}
            className="focus-sketch inline-flex items-center gap-2 px-4 py-1.5 text-xs md:text-sm font-medium text-[#f4ede0] bg-[#b8563f] hover:bg-[#c9644c] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isFinished ? (
              <>
                <span>Next Film</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </>
            ) : isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                <span>Play Film</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Initial baking state directly on warm cream cold-press paper */}
      {!ready && !errorMsg && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#f4ede0] text-[#2c2119]">
          <div className="text-center px-6">
            <p className="font-[family-name:var(--font-hand)] text-3xl font-medium tracking-wide">
              Turning to {activeFilm.title}…
            </p>
            <p className="mt-1 text-xs text-[#2c2119]/60">
              Mixing sepia ink &amp; cold-press washes
            </p>
          </div>
        </div>
      )}

      {/* Error state fallback */}
      {errorMsg && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#f4ede0] text-[#2c2119]">
          <div className="max-w-md text-center px-6">
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold">
              Unable to open sketchbook canvas
            </h1>
            <p className="mt-2 text-sm text-[#2c2119]/75">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* Quiet opening invitation with clean two-film selector directly on the cream page */}
      {ready && !hasStarted && !isPlaying && (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center px-6">
          <div className="pointer-events-auto text-center">
            <h1 className="font-[family-name:var(--font-hand)] text-5xl sm:text-6xl md:text-7xl font-semibold text-[#2c2119] tracking-tight">
              {activeFilm.title}
            </h1>
            <p className="mt-1 font-[family-name:var(--font-note)] text-2xl sm:text-3xl text-[#2c2119]/75">
              {activeFilm.subtitle}
            </p>

            <div className="mt-7 flex flex-col items-center gap-2.5">
              <button
                type="button"
                onClick={togglePlay}
                className="focus-sketch inline-flex items-center gap-2.5 px-6 py-2.5 text-sm font-medium text-[#f4ede0] bg-[#2c2119] hover:bg-[#3f3025] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>Play Film</span>
              </button>
              <span className="text-xs text-[#2c2119]/60">
                {activeFilm.musicLabel} · {formatClock(activeFilm.duration)}
              </span>
            </div>

            {/* Clean unboxed film switcher right on the opening sheet */}
            <div className="mt-10 pt-5 border-t border-[#2c2119]/15 flex items-center justify-center gap-8">
              {FILM_CATALOG.map((f) => {
                const selected = f.id === filmId;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => switchFilm(f.id, false)}
                    className={`focus-sketch relative pb-1 text-left transition-colors cursor-pointer ${
                      selected ? 'text-[#2c2119]' : 'text-[#2c2119]/50 hover:text-[#2c2119]/85'
                    }`}
                  >
                    <div className="text-xs font-medium whitespace-nowrap">
                      {f.index}. {f.title}
                    </div>
                    <span
                      aria-hidden="true"
                      className={`absolute left-0 right-0 bottom-0 h-[1.5px] bg-[#b8563f] transition-opacity ${
                        selected ? 'opacity-100' : 'opacity-0'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Quiet Sketchbook Films Popover anchored above the bottom bar */}
      {filmsOpen && (
        <div
          role="dialog"
          aria-label="Choose a sketchbook film"
          className="fixed bottom-20 right-5 md:right-10 z-30 w-80 bg-[#231d19]/96 border border-[#f4ede0]/16 rounded-lg shadow-2xl p-4 backdrop-blur-sm"
        >
          <p className="text-xs font-medium text-[#f4ede0]/55 mb-3">
            Sketchbook Pages
          </p>
          <div className="flex flex-col gap-1">
            {FILM_CATALOG.map((f) => {
              const selected = f.id === filmId;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => switchFilm(f.id, true)}
                  className={`focus-sketch w-full text-left px-3 py-2.5 rounded-md transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#f4ede0]/12 text-[#f4ede0]'
                      : 'text-[#f4ede0]/75 hover:bg-[#f4ede0]/8 hover:text-[#f4ede0]'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-[family-name:var(--font-display)] text-sm font-semibold">
                      {f.index}. {f.title}
                    </span>
                    <span className="text-xs tabular-nums text-[#f4ede0]/50">
                      {formatClock(f.duration)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#f4ede0]/60">
                    {f.subtitle}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Minimal Bottom Transport Scrubber */}
      <footer
        className={`fixed inset-x-0 bottom-0 z-20 px-5 md:px-10 pb-4 pt-3 transition-opacity duration-200 transition-chrome ${
          controlsVisible || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="max-w-6xl mx-auto">
          {/* Hairline Scrubber with Four Chapter Notch Marks */}
          <div
            ref={scrubberRef}
            role="slider"
            tabIndex={0}
            aria-label="Film timeline"
            aria-valuemin={0}
            aria-valuemax={activeFilm.duration}
            aria-valuenow={Math.round(displayTime)}
            onPointerDown={onScrubDown}
            onPointerMove={onScrubMove}
            onPointerUp={onScrubUp}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') seekTo(timeRef.current + 2);
              if (e.key === 'ArrowLeft') seekTo(timeRef.current - 2);
            }}
            className="focus-sketch relative h-6 flex items-center cursor-pointer group"
          >
            <div className="relative w-full h-[2px] bg-[#f4ede0]/26 rounded-full">
              <div
                className="absolute inset-y-0 left-0 bg-[#c9644c] rounded-full"
                style={{ width: `${progressPct}%` }}
              />
              {activeFilm.acts.slice(1).map((act) => (
                <span
                  key={act.id}
                  aria-hidden="true"
                  className="absolute top-1/2 -translate-y-1/2 w-[1.5px] h-2.5 bg-[#f4ede0]/45"
                  style={{ left: `${(act.start / activeFilm.duration) * 100}%` }}
                />
              ))}
              <span
                aria-hidden="true"
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-[#f4ede0] shadow-sm transition-transform duration-150 group-hover:scale-125"
                style={{ left: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* Control Row */}
          <div className="mt-1 flex items-center justify-between gap-4 text-[#f4ede0]">
            <div className="flex items-center gap-3 md:gap-4 min-w-0">
              <button
                type="button"
                aria-label={isPlaying ? 'Pause' : 'Play'}
                onClick={togglePlay}
                className="focus-sketch p-1.5 text-[#f4ede0] hover:text-white transition-colors shrink-0 cursor-pointer"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
              </button>
              <button
                type="button"
                aria-label="Restart film"
                onClick={restartFilm}
                className="focus-sketch p-1.5 text-[#f4ede0]/75 hover:text-[#f4ede0] transition-colors shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <div className="flex items-center gap-2 text-xs text-[#f4ede0]/85 tabular-nums whitespace-nowrap shrink-0">
                <span>{formatClock(displayTime)}</span>
                <span aria-hidden="true" className="text-[#f4ede0]/35">/</span>
                <span className="text-[#f4ede0]/55">{formatClock(activeFilm.duration)}</span>
              </div>

              <span aria-hidden="true" className="hidden sm:inline text-[#f4ede0]/30">·</span>
              <span className="hidden sm:inline text-xs text-[#f4ede0]/70 truncate">
                {activeAct.timeStamp} · {activeAct.label}
              </span>
            </div>

            <div className="flex items-center gap-2 md:gap-3.5 shrink-0">
              <button
                type="button"
                onClick={() => setFilmsOpen((o) => !o)}
                className={`focus-sketch inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filmsOpen
                    ? 'bg-[#f4ede0]/16 border-[#f4ede0]/45 text-[#f4ede0]'
                    : 'border-[#f4ede0]/20 text-[#f4ede0]/80 hover:text-[#f4ede0] hover:border-[#f4ede0]/40'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Films</span>
              </button>

              <button
                type="button"
                onClick={cycleLayer}
                title="Cycle layer view (L)"
                className="focus-sketch inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#f4ede0]/80 hover:text-[#f4ede0] border border-[#f4ede0]/20 hover:border-[#f4ede0]/40 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{layerLabel}</span>
              </button>

              <button
                type="button"
                onClick={cycleSpeed}
                title="Playback speed"
                className="focus-sketch px-2 py-1 text-xs font-medium tabular-nums text-[#f4ede0]/75 hover:text-[#f4ede0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {speed}×
              </button>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                  onClick={toggleMute}
                  className="focus-sketch p-1.5 text-[#f4ede0]/80 hover:text-[#f4ede0] transition-colors cursor-pointer"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.02}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                  className="sketch-volume hidden sm:block w-16 md:w-20"
                />
              </div>

              <button
                type="button"
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                onClick={toggleFullscreen}
                className="focus-sketch p-1.5 text-[#f4ede0]/75 hover:text-[#f4ede0] transition-colors cursor-pointer"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
