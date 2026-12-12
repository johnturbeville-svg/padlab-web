import { instrumentSpec, type Instrument, type Remembered } from '@padlab/model';

const MAP_KEY = 'padlab.importMap';
const readMap = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(MAP_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
};
/** Stand-ins the person chose for imported instruments ("flp:Grand Piano" → "sampler|upright-piano"). */
export const rememberedStandIn: Remembered = (source) => readMap()[source];
/** Called when an imported track gets another sound: the next import of that instrument uses it. */
export function rememberStandIn(source: string | undefined, inst: Instrument) {
  if (!source) return;
  try {
    localStorage.setItem(MAP_KEY, JSON.stringify({ ...readMap(), [source]: instrumentSpec(inst) }));
  } catch {
    /* private mode: nothing remembered */
  }
}
