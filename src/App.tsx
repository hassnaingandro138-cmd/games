import { useCallback, useEffect, useRef, useState } from 'react';
import { CarCollectionModal } from './components/CarCollectionModal';
import { CinematicIntro } from './components/CinematicIntro';
import { GameplayHUD } from './components/GameplayHUD';
import { GarageModal } from './components/GarageModal';
import { IntroVideoOverlay } from './components/IntroVideoOverlay';
import { LevelsModal } from './components/LevelsModal';
import { MainMenu } from './components/MainMenu';
import { PauseModal, RaceResultsModal } from './components/PauseAndResultsModals';
import { RaceEventsModal } from './components/RaceEventsModal';
import { SettingsModal } from './components/SettingsModal';
import { WorldMapModal } from './components/WorldMapModal';
import { getDefaultCustomization, getUpgradeCost, getVehicleById } from './data/vehicles';
import { ACHIEVEMENTS, CAREER_LEVELS, RACE_EVENTS } from './data/worldData';
import { GameEngine } from './engine/GameEngine';
import {
  BiomeType,
  CarCustomization,
  CareerLevel,
  GameScreen,
  GameSettings,
  PlayerProgress,
  RaceEvent,
  RaceResultSummary,
  TelemetryState,
  ToastNotification,
  UpgradeLevels,
  Vec2,
} from './types/game';
import {
  getDefaultProgress,
  loadProgress,
  loadSettings,
  saveProgress,
  saveSettings,
  xpForLevel,
} from './utils/storage';

const INITIAL_TELEMETRY: TelemetryState = {
  speedKmh: 0,
  rpm: 950,
  maxRpm: 9200,
  gear: 1,
  nitro: 100,
  isDrifting: false,
  driftPointsActive: 0,
  biome: 'Modern City',
  surface: 'asphalt',
  cameraMode: 'chase',
  driveMode: 'sport',
  headlightMode: 'auto',
  headlightsActive: true,
  signalMode: 'off',
  playerX: 300,
  playerZ: 20,
  playerYaw: -Math.PI * 0.5,
  nearbyEvent: null,
  activeEvent: null,
  activeWaypoint: null,
  waypointLabel: null,
  trafficDots: [],
  racerDots: [],
  checkpointScreenPos: null,
  checkpointDistanceM: null,
  inputMode: 'keyboard',
  steerInput: 0,
  fps: 60,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [showVideoIntro, setShowVideoIntro] = useState<boolean>(true);
  const [progress, setProgress] = useState<PlayerProgress>(() => loadProgress());
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [screen, setScreen] = useState<GameScreen>('menu');
  const [returnScreen, setReturnScreen] = useState<GameScreen>('menu');
  const [telemetry, setTelemetry] = useState<TelemetryState>(INITIAL_TELEMETRY);
  const [raceSummary, setRaceSummary] = useState<RaceResultSummary | null>(null);
  const [toasts, setToasts] = useState<ToastNotification[]>([]);
  const [contextLost, setContextLost] = useState(false);
  const [garageDoorsOpen, setGarageDoorsOpen] = useState(false);
  const [garageWingUp, setGarageWingUp] = useState(false);
  const [garageLightsOn, setGarageLightsOn] = useState(true);
  const [loadState, setLoadState] = useState<{ ready: boolean; progress: number; stage: string }>({
    ready: false,
    progress: 0,
    stage: 'Initializing 3D World...',
  });
  const [displayLoadPct, setDisplayLoadPct] = useState(0);
  const [loadingDismissed, setLoadingDismissed] = useState(false);
  const [transitionVeil, setTransitionVeil] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const progressRef = useRef(progress);
  progressRef.current = progress;
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const showVideoIntroRef = useRef(showVideoIntro);
  showVideoIntroRef.current = showVideoIntro;

  const pushToast = useCallback(
    (title: string, subtitle: string, tone: ToastNotification['tone'] = 'amber') => {
      const id = `${Date.now()}-${Math.random()}`;
      setToasts((prev) => [...prev.slice(-2), { id, title, subtitle, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    [],
  );

  const unlockAchievement = useCallback(
    (achId: string) => {
      const def = ACHIEVEMENTS.find((a) => a.id === achId);
      if (!def) return;
      setProgress((prev) => {
        if (prev.achievements.includes(achId)) return prev;
        const next: PlayerProgress = {
          ...prev,
          credits: prev.credits + def.rewardCredits,
          achievements: [...prev.achievements, achId],
        };
        saveProgress(next);
        pushToast(
          `Achievement: ${def.title}`,
          `${def.description} (+$${def.rewardCredits.toLocaleString()} CR)`,
          'emerald',
        );
        return next;
      });
    },
    [pushToast],
  );

  const awardProgress = useCallback(
    (creditsEarned: number, xpEarned: number) => {
      setProgress((prev) => {
        let xp = prev.xp + xpEarned;
        let level = prev.level;
        while (xp >= xpForLevel(level)) {
          xp -= xpForLevel(level);
          level++;
          pushToast(`Level Up! Level ${level}`, 'New vehicles unlocked in Car Collection', 'amber');
        }
        const next: PlayerProgress = {
          ...prev,
          credits: prev.credits + creditsEarned,
          xp,
          level,
        };
        saveProgress(next);
        return next;
      });
    },
    [pushToast],
  );

  // Mount Three.js Engine once in isolated div container
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const initialCar = progressRef.current.selectedVehicleId;
    const initialCustom =
      progressRef.current.customizations[initialCar] ||
      getDefaultCustomization(getVehicleById(initialCar));

    const engine = new GameEngine(
      el,
      initialCar,
      initialCustom,
      settings,
      progressRef.current.discoveredBiomes,
      progressRef.current.discoveredLandmarks,
      {
        onTelemetry: (t) => setTelemetry(t),
        onBiomeDiscovered: (biome: BiomeType) => {
          setProgress((prev) => {
            if (prev.discoveredBiomes.includes(biome)) return prev;
            const discoveredBiomes = [...prev.discoveredBiomes, biome];
            const next = {
              ...prev,
              credits: prev.credits + 2500,
              discoveredBiomes,
            };
            saveProgress(next);
            if (discoveredBiomes.length >= 5) {
              window.setTimeout(() => unlockAchievement('world-explorer'), 400);
            }
            return next;
          });
          pushToast(`Discovered: ${biome}`, '+$2,500 CR Exploration Bonus', 'cyan');
        },
        onLandmarkDiscovered: (landmarkId: string, name: string) => {
          setProgress((prev) => {
            if (prev.discoveredLandmarks.includes(landmarkId)) return prev;
            const next = {
              ...prev,
              credits: prev.credits + 4000,
              discoveredLandmarks: [...prev.discoveredLandmarks, landmarkId],
            };
            saveProgress(next);
            return next;
          });
          pushToast(`Scenic Viewpoint: ${name}`, '+$4,000 CR Discovery Reward', 'cyan');
        },
        onEventFinished: (summary: RaceResultSummary) => {
          setRaceSummary(summary);
          setScreen('results');
          engine.setMode('paused');

          setProgress((prev) => {
            const oldRec = prev.eventRecords[summary.event.id] || {
              wins: 0,
              attempts: 0,
            };
            const nextRec = {
              ...oldRec,
              attempts: oldRec.attempts + 1,
              wins: oldRec.wins + (summary.won ? 1 : 0),
              bestTimeSec:
                oldRec.bestTimeSec === undefined
                  ? summary.timeSec
                  : Math.min(oldRec.bestTimeSec, summary.timeSec),
              bestScore:
                summary.event.type === 'Drift Zone'
                  ? Math.max(oldRec.bestScore ?? 0, summary.score)
                  : oldRec.bestScore,
              bestSpeedKmh:
                summary.event.type === 'Speed Trap'
                  ? Math.max(oldRec.bestSpeedKmh ?? 0, summary.peakSpeedKmh)
                  : oldRec.bestSpeedKmh,
            };
            const lvlNum = summary.careerLevelNumber;
            const lvlDef = lvlNum
              ? CAREER_LEVELS.find((l) => l.levelNumber === lvlNum)
              : undefined;
            const prevStars = lvlDef ? prev.careerLevelStars[lvlDef.id] ?? 0 : 0;
            const nextStars = Math.max(prevStars, summary.starsEarned ?? 0);
            const firstClearBonus =
              lvlDef && prevStars === 0 && (summary.starsEarned ?? 0) > 0
                ? lvlDef.unlockBonusCredits
                : 0;

            const next: PlayerProgress = {
              ...prev,
              credits: prev.credits + firstClearBonus,
              unlockedCareerLevel: lvlNum
                ? Math.min(CAREER_LEVELS.length, Math.max(prev.unlockedCareerLevel, lvlNum + 1))
                : prev.unlockedCareerLevel,
              careerLevelStars: lvlDef
                ? { ...prev.careerLevelStars, [lvlDef.id]: nextStars }
                : prev.careerLevelStars,
              eventRecords: {
                ...prev.eventRecords,
                [summary.event.id]: nextRec,
              },
            };
            saveProgress(next);
            if (firstClearBonus > 0 && lvlNum && lvlNum < CAREER_LEVELS.length) {
              pushToast(
                `Level ${lvlNum + 1} Unlocked!`,
                `+$${firstClearBonus.toLocaleString()} CR Clear Bonus`,
                'emerald',
              );
            }
            return next;
          });

          awardProgress(summary.creditsEarned, summary.xpEarned);
          if (summary.won) unlockAchievement('first-win');
        },
        onSpeedRecord: (speedKmh: number) => {
          if (speedKmh >= 300) unlockAchievement('speed-demon-300');
        },
        onDriftRecord: (points: number) => {
          if (points >= 10000) unlockAchievement('drift-king');
        },
        onPauseRequested: () => {
          if (screenRef.current === 'playing') {
            engine.setMode('paused');
            setScreen('paused');
          }
        },
        onCameraChanged: (mode) => {
          pushToast('Camera View', mode.replace('_', ' ').toUpperCase(), 'amber');
        },
        onContextLost: (lost) => setContextLost(lost),
      },
    );

    engineRef.current = engine;
    engine.setRenderingPaused(true);

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load 3D world AFTER intro videos complete so videos play smoothly and luxury loading screen appears right after
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (showVideoIntro) {
      engine.setRenderingPaused(true);
      return;
    }
    if (engine.ready) {
      engine.setRenderingPaused(false);
      engine.setMode('menu');
      setLoadState({ ready: true, progress: 1, stage: 'World Ready' });
      setDisplayLoadPct(100);
      setLoadingDismissed(true);
      return;
    }

    let cancelled = false;
    engine
      .initializeScene((p, stage) => {
        if (!cancelled) {
          setLoadState({ ready: false, progress: p, stage });
        }
      })
      .then(() => {
        if (!cancelled) {
          engine.setRenderingPaused(false);
          engine.setMode('menu');
          setLoadState({ ready: true, progress: 1, stage: 'World Ready' });
        }
      })
      .catch((err) => {
        console.error('[Extreme Horizon] Failed to initialize 3D scene:', err);
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load 3D assets');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [showVideoIntro]);

  // Smooth animated percentage climb & dissolve out of Loading Screen into Live 3D Menu
  useEffect(() => {
    if (showVideoIntro || loadingDismissed) return;
    const targetPct = Math.round((loadState.ready ? 1 : loadState.progress) * 100);
    if (displayLoadPct < targetPct) {
      const id = window.setTimeout(() => {
        const step = loadState.ready
          ? Math.max(4, Math.ceil((targetPct - displayLoadPct) * 0.35))
          : Math.max(1, Math.ceil((targetPct - displayLoadPct) * 0.25));
        setDisplayLoadPct((prev) => Math.min(targetPct, prev + step));
      }, 28);
      return () => window.clearTimeout(id);
    }
    if (loadState.ready && displayLoadPct >= 100) {
      const doneId = window.setTimeout(() => {
        setLoadingDismissed(true);
      }, 480);
      return () => window.clearTimeout(doneId);
    }
  }, [showVideoIntro, loadingDismissed, loadState.ready, loadState.progress, displayLoadPct]);

  // Persist settings & push to engine
  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
    engineRef.current?.updateSettings(next);
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.audio.unlock();
    handleUpdateSettings({ ...settings, muted: !settings.muted });
  }, [settings, handleUpdateSettings]);

  const handleVideoIntroComplete = useCallback(() => {
    setShowVideoIntro(false);
    setScreen('menu');
  }, []);

  const handleStartJourney = useCallback(() => {
    engineRef.current?.audio.unlock();
    engineRef.current?.setMode('menu');
    setScreen('menu');
  }, []);

  const triggerSceneCrossfade = useCallback((cb: () => void) => {
    setTransitionVeil(true);
    window.setTimeout(() => {
      cb();
      window.setTimeout(() => setTransitionVeil(false), 260);
    }, 180);
  }, []);

  const enterFreeRoam = useCallback(
    (resetCoast = false) => {
      engineRef.current?.audio.unlock();
      triggerSceneCrossfade(() => {
        if (resetCoast) {
          engineRef.current?.startFreeRoam(300, 20, -Math.PI * 0.5);
        } else {
          engineRef.current?.startFreeRoam();
        }
        setScreen('playing');
        unlockAchievement('first-drive');
      });
    },
    [triggerSceneCrossfade, unlockAchievement],
  );

  const handleSelectVehicle = useCallback((vehicleId: string) => {
    setProgress((prev) => {
      const next = { ...prev, selectedVehicleId: vehicleId };
      saveProgress(next);
      const custom =
        next.customizations[vehicleId] ||
        getDefaultCustomization(getVehicleById(vehicleId));
      engineRef.current?.rebuildPlayerVehicle(vehicleId, custom);
      return next;
    });
  }, []);

  const handleBuyVehicle = useCallback(
    (vehicleId: string, price: number) => {
      setProgress((prev) => {
        if (prev.ownedVehicleIds.includes(vehicleId) || prev.credits < price) {
          return prev;
        }
        const owned = [...prev.ownedVehicleIds, vehicleId];
        const next: PlayerProgress = {
          ...prev,
          credits: prev.credits - price,
          ownedVehicleIds: owned,
          selectedVehicleId: vehicleId,
        };
        saveProgress(next);
        const custom =
          next.customizations[vehicleId] ||
          getDefaultCustomization(getVehicleById(vehicleId));
        engineRef.current?.rebuildPlayerVehicle(vehicleId, custom);
        if (owned.length >= 5) {
          window.setTimeout(() => unlockAchievement('collector-5'), 300);
        }
        return next;
      });
      pushToast('Vehicle Purchased', `${getVehicleById(vehicleId).name} added to your garage`, 'emerald');
    },
    [pushToast, unlockAchievement],
  );

  const handleUpdateCustomization = useCallback(
    (vehicleId: string, custom: CarCustomization) => {
      setProgress((prev) => {
        const next: PlayerProgress = {
          ...prev,
          customizations: {
            ...prev.customizations,
            [vehicleId]: custom,
          },
        };
        saveProgress(next);
        return next;
      });
      engineRef.current?.rebuildPlayerVehicle(vehicleId, custom);
      unlockAchievement('tuner-pro');
    },
    [unlockAchievement],
  );

  const handleUpgradePart = useCallback(
    (vehicleId: string, part: keyof UpgradeLevels) => {
      setProgress((prev) => {
        const cur =
          prev.customizations[vehicleId] ||
          getDefaultCustomization(getVehicleById(vehicleId));
        const lvl = cur.upgrades[part];
        if (lvl >= 4) return prev;
        const cost = getUpgradeCost(lvl);
        if (prev.credits < cost) return prev;

        const updatedCustom: CarCustomization = {
          ...cur,
          upgrades: {
            ...cur.upgrades,
            [part]: lvl + 1,
          },
        };
        const next: PlayerProgress = {
          ...prev,
          credits: prev.credits - cost,
          customizations: {
            ...prev.customizations,
            [vehicleId]: updatedCustom,
          },
        };
        saveProgress(next);
        engineRef.current?.rebuildPlayerVehicle(vehicleId, updatedCustom);
        return next;
      });
      unlockAchievement('tuner-pro');
    },
    [unlockAchievement],
  );

  const handleStartEvent = useCallback(
    (event: RaceEvent, careerLevelNumber?: number) => {
      engineRef.current?.audio.unlock();
      triggerSceneCrossfade(() => {
        engineRef.current?.startEvent(event, careerLevelNumber);
        setScreen('playing');
      });
    },
    [triggerSceneCrossfade],
  );

  const handleStartLevel = useCallback(
    (lvl: CareerLevel) => {
      engineRef.current?.audio.unlock();
      triggerSceneCrossfade(() => {
        engineRef.current?.startEvent(lvl.event, lvl.levelNumber);
        setScreen('playing');
      });
    },
    [triggerSceneCrossfade],
  );

  const handleUpdateDriver = useCallback((playerName: string, driverPersonaId: string) => {
    setProgress((prev) => {
      const next: PlayerProgress = {
        ...prev,
        playerName,
        driverPersonaId,
      };
      saveProgress(next);
      return next;
    });
  }, []);

  const handleOpenGarage = useCallback((from: GameScreen) => {
    setReturnScreen(from);
    setGarageDoorsOpen(false);
    setGarageWingUp(false);
    setGarageLightsOn(true);
    engineRef.current?.setGarageDoors(false);
    engineRef.current?.setGarageWingUp(false);
    engineRef.current?.setGarageLights(true);
    engineRef.current?.setMode('garage');
    setScreen('garage');
  }, []);

  const handleOpenMap = useCallback((from: GameScreen) => {
    setReturnScreen(from);
    if (from === 'playing') engineRef.current?.setMode('paused');
    setScreen('map');
  }, []);

  const handleOpenSettings = useCallback((from: GameScreen) => {
    setReturnScreen(from);
    if (from === 'playing') engineRef.current?.setMode('paused');
    setScreen('settings');
  }, []);

  const handleResetProgress = useCallback(() => {
    const def = getDefaultProgress();
    setProgress(def);
    saveProgress(def);
    const custom = def.customizations[def.selectedVehicleId];
    engineRef.current?.rebuildPlayerVehicle(def.selectedVehicleId, custom);
    pushToast('Career Reset', 'Fresh save profile initialized', 'amber');
  }, [pushToast]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#080A0F]">
      {/* Isolated WebGL Canvas Container (Never re-rendered by HUD state) */}
      <div ref={mountRef} className="fixed inset-0 w-full h-full" />

      {contextLost && (
        <div className="fixed inset-0 z-50 bg-[#080A0F] flex items-center justify-center p-6 text-center">
          <div className="max-w-md space-y-2">
            <h2 className="font-display font-bold text-xl text-amber-400">
              Restoring Graphics Context
            </h2>
            <p className="text-sm text-slate-300">
              Your WebGL viewport was suspended by the browser. Resuming automatically...
            </p>
          </div>
        </div>
      )}

      {showVideoIntro && <IntroVideoOverlay onComplete={handleVideoIntroComplete} />}

      {/* Original Clean Minimal Loading Screen */}
      {!showVideoIntro && !loadingDismissed && (
        <div
          className={`fixed inset-0 z-50 bg-[#07090E] flex items-center justify-center p-6 select-none transition-opacity duration-300 ease-out ${
            loadState.ready && displayLoadPct >= 100 ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <div className="max-w-md w-full space-y-6">
            <div className="space-y-1">
              <div className="text-[11px] font-semibold tracking-[0.3em] text-amber-400 uppercase">
                OPEN WORLD RACING
              </div>
              <h1 className="font-display font-bold italic text-4xl tracking-tight text-white">
                EXTREME <span className="text-amber-400">HORIZON</span>
              </h1>
            </div>

            {loadError ? (
              <div className="rounded-xl border border-red-500/40 bg-red-950/40 p-4 text-sm text-red-200">
                {loadError}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-medium truncate pr-4">
                    {loadState.stage}
                  </span>
                  <span className="font-mono-tech text-amber-400 tabular-nums shrink-0">
                    {displayLoadPct}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-800/90 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300 transition-[width] duration-150 ease-out"
                    style={{ width: `${Math.max(4, displayLoadPct)}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Smooth Cinematic Transition Veil when Entering Gameplay */}
      <div
        aria-hidden="true"
        className={`fixed inset-0 z-[60] bg-[#05070B] pointer-events-none transition-opacity duration-300 ease-out ${
          transitionVeil ? 'opacity-90' : 'opacity-0'
        }`}
      />

      {!showVideoIntro && loadingDismissed && screen === 'intro' && (
        <CinematicIntro
          muted={settings.muted}
          onToggleMute={handleToggleMute}
          onStartJourney={handleStartJourney}
        />
      )}

      {!showVideoIntro && loadingDismissed && screen === 'menu' && (
        <MainMenu
          progress={progress}
          hasPlayedBefore={progress.achievements.includes('first-drive')}
          muted={settings.muted}
          onToggleMute={handleToggleMute}
          onContinue={() => enterFreeRoam(false)}
          onStartGame={() => {
            const festivalSprint = RACE_EVENTS.find((e) => e.id === 'coastal-highway-run') || RACE_EVENTS[0];
            handleStartEvent(festivalSprint);
          }}
          onOpenLevels={() => setScreen('levels')}
          onFreeRoam={() => enterFreeRoam(true)}
          onOpenEvents={() => setScreen('events')}
          onOpenGarage={() => handleOpenGarage('menu')}
          onOpenCollection={() => setScreen('collection')}
          onOpenMap={() => handleOpenMap('menu')}
          onOpenSettings={() => handleOpenSettings('menu')}
          onUpdateDriver={handleUpdateDriver}
          onExitToTitle={() => {
            engineRef.current?.setMode('intro');
            setScreen('intro');
          }}
          onReplayIntroVideo={() => {
            setShowVideoIntro(true);
          }}
        />
      )}

      {screen === 'playing' && (
        <GameplayHUD
          telemetry={telemetry}
          progress={progress}
          settings={settings}
          toasts={toasts}
          onCycleCamera={() => engineRef.current?.cycleCamera()}
          onCycleDriveMode={() => {
            const mode = engineRef.current?.cycleDriveMode();
            if (mode) pushToast('Drive Mode', `${mode.toUpperCase()} TUNING`, 'amber');
          }}
          onCycleHeadlights={() => {
            const hl = engineRef.current?.cycleHeadlights();
            if (hl) pushToast('Headlights', hl.toUpperCase(), 'cyan');
          }}
          onToggleSignal={(side) => engineRef.current?.toggleSignal(side)}
          onHorn={(active) => engineRef.current?.setHorn(active)}
          onLookBack={(active) => engineRef.current?.setLookBack(active)}
          onRecoverRoad={() => {
            engineRef.current?.recoverCarToRoad();
            pushToast('Road Recovery', 'Vehicle returned to nearest road', 'emerald');
          }}
          onOpenGarage={() => handleOpenGarage('playing')}
          onPause={() => {
            engineRef.current?.setMode('paused');
            setScreen('paused');
          }}
          onOpenMap={() => handleOpenMap('playing')}
          onToggleMute={handleToggleMute}
          onToggleTouchHud={(currentlyVisible) =>
            handleUpdateSettings({
              ...settings,
              showTouchControls: currentlyVisible ? 'off' : 'always',
            })
          }
          onStartNearbyEvent={(ev) => handleStartEvent(ev)}
          onAbortEvent={() => engineRef.current?.startFreeRoam()}
          onTouchInput={(partial) => engineRef.current?.setTouchInput(partial)}
        />
      )}

      {screen === 'garage' && (
        <GarageModal
          progress={progress}
          doorsOpen={garageDoorsOpen}
          wingUp={garageWingUp}
          lightsOn={garageLightsOn}
          onToggleDoors={() => {
            const next = !garageDoorsOpen;
            setGarageDoorsOpen(next);
            engineRef.current?.setGarageDoors(next);
          }}
          onToggleWing={() => {
            const next = !garageWingUp;
            setGarageWingUp(next);
            engineRef.current?.setGarageWingUp(next);
          }}
          onToggleLights={() => {
            const next = !garageLightsOn;
            setGarageLightsOn(next);
            engineRef.current?.setGarageLights(next);
          }}
          onRevEngine={(active) => engineRef.current?.setGarageRev(active)}
          onHorn={(active) => engineRef.current?.setHorn(active)}
          onUpdateCustomization={handleUpdateCustomization}
          onUpgradePart={handleUpgradePart}
          onSelectVehicle={handleSelectVehicle}
          onBack={() => {
            if (returnScreen === 'playing' || returnScreen === 'paused') {
              engineRef.current?.setMode('paused');
              setScreen('paused');
            } else {
              engineRef.current?.setMode('menu');
              setScreen('menu');
            }
          }}
          onDriveNow={() => enterFreeRoam(false)}
        />
      )}

      {screen === 'collection' && (
        <CarCollectionModal
          progress={progress}
          onSelectVehicle={handleSelectVehicle}
          onBuyVehicle={handleBuyVehicle}
          onOpenGarageWith={(id) => {
            handleSelectVehicle(id);
            handleOpenGarage('menu');
          }}
          onClose={() => setScreen('menu')}
        />
      )}

      {screen === 'levels' && (
        <LevelsModal
          progress={progress}
          difficulty={settings.aiDifficulty}
          onChangeDifficulty={(d) => handleUpdateSettings({ ...settings, aiDifficulty: d })}
          onStartLevel={handleStartLevel}
          onClose={() => setScreen('menu')}
        />
      )}

      {screen === 'events' && (
        <RaceEventsModal
          progress={progress}
          difficulty={settings.aiDifficulty}
          onChangeDifficulty={(d) => handleUpdateSettings({ ...settings, aiDifficulty: d })}
          onStartEvent={(ev) => handleStartEvent(ev)}
          onClose={() => setScreen('menu')}
        />
      )}

      {screen === 'map' && (
        <WorldMapModal
          playerX={telemetry.playerX}
          playerZ={telemetry.playerZ}
          activeWaypoint={telemetry.activeWaypoint}
          onSetWaypoint={(pos: Vec2 | null, label: string | null) =>
            engineRef.current?.setWaypoint(pos, label)
          }
          onFastTravel={(x, z, label) => {
            engineRef.current?.fastTravelTo(x, z, label);
            setScreen('playing');
            pushToast(`Fast Traveled`, label, 'cyan');
          }}
          onStartEvent={handleStartEvent}
          onClose={() => {
            if (returnScreen === 'playing') {
              engineRef.current?.setMode('playing');
              setScreen('playing');
            } else {
              setScreen(returnScreen);
            }
          }}
        />
      )}

      {screen === 'settings' && (
        <SettingsModal
          settings={settings}
          onUpdate={handleUpdateSettings}
          onResetProgress={handleResetProgress}
          onClose={() => setScreen(returnScreen)}
        />
      )}

      {screen === 'paused' && (
        <PauseModal
          onResume={() => {
            engineRef.current?.setMode('playing');
            setScreen('playing');
          }}
          onRestartFreeRoam={() => enterFreeRoam(true)}
          onOpenGarage={() => handleOpenGarage('paused')}
          onOpenMap={() => handleOpenMap('playing')}
          onOpenSettings={() => handleOpenSettings('paused')}
          onMainMenu={() => {
            engineRef.current?.setMode('menu');
            setScreen('menu');
          }}
        />
      )}

      {screen === 'results' && raceSummary && (
        <RaceResultsModal
          summary={raceSummary}
          onRetry={() => handleStartEvent(raceSummary.event, raceSummary.careerLevelNumber)}
          onNextLevel={
            raceSummary.careerLevelNumber &&
            raceSummary.careerLevelNumber < CAREER_LEVELS.length
              ? () => {
                  const nextLvl = CAREER_LEVELS.find(
                    (l) => l.levelNumber === raceSummary.careerLevelNumber! + 1,
                  );
                  if (nextLvl) handleStartLevel(nextLvl);
                }
              : undefined
          }
          onContinueFreeRoam={() => {
            engineRef.current?.startFreeRoam();
            setScreen('playing');
          }}
          onMainMenu={() => {
            engineRef.current?.setMode('menu');
            setScreen('menu');
          }}
        />
      )}
    </div>
  );
}
