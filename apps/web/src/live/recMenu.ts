// ● REC's menu (Windows showRecordMenu: right-click or hold RECORD), shared by the transport and LIVE PADS.
import { REC_MODES, type RecMode } from '@padlab/model';
import { openMenu, type MenuItem } from '../menu';
import { getLive, QUANTIZE, setLive } from './live';

export function recordMenu(el: Element) {
  const live = getLive();
  openMenu(el, [
    { header: 'RECORD INTO THE PATTERN' },
    ...REC_MODES.map((m) => ({
      label: m.name,
      checked: live.recMode === m.id,
      hint: m.hint,
      action: () => setLive({ recMode: m.id }),
    })),
    { sep: true },
    { header: 'QUANTIZE ON RECORD' },
    ...QUANTIZE.map(([n, q]) => ({
      label: q ? `QUANTIZE ${n}` : 'QUANTIZE OFF',
      checked: live.recQuantize === q,
      hint: 'Notes snap to this grid as they are recorded (drum tracks always land on their steps).',
      action: () => setLive({ recQuantize: q }),
    })),
  ]);
}

/** Arming REC on a Pattern that already has notes asks how first (Windows C12). */
export function askRecordMode(el: Element, pattern: string, arm: (mode: RecMode) => void) {
  const items: MenuItem[] = [
    { header: `${pattern} has notes. Record how?` },
    ...REC_MODES.map((m) => ({
      label: m.name,
      checked: getLive().recMode === m.id,
      hint: m.hint,
      action: () => {
        setLive({ recMode: m.id });
        arm(m.id);
      },
    })),
    { sep: true },
    { label: 'CANCEL', action: () => {} },
  ];
  openMenu(el, items);
}
