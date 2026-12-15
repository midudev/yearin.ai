// What the rankings page knows before any data arrives. The build writes it into rankings.html, so the title
// and the map have their final size on the first paint and nothing moves when the script runs (no layout shift).
import { grid } from "./world.ts";

/** canvas pixels per map cell */
export const MAP_CELL = 6;
export const MAP_WIDTH = grid[0].length * MAP_CELL;
export const MAP_HEIGHT = grid.length * MAP_CELL;

/** The year people are recapping: until January 20 it's still the last one, as in the CLI. */
export const recapYear = (now = new Date()) => now.getFullYear() - (now.getMonth() === 0 && now.getDate() < 20 ? 1 : 0);
