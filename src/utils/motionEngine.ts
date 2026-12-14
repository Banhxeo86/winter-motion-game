// Real-time Webcam Motion Detection Engine (Frame Differencing + Centroid + Grid + Multi-Player Zones)
// Works 100% offline with zero external ML model downloads for instant smartboard response.

export interface ZoneMotion {
  /** Normalized horizontal center of motion WITHIN this zone (0 = zone left, 1 = zone right) */
  x: number;
  /** Normalized vertical center of motion (0 = top, 1 = bottom) */
  y: number;
  /** Motion intensity in this zone (0..1) */
  intensity: number;
  /** True when a sudden upward motion burst is detected in this zone */
  jumpTriggered: boolean;
  /** True when crouching/lower-body motion is detected in this zone */
  duckActive: boolean;
}

export interface MotionFrame {
  /** Normalized horizontal center of motion (0 = left, 1 = right), smoothed */
  x: number;
  /** Normalized vertical center of motion (0 = top, 1 = bottom), smoothed */
  y: number;
  /** Overall motion intensity (0..1) */
  intensity: number;
  /** True when a sudden upward/upper-body motion burst is detected */
  jumpTriggered: boolean;
  /** True when body/motion is concentrated in lower region or sudden drop */
  duckActive: boolean;
  /** Grid of motion intensities (cols x rows), values 0..1 */
  grid: Float32Array;
  cols: number;
  rows: number;
  /** Per-player vertical zone motion (length = requested zoneCount, 1..4) */
  zones: ZoneMotion[];
}

export const PLAYER_COLORS = [
  { name: '1번', emoji: '🔵', primary: '#2563eb', light: '#dbeafe', badge: 'rgba(37, 99, 235, 0.9)' },
  { name: '2번', emoji: '🔴', primary: '#dc2626', light: '#fee2e2', badge: 'rgba(220, 38, 38, 0.9)' },
  { name: '3번', emoji: '🟢', primary: '#16a34a', light: '#dcfce7', badge: 'rgba(22, 163, 74, 0.9)' },
  { name: '4번', emoji: '🟡', primary: '#d97706', light: '#fef3c7', badge: 'rgba(217, 119, 6, 0.9)' },
];

export class MotionEngine {
  public video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private prevData: Uint8ClampedArray | null = null;
  private readonly width = 160;
  private readonly height = 90;
  public readonly cols = 32;
  public readonly rows = 18;
  private grid: Float32Array;

  private smoothX = 0.5;
  private smoothY = 0.5;
  private prevSmoothY = 0.5;
  private prevTopIntensity = 0;
  private lastJumpTime = 0;

  // Per-zone state (supports up to 4 simultaneous players)
  private zSmoothX = [0.5, 0.5, 0.5, 0.5];
  private zSmoothY = [0.5, 0.5, 0.5, 0.5];
  private zPrevSmoothY = [0.5, 0.5, 0.5, 0.5];
  private zPrevTop = [0, 0, 0, 0];
  private zLastJump = [0, 0, 0, 0];

  public sensitivity = 28; // Pixel diff threshold (lower = more sensitive)
  public mirrored = false;
  public flipY = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    const context = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Could not create 2D context for MotionEngine');
    this.ctx = context;
    this.grid = new Float32Array(this.cols * this.rows);
  }

  attachVideo(video: HTMLVideoElement | null) {
    this.video = video;
    this.prevData = null;
  }

  reset() {
    this.prevData = null;
    this.smoothX = 0.5;
    this.smoothY = 0.5;
    this.prevSmoothY = 0.5;
    this.zSmoothX.fill(0.5);
    this.zSmoothY.fill(0.5);
    this.zPrevSmoothY.fill(0.5);
    this.zPrevTop.fill(0);
    this.zLastJump.fill(0);
    this.grid.fill(0);
  }

  process(zoneCount = 1): MotionFrame {
    const count = Math.max(1, Math.min(4, zoneCount));
    const emptyZones: ZoneMotion[] = Array.from({ length: count }, (_, i) => ({
      x: this.zSmoothX[i],
      y: this.zSmoothY[i],
      intensity: 0,
      jumpTriggered: false,
      duckActive: false,
    }));

    const empty: MotionFrame = {
      x: this.smoothX,
      y: this.smoothY,
      intensity: 0,
      jumpTriggered: false,
      duckActive: false,
      grid: this.grid,
      cols: this.cols,
      rows: this.rows,
      zones: emptyZones,
    };

    if (!this.video || this.video.readyState < 2 || this.video.videoWidth === 0) {
      return empty;
    }

    this.ctx.save();
    this.ctx.translate(this.mirrored ? this.width : 0, this.flipY ? this.height : 0);
    this.ctx.scale(this.mirrored ? -1 : 1, this.flipY ? -1 : 1);
    this.ctx.drawImage(this.video, 0, 0, this.width, this.height);
    this.ctx.restore();

    const frame = this.ctx.getImageData(0, 0, this.width, this.height).data;
    if (!this.prevData) {
      this.prevData = new Uint8ClampedArray(frame);
      return empty;
    }

    this.grid.fill(0);
    const cellW = this.width / this.cols;
    const cellH = this.height / this.rows;
    const pixelsPerCell = cellW * cellH;
    const zoneW = this.width / count;

    let sumX = 0;
    let sumY = 0;
    let activePixels = 0;
    let topActive = 0;
    let bottomActive = 0;

    const zSumX = [0, 0, 0, 0];
    const zSumY = [0, 0, 0, 0];
    const zActive = [0, 0, 0, 0];
    const zTop = [0, 0, 0, 0];
    const zBottom = [0, 0, 0, 0];

    for (let y = 0; y < this.height; y++) {
      const rowOffset = y * this.width;
      const gy = Math.min(this.rows - 1, Math.floor(y / cellH));
      const isTop = y < this.height * 0.35;
      const isBottom = y > this.height * 0.62;

      for (let x = 0; x < this.width; x++) {
        const idx = (rowOffset + x) * 4;
        const dr = Math.abs(frame[idx] - this.prevData[idx]);
        const dg = Math.abs(frame[idx + 1] - this.prevData[idx + 1]);
        const db = Math.abs(frame[idx + 2] - this.prevData[idx + 2]);
        const diff = (dr + dg + db) / 3;

        if (diff > this.sensitivity) {
          activePixels++;
          sumX += x;
          sumY += y;

          const gx = Math.min(this.cols - 1, Math.floor(x / cellW));
          this.grid[gy * this.cols + gx] += 1 / pixelsPerCell;

          if (isTop) topActive++;
          if (isBottom) bottomActive++;

          const zi = Math.min(count - 1, Math.floor(x / zoneW));
          zActive[zi]++;
          zSumX[zi] += x - zi * zoneW;
          zSumY[zi] += y;
          if (isTop) zTop[zi]++;
          if (isBottom) zBottom[zi]++;
        }
      }
    }

    this.prevData.set(frame);

    const totalPixels = this.width * this.height;
    const intensity = Math.min(1, activePixels / (totalPixels * 0.25));

    if (activePixels > 30) {
      const targetX = sumX / activePixels / this.width;
      const targetY = sumY / activePixels / this.height;
      this.prevSmoothY = this.smoothY;
      this.smoothX = this.smoothX * 0.7 + targetX * 0.3;
      this.smoothY = this.smoothY * 0.7 + targetY * 0.3;
    }

    const topIntensity = topActive / (totalPixels * 0.35);
    const now = performance.now();
    const upwardCentroidShift = this.prevSmoothY - this.smoothY;
    const jumpTriggered =
      ((topIntensity > 0.06 && topIntensity - this.prevTopIntensity > 0.025) ||
        (activePixels > 45 && upwardCentroidShift > 0.055 && this.smoothY < 0.45)) &&
      now - this.lastJumpTime > 600;

    if (jumpTriggered) {
      this.lastJumpTime = now;
    }
    this.prevTopIntensity = topIntensity;

    const bottomIntensity = bottomActive / (totalPixels * 0.38);
    const duckActive =
      (activePixels > 50 && this.smoothY > 0.62) ||
      (bottomIntensity > 0.08 && topIntensity < 0.03);

    // Compute per-zone motion
    const zoneTotalPixels = totalPixels / count;
    const minZonePixels = Math.max(12, Math.floor(30 / count));
    const zones: ZoneMotion[] = [];

    for (let i = 0; i < count; i++) {
      const zInt = Math.min(1, zActive[i] / (zoneTotalPixels * 0.25));
      if (zActive[i] > minZonePixels) {
        const tx = zSumX[i] / zActive[i] / zoneW;
        const ty = zSumY[i] / zActive[i] / this.height;
        this.zPrevSmoothY[i] = this.zSmoothY[i];
        this.zSmoothX[i] = this.zSmoothX[i] * 0.68 + tx * 0.32;
        this.zSmoothY[i] = this.zSmoothY[i] * 0.68 + ty * 0.32;
      }

      const zTopInt = zTop[i] / (zoneTotalPixels * 0.35);
      const zUpShift = this.zPrevSmoothY[i] - this.zSmoothY[i];
      const zJump =
        ((zTopInt > 0.06 && zTopInt - this.zPrevTop[i] > 0.025) ||
          (zActive[i] > minZonePixels + 8 && zUpShift > 0.055 && this.zSmoothY[i] < 0.45)) &&
        now - this.zLastJump[i] > 600;

      if (zJump) this.zLastJump[i] = now;
      this.zPrevTop[i] = zTopInt;

      const zBotInt = zBottom[i] / (zoneTotalPixels * 0.38);
      const zDuck =
        (zActive[i] > minZonePixels + 10 && this.zSmoothY[i] > 0.62) ||
        (zBotInt > 0.08 && zTopInt < 0.03);

      zones.push({
        x: this.zSmoothX[i],
        y: this.zSmoothY[i],
        intensity: zInt,
        jumpTriggered: zJump,
        duckActive: zDuck,
      });
    }

    return {
      x: this.smoothX,
      y: this.smoothY,
      intensity,
      jumpTriggered,
      duckActive,
      grid: this.grid,
      cols: this.cols,
      rows: this.rows,
      zones,
    };
  }
}
