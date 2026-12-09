import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  Images,
  Plus,
  Robot,
  Trash,
  UploadSimple,
} from '@phosphor-icons/react';
import type { AssetMeta, Board, Id } from '../model/types';
import { actions, useEditor } from '../store/store';
import { assetUrl } from '../canvas/media';
import { canvasApi } from '../canvas/CanvasView';
import { addToLibrary, assetDragType, placeAsset } from '../canvas/insert';
import { Badge, Count, EmptyState, Hint, IconButton, Panel, Row, SearchField, Section, Select } from './kit';

type GroupBy = 'status' | 'territory' | 'type' | 'source';
const GROUP_LABEL: Record<GroupBy, string> = { status: 'Status', territory: 'Area', type: 'Type', source: 'Source' };

/** Left panel: the board's asset library. */
export function LibraryPanel() {
  return (
    <Panel className="library">
      <AssetsSection />
    </Panel>
  );
}

function AssetsSection() {
  const board = useEditor((s) => s.board);
  const selection = useEditor((s) => s.selection);
  const [query, setQuery] = useState('');
  const [groupBy, setGroupBy] = useState<GroupBy>('status');
  const [dropping, setDropping] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const usage = useMemo(() => assetUsage(board), [board.items, board.order]);
  const selectedAssets = useMemo(() => {
    const set = new Set<Id>();
    for (const id of selection) {
      const it = board.items[id];
      if (it && 'assetId' in it) set.add(it.assetId);
    }
    return set;
  }, [selection, board.items]);

  const assets = Object.values(board.assets)
    .filter((a) => matches(a, query))
    .sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
  const groups = groupAssets(assets, groupBy, board, usage);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDropping(false);
    const files = [...e.dataTransfer.files];
    if (files.length) void addToLibrary(files);
  };

  return (
    <div
      className={`library-drop ${dropping ? 'dropping' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDropping(true);
        }
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={onDrop}
    >
      <Section
        title="Assets"
        count={Object.keys(board.assets).length}
        action={
          <IconButton label="Add to library" title="Add files to the library without placing them" onClick={() => fileRef.current?.click()}>
            <UploadSimple size={16} />
          </IconButton>
        }
      >
        <input
          ref={fileRef}
          type="file"
          accept="image/*,video/*"
          multiple
          hidden
          onChange={(e) => {
            void addToLibrary([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
        <SearchField placeholder="Search name or tag" aria-label="Search assets" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Row label="Group by">
          <Select aria-label="Group by" value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)}>
            {(Object.keys(GROUP_LABEL) as GroupBy[]).map((g) => (
              <option key={g} value={g}>
                {GROUP_LABEL[g]}
              </option>
            ))}
          </Select>
        </Row>

        {!assets.length && (
          <EmptyState icon={<Images size={28} weight="duotone" />}>
            {query ? 'No assets match.' : 'Files you drop on the board, upload here, or an agent gathers for you show up here.'}
          </EmptyState>
        )}

        {groups.map((g) => (
          <div key={g.key} className="asset-group">
            <div className="asset-group-head">
              {g.color && <span className="area-dot" style={{ background: g.color }} />}
              <span>{g.label}</span>
              <Count>{g.assets.length}</Count>
            </div>
            {g.note && <Hint>{g.note}</Hint>}
            <div className="asset-grid">
              {g.assets.map((a) => (
                <AssetTile key={a.id} asset={a} uses={usage.get(a.id)?.length ?? 0} selected={selectedAssets.has(a.id)} usage={usage.get(a.id) ?? []} />
              ))}
            </div>
          </div>
        ))}
      </Section>
    </div>
  );
}

function AssetTile({ asset, uses, selected, usage }: { asset: AssetMeta; uses: number; selected: boolean; usage: Id[] }) {
  const url = useAssetUrl(asset.id);
  const isVideo = asset.mime.startsWith('video/');
  const placed = uses > 0;

  const reveal = () => {
    if (!placed) {
      placeAsset(asset);
      return;
    }
    actions.select(usage);
    canvasApi.interaction?.zoomToFit(true);
  };

  return (
    <div
      className={`asset ${selected ? 'selected' : ''} ${placed ? '' : 'unplaced'}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(assetDragType, asset.id);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={reveal}
      title={`${asset.name}${asset.description ? `\n${asset.description}` : ''}\n${placed ? `On the canvas ×${uses}. Click to find it.` : 'Not placed. Click or drag to place it.'}`}
    >
      <div className="thumb">
        {url && (isVideo ? <video src={url} muted loop autoPlay playsInline /> : <img src={url} alt={asset.name} draggable={false} />)}
      </div>
      <div className="asset-badges">
        {asset.addedBy === 'agent' && (
          <Badge tone="accent" title="Gathered by an AI agent">
            <Robot size={11} weight="bold" /> AI
          </Badge>
        )}
        {placed ? <Badge>×{uses}</Badge> : <Badge tone="dim">not placed</Badge>}
      </div>
      <div className="asset-actions">
        <button
          type="button"
          title="Place another copy"
          aria-label="Place on canvas"
          onClick={(e) => {
            e.stopPropagation();
            placeAsset(asset);
          }}
        >
          <Plus size={13} weight="bold" />
        </button>
        {!placed && (
          <button
            type="button"
            title="Remove from library"
            aria-label="Remove from library"
            onClick={(e) => {
              e.stopPropagation();
              actions.removeAssets([asset.id]);
            }}
          >
            <Trash size={13} />
          </button>
        )}
      </div>
      <div className="asset-name">{asset.name}</div>
    </div>
  );
}

function useAssetUrl(id: Id) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void assetUrl(id).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [id]);
  return url;
}

/** asset id -> ids of the canvas items showing it */
function assetUsage(board: Board) {
  const m = new Map<Id, Id[]>();
  for (const id of board.order) {
    const it = board.items[id];
    if (it && 'assetId' in it) m.set(it.assetId, [...(m.get(it.assetId) ?? []), id]);
  }
  return m;
}

function matches(a: AssetMeta, q: string) {
  if (!q.trim()) return true;
  const s = q.toLowerCase();
  return [a.name, a.description ?? '', ...(a.tags ?? [])].some((t) => t.toLowerCase().includes(s));
}

interface Group {
  key: string;
  label: string;
  color?: string;
  note?: string;
  assets: AssetMeta[];
}

function groupAssets(assets: AssetMeta[], by: GroupBy, board: Board, usage: Map<Id, Id[]>): Group[] {
  const bucket = (defs: Omit<Group, 'assets'>[], pick: (a: AssetMeta) => string[]) => {
    const groups = new Map(defs.map((d) => [d.key, { ...d, assets: [] as AssetMeta[] }]));
    for (const a of assets) for (const k of pick(a)) groups.get(k)?.assets.push(a);
    return [...groups.values()].filter((g) => g.assets.length);
  };
  switch (by) {
    case 'status':
      return bucket(
        [
          { key: 'placed', label: 'On the canvas' },
          { key: 'unplaced', label: 'Not placed yet' },
        ],
        (a) => [usage.get(a.id)?.length ? 'placed' : 'unplaced'],
      );
    case 'type':
      return bucket(
        [
          { key: 'image', label: 'Images' },
          { key: 'gif', label: 'GIFs' },
          { key: 'video', label: 'Videos' },
        ],
        (a) => [a.mime === 'image/gif' ? 'gif' : a.mime.startsWith('video/') ? 'video' : 'image'],
      );
    case 'source':
      return bucket(
        [
          { key: 'agent', label: 'Gathered by AI' },
          { key: 'user', label: 'Added by you' },
        ],
        (a) => [a.addedBy === 'agent' ? 'agent' : 'user'],
      );
    case 'territory': {
      const terr = Object.values(board.territories);
      const groups = bucket(
        [...terr.map((t) => ({ key: t.id, label: t.name || 'Untitled area', color: t.color })), { key: '_none', label: 'No area' }],
        (a) => {
          const ids = new Set(a.territoryIds ?? []);
          for (const itemId of usage.get(a.id) ?? []) for (const t of board.items[itemId]?.territoryIds ?? []) ids.add(t);
          for (const t of terr) if (t.memberIds.some((m) => usage.get(a.id)?.includes(m))) ids.add(t.id);
          return ids.size ? [...ids] : ['_none'];
        },
      );
      return groups;
    }
  }
}
