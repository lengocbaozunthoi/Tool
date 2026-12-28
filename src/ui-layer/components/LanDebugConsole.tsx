import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Pause,
  Play,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { browserLanBridgeClient } from '../../network-connector/lan-bridge/browserLanBridgeClient';
import { LanDebugDirection, LanDebugPacketEntry } from '../../network-connector/lan-bridge/protocol';

interface LanDebugConsoleProps {
  onClose: () => void;
}

type DirectionFilter = 'ALL' | LanDebugDirection;

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

const IMAGE_KEYS = new Set([
  'imageBase64',
  'imageData',
  'dataUrl',
  'frameBase64',
  'base64',
  'frame',
  'image',
  'screenshot',
  'thumbnail',
]);

function scrubLargeBase64(obj: unknown, pretty = false): string {
  try {
    return JSON.stringify(
      obj,
      (key, value) => {
        if (
          typeof value === 'string' &&
          value.length > 256 &&
          (IMAGE_KEYS.has(key) || value.startsWith('data:image/'))
        ) {
          return `[base64 ${Math.floor((value.length * 3) / 4)} bytes]`;
        }
        return value;
      },
      pretty ? 2 : undefined
    );
  } catch {
    return '{}';
  }
}

function compactJson(obj: unknown, maxLen = 140): string {
  const raw = scrubLargeBase64(obj, false);
  return raw.length > maxLen ? `${raw.slice(0, maxLen)}…` : raw;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const LanDebugConsole: React.FC<LanDebugConsoleProps> = ({ onClose }) => {
  const [packets, setPackets] = useState<LanDebugPacketEntry[]>(() =>
    browserLanBridgeClient.getDebugPackets()
  );
  const [paused, setPaused] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [drawerHeight, setDrawerHeight] = useState<number>(() =>
    typeof window !== 'undefined'
      ? Math.max(180, Math.min(Math.round(window.innerHeight * 0.3), Math.round(window.innerHeight * 0.75)))
      : 260
  );
  const [direction, setDirection] = useState<DirectionFilter>('ALL');
  const [clientFilter, setClientFilter] = useState('');
  const [keyword, setKeyword] = useState('');
  const [hideHeartbeat, setHideHeartbeat] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const handleResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = drawerHeight;
    const minH = 140;
    const maxH = typeof window !== 'undefined' ? Math.round(window.innerHeight * 0.78) : 640;

    const onMove = (moveEvent: PointerEvent) => {
      const delta = startY - moveEvent.clientY;
      setDrawerHeight(Math.max(minH, Math.min(maxH, startHeight + delta)));
      if (collapsed) setCollapsed(false);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  useEffect(() => {
    const unsub = browserLanBridgeClient.subscribeDebugPackets((next) => {
      if (!pausedRef.current) {
        setPackets(next);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!paused) {
      setPackets([...browserLanBridgeClient.getDebugPackets()]);
    }
  }, [paused]);

  const knownClientIds = useMemo(() => {
    const set = new Set<string>();
    for (const s of browserLanBridgeClient.getSessions()) {
      if (s.clientId) set.add(s.clientId);
    }
    for (const p of packets) {
      if (p.clientId) set.add(p.clientId);
    }
    return Array.from(set).sort();
  }, [packets]);

  const filteredPackets = useMemo(() => {
    const cidNeedle = clientFilter.trim().toLowerCase();
    const kwNeedle = keyword.trim().toLowerCase();
    return packets.filter((p) => {
      if (hideHeartbeat && (p.type === 'client.heartbeat' || p.type === 'heartbeat.ack')) {
        return false;
      }
      if (direction !== 'ALL' && p.direction !== direction) return false;
      if (cidNeedle && !p.clientId.toLowerCase().includes(cidNeedle)) return false;
      if (kwNeedle) {
        const hay = `${p.type} ${p.requestId ?? ''} ${p.correlationId ?? ''} ${p.messageId}`.toLowerCase();
        if (!hay.includes(kwNeedle)) return false;
      }
      return true;
    });
  }, [packets, hideHeartbeat, direction, clientFilter, keyword]);

  useEffect(() => {
    if (!paused && !collapsed && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [filteredPackets.length, paused, collapsed]);

  const flashCopied = (label: string) => {
    setCopyFeedback(label);
    setTimeout(() => {
      setCopyFeedback((cur) => (cur === label ? null : cur));
    }, 1800);
  };

  const handleCopyRow = async (entry: LanDebugPacketEntry) => {
    const ok = await copyText(JSON.stringify(entry.envelope, null, 2));
    if (ok) flashCopied('Đã copy dòng');
  };

  const handleCopyAll = async () => {
    const payload = filteredPackets.map((p) => ({
      timestamp: p.timestamp,
      direction: p.direction,
      clientId: p.clientId,
      type: p.type,
      requestId: p.requestId ?? null,
      correlationId: p.correlationId ?? null,
      ackStatus: p.ackStatus,
      ackDetail: p.ackDetail ?? null,
      envelope: p.envelope,
    }));
    const ok = await copyText(JSON.stringify(payload, null, 2));
    if (ok) flashCopied(`Đã copy ${filteredPackets.length} dòng`);
  };

  const handleClear = () => {
    browserLanBridgeClient.clearDebugPackets();
    setPackets([]);
    setExpandedIds(new Set());
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderAckBadge = (entry: LanDebugPacketEntry) => {
    if (entry.ackStatus === 'pending') {
      return (
        <span className="rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap">
          Chờ ACK
        </span>
      );
    }
    if (entry.ackStatus === 'ack_ok') {
      return (
        <span
          className="rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap"
          title={entry.ackDetail}
        >
          ACK OK
        </span>
      );
    }
    if (entry.ackStatus === 'ack_error') {
      return (
        <span
          className="rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap"
          title={entry.ackDetail}
        >
          ACK lỗi
        </span>
      );
    }
    return <span className="text-slate-600 text-[10px]">-</span>;
  };

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 border-t border-slate-700 bg-slate-950/95 text-slate-100 shadow-2xl backdrop-blur">
      {/* Thanh kéo giãn chiều cao ngăn trượt */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Kéo để thay đổi chiều cao Cửa sổ lệnh"
        onPointerDown={handleResizeStart}
        className="h-1.5 w-full cursor-ns-resize bg-slate-900/90 hover:bg-sky-600/50 transition-colors flex items-center justify-center"
        title="Kéo lên/xuống để thay đổi chiều cao"
      >
        <div className="h-0.5 w-10 rounded-full bg-slate-600" />
      </div>

      {/* Header & bộ lọc */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-800 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 font-semibold text-sky-300 whitespace-nowrap">
            <Terminal className="h-3.5 w-3.5" />
            <span>Debug Console · LAN-Bridge</span>
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 tabular-nums">
              {filteredPackets.length}/{packets.length}
            </span>
          </div>

          <div className="inline-flex rounded border border-slate-700 overflow-hidden">
            {(['ALL', 'TX', 'RX'] as DirectionFilter[]).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => setDirection(dir)}
                className={`px-2 py-0.5 font-medium transition-colors whitespace-nowrap ${
                  direction === dir
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {dir === 'ALL' ? 'Tất cả' : dir}
              </button>
            ))}
          </div>

          <input
            type="text"
            list="lan-debug-client-ids"
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            placeholder="Lọc clientId..."
            className="w-32 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
          />
          <datalist id="lan-debug-client-ids">
            {knownClientIds.map((cid) => (
              <option key={cid} value={cid} />
            ))}
          </datalist>

          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Tìm type / requestId..."
            className="w-40 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
          />

          <label className="inline-flex items-center gap-1 text-slate-300 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={hideHeartbeat}
              onChange={(e) => setHideHeartbeat(e.target.checked)}
              className="accent-sky-500"
            />
            <span>Ẩn heartbeat</span>
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          {copyFeedback && (
            <span className="inline-flex items-center gap-1 text-emerald-400 text-[10px] font-medium mr-1">
              <Check className="h-3 w-3" />
              {copyFeedback}
            </span>
          )}
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-medium whitespace-nowrap ${
              paused
                ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
            }`}
          >
            {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
            {paused ? 'Tiếp tục' : 'Tạm dừng'}
          </button>
          <button
            type="button"
            onClick={() => void handleCopyAll()}
            disabled={filteredPackets.length === 0}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
          >
            <Copy className="h-3 w-3" />
            Copy tất cả
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-medium text-slate-200 hover:bg-rose-950 hover:text-rose-200 whitespace-nowrap"
          >
            <Trash2 className="h-3 w-3" />
            Xóa
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="rounded border border-slate-700 bg-slate-900 p-0.5 text-slate-300 hover:bg-slate-800"
            title={collapsed ? 'Mở rộng' : 'Thu gọn'}
          >
            {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-700 bg-slate-900 p-0.5 text-slate-300 hover:bg-rose-900 hover:text-white"
            title="Tắt Debug Console (giải phóng bộ đệm log)"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Bảng gói tin TX / RX */}
      {!collapsed && (
        <div
          ref={scrollRef}
          style={{ height: `${drawerHeight}px` }}
          className="overflow-y-auto overflow-x-auto font-mono text-[11px] divide-y divide-slate-800/80"
        >
          {filteredPackets.length === 0 ? (
            <div className="h-full flex items-center justify-center text-slate-500 px-4">
              Chưa có gói tin phù hợp bộ lọc.
              {hideHeartbeat ? ' (Đang ẩn client.heartbeat / heartbeat.ack)' : ''}
            </div>
          ) : (
            filteredPackets.map((entry) => {
              const expanded = expandedIds.has(entry.id);
              const reqOrCorr = entry.requestId ?? entry.correlationId ?? '-';
              return (
                <div
                  key={entry.id}
                  className="hover:bg-slate-900/80 transition-colors"
                >
                  <div
                    onClick={() => toggleExpand(entry.id)}
                    className="flex items-center gap-2 px-3 py-1 cursor-pointer min-w-[760px]"
                  >
                    <span className="text-slate-500 tabular-nums w-20 shrink-0">
                      {formatTime(entry.timestamp)}
                    </span>
                    <span
                      className={`w-9 text-center rounded px-1 py-0.5 text-[10px] font-bold shrink-0 ${
                        entry.direction === 'TX'
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      }`}
                    >
                      {entry.direction}
                    </span>
                    <span
                      className="w-28 truncate text-slate-300 shrink-0"
                      title={entry.clientId}
                    >
                      {entry.clientId}
                    </span>
                    <span
                      className={`w-48 truncate font-semibold shrink-0 ${
                        entry.type === 'agent.runtime_error' || entry.ackStatus === 'ack_error'
                          ? 'text-rose-300'
                          : entry.type === 'help.requested'
                          ? 'text-amber-300'
                          : entry.type === 'help.resolved'
                          ? 'text-emerald-300'
                          : 'text-slate-100'
                      }`}
                      title={entry.type}
                    >
                      {entry.type}
                    </span>
                    <span
                      className="w-36 truncate text-slate-400 shrink-0"
                      title={`requestId=${entry.requestId ?? '-'} | correlationId=${entry.correlationId ?? '-'}`}
                    >
                      {reqOrCorr}
                    </span>
                    <span className="w-16 shrink-0">{renderAckBadge(entry)}</span>
                    <span className="flex-1 truncate text-slate-400">
                      {compactJson(entry.payload)}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleCopyRow(entry);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 shrink-0"
                      title="Copy JSON chuẩn của gói tin"
                    >
                      <Copy className="h-2.5 w-2.5" />
                      Copy dòng
                    </button>
                  </div>
                  {expanded && (
                    <pre className="mx-3 mb-2 rounded border border-slate-800 bg-slate-900 p-2 text-[10px] text-slate-200 overflow-x-auto max-h-56">
                      {scrubLargeBase64(entry.envelope, true)}
                    </pre>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
