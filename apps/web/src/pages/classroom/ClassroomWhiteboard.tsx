import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { Eraser, PenTool, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export interface WhiteboardStroke {
  id: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  color: string;
  width: number;
}

interface ClassroomWhiteboardProps {
  strokes: WhiteboardStroke[];
  onAddStroke: (stroke: WhiteboardStroke) => void;
  onClearBoard: () => void;
  transportLabel: string;
}

const PEN_COLORS = [
  { id: 'emerald', label: 'Xanh ngọc', hex: '#059669' },
  { id: 'rose', label: 'Đỏ sửa lỗi', hex: '#e11d48' },
  { id: 'amber', label: 'Vàng nhấn', hex: '#d97706' },
  { id: 'ink', label: 'Đen', hex: '#18181b' },
];

export function ClassroomWhiteboard({
  strokes,
  onAddStroke,
  onClearBoard,
  transportLabel,
}: ClassroomWhiteboardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const [penColor, setPenColor] = useState(PEN_COLORS[0].hex);
  const [eraserMode, setEraserMode] = useState(false);

  const drawSegment = useCallback((ctx: CanvasRenderingContext2D, s: WhiteboardStroke) => {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    ctx.beginPath();
    ctx.moveTo(s.x0 * w, s.y0 * h);
    ctx.lineTo(s.x1 * w, s.y1 * h);
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle lined grid for English writing / IPA annotation
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 1;
    for (let y = 32; y < canvas.height; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    for (const stroke of strokes) {
      drawSegment(ctx, stroke);
    }
  }, [strokes, drawSegment]);

  const toNormalizedCoords = (e: PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    lastPointRef.current = toNormalizedCoords(e);
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPointRef.current) return;
    const nextPoint = toNormalizedCoords(e);
    const stroke: WhiteboardStroke = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      x0: lastPointRef.current.x,
      y0: lastPointRef.current.y,
      x1: nextPoint.x,
      y1: nextPoint.y,
      color: eraserMode ? '#ffffff' : penColor,
      width: eraserMode ? 14 : 2.5,
    };
    lastPointRef.current = nextPoint;
    onAddStroke(stroke);
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPointRef.current = null;
  };

  return (
    <div className="flex flex-col h-full gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {PEN_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setEraserMode(false);
                setPenColor(c.hex);
              }}
              aria-label={c.label}
              title={c.label}
              className={`h-6 w-6 rounded-full border-2 cursor-pointer ui-transition ${
                !eraserMode && penColor === c.hex ? 'border-ink scale-110' : 'border-transparent'
              }`}
              style={{ backgroundColor: c.hex }}
            />
          ))}
          <button
            type="button"
            onClick={() => setEraserMode((v) => !v)}
            className={`ml-1 px-2.5 py-1 rounded-[6px] text-xs font-medium flex items-center gap-1 cursor-pointer border ${
              eraserMode
                ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                : 'bg-[var(--surface-elevated)] text-[var(--text-secondary)] border-[var(--border)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Eraser className="h-3 w-3" />
            <span>Tẩy</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono text-[var(--text-muted)] flex items-center gap-1">
            <PenTool className="h-3 w-3 text-[var(--accent-text)]" />
            <span>{transportLabel}</span>
          </span>
          <Button variant="secondary" size="sm" onClick={onClearBoard}>
            <Trash2 className="h-3.5 w-3.5" />
            <span>Xoá bảng</span>
          </Button>
        </div>
      </div>

      <div className="flex-1 min-h-[260px] rounded-[8px] overflow-hidden border border-[var(--border)] bg-white">
        <canvas
          ref={canvasRef}
          width={560}
          height={340}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full h-full touch-none cursor-crosshair block"
        />
      </div>
      <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
        Vẽ trực tiếp ký hiệu IPA, gạch chân lỗi câu hoặc ghi chú tức thời — đồng bộ thẳng giữa Giảng viên và Học viên.
      </p>
    </div>
  );
}
