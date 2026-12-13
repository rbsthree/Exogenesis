import type { Action, Settings } from '../core/settings';

export class Input {
  down = new Set<string>();
  pressed = new Set<string>();
  mouse = { x: 0, y: 0, down: false, clicked: false, right: false, wheel: 0, overUI: false };
  gp = { x: 0, y: 0, a: false, aPressed: false, x_: false, xPressed: false, b: false };
  private gpPrevA = false; private gpPrevX = false;
  /** Swallow the next key (used by key-rebinding UI). */
  capture: ((code: string) => void) | null = null;

  constructor(private canvas: HTMLCanvasElement, private settings: () => Settings) {
    window.addEventListener('keydown', (e) => {
      if (this.capture) { e.preventDefault(); const c = this.capture; this.capture = null; c(e.code); return; }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
    canvas.addEventListener('mousemove', (e) => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) { this.mouse.down = true; this.mouse.clicked = true; }
      if (e.button === 2) this.mouse.right = true;
    });
    window.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse.down = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => { this.mouse.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
  }

  is(a: Action): boolean { return this.settings().keys[a].some((k) => this.down.has(k)); }
  hit(a: Action): boolean { return this.settings().keys[a].some((k) => this.pressed.has(k)); }
  key(code: string): boolean { return this.pressed.has(code); }

  axis(): [number, number] {
    let x = (this.is('right') ? 1 : 0) - (this.is('left') ? 1 : 0);
    let y = (this.is('down') ? 1 : 0) - (this.is('up') ? 1 : 0);
    if (Math.abs(this.gp.x) > 0.2 || Math.abs(this.gp.y) > 0.2) { x = this.gp.x; y = this.gp.y; }
    return [x, y];
  }

  pollGamepad() {
    const pads = navigator.getGamepads?.() ?? [];
    const p = pads.find((q) => q);
    if (!p) return;
    this.gp.x = p.axes[0] ?? 0; this.gp.y = p.axes[1] ?? 0;
    const a = !!p.buttons[0]?.pressed, x = !!p.buttons[2]?.pressed;
    this.gp.a = a; this.gp.aPressed = a && !this.gpPrevA; this.gpPrevA = a;
    this.gp.x_ = x; this.gp.xPressed = x && !this.gpPrevX; this.gpPrevX = x;
    this.gp.b = !!p.buttons[1]?.pressed;
  }

  endFrame() {
    this.pressed.clear();
    this.mouse.clicked = false;
    this.mouse.right = false;
    this.mouse.wheel = 0;
    this.gp.aPressed = false; this.gp.xPressed = false;
  }
}
