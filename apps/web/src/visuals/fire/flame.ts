// Flame and smoke pass factories.
import type { CreatePass, Pass } from "./types";
export const passes: Partial<Record<Pass, CreatePass>> = {};
