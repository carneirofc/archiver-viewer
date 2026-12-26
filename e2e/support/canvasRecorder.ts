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
  texts: DrawnText[];
  lines: DrawnLine[];
}

declare global {
  interface Window {
    canvasDrawing: CanvasDrawing;
  }
}

export function recordCanvasDrawing(): void {
  const prototype = CanvasRenderingContext2D.prototype;
  const { beginPath, clearRect, fillText, lineTo, stroke } = prototype;
  let vertices = 0;
  window.canvasDrawing = { texts: [], lines: [] };

  prototype.clearRect = function (x, y, width, height) {
    const clearsEverything = x <= 0 && y <= 0 && width >= this.canvas.width && height >= this.canvas.height;
    if (clearsEverything) {
      window.canvasDrawing = { texts: [], lines: [] };
    }
    clearRect.call(this, x, y, width, height);
  };
  prototype.fillText = function (text, x, y, maxWidth) {
    const position = this.getTransform().transformPoint({ x, y });
    const isInsideCanvas =
      position.x >= 0 && position.x <= this.canvas.width && position.y >= 0 && position.y <= this.canvas.height;
    if (isInsideCanvas && this.globalAlpha > 0) {
      window.canvasDrawing.texts.push({ text: String(text), x: position.x, y: position.y });
    }
    if (maxWidth === undefined) {
      fillText.call(this, text, x, y);
    } else {
      fillText.call(this, text, x, y, maxWidth);
    }
  };
  prototype.beginPath = function () {
    vertices = 0;
    beginPath.call(this);
  };
  prototype.lineTo = function (x, y) {
    vertices++;
    lineTo.call(this, x, y);
  };
  prototype.stroke = function (...path: [] | [Path2D]) {
    window.canvasDrawing.lines.push({ color: String(this.strokeStyle), vertices });
    (stroke as (...path: [] | [Path2D]) => void).apply(this, path);
  };
}
