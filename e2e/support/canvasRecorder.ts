export interface DrawnText {
  text: string;
  x: number;
  y: number;
}

interface DrawnLine {
  color: string;
  vertices: number;
}

export interface CanvasDrawing {
  layer: string;
  texts: DrawnText[];
  lines: DrawnLine[];
}

declare global {
  interface Window {
    canvasDrawings: () => CanvasDrawing[];
  }
}

export function recordCanvasDrawing(): void {
  const drawings = new Map<HTMLCanvasElement, Omit<CanvasDrawing, "layer">>();
  const pathVertices = new WeakMap<Path2D, number>();
  let vertices = 0;
  window.canvasDrawings = () =>
    [...drawings]
      .filter(([canvas]) => canvas.isConnected)
      .map(([canvas, drawing]) => ({ layer: canvas.className, ...drawing }));

  const drawingOn = (canvas: HTMLCanvasElement): Omit<CanvasDrawing, "layer"> => {
    const drawing = drawings.get(canvas) ?? { texts: [], lines: [] };
    drawings.set(canvas, drawing);
    return drawing;
  };

  const decorate = <Target, Name extends keyof Target>(
    target: Target,
    name: Name,
    decorated: (original: Target[Name]) => Target[Name]
  ): void => {
    target[name] = decorated(target[name]);
  };
  const context = CanvasRenderingContext2D.prototype;

  decorate(
    context,
    "clearRect",
    (clearRect) =>
      function (this: CanvasRenderingContext2D, x, y, width, height) {
        const clearsEverything = x <= 0 && y <= 0 && width >= this.canvas.width && height >= this.canvas.height;
        if (clearsEverything) {
          drawings.delete(this.canvas);
        }
        clearRect.call(this, x, y, width, height);
      }
  );
  decorate(
    context,
    "fillText",
    (fillText) =>
      function (this: CanvasRenderingContext2D, text, x, y, maxWidth) {
        const position = this.getTransform().transformPoint({ x, y });
        const isInsideCanvas =
          position.x >= 0 && position.x <= this.canvas.width && position.y >= 0 && position.y <= this.canvas.height;
        if (isInsideCanvas && this.globalAlpha > 0) {
          drawingOn(this.canvas).texts.push({ text: String(text), x: position.x, y: position.y });
        }
        Reflect.apply(fillText, this, maxWidth === undefined ? [text, x, y] : [text, x, y, maxWidth]);
      }
  );
  decorate(
    context,
    "beginPath",
    (beginPath) =>
      function (this: CanvasRenderingContext2D) {
        vertices = 0;
        beginPath.call(this);
      }
  );
  decorate(
    context,
    "lineTo",
    (lineTo) =>
      function (this: CanvasRenderingContext2D, x, y) {
        vertices++;
        lineTo.call(this, x, y);
      }
  );
  decorate(
    Path2D.prototype,
    "lineTo",
    (lineTo) =>
      function (this: Path2D, x, y) {
        pathVertices.set(this, (pathVertices.get(this) ?? 0) + 1);
        lineTo.call(this, x, y);
      }
  );
  decorate(
    context,
    "stroke",
    (stroke) =>
      function (this: CanvasRenderingContext2D, path?: Path2D) {
        drawingOn(this.canvas).lines.push({
          color: String(this.strokeStyle),
          vertices: path === undefined ? vertices : (pathVertices.get(path) ?? 0),
        });
        Reflect.apply(stroke, this, path === undefined ? [] : [path]);
      }
  );
}
