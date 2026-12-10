export type VehicleCategory =
  | 'Hypercars'
  | 'Supercars'
  | 'Sports Cars'
  | 'Muscle Cars'
  | 'Off-Road'
  | 'Rally Cars'
  | 'Classic Cars';

export type BodySilhouette =
  | 'hypercar'
  | 'supercar'
  | 'sports'
  | 'muscle'
  | 'offroad'
  | 'rally'
  | 'classic';

export type EngineProfile =
  | 'v12_hyper'
  | 'v10_super'
  | 'turbo_sport'
  | 'v8_muscle'
  | 'offroad_diesel'
  | 'flat4_rally'
  | 'classic_v8';

export type RimStyle = '5-spoke' | 'mesh' | 'deep-dish' | 'rally-aero';
export type SpoilerStyle = 'none' | 'lip' | 'gt-wing' | 'rally-wing';
export type PaintFinish = 'metallic' | 'gloss' | 'matte' | 'pearl';

export interface UpgradeLevels {
  engine: number; // 0..4
  suspension: number; // 0..4
  brakes: number; // 0..4
  tires: number; // 0..4
  nitro: number; // 0..4
}

export interface CarCustomization {
  color: string;
  finish: PaintFinish;
  rimStyle: RimStyle;
  rimColor: string;
  caliperColor: string;
  spoiler: SpoilerStyle;
  upgrades: UpgradeLevels;
}

export interface VehicleStats {
  topSpeed: number; // km/h (e.g., 210..420)
  acceleration: number; // 1..100 rating
  handling: number; // 1..100 rating
  braking: number; // 1..100 rating
  launch: number; // 1..100 rating
  performanceRating: number; // PI 100..999
}

export interface VehicleSpec {
  id: string;
  name: string;
  brand: string;
  year: number;
  category: VehicleCategory;
  silhouette: BodySilhouette;
  engineProfile: EngineProfile;
  price: number;
  unlockLevel: number;
  defaultColor: string;
  defaultFinish: PaintFinish;
  defaultSpoiler: SpoilerStyle;
  defaultRimStyle: RimStyle;
  // Physical dimensions & tuning
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  rideHeight: number;
  mass: number;
  maxEngineForce: number;
  maxSpeedKmh: number;
  gripFactor: number;
  offroadFactor: number;
  driftFactor: number;
  brakeForce: number;
  baseStats: Omit<VehicleStats, 'performanceRating'>;
  description: string;
}

export type BiomeType =
  | 'Modern City'
  | 'Tropical Coast'
  | 'Mountain Region'
  | 'Desert Region'
  | 'Countryside';

export type SurfaceType = 'asphalt' | 'dirt' | 'sand' | 'grass' | 'water';

export type WeatherType =
  | 'clear'
  | 'cloudy'
  | 'rain'
  | 'heavy_rain'
  | 'fog'
  | 'storm';

export type TimeOfDay = 'morning' | 'afternoon' | 'sunset' | 'night';

export type GraphicsPreset = 'LOW' | 'MEDIUM' | 'HIGH' | 'ULTRA';

export type CameraMode =
  | 'chase'
  | 'close_chase'
  | 'hood'
  | 'cockpit'
  | 'cinematic';

export type AIDifficulty = 'Easy' | 'Medium' | 'Hard' | 'Pro';

export type DriveMode = 'comfort' | 'sport' | 'track' | 'drift';
export type HeadlightMode = 'auto' | 'on' | 'off';
export type SignalMode = 'off' | 'left' | 'right' | 'hazard';

export type ActivityType =
  | 'Street Race'
  | 'Highway Race'
  | 'Circuit Race'
  | 'Off-Road Race'
  | 'Time Trial'
  | 'Drift Zone'
  | 'Speed Trap'
  | 'Exploration';

export interface Vec2 {
  x: number;
  z: number;
}

export interface RoadSegment {
  id: string;
  name: string;
  width: number;
  surface: 'asphalt' | 'dirt';
  closed: boolean;
  points: Vec2[];
  isBridge?: boolean;
  isTunnel?: boolean;
}

export interface RaceEvent {
  id: string;
  title: string;
  type: ActivityType;
  biome: BiomeType;
  description: string;
  startPos: Vec2;
  startYaw: number;
  checkpoints: Vec2[];
  laps: number;
  opponents: number;
  targetValue?: number; // e.g. speed trap km/h target or drift points target or gold time seconds
  rewardCredits: number;
  rewardXp: number;
  surface: 'asphalt' | 'dirt' | 'mixed';
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  rewardCredits: number;
  unlocked: boolean;
}

export interface EventRecord {
  bestTimeSec?: number;
  bestScore?: number;
  bestSpeedKmh?: number;
  wins: number;
  attempts: number;
}

export interface CareerLevel {
  levelNumber: number;
  id: string;
  title: string;
  subtitle: string;
  event: RaceEvent;
  star1Hint: string;
  star2Hint: string;
  star3Hint: string;
  unlockBonusCredits: number;
}

export interface PlayerProgress {
  playerName: string;
  credits: number;
  xp: number;
  level: number;
  unlockedCareerLevel: number; // 1..10
  careerLevelStars: Record<string, number>; // levelId -> 1..3
  selectedVehicleId: string;
  ownedVehicleIds: string[];
  customizations: Record<string, CarCustomization>;
  eventRecords: Record<string, EventRecord>;
  discoveredBiomes: BiomeType[];
  discoveredLandmarks: string[];
  achievements: string[];
  totalDistanceKm: number;
  topSpeedEverKmh: number;
  totalDriftPoints: number;
  driverPersonaId?: string;
  bmwM5DefaultApplied?: boolean;
  videoHeroCarApplied?: boolean;
}

export interface GameSettings {
  graphics: GraphicsPreset;
  weather: WeatherType;
  timeOfDay: TimeOfDay;
  dynamicCycle: boolean;
  aiDifficulty: AIDifficulty;
  masterVolume: number; // 0..1
  engineVolume: number; // 0..1
  sfxVolume: number; // 0..1
  musicVolume: number; // 0..1
  muted: boolean;
  showTouchControls: 'auto' | 'always' | 'off';
  steeringSensitivity: number; // 0.5..1.5
  units: 'kmh' | 'mph';
}

export type GameScreen =
  | 'intro'
  | 'menu'
  | 'playing'
  | 'garage'
  | 'collection'
  | 'levels'
  | 'events'
  | 'map'
  | 'settings'
  | 'paused'
  | 'results';

export type PlayMode =
  | 'freeroam'
  | 'race'
  | 'time_trial'
  | 'drift_zone'
  | 'speed_trap';

export interface ActiveEventState {
  event: RaceEvent;
  careerLevelNumber?: number;
  mode: PlayMode;
  checkpointIndex: number;
  lap: number;
  elapsedSec: number;
  position: number;
  totalRacers: number;
  driftScore: number;
  peakSpeedKmh: number;
  countdownSec: number;
  finished: boolean;
}

export interface RaceResultSummary {
  event: RaceEvent;
  careerLevelNumber?: number;
  starsEarned?: number;
  position: number;
  totalRacers: number;
  timeSec: number;
  score: number;
  peakSpeedKmh: number;
  won: boolean;
  creditsEarned: number;
  xpEarned: number;
  isNewRecord: boolean;
  standings: Array<{
    name: string;
    vehicleName: string;
    isPlayer: boolean;
    finishTimeSec: number;
    position: number;
  }>;
}

export interface TelemetryState {
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  gear: number; // -1 = R, 0 = N, 1..6
  nitro: number; // 0..100
  isDrifting: boolean;
  driftPointsActive: number;
  biome: BiomeType;
  surface: SurfaceType;
  cameraMode: CameraMode;
  driveMode: DriveMode;
  headlightMode: HeadlightMode;
  headlightsActive: boolean;
  signalMode: SignalMode;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  nearbyEvent: RaceEvent | null;
  activeEvent: ActiveEventState | null;
  activeWaypoint: Vec2 | null;
  waypointLabel: string | null;
  trafficDots: Array<{ x: number; z: number }>;
  racerDots: Array<{ x: number; z: number; isPlayer: boolean }>;
  checkpointScreenPos: { x: number; y: number; visible: boolean } | null;
  checkpointDistanceM: number | null;
  inputMode: 'keyboard' | 'touch';
  steerInput: number;
  fps: number;
}

export interface ToastNotification {
  id: string;
  title: string;
  subtitle: string;
  tone: 'amber' | 'cyan' | 'emerald';
}
