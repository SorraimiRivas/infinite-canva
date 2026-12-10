import { useRef } from 'react';
import { ArrowUpRight, ImageSquare, Robot, TextT } from '@phosphor-icons/react';
import { actions, useEditor } from '../store/store';
import { dismissToast, useToast } from '../store/toast';
import { insertFiles } from '../canvas/insert';
import { setAgentBridge, useBridge } from '../agent/host';
import { openShortcuts } from '../store/uiState';
import { Button, Card, Kbd, MenuItem, Toast as ToastCard } from './kit';

/** Short confirmation at the bottom of the canvas, e.g. "Deleted 2 items · Undo". */
export function Toast() {
  const toast = useToast();
  if (!toast) return null;
  return (
    <div className="toast-slot" key={toast.id}>
      <ToastCard
        action={
          toast.action && {
            label: toast.action.label,
            run: () => {
              toast.action!.run();
              dismissToast();
            },
          }
        }
      >
        {toast.text}
      </ToastCard>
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
      <Card className="empty-actions">
        <MenuItem plain icon={<ImageSquare size={18} />} label="Add images or video" hint={<Kbd>or drop</Kbd>} onClick={() => fileRef.current?.click()} />
        <MenuItem plain icon={<TextT size={18} />} label="Write a note" hint={<Kbd>T</Kbd>} onClick={() => actions.setTool('text')} />
        <MenuItem plain icon={<ArrowUpRight size={18} />} label="Draw the flow" hint={<Kbd>A</Kbd>} onClick={() => actions.setTool('arrow')} />
        {!agentOn && <MenuItem plain icon={<Robot size={18} />} label="Connect an agent" hint={<Kbd>MCP</Kbd>} onClick={() => setAgentBridge(true)} />}
      </Card>
      <div className="empty-help">
        <Button variant="ghost" onClick={() => openShortcuts()}>
          Keyboard shortcuts <Kbd>?</Kbd>
        </Button>
      </div>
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
