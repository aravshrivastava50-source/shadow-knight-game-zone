import type { GameMetadata } from '../types';
import { ChronoSlayer3D } from './ChronoSlayer3D';

/**
 * Built-in playable game registry for Shadow Knight Game Zone.
 * Live cloud titles (such as Phantom Rush) stream in real time from Firestore `published_games`.
 */
export const GAMES_REGISTRY: GameMetadata[] = [
  {
    id: 'chrono-slayer-3d',
    title: 'Chrono Slayer 3D',
    subtitle: '3D Cyber-Blade Arena Action',
    description:
      'Wield a dual-energy crimson & cyan greatsword in a 3D rune arena. Chain 3-hit combos, draft Roguelike power-ups, and conquer the Chrono Boss every 3rd wave.',
    category: '3D Action',
    status: 'playable',
    orientation: '16:9 Landscape',
    aspectRatio: '16:9',
    players: '1 Player',
    controlsSummary: 'Virtual Joystick + Attack/Dash/Nova · WASD + Space',
    artworkTheme: 'chrono-slayer',
    accentColor: 'crimson',
    releaseWindow: 'Playable Now',
    rating: 4.9,
    activePlayersLabel: '14.2K Playing',
    xpRewardMultiplier: 2.0,
    component: ChronoSlayer3D,
  },
];

export function getPlayableStarterGame(): GameMetadata {
  return GAMES_REGISTRY[0];
}
