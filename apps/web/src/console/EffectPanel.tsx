import { useEffect, useRef } from 'react';
import { ChromeButton, ChromeKnob, HeartButton } from '@padlab/ui-kit';
import { setHeart, useHearts } from '../library/hearts';
import {
  defaultReturns,
  ensureConsole,
  insertsOf,
  stripName,
  type Insert,
  type ReturnBus,
  type Song,
} from '@padlab/model';
import { EFFECTS, knobValues, presetKnobs, type EffectId } from '@padlab/engine';
import { store } from '../state';

/** owner: "A" / "B" for a return's effect, else the strip key ("track:<id>", "drums", "bus:<id>", "master"). */
export interface FxTarget {
  owner: string;
  index: number;
}

/** Reads the effect a panel is showing: an insert (track, drums bus, master) or a return's effect. */
function fxAt(song: Song, t: FxTarget): { fx: Insert | ReturnBus; isReturn: boolean } | null {
  if (t.owner === 'A' || t.owner === 'B')
    return { fx: song.console.returns?.[t.owner] ?? defaultReturns()[t.owner], isReturn: true };
  const fx = insertsOf(song, t.owner)?.[t.index];
  return fx ? { fx, isReturn: false } : null;
}

/** The shared effect panel (Reverb mockup template): rack ears, preset bar with heart, display, quick choices, knobs. */
export function EffectPanel({
  target,
  song,
  onClose,
}: {
  target: FxTarget;
  song: Song;
  onClose: () => void;
}) {
  const found = fxAt(song, target);
  const canvas = useRef<HTMLCanvasElement>(null);
  const hearts = useHearts();
  const id = (found ? ('effect' in found.fx ? found.fx.effect : found.fx.id) : 'eq') as EffectId;
  const def = EFFECTS[id];
  const k = knobValues(
    id,
    found?.fx.params ?? (found?.fx.preset ? presetKnobs(id, found.fx.preset) : undefined),
  );
  useEffect(() => {
    if (canvas.current && def) drawDisplay(canvas.current, id, k);
  });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  if (!found || !def) return null;
  const { fx, isReturn } = found;
  const ownerName = isReturn ? `RETURN ${target.owner}` : stripName(song, target.owner);
  const edit = (label: string, fn: (f: Insert | ReturnBus) => void) =>
    store.edit(label, (d) => {
      ensureConsole(d as Song);
      const f = fxAt(d as Song, target)?.fx;
      if (f) fn(f);
    });
  const names = def.presets.map(([n]) => n);
  const pi = Math.max(0, names.indexOf(fx.preset ?? ''));
  const loadPreset = (n: string) =>
    edit(`${def.name}: ${n}`, (f) => {
      f.preset = n;
      f.params = presetKnobs(id, n);
    });
  const heartKey = `preset:${id}:${fx.preset ?? names[0]}`;
  const hearted = hearts.has(heartKey);
  const bypassed = !isReturn && (fx as Insert).bypass;

  return (
    <div
      className="modal"
      role="dialog"
      aria-modal="true"
      aria-label={`${def.name} on ${ownerName}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="rack">
        <span className="ear l">
          <i />
          <i />
        </span>
        <span className="ear r">
          <i />
          <i />
        </span>
        <div className="rack-face">
          <div className="rack-top">
            <span className="rack-title">{def.name}</span>
            <span className={`plate${def.vrfx ? ' vrfx' : ''}`}>{def.vrfx ? 'VR.FX' : 'PADLAB Stock'}</span>
            <span className="rack-on">{ownerName}</span>
            <div style={{ flex: 1 }} />
            {!isReturn && (
              <button
                className={`power${bypassed ? '' : ' on'}`}
                aria-pressed={!bypassed}
                aria-label={bypassed ? 'Turn effect on' : 'Bypass effect'}
                onClick={() =>
                  edit(bypassed ? `Turn ${def.name} on` : `Bypass ${def.name}`, (f) => {
                    (f as Insert).bypass = !(f as Insert).bypass;
                  })
                }
              >
                ⏻
              </button>
            )}
          </div>
          <div className="presetbar">
            <ChromeButton
              onClick={() => loadPreset(names[(pi - 1 + names.length) % names.length]!)}
              aria-label="Previous preset"
            >
              ◂
            </ChromeButton>
            <select
              className="input pname"
              value={fx.preset ?? names[0]}
              onChange={(e) => loadPreset(e.target.value)}
              aria-label="Preset"
            >
              {names.map((n) => (
                <option key={n} value={n}>
                  {hearts.has(`preset:${id}:${n}`) ? '♥ ' : ''}
                  {n}
                </option>
              ))}
            </select>
            <span className="pnum">
              {pi + 1} / {names.length}
            </span>
            <ChromeButton
              onClick={() => loadPreset(names[(pi + 1) % names.length]!)}
              aria-label="Next preset"
            >
              ▸
            </ChromeButton>
            <HeartButton
              on={hearted}
              what={fx.preset ?? names[0]!}
              onToggle={() => setHeart(heartKey, !hearted, `${def.name} preset ${fx.preset ?? names[0]}`)}
            />
          </div>
          <canvas className="fx-display" ref={canvas} width={720} height={170} aria-hidden="true" />
          {def.choices && (
            <div className="row" style={{ margin: '10px 0' }}>
              <span className="plate">{def.choices.label}</span>
              {def.choices.options.map(([v, l]) => (
                <ChromeButton
                  key={l}
                  on={Math.abs((k[def.choices!.key] ?? 0) - v) < 1}
                  onClick={() =>
                    edit(`${def.name}: ${l}`, (f) => {
                      f.params = { ...knobValues(id, f.params), [def.choices!.key]: v };
                    })
                  }
                >
                  {l}
                </ChromeButton>
              ))}
            </div>
          )}
          {def.sidechain && !isReturn && (
            <label className="row" style={{ margin: '10px 0' }}>
              <span className="plate">SIDECHAIN KEY</span>
              <select
                className="input"
                value={(fx as Insert).sidechain ?? ''}
                aria-label="Sidechain key"
                onChange={(e) =>
                  edit(`Sidechain from ${e.target.selectedOptions[0]?.textContent}`, (f) => {
                    if (e.target.value) (f as Insert).sidechain = e.target.value;
                    else delete (f as Insert).sidechain;
                  })
                }
              >
                <option value="">{id === 'ducker' ? 'Choose a track…' : 'Off (uses its own signal)'}</option>
                {song.tracks
                  .filter((t) => `track:${t.id}` !== target.owner)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <div className="fx-knobs">
            {def.knobs.map((kd) => (
              <ChromeKnob
                key={kd.key}
                label={kd.label}
                value={Math.round(k[kd.key] ?? kd.def)}
                min={0}
                max={100}
                format={kd.show}
                hint={`${kd.label}: ${kd.show(k[kd.key] ?? kd.def)}`}
                onBegin={() => store.begin(`${def.name} ${kd.label.toLowerCase()}`)}
                onChange={(v) =>
                  edit(`${def.name} ${kd.label.toLowerCase()}`, (f) => {
                    f.params = {
                      ...knobValues(id, f.params ?? (f.preset ? presetKnobs(id, f.preset) : undefined)),
                      [kd.key]: v,
                    };
                  })
                }
                onCommit={() => store.commit()}
              />
            ))}
            {!isReturn && (
              <ChromeKnob
                label="INSERT MIX"
                value={Math.round(((fx as Insert).mix ?? 1) * 100)}
                min={0}
                max={100}
                format={(v) => `${Math.round(v)} %`}
                hint="INSERT MIX: how much of this effect you hear (100 % = all effect, 0 % = dry)."
                onBegin={() => store.begin(`${def.name} insert mix`)}
                onChange={(v) =>
                  edit(`${def.name} insert mix`, (f) => {
                    if (v >= 100) delete (f as Insert).mix;
                    else (f as Insert).mix = Math.max(0, v) / 100;
                  })
                }
                onCommit={() => store.commit()}
              />
            )}
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            {isReturn && (
              <label className="row">
                <span className="plate">EFFECT</span>
                <select
                  className="input"
                  value={id}
                  aria-label="Return effect"
                  onChange={(e) => {
                    const nid = e.target.value as EffectId;
                    edit(`Return ${target.owner}: ${EFFECTS[nid].name}`, (f) => {
                      (f as ReturnBus).effect = nid;
                      f.preset = EFFECTS[nid].presets[0]![0];
                      f.params = presetKnobs(nid, f.preset);
                    });
                  }}
                >
                  {(['reverb', 'delay', 'atmospheric', 'filter', 'saturator'] as EffectId[]).map((x) => (
                    <option key={x} value={x}>
                      {EFFECTS[x].name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!isReturn && (
              <ChromeButton
                onClick={() => {
                  store.edit(`Remove ${def.name}`, (d) => {
                    ensureConsole(d as Song);
                    insertsOf(d as Song, target.owner)?.splice(target.index, 1);
                  });
                  onClose();
                }}
              >
                REMOVE
              </ChromeButton>
            )}
            <div style={{ flex: 1 }} />
            <ChromeButton className="go" onClick={onClose}>
              DONE
            </ChromeButton>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A picture of what the effect does, in the LCD green of the mockups. */
function drawDisplay(cv: HTMLCanvasElement, id: EffectId, k: Record<string, number>) {
  const c = cv.getContext('2d')!;
  const W = cv.width,
    H = cv.height;
  c.fillStyle = '#071009';
  c.fillRect(0, 0, W, H);
  c.strokeStyle = '#1C3A27';
  c.lineWidth = 1;
  for (let x = 0; x < W; x += 60) {
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x, H);
    c.stroke();
  }
  for (let y = 0; y < H; y += 34) {
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(W, y);
    c.stroke();
  }
  c.strokeStyle = '#7CFFB2';
  c.lineWidth = 3;
  c.fillStyle = 'rgba(124,255,178,.15)';
  const def = EFFECTS[id],
    p = def.toEngine(k);
  c.beginPath();
  if (id === 'reverb') {
    // decay envelope after pre-delay
    const pre = p[3]!,
      decay = p[1]!;
    const X = (ms: number) => 20 + (ms / 9000) * (W - 40);
    c.moveTo(X(0), H - 10);
    c.lineTo(X(pre), H - 10);
    for (let i = 0; i <= 120; i++) {
      const t = (i / 120) * 9;
      c.lineTo(X(pre + t * 1000), H - 10 - (H - 30) * Math.pow(10, (-3 * t) / decay));
    }
  } else if (id === 'delay') {
    // echo taps
    const fb = p[1]!;
    for (let n = 0; n < 9; n++) {
      const x = 30 + n * ((W - 60) / 8),
        h = (H - 30) * Math.pow(fb, n) * (n ? 1 : 1);
      c.moveTo(x, H - 10);
      c.lineTo(x, H - 10 - h);
    }
  } else if (id === 'comp' || id === 'limiter' || id === 'ducker') {
    // transfer curve (in → out)
    const th = id === 'limiter' ? p[0]! : id === 'comp' ? p[0]! : p[3]!,
      ratio = id === 'comp' ? p[1]! : id === 'limiter' ? 100 : 1;
    for (let i = 0; i <= 100; i++) {
      const inDb = -60 + i * 0.6;
      const outDb = inDb > th ? th + (inDb - th) / ratio : inDb;
      const x = 20 + (i / 100) * (W - 40),
        y = H - 10 - ((outDb + 60) / 60) * (H - 20);
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
  } else if (id === 'eq' || id === 'filter') {
    // response curve, 20 Hz – 20 kHz
    for (let i = 0; i <= 200; i++) {
      const f = 20 * Math.pow(1000, i / 200);
      let g = 0;
      if (id === 'eq') {
        g += p[0]! / (1 + Math.pow(f / p[1]!, 2));
        g += p[2]! * Math.exp(-Math.pow(Math.log2(f / p[3]!) * 1.2, 2));
        g += p[5]! / (1 + Math.pow(p[6]! / f, 2));
      } else {
        const r = f / p[1]!,
          q = 1 + p[2]! * 6,
          mode = p[0]!;
        const lp = 1 / Math.sqrt(Math.pow(1 - r * r, 2) + Math.pow(r / q, 2));
        g = 20 * Math.log10(mode === 0 ? lp : mode === 1 ? lp * r * r : (lp * r) / q);
      }
      const x = 20 + (i / 200) * (W - 40),
        y = H / 2 - Math.max(-H / 2 + 8, Math.min(H / 2 - 8, g * 3));
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
  } else {
    // movement: ATMOSPHERIC orbit, saturator curve
    if (id === 'saturator') {
      const d = Math.pow(10, p[0]! / 20);
      for (let i = 0; i <= 100; i++) {
        const x = -1 + i / 50,
          y = Math.tanh(x * d) / Math.tanh(d);
        const px = 20 + (i / 100) * (W - 40),
          py = H / 2 - y * (H / 2 - 12);
        if (i) c.lineTo(px, py);
        else c.moveTo(px, py);
      }
    } else {
      const rx = 60 + (k.orbit ?? 70) * 2.4,
        ry = 20 + (k.float ?? 60) * 0.5;
      c.ellipse(W / 2, H / 2, rx, ry, 0, 0, Math.PI * 2);
    }
  }
  c.stroke();
}
