import type { ModuleManifest } from '../../core/types';
import manifestJson from './manifest.json';

export const seatingMapManifest: ModuleManifest =
  manifestJson as unknown as ModuleManifest;
