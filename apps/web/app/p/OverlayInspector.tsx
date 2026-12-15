'use client';
// Compact inspector & keyframe bar for the currently selected overlay item (text sticker, callout/arrow, image, SFX).
import React, {useEffect, useState} from 'react';
import {
  evaluateOverlay,
  formatTimecode,
  removeOverlayKeyframe,
  upsertOverlayKeyframe,
  type CalloutShape,
  type OverlayEnter,
  type OverlayItem,
} from '../../lib/timeline';

const KIND_LABELS: Record<OverlayItem['kind'], string> = {
  text: '文字贴片',
  callout: '高亮标注',
  image: '贴图 / B-roll',
  sfx: '音效 SFX',
};

const SWATCHES = ['#f8fafc', '#38bdf8', '#facc15', '#34d399', '#fb7185', '#a78bfa'];

export function OverlayInspector({
  item,
  frame,
  disabled,
  canSplit,
  onChange,
  onSeek,
  onSplit,
  onDelete,
  onAskAgent,
  onClose,
}: {
  item: OverlayItem;
  frame: number;
  disabled: boolean;
  canSplit: boolean;
  onChange: (next: OverlayItem) => void;
  onSeek: (frame: number) => void;
  onSplit: () => void;
  onDelete: () => void;
  onAskAgent?: () => void;
  onClose: () => void;
}) {
  const [textDraft, setTextDraft] = useState(item.text ?? '');
  useEffect(() => {
    setTextDraft(item.text ?? '');
  }, [item.id, item.text]);

  const inside = frame >= item.from && frame < item.from + item.duration;
  const localFrame = Math.max(0, Math.min(item.duration - 1, frame - item.from));
  const ev = evaluateOverlay(item, localFrame).base;
  const kfs = item.keyframes ?? [];
  const hasKfHere = inside && kfs.some(k => k.frame === localFrame);

  const updateSpatial = (patch: {x?: number; y?: number; scale?: number; rotation?: number; opacity?: number}) => {
    if (item.keyframes?.length && inside) {
      onChange(upsertOverlayKeyframe(item, localFrame, patch));
    } else {
      onChange({...item, ...patch});
    }
  };

  const commitText = () => {
    if ((item.text ?? '') !== textDraft) onChange({...item, text: textDraft});
  };

  return (
    <div className="ov-inspector" role="region" aria-label="编辑叠加元素">
      <div className="ov-insp-head">
        <span className="ov-insp-badge">{KIND_LABELS[item.kind]}</span>
        <span className="ov-insp-range">
          {formatTimecode(item.from)} – {formatTimecode(item.from + item.duration)}
        </span>
        <div className="ov-insp-actions">
          {onAskAgent && (
            <button type="button" className="tl-chip-btn ed-ask-agent-chip" disabled={disabled} title="让左侧 Agent 修改此叠加项" onClick={onAskAgent}>
              ✦ 让 Agent 改
            </button>
          )}
          {canSplit && (
            <button type="button" className="tl-chip-btn" disabled={disabled} title="在播放头位置拆分为两段" onClick={onSplit}>
              拆分
            </button>
          )}
          <button type="button" className="tl-chip-btn is-danger" disabled={disabled} title="删除选中叠加项 (Delete)" onClick={onDelete}>
            删除
          </button>
          <button type="button" className="tl-icon-btn" aria-label="关闭叠加属性" onClick={onClose}>
            ×
          </button>
        </div>
      </div>

      {item.kind === 'sfx' ? (
        <div className="ov-insp-row">
          <span className="ov-insp-label">素材</span>
          <span className="hint">{item.file ?? '未绑定音频'}</span>
          <label className="ov-insp-slider">
            音量
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={item.volume ?? 0.85}
              disabled={disabled}
              onChange={e => onChange({...item, volume: Number(e.target.value)})}
            />
            <small>{Math.round((item.volume ?? 0.85) * 100)}%</small>
          </label>
        </div>
      ) : (
        <>
          {(item.kind === 'text' || item.kind === 'callout') && (
            <div className="ov-insp-row">
              <span className="ov-insp-label">文字</span>
              <input
                type="text"
                className="tl-cap-input"
                maxLength={200}
                value={textDraft}
                disabled={disabled}
                aria-label="叠加文字"
                onChange={e => setTextDraft(e.target.value)}
                onBlur={commitText}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitText();
                  }
                }}
              />
              {item.kind === 'callout' && (
                <select
                  className="ov-select"
                  value={item.shape ?? 'box'}
                  disabled={disabled}
                  aria-label="标注形态"
                  onChange={e => onChange({...item, shape: e.target.value as CalloutShape})}
                >
                  <option value="box">高亮框</option>
                  <option value="arrow-right">右箭头</option>
                  <option value="arrow-down">下箭头</option>
                  <option value="badge">圆角徽章</option>
                </select>
              )}
              <select
                className="ov-select"
                value={item.fontSize ?? 42}
                disabled={disabled}
                aria-label="叠加字号"
                onChange={e => onChange({...item, fontSize: Number(e.target.value)})}
              >
                {[24, 30, 36, 42, 52, 64, 78].map(n => (
                  <option key={n} value={n}>
                    {n}px
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="ov-insp-row">
            <span className="ov-insp-label">样式</span>
            {item.kind !== 'image' && (
              <div className="ov-swatches" role="group" aria-label="主色">
                {SWATCHES.map(hex => (
                  <button
                    key={hex}
                    type="button"
                    className={`ov-swatch${item.color === hex ? ' is-selected' : ''}`}
                    style={{background: hex}}
                    aria-label={`颜色 ${hex}`}
                    disabled={disabled}
                    onClick={() => onChange({...item, color: hex})}
                  />
                ))}
              </div>
            )}
            <label className="ov-insp-field">
              动效
              <select
                className="ov-select"
                value={item.enter ?? 'fade'}
                disabled={disabled}
                onChange={e => onChange({...item, enter: e.target.value as OverlayEnter})}
              >
                <option value="fade">淡入</option>
                <option value="pop">弹出</option>
                <option value="slide-up">上滑</option>
                <option value="none">无</option>
              </select>
            </label>
            <label className="ov-insp-slider">
              缩放
              <input
                type="range"
                min={0.3}
                max={2.5}
                step={0.05}
                value={ev.scale}
                disabled={disabled}
                onChange={e => updateSpatial({scale: Number(e.target.value)})}
              />
              <small>{Math.round(ev.scale * 100)}%</small>
            </label>
            <label className="ov-insp-slider">
              透明
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={ev.opacity}
                disabled={disabled}
                onChange={e => updateSpatial({opacity: Number(e.target.value)})}
              />
              <small>{Math.round(ev.opacity * 100)}%</small>
            </label>
            <label className="ov-insp-slider">
              旋转
              <input
                type="range"
                min={-180}
                max={180}
                step={5}
                value={Math.round(ev.rotation)}
                disabled={disabled}
                onChange={e => updateSpatial({rotation: Number(e.target.value)})}
              />
              <small>{Math.round(ev.rotation)}°</small>
            </label>
          </div>

          <div className="ov-insp-row ov-kf-row">
            <span className="ov-insp-label">关键帧</span>
            <button
              type="button"
              className={`tl-chip-btn${hasKfHere ? ' is-selected' : ''}`}
              disabled={disabled || !inside}
              title={inside ? '在当前播放头帧记录位置/缩放/旋转/透明度关键帧' : '将播放头移到此叠加项区间内即可打关键帧'}
              onClick={() =>
                onChange(
                  upsertOverlayKeyframe(item, localFrame, {
                    x: ev.x,
                    y: ev.y,
                    scale: ev.scale,
                    rotation: ev.rotation,
                    opacity: ev.opacity,
                  }),
                )
              }
            >
              ◆ {hasKfHere ? '更新关键帧' : '+ 打关键帧'}
            </button>
            {hasKfHere && (
              <button
                type="button"
                className="tl-chip-btn"
                disabled={disabled}
                onClick={() => onChange(removeOverlayKeyframe(item, localFrame))}
              >
                删当前点
              </button>
            )}
            <div className="ov-kf-list">
              {kfs.map(kf => (
                <button
                  key={kf.frame}
                  type="button"
                  className={`ov-kf-pill${inside && kf.frame === localFrame ? ' is-selected' : ''}`}
                  onClick={() => onSeek(item.from + kf.frame)}
                  title={`跳到相对第 ${kf.frame} 帧（x:${kf.x ?? '-'}%, y:${kf.y ?? '-'}%）`}
                >
                  ◆ +{kf.frame}f
                </button>
              ))}
              {!kfs.length && <span className="hint">拖画布改位置/缩放/旋转，或在多帧打关键帧生成补间动画</span>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
