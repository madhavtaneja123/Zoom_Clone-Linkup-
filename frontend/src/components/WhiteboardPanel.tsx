"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface WhiteboardStroke {
  id: string;
  tool: "pen" | "eraser";
  color: string;
  width: number;
  points: [number, number][];
}

interface WhiteboardPanelProps {
  strokes: WhiteboardStroke[];
  canEdit: boolean;
  onSendStrokes: (strokes: WhiteboardStroke[]) => void;
  onUndo: () => void;
  onClear: () => void;
  onClose: () => void;
}

const PEN_COLORS = [
  { label: "White", value: "#ffffff" },
  { label: "Sky", value: "#38bdf8" },
  { label: "Emerald", value: "#34d399" },
  { label: "Amber", value: "#fbbf24" },
  { label: "Rose", value: "#fb7185" },
] as const;

const PEN_WIDTHS = [2, 4, 8, 14] as const;
const BATCH_INTERVAL_MS = 40;
const LOGICAL_WIDTH = 1600;
const LOGICAL_HEIGHT = 900;
const LOGICAL_ASPECT = LOGICAL_WIDTH / LOGICAL_HEIGHT;

function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: WhiteboardStroke
) {
  if (stroke.points.length === 0) return;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const scaledWidth = Math.max(1, (stroke.width * LOGICAL_WIDTH) / 960);
  ctx.lineWidth = stroke.tool === "eraser" ? scaledWidth * 2.2 : scaledWidth;

  if (stroke.tool === "eraser") {
    ctx.globalCompositeOperation = "destination-out";
    ctx.strokeStyle = "rgba(0,0,0,1)";
    ctx.fillStyle = "rgba(0,0,0,1)";
  } else {
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
  }

  if (stroke.points.length === 1) {
    const [nx, ny] = stroke.points[0];
    ctx.beginPath();
    ctx.arc(
      nx * LOGICAL_WIDTH,
      ny * LOGICAL_HEIGHT,
      ctx.lineWidth / 2,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  const [startX, startY] = stroke.points[0];
  ctx.moveTo(startX * LOGICAL_WIDTH, startY * LOGICAL_HEIGHT);
  for (let i = 1; i < stroke.points.length; i += 1) {
    const [nx, ny] = stroke.points[i];
    ctx.lineTo(nx * LOGICAL_WIDTH, ny * LOGICAL_HEIGHT);
  }
  ctx.stroke();
  ctx.restore();
}

export function WhiteboardPanel({
  strokes,
  canEdit,
  onSendStrokes,
  onUndo,
  onClear,
  onClose,
}: WhiteboardPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [tool, setTool] = useState<"pen" | "eraser">("pen");
  const [color, setColor] = useState<string>(PEN_COLORS[0].value);
  const [penWidth, setPenWidth] = useState<number>(4);

  const activeStrokeRef = useRef<WhiteboardStroke | null>(null);
  const pendingPointsRef = useRef<[number, number][]>([]);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const scaleX = canvas.width / LOGICAL_WIDTH;
    const scaleY = canvas.height / LOGICAL_HEIGHT;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

    for (const stroke of strokes) {
      drawStroke(ctx, stroke);
    }
    if (activeStrokeRef.current) {
      drawStroke(ctx, activeStrokeRef.current);
    }
    ctx.restore();
  }, [strokes]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      let boardW = rect.width;
      let boardH = boardW / LOGICAL_ASPECT;
      if (boardH > rect.height) {
        boardH = rect.height;
        boardW = boardH * LOGICAL_ASPECT;
      }

      const cssW = Math.max(1, Math.floor(boardW));
      const cssH = Math.max(1, Math.floor(boardH));
      const dpr = window.devicePixelRatio || 1;

      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      renderCanvas();
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    window.addEventListener("resize", resize);
    window.addEventListener("orientationchange", resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("orientationchange", resize);
    };
  }, [renderCanvas]);

  useEffect(() => {
    renderCanvas();
  }, [renderCanvas]);

  const flushBatch = useCallback(() => {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const active = activeStrokeRef.current;
    if (!active || pendingPointsRef.current.length === 0) return;
    const points = pendingPointsRef.current.splice(0);
    onSendStrokes([
      {
        id: active.id,
        tool: active.tool,
        color: active.color,
        width: active.width,
        points,
      },
    ]);
  }, [onSendStrokes]);

  useEffect(() => {
    return () => {
      if (flushTimerRef.current) {
        clearTimeout(flushTimerRef.current);
      }
    };
  }, []);

  const getNormalizedPoint = (
    e: React.PointerEvent<HTMLCanvasElement>
  ): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return [Number(x.toFixed(5)), Number(y.toFixed(5))];
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canEdit) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormalizedPoint(e);
    const id =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    activeStrokeRef.current = {
      id,
      tool,
      color,
      width: penWidth,
      points: [pt],
    };
    pendingPointsRef.current = [pt];
    renderCanvas();

    if (!flushTimerRef.current) {
      flushTimerRef.current = setTimeout(flushBatch, BATCH_INTERVAL_MS);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canEdit || !activeStrokeRef.current) return;
    const pt = getNormalizedPoint(e);
    activeStrokeRef.current.points.push(pt);
    pendingPointsRef.current.push(pt);
    renderCanvas();

    if (!flushTimerRef.current) {
      flushTimerRef.current = setTimeout(flushBatch, BATCH_INTERVAL_MS);
    }
  };

  const finishStroke = () => {
    if (!activeStrokeRef.current) return;
    flushBatch();
    activeStrokeRef.current = null;
  };

  return (
    <div className="shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-black/80">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-sky-200">Whiteboard</span>
          {!canEdit && (
            <span className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-medium text-white/70">
              View only
            </span>
          )}
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-white/10 p-1">
              <button
                type="button"
                onClick={() => setTool("pen")}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                  tool === "pen"
                    ? "bg-brand-blue text-white"
                    : "text-white/75 hover:text-white"
                }`}
              >
                Pen
              </button>
              <button
                type="button"
                onClick={() => setTool("eraser")}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                  tool === "eraser"
                    ? "bg-brand-blue text-white"
                    : "text-white/75 hover:text-white"
                }`}
              >
                Eraser
              </button>
            </div>

            <div className="flex items-center gap-1">
              {PEN_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  aria-label={`Color ${c.label}`}
                  onClick={() => {
                    setColor(c.value);
                    setTool("pen");
                  }}
                  style={{ backgroundColor: c.value }}
                  className={`h-4 w-4 rounded-full border transition-transform ${
                    tool === "pen" && color === c.value
                      ? "scale-110 border-white ring-2 ring-brand-blue"
                      : "border-white/30"
                  }`}
                />
              ))}
            </div>

            <div className="flex items-center gap-1">
              {PEN_WIDTHS.map((w) => (
                <button
                  key={w}
                  type="button"
                  aria-label={`Width ${w}`}
                  onClick={() => setPenWidth(w)}
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                    penWidth === w
                      ? "bg-white/25 text-white"
                      : "bg-white/5 text-white/65 hover:text-white"
                  }`}
                >
                  {w}px
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onUndo}
              disabled={strokes.length === 0}
              className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20 disabled:opacity-40"
            >
              Undo
            </button>
            <button
              type="button"
              onClick={onClear}
              disabled={strokes.length === 0}
              className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20 disabled:opacity-40"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
            >
              Close
            </button>
          </div>
        )}
      </div>

      <div
        ref={containerRef}
        className="relative flex h-[46vh] min-h-[220px] max-h-[65vh] w-full items-center justify-center overflow-hidden bg-black"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className={`block touch-none bg-slate-950 ${
            canEdit ? "cursor-crosshair" : "pointer-events-none"
          }`}
        />
      </div>
    </div>
  );
}
