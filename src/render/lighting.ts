/** Screen-space lighting: a darkness layer with light holes, then additive colored glow. */
export interface Light { x: number; y: number; r: number; color: string; i: number }

export class Lighting {
  canvas = document.createElement('canvas');
  g = this.canvas.getContext('2d')!;
  scale = 0.5;

  resize(w: number, h: number) {
    this.canvas.width = Math.ceil(w * this.scale);
    this.canvas.height = Math.ceil(h * this.scale);
  }

  /**
   * @param dark 0..1 darkness strength
   * @param tint darkness colour [r,g,b]
   * @param toScreen world → screen transform
   */
  render(main: CanvasRenderingContext2D, lights: Light[], dark: number, tint: [number, number, number],
    toScreen: (x: number, y: number) => [number, number], zoom: number, w: number, h: number) {
    if (dark > 0.01) {
      const g = this.g, s = this.scale;
      g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, this.canvas.width, this.canvas.height);
      g.fillStyle = `rgba(${tint[0]},${tint[1]},${tint[2]},${dark})`;
      g.fillRect(0, 0, this.canvas.width, this.canvas.height);
      g.globalCompositeOperation = 'destination-out';
      for (const L of lights) {
        const [sx, sy] = toScreen(L.x, L.y);
        const r = L.r * zoom * s;
        const x = sx * s, y = sy * s;
        if (x < -r || y < -r || x > this.canvas.width + r || y > this.canvas.height + r) continue;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(0,0,0,${Math.min(1, L.i)})`);
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      main.drawImage(this.canvas, 0, 0, w, h);
    }
    // colored bloom
    main.save();
    main.globalCompositeOperation = 'lighter';
    const glowK = 0.18 + dark * 0.75;
    for (const L of lights) {
      const [x, y] = toScreen(L.x, L.y);
      const r = L.r * zoom * 0.7;
      if (x < -r || y < -r || x > w + r || y > h + r) continue;
      const gr = main.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, L.color + (0.32 * glowK * L.i) + ')');
      gr.addColorStop(1, L.color + '0)');
      main.fillStyle = gr;
      main.fillRect(x - r, y - r, r * 2, r * 2);
    }
    main.restore();
  }
}
