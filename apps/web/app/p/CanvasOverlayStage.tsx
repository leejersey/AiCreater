'use client';
// Interactive 16:9 canvas transform gizmo laid directly over RemotionPreview: click any visible overlay to select it,
// drag to reposition (with center-line magnetic snap guides), drag corner handles to scale, or drag the top handle to
// rotate. If the overlay uses keyframes, transforms update/insert the keyframe at the current playhead frame.
import React, {useRef, useState} from 'react';
import {evaluateOverlay, upsertOverlayKeyframe, type OverlayItem} from '../../lib/timeline';

type Guides = {vCenter: boolean; hCenter: boolean};

export function CanvasOverlayStage({
  overlays,
  frame,
  selectedId,
  disabled,
  showOverlays,
  onSelect,
  onLivePreview,
  onCommit,
}: {
  overlays: OverlayItem[];
  frame: number;
  selectedId: string | null;
  disabled: boolean;
  showOverlays: boolean;
  onSelect: (id: string | null) => void;
  onLivePreview: (item: OverlayItem | null) => void;
  onCommit: (item: OverlayItem) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [guides, setGuides] = useState<Guides>({vCenter: false, hCenter: false});

  if (!showOverlays) return null;
  const visible = overlays.filter(o => o.kind !== 'sfx' && frame >= o.from && frame < o.from + o.duration);
  if (!visible.length) return null;

  const applyTransform = (item: OverlayItem, patch: {x?: number; y?: number; scale?: number; rotation?: number}): OverlayItem => {
    const localFrame = Math.max(0, Math.min(item.duration - 1, frame - item.from));
    if (item.keyframes?.length) {
      return upsertOverlayKeyframe(item, localFrame, patch);
    }
    return {
      ...item,
      ...(patch.x !== undefined ? {x: Math.round(patch.x * 10) / 10} : {}),
      ...(patch.y !== undefined ? {y: Math.round(patch.y * 10) / 10} : {}),
      ...(patch.scale !== undefined ? {scale: Math.round(patch.scale * 100) / 100} : {}),
      ...(patch.rotation !== undefined ? {rotation: Math.round(patch.rotation * 10) / 10} : {}),
    };
  };

  const startMove = (e: React.PointerEvent, item: OverlayItem) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect(item.id);
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const ev0 = evaluateOverlay(item, frame - item.from).base;
    const startX = e.clientX;
    const startY = e.clientY;
    let latest = item;

    const move = (pe: PointerEvent) => {
      const dxPct = ((pe.clientX - startX) / rect.width) * 100;
      const dyPct = ((pe.clientY - startY) / rect.height) * 100;
      let nx = Math.max(2, Math.min(98, ev0.x + dxPct));
      let ny = Math.max(2, Math.min(98, ev0.y + dyPct));
      const snapV = !pe.altKey && Math.abs(nx - 50) < 1.8;
      const snapH = !pe.altKey && Math.abs(ny - 50) < 1.8;
      if (snapV) nx = 50;
      if (snapH) ny = 50;
      setGuides({vCenter: snapV, hCenter: snapH});
      latest = applyTransform(item, {x: nx, y: ny});
      onLivePreview(latest);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setGuides({vCenter: false, hCenter: false});
      onLivePreview(null);
      if (latest !== item) onCommit(latest);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const startScale = (e: React.PointerEvent, item: OverlayItem) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const ev0 = evaluateOverlay(item, frame - item.from).base;
    const cx = rect.left + (ev0.x / 100) * rect.width;
    const cy = rect.top + (ev0.y / 100) * rect.height;
    const baseDist = Math.max(12, Math.hypot(e.clientX - cx, e.clientY - cy));
    let latest = item;

    const move = (pe: PointerEvent) => {
      const dist = Math.max(8, Math.hypot(pe.clientX - cx, pe.clientY - cy));
      const nextScale = Math.max(0.2, Math.min(3.5, ev0.scale * (dist / baseDist)));
      latest = applyTransform(item, {scale: nextScale});
      onLivePreview(latest);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      onLivePreview(null);
      if (latest !== item) onCommit(latest);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const startRotate = (e: React.PointerEvent, item: OverlayItem) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const ev0 = evaluateOverlay(item, frame - item.from).base;
    const cx = rect.left + (ev0.x / 100) * rect.width;
    const cy = rect.top + (ev0.y / 100) * rect.height;
    const startAngle = Math.atan2(e.clientY - cy, e.clientX - cx);
    let latest = item;

    const move = (pe: PointerEvent) => {
      const angle = Math.atan2(pe.clientY - cy, pe.clientX - cx);
      let deg = ev0.rotation + ((angle - startAngle) * 180) / Math.PI;
      // Gentle snap to 0 / +-90 / +-180 when close
      for (const target of [-180, -90, 0, 90, 180]) {
        if (!pe.altKey && Math.abs(deg - target) < 4) {
          deg = target;
          break;
        }
      }
      deg = Math.max(-360, Math.min(360, deg));
      latest = applyTransform(item, {rotation: deg});
      onLivePreview(latest);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      onLivePreview(null);
      if (latest !== item) onCommit(latest);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="canvas-gizmo-layer" ref={stageRef} aria-label="画布叠加交互层">
      {guides.vCenter && <div className="canvas-guide v" />}
      {guides.hCenter && <div className="canvas-guide h" />}
      {visible.map(item => {
        const ev = evaluateOverlay(item, frame - item.from);
        const isSel = item.id === selectedId;
        const heightPct = item.height ?? (item.kind === 'text' ? 12 : item.kind === 'image' ? 26 : 18);
        return (
          <div
            key={item.id}
            className={`canvas-box${isSel ? ' is-selected' : ''}`}
            style={{
              left: `${ev.x}%`,
              top: `${ev.y}%`,
              width: `${item.width}%`,
              height: `${heightPct}%`,
              transform: `translate(-50%, -50%) rotate(${ev.rotation}deg) scale(${ev.scale})`,
            }}
            onPointerDown={e => startMove(e, item)}
            title={`拖动移动「${item.text || item.file || item.kind}」`}
          >
            {isSel && (
              <>
                <div className="canvas-rotate-stem" />
                <button
                  type="button"
                  className="canvas-handle rotate"
                  aria-label="旋转叠加元素"
                  title="拖动旋转（按住 Alt 取消角度吸附）"
                  onPointerDown={e => startRotate(e, item)}
                />
                <button type="button" className="canvas-handle nw" aria-label="缩放左上角" onPointerDown={e => startScale(e, item)} />
                <button type="button" className="canvas-handle ne" aria-label="缩放右上角" onPointerDown={e => startScale(e, item)} />
                <button type="button" className="canvas-handle sw" aria-label="缩放左下角" onPointerDown={e => startScale(e, item)} />
                <button type="button" className="canvas-handle se" aria-label="缩放右下角" onPointerDown={e => startScale(e, item)} />
                <span className="canvas-coords">
                  {Math.round(ev.x)}%, {Math.round(ev.y)}% · {Math.round(ev.scale * 100)}%
                  {Math.abs(ev.rotation) > 0.5 ? ` · ${Math.round(ev.rotation)}°` : ''}
                </span>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
