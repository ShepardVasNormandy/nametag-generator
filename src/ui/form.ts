import type { FontEntry, FontStyle } from '../fonts/catalog';
import type { Anchor, Decoration } from '../geometry/types';
import { clampState, fontKey, pickFont, pickStyle, type AppState } from './state';

export interface FormSources { fonts: FontEntry[]; svgName: string | null }
export interface FormEvents { change(): void; fontFile(file: File): void; svgFile(file: File): void }

interface Control { element: HTMLElement; sync(): void }
type Test = (s: AppState) => boolean;
type Option<T extends string> = [value: T, label: string];
type KeysOf<T, V> = { [K in keyof T]-?: T[K] extends V ? K : never }[keyof T];

const FONT_SOURCES: Record<FontEntry['source'], string> = { bundled: '', local: ' (local)', upload: ' (uploaded)' };
const STYLES: Option<FontStyle>[] = [['regular', 'Regular'], ['bold', 'Bold'], ['italic', 'Italic']];
const ANCHORS: Option<Anchor>[] = [['none', 'None'], ['left', 'Left'], ['top', 'Top']];
const PLACES: Option<Decoration['place']>[] = [['left', 'Left of the text'], ['right', 'Right of the text'], ['above', 'Above the text']];

const inPlate: Test = (s) => s.mode === 'plate';
const inLetters: Test = (s) => s.mode === 'letters';
const inStandalone: Test = (s) => s.mode === 'standalone';
const hasText: Test = (s) => s.mode !== 'standalone';
const plateDecorated: Test = (s) => inPlate(s) && s.svgRole === 'decoration';
const lettersDecorated: Test = (s) => inLetters(s) && s.svgRole === 'decoration';
const svgOutline: Test = (s) => inPlate(s) && s.svgRole === 'outline';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}

export function createForm(root: HTMLElement, state: AppState, sources: FormSources, events: FormEvents): { sync(): void } {
  const field = (label: string, input: HTMLElement) => el('label', { className: 'field' }, el('span', {}, label), input);

  function when(test: Test, control: Control): Control {
    return {
      element: control.element,
      sync() {
        control.element.hidden = !test(state);
        control.sync();
      },
    };
  }

  function group(title: string, test: Test, controls: Control[]): Control {
    const element = el('fieldset', {}, el('legend', {}, title), ...controls.map((control) => control.element));
    return when(test, { element, sync: () => controls.forEach((control) => control.sync()) });
  }

  function millimetres<T extends object>(
    label: string, target: (s: AppState) => T, key: KeysOf<T, number | null> & keyof T, { step = 0.1, automatic = false } = {},
  ): Control {
    const input = el('input', { type: 'number', step: String(step), placeholder: automatic ? 'Auto' : '' });
    const write = (value: number | null) => Object.assign(target(state), { [key]: value });
    const show = () => {
      const value = target(state)[key] as number | null;
      input.value = value === null || Number.isNaN(value) ? '' : String(value);
    };
    input.addEventListener('input', () => {
      write(automatic && input.value === '' ? null : input.valueAsNumber);
      events.change();
    });
    input.addEventListener('change', () => {
      write(target(clampState(state))[key] as number | null);
      show();
      events.change();
    });
    const element = field(label, el('span', { className: 'measure' }, input, el('span', { className: 'unit' }, 'mm')));
    return { element, sync: () => { if (document.activeElement !== input) show(); } };
  }

  function select<T extends string>(label: string, options: () => Option<T>[], get: () => T, set: (value: T) => void): Control {
    const input = el('select');
    input.addEventListener('change', () => {
      set(input.value as T);
      events.change();
    });
    return {
      element: field(label, input),
      sync() {
        input.replaceChildren(...options().map(([value, text]) => el('option', { value }, text)));
        input.value = get();
      },
    };
  }

  function checkbox(label: string, get: () => boolean, set: (value: boolean) => void): Control {
    const input = el('input', { type: 'checkbox' });
    input.addEventListener('change', () => {
      set(input.checked);
      events.change();
    });
    return {
      element: el('label', { className: 'check' }, input, el('span', {}, label)),
      sync: () => { input.checked = get(); },
    };
  }

  function upload(label: string, accept: string, receive: (file: File) => void, note: () => string): Control {
    const input = el('input', { type: 'file', accept });
    const chosen = el('span', { className: 'chosen' });
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file) receive(file);
      input.value = '';
    });
    return {
      element: el('div', { className: 'upload' }, el('label', {}, input, label), chosen),
      sync: () => { chosen.textContent = note(); },
    };
  }

  function modePicker(): Control {
    const modes: Option<AppState['mode']>[] = [['plate', 'Plate'], ['letters', 'Letters only'], ['standalone', 'SVG only']];
    const inputs = modes.map(([value]) => el('input', { type: 'radio', name: 'mode', value }));
    inputs.forEach((input, i) => input.addEventListener('change', () => {
      state.mode = modes[i][0];
      events.change();
    }));
    const labels = inputs.map((input, i) => el('label', {}, input, el('span', {}, modes[i][1])));
    return {
      element: el('fieldset', { className: 'modes' }, el('legend', {}, 'What to print'), ...labels),
      sync: () => inputs.forEach((input) => { input.checked = input.value === state.mode; }),
    };
  }

  function nameField(): Control {
    const input = el('input', { type: 'text', className: 'name', spellcheck: false });
    input.addEventListener('input', () => {
      state.text.text = input.value;
      events.change();
    });
    return {
      element: field('Name', input),
      sync: () => { if (document.activeElement !== input) input.value = state.text.text; },
    };
  }

  const font = () => pickFont(sources.fonts, state);
  const styleOptions = () => STYLES.filter(([style]) => font().styles[style]);

  const decorationControls = (target: (s: AppState) => { decoration: Decoration | null }): Control[] => {
    const decoration = (s: AppState) => target(s).decoration!;
    return [
      select('Position', () => PLACES, () => decoration(state).place, (place) => { decoration(state).place = place; }),
      millimetres('Height', decoration, 'size', { step: 0.5 }),
      millimetres('Move sideways', decoration, 'dx'),
      millimetres('Move up or down', decoration, 'dy'),
    ];
  };

  const controls: Control[] = [
    modePicker(),
    group('Text', hasText, [
      nameField(),
      select(
        'Font',
        () => sources.fonts.map((entry) => [fontKey(entry), entry.family + FONT_SOURCES[entry.source]]),
        () => fontKey(font()),
        (key) => { state.fontFamily = key; },
      ),
      select('Style', styleOptions, () => pickStyle(font(), state.fontStyle), (style) => { state.fontStyle = style; }),
      upload('Upload font', '.ttf,.otf', events.fontFile, () => ''),
      millimetres('Text height', (s) => s.text, 'capHeight', { step: 0.5 }),
    ]),
    group('Plate', inPlate, [
      millimetres('Thickness', (s) => s.plate, 'thickness'),
      millimetres('Text raise', (s) => s.plate, 'raise'),
      millimetres('Padding', (s) => s.plate, 'padding'),
      when((s) => !svgOutline(s), millimetres('Corner radius', (s) => s.plate, 'radius')),
      checkbox('Raised frame', () => state.plate.frame, (on) => { state.plate.frame = on; }),
      when((s) => s.plate.frame, millimetres('Frame width', (s) => s.plate, 'frameWidth')),
    ]),
    group('Ribbon hole', inPlate, [
      select('Position', () => ANCHORS, () => state.plate.hole, (hole) => { state.plate.hole = hole; }),
      when((s) => s.plate.hole !== 'none', millimetres('Diameter', (s) => s.plate, 'holeDiameter')),
    ]),
    group('Letters', inLetters, [
      millimetres('Thickness', (s) => s.letters, 'thickness'),
      checkbox('Backing behind the letters', () => state.letters.backing, (on) => { state.letters.backing = on; }),
      when((s) => s.letters.backing, millimetres('Backing margin', (s) => s.letters, 'backingGrow')),
      when((s) => s.letters.backing, millimetres('Backing thickness', (s) => s.letters, 'backingThickness')),
    ]),
    group('SVG', () => true, [
      upload('Upload SVG', '.svg,image/svg+xml', events.svgFile, () => sources.svgName ?? 'No file chosen'),
      when(inPlate, select(
        'Use it as',
        () => [['none', 'Not used'], ['decoration', 'Decoration'], ['outline', 'Plate shape']],
        () => state.svgRole,
        (role) => { state.svgRole = role; },
      )),
      when(inLetters, select(
        'Use it as',
        () => [['none', 'Not used'], ['decoration', 'Decoration']],
        () => (state.svgRole === 'decoration' ? 'decoration' : 'none'),
        (role) => { state.svgRole = role; },
      )),
      ...decorationControls((s) => s.plate).map((control) => when(plateDecorated, control)),
      ...decorationControls((s) => s.letters).map((control) => when(lettersDecorated, control)),
      when(svgOutline, millimetres('Plate width', (s) => s.plate, 'outlineWidth', { step: 1, automatic: true })),
      when(svgOutline, millimetres('Move text sideways', (s) => s.plate, 'textDx')),
      when(svgOutline, millimetres('Move text up or down', (s) => s.plate, 'textDy')),
      when(inStandalone, millimetres('Width', (s) => s.standalone, 'width', { step: 1 })),
      when(inStandalone, millimetres('Thickness', (s) => s.standalone, 'thickness')),
    ]),
    ...([[inLetters, 'letters'], [inStandalone, 'standalone']] as const).map(([test, mode]) => {
      const hasRing: Test = (s) => s[mode].ring !== 'none';
      return group('Ribbon ring', test, [
        select('Position', () => ANCHORS, () => state[mode].ring, (ring) => { state[mode].ring = ring; }),
        when(hasRing, millimetres('Hole diameter', (s) => s[mode], 'holeDiameter')),
        when(hasRing, millimetres('Ring wall', (s) => s[mode], 'ringWall')),
        when(
          (s) => inLetters(s) && s.letters.ring === 'left',
          millimetres('Move up or down', (s) => s.letters, 'ringDy'),
        ),
      ]);
    }),
    group('Strokes', hasText, [
      millimetres('Fill small gaps', (s) => s.text, 'fillGaps'),
      millimetres('Thicken strokes', (s) => s.text, 'thicken'),
      millimetres('Nozzle width', (s) => s.text, 'nozzle'),
    ]),
  ];

  root.append(...controls.map((control) => control.element));
  root.addEventListener('submit', (event) => event.preventDefault());
  const sync = () => controls.forEach((control) => control.sync());
  sync();
  return { sync };
}
