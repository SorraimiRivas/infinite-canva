import { useRef } from 'react';
import { ArrowUpRight, ImageSquare, Robot, TextT } from '@phosphor-icons/react';
import { actions, useEditor } from '../store/store';
import { dismissToast, useToast } from '../store/toast';
import { insertFiles } from '../canvas/insert';
import { setAgentBridge, useBridge } from '../agent/host';
import { openShortcuts } from '../store/uiState';

/** Short confirmation at the bottom of the canvas, e.g. "Deleted 2 items · Undo". */
export function Toast() {
  const toast = useToast();
  if (!toast) return null;
  return (
    <div className="toast" role="status" key={toast.id}>
      <span>{toast.text}</span>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action!.run();
            dismissToast();
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  );
}

/** First-run card on an empty board: the three ways to start a story. */
export function EmptyBoard() {
  const empty = useEditor((s) => s.board.order.length === 0);
  const agentOn = useBridge((s) => s.enabled);
  const fileRef = useRef<HTMLInputElement>(null);
  if (!empty) return null;
  return (
    <div className="empty-board">
      <h2>Start your story</h2>
      <p>Lay out images, connect them with arrows, and they group into areas you can read like a map.</p>
      <div className="empty-actions">
        <button type="button" className="empty-action" onClick={() => fileRef.current?.click()}>
          <ImageSquare size={20} />
          <span>Add images or video</span>
          <kbd className="kbd">or drop</kbd>
        </button>
        <button type="button" className="empty-action" onClick={() => actions.setTool('text')}>
          <TextT size={20} />
          <span>Write a note</span>
          <kbd className="kbd">T</kbd>
        </button>
        <button type="button" className="empty-action" onClick={() => actions.setTool('arrow')}>
          <ArrowUpRight size={20} />
          <span>Draw the flow</span>
          <kbd className="kbd">A</kbd>
        </button>
        {!agentOn && (
          <button type="button" className="empty-action" onClick={() => setAgentBridge(true)}>
            <Robot size={20} />
            <span>Connect an agent</span>
            <kbd className="kbd">MCP</kbd>
          </button>
        )}
      </div>
      <button type="button" className="link-btn empty-help" onClick={() => openShortcuts()}>
        Keyboard shortcuts <kbd className="kbd">?</kbd>
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        multiple
        hidden
        onChange={(e) => {
          void insertFiles([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
    </div>
  );
}

/** Map-mode compass, bottom-left of the board. Fades in with the chart ground. */
export function Compass() {
  return (
    <svg className="compass" viewBox="-32 -40 64 72" width="56" height="63" aria-hidden="true">
      <text x="0" y="-31" textAnchor="middle" className="compass-n">
        N
      </text>
      <circle r="22" />
      <circle r="16" className="faint" />
      <path d="M0 -27 L5 0 L0 27 L-5 0Z" className="needle" />
      <path d="M-27 0 L0 4 L27 0 L0 -4Z" />
    </svg>
  );
}
