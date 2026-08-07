import type { GameState, UnitInstance } from './types';

export type SoundtrackBand = 'low' | 'medium' | 'high' | 'peak';

export interface SoundtrackSegment {
  id: string;
  label: string;
  band: SoundtrackBand;
  in: number;
  out: number;
  duration: number;
  energy: number;
  momentum: number;
  confidence: number;
}

export interface SoundtrackTrack {
  id: string;
  title: string;
  audioUrl: string;
  indexUrl: string;
  duration: number;
  segments: SoundtrackSegment[];
}

export interface GameplayIntensity {
  score: number;
  momentum: number;
  band: SoundtrackBand;
  label: string;
}

interface SoundtrackManifest {
  version: number;
  tracks: Array<{
    id: string;
    title: string;
    audio: string;
    index: string;
    enabled?: boolean;
  }>;
}

interface PindexFile {
  source?: {
    duration?: number;
  };
  segments?: SoundtrackSegment[];
}

const soundtrackRoot = assetUrl('assets/soundtrack/');
const manifestUrl = assetUrl('assets/soundtrack/manifest.json');

function assetUrl(path: string) {
  const relative = `${import.meta.env?.BASE_URL ?? './'}${path}`;
  return typeof document === 'undefined' ? relative : new URL(relative, document.baseURI).href;
}

function resolveSoundtrackAsset(path: string) {
  return new URL(path, soundtrackRoot).href;
}

function clamp(value: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function unitPower(unit: UnitInstance) {
  return Math.max(0, unit.attack - (unit.jamTurns > 0 ? unit.attackPenalty : 0));
}

function boardPower(units: UnitInstance[]) {
  return units.reduce((total, unit) => total + unitPower(unit) + unit.guard * 0.45, 0);
}

export function bandFromIntensity(score: number): SoundtrackBand {
  if (score >= 0.78) return 'peak';
  if (score >= 0.56) return 'high';
  if (score >= 0.34) return 'medium';
  return 'low';
}

export function scoreGameplayIntensity(game: GameState): GameplayIntensity {
  if (game.winner) {
    return {
      score: game.winner === 'player' ? 0.52 : 0.72,
      momentum: 0.35,
      band: game.winner === 'player' ? 'medium' : 'high',
      label: game.winner === 'player' ? 'Resolution' : 'Critical loss',
    };
  }

  const playerEffectiveHp = game.player.hp + game.player.shield * 0.45;
  const enemyEffectiveHp = game.enemy.hp + game.enemy.shield * 0.45;
  const playerDanger = clamp((30 - playerEffectiveHp) / 30);
  const enemyDamage = clamp((30 - enemyEffectiveHp) / 30);
  const enemyBoard = boardPower(game.enemy.board);
  const playerBoard = boardPower(game.player.board);
  const boardThreat = clamp(enemyBoard / 22);
  const playerPressure = clamp((playerBoard + enemyDamage * 12) / 24);
  const laneDensity = clamp((game.player.board.length + game.enemy.board.length) / 10);
  const exposure =
    (game.player.status.vulnerableTurns > 0 ? 0.14 : 0) +
    (game.enemy.status.vulnerableTurns > 0 ? 0.1 : 0);
  const turnPressure = game.turn === 'enemy' ? 0.08 : 0.03;
  const roundPressure = clamp((game.round - 1) / 9) * 0.12;
  const score = clamp(
    Math.max(playerDanger * 0.82, boardThreat * 0.72, playerPressure * 0.66) +
      laneDensity * 0.1 +
      exposure +
      turnPressure +
      roundPressure,
  );
  const momentum = clamp(Math.abs(playerBoard - enemyBoard) / 22 + laneDensity * 0.18 + (game.turn === 'enemy' ? 0.08 : 0));
  const band = bandFromIntensity(score);
  const label =
    band === 'peak' ? 'Peak action' : band === 'high' ? 'Drive' : band === 'medium' ? 'Pulse' : 'Tension bed';

  return { score, momentum, band, label };
}

export async function loadSoundtrackCatalog(): Promise<SoundtrackTrack[]> {
  const manifestResponse = await fetch(manifestUrl);
  if (!manifestResponse.ok) throw new Error('Soundtrack manifest could not be loaded.');
  const manifest = (await manifestResponse.json()) as SoundtrackManifest;
  const enabledTracks = manifest.tracks.filter((track) => track.enabled !== false);

  const tracks = await Promise.all(
    enabledTracks.map(async (track): Promise<SoundtrackTrack> => {
      const indexUrl = resolveSoundtrackAsset(track.index);
      const indexResponse = await fetch(indexUrl);
      if (!indexResponse.ok) throw new Error(`Soundtrack index could not be loaded: ${track.index}`);
      const index = (await indexResponse.json()) as PindexFile;
      const segments = (index.segments ?? []).filter(isUsableSegment);
      if (segments.length === 0) throw new Error(`Soundtrack index has no usable segments: ${track.index}`);
      return {
        id: track.id,
        title: track.title,
        audioUrl: resolveSoundtrackAsset(track.audio),
        indexUrl,
        duration: index.source?.duration ?? Math.max(...segments.map((segment) => segment.out)),
        segments,
      };
    }),
  );

  return tracks;
}

export function selectSoundtrackSegment(
  track: SoundtrackTrack,
  intensity: GameplayIntensity,
  previousSegmentId?: string,
) {
  const sameBand = track.segments.filter((segment) => segment.band === intensity.band && segment.id !== previousSegmentId);
  const candidates = sameBand.length > 0 ? sameBand : track.segments.filter((segment) => segment.id !== previousSegmentId);
  const pool = candidates.length > 0 ? candidates : track.segments;

  return [...pool].sort((a, b) => scoreSegment(a, intensity) - scoreSegment(b, intensity))[0];
}

function scoreSegment(segment: SoundtrackSegment, intensity: GameplayIntensity) {
  const bandPenalty = segment.band === intensity.band ? 0 : 0.35;
  const energyDistance = Math.abs(segment.energy - intensity.score);
  const momentumDistance = Math.abs(segment.momentum - intensity.momentum) * 0.7;
  const confidenceBonus = segment.confidence * 0.16;
  return bandPenalty + energyDistance + momentumDistance - confidenceBonus;
}

function isUsableSegment(segment: SoundtrackSegment) {
  return (
    typeof segment.id === 'string' &&
    ['low', 'medium', 'high', 'peak'].includes(segment.band) &&
    Number.isFinite(segment.in) &&
    Number.isFinite(segment.out) &&
    segment.out > segment.in &&
    segment.duration >= 4
  );
}
