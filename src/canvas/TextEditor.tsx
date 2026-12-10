import { useEffect, useRef } from 'react';
import { arrowMidHandle } from './tools';
import type { TextItem } from '../model/types';
import { actions, useEditor } from '../store/store';
import { FONT_FAMILY, LINE_HEIGHT, measureTextHeight } from './textStyle';

/** In-place HTML editor over a text item while it is being edited. */
export function TextEditor() {
  const editingId = useEditor((s) => s.editingId);
  const item = useEditor((s) => (s.editingId ? s.board.items[s.editingId] : undefined)) as TextItem | undefined;
  const camera = useEditor((s) => s.camera);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editingId]);

  if (!item || item.type !== 'text') return null;

  const finish = () => {
    const cur = item;
    actions.setEditing(null);
    if (!cur.text.trim()) actions.deleteItems([cur.id]);
  };

  const { zoom } = camera;
  const style: React.CSSProperties = {
    left: 0,
    top: 0,
    width: item.w,
    height: item.h,
    transform: `translate(${(item.x - camera.x) * zoom}px, ${(item.y - camera.y) * zoom}px) scale(${zoom}) rotate(${item.rotation}rad)`,
    transformOrigin: '0 0',
    padding: item.padding,
    fontFamily: FONT_FAMILY,
    fontSize: item.fontSize,
    lineHeight: `${item.fontSize >= 10 ? Math.round(item.fontSize * LINE_HEIGHT) : item.fontSize * LINE_HEIGHT}px`,
    color: item.color,
    textAlign: item.align,
    outlineWidth: 2 / zoom,
  };

  return (
    <textarea
      ref={ref}
      className="text-editor"
      style={style}
      value={item.text}
      spellCheck={false}
      onChange={(e) => {
        const text = e.target.value;
        const h = Math.max(item.h, measureTextHeight({ ...item, text }));
        actions.updateItems([item.id], { text, h }, { coalesce: `text:${item.id}` });
      }}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          finish();
        }
        e.stopPropagation();
      }}
    />
  );
}

/** Inline input for an arrow's label, at the curve's midpoint. */
export function ArrowLabelEditor() {
  const item = useEditor((s) => (s.editingId ? s.board.items[s.editingId] : undefined));
  const camera = useEditor((s) => s.camera);
  if (!item || item.type !== 'arrow') return null;
  const mid = arrowMidHandle(item);
  const x = (mid.x - camera.x) * camera.zoom;
  const y = (mid.y - camera.y) * camera.zoom;
  const done = () => actions.setEditing(null);
  return (
    <input
      className="label-editor"
      autoFocus
      style={{ left: x, top: y, fontSize: Math.max(11, 14 * (item.scale ?? 1) * camera.zoom) }}
      value={item.label}
      placeholder="Label"
      size={Math.max(6, item.label.length + 1)}
      onChange={(e) => actions.updateItems([item.id], { label: e.target.value }, { coalesce: `label:${item.id}` })}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          done();
        }
        e.stopPropagation();
      }}
    />
  );
}
