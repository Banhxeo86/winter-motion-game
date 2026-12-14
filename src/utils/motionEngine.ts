// Real-time Webcam Motion Detection Engine (Frame Differencing + Centroid + Grid)
// Works 100% offline with zero external ML model downloads for instant smartboard response.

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
  /** Left-half vs Right-half motion intensity for 2-player battles */
  leftIntensity: number;
  rightIntensity: number;
}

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
    this.grid.fill(0);
  }

  process(): MotionFrame {
    const empty: MotionFrame = {
      x: this.smoothX,
      y: this.smoothY,
      intensity: 0,
      jumpTriggered: false,
      duckActive: false,
      grid: this.grid,
      cols: this.cols,
      rows: this.rows,
      leftIntensity: 0,
      rightIntensity: 0,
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

    let sumX = 0;
    let sumY = 0;
    let activePixels = 0;
    let topActive = 0;
    let bottomActive = 0;
    let leftActive = 0;
    let rightActive = 0;

    for (let y = 0; y < this.height; y++) {
      const rowOffset = y * this.width;
      const gy = Math.min(this.rows - 1, Math.floor(y / cellH));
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

          if (y < this.height * 0.35) topActive++;
          if (y > this.height * 0.62) bottomActive++;
          if (x < this.width * 0.5) leftActive++;
          else rightActive++;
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
      // Smooth horizontally for stable character steering
      this.smoothX = this.smoothX * 0.7 + targetX * 0.3;
      this.smoothY = this.smoothY * 0.7 + targetY * 0.3;
    }

    const topIntensity = topActive / (totalPixels * 0.35);
    const now = performance.now();
    const upwardCentroidShift = this.prevSmoothY - this.smoothY;
    // Jump detection: sudden burst in upper 35% of camera frame OR sharp upward centroid shift
    const jumpTriggered =
      ((topIntensity > 0.06 && topIntensity - this.prevTopIntensity > 0.025) ||
        (activePixels > 45 && upwardCentroidShift > 0.055 && this.smoothY < 0.45)) &&
      now - this.lastJumpTime > 600;

    if (jumpTriggered) {
      this.lastJumpTime = now;
    }
    this.prevTopIntensity = topIntensity;

    // Duck detection: lower-frame motion or low center of mass
    const bottomIntensity = bottomActive / (totalPixels * 0.38);
    const duckActive =
      (activePixels > 50 && this.smoothY > 0.62) ||
      (bottomIntensity > 0.08 && topIntensity < 0.03);

    return {
      x: this.smoothX,
      y: this.smoothY,
      intensity,
      jumpTriggered,
      duckActive,
      grid: this.grid,
      cols: this.cols,
      rows: this.rows,
      leftIntensity: Math.min(1, leftActive / (totalPixels * 0.15)),
      rightIntensity: Math.min(1, rightActive / (totalPixels * 0.15)),
    };
  }
}
