import React, { useEffect, useState } from 'react';
import {
  Check,
  Network,
  Power,
  PowerOff,
  Radio,
  RefreshCw,
  RotateCcw,
  Server,
  Wifi,
} from 'lucide-react';
import { clientAgentManager } from '../../client-agent/logic/client-agent.service';
import {
  NETWORK_INTERFACE_PRESETS,
  serverNodeService,
} from '../../server-node/logic/server-node.service';
import {
  triggerManualPulse,
  useClientAgents,
  useServerNodeState,
} from '../logic/bridge';
import {
  DiscoveryMode,
  RoomNetworkConfig,
  TransportType,
} from '../logic/contracts';
import { browserLanBridgeClient } from '../lan-bridge/browserLanBridgeClient';
import { LanBridgeLivePanel } from './LanBridgeLivePanel';

interface RoomNetworkSettingsPanelProps {
  onOpenWorkbench?: () => void;
}

const DISCOVERY_MODES: Array<{ value: DiscoveryMode; label: string }> = [
  {
    value: 'broadcast + subnet_scan + manual_ip',
    label:
      'Tự động đầy đủ: Theo tên (phongtinhoc) + Quét dải mạng (subnet_scan) + IP dự phòng',
  },
  { value: 'broadcast', label: 'Chỉ Broadcast LAN (Cùng router / VLAN)' },
  {
    value: 'subnet_scan',
    label: 'Quét dải mạng subnet_scan (Hỗ trợ khác router thông tuyến)',
  },
  {
    value: 'manual_ip',
    label: 'Chỉ kết nối qua IP / Host dự phòng (manual_host)',
  },
];

export const RoomNetworkSettingsPanel: React.FC<
  RoomNetworkSettingsPanelProps
> = ({ onOpenWorkbench }) => {
  const server = useServerNodeState();
  const clients = useClientAgents();

  const [draft, setDraft] = useState<RoomNetworkConfig>(server.config);
  const [selectedClientId, setSelectedClientId] = useState<string>(
    clients[0]?.config.clientId ?? 'cli_may01'
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    setDraft(server.config);
  }, [server.config]);

  const activeClient =
    clients.find((c) => c.config.clientId === selectedClientId) ?? clients[0];

  const showNotice = (msg: string) => {
    setSavedNotice(msg);
    window.setTimeout(() => setSavedNotice(null), 2800);
  };

  const handleSaveServerConfig = (e: React.FormEvent) => {
    e.preventDefault();
    serverNodeService.updateConfig(draft);
    void browserLanBridgeClient.syncBeaconConfig({
      serverName: draft.serverName,
      roomName: draft.roomName,
      roomCode: draft.roomCode,
    });
    triggerManualPulse();
    showNotice(
      `Đã lưu cấu hình máy chủ "${draft.serverName}" (${draft.hostIp}:${draft.port}).`
    );
  };

  const handleSelectNic = (nicId: string) => {
    const preset = NETWORK_INTERFACE_PRESETS.find((p) => p.id === nicId);
    if (!preset) {
      setDraft({ ...draft, networkInterface: nicId });
      return;
    }
    setDraft({
      ...draft,
      networkInterface: preset.id,
      hostIp: preset.hostIp,
      manualServerIp: preset.hostIp,
      subnetCidr: preset.subnetCidr,
    });
  };

  const sessionList = Object.values(server.sessions);
  const connectedCount = sessionList.filter(
    (s) => s.status === 'connected'
  ).length;

  return (
    <div className="space-y-4 text-xs">
      {/* Đường dẫn vị trí module kết nối */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <div>
          Vị trí: <span className="font-semibold text-slate-800 dark:text-slate-200">Hệ thống</span> ›{' '}
          <span className="font-semibold text-slate-800 dark:text-slate-200">Cài đặt</span> ›{' '}
          <span className="font-semibold text-blue-700 dark:text-blue-400">Cài đặt phòng</span>
        </div>
        <div className="font-mono">Module: network-connector</div>
      </div>

      {/* Thanh trạng thái máy chủ & hành động nhanh */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-3.5 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <Server
            className={`h-4 w-4 shrink-0 ${
              server.powerStatus === 'running'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          />
          <div className="min-w-0">
            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              Máy chủ: <span className="font-mono">{server.config.serverName}</span> ·{' '}
              <span className="font-mono tabular-nums">
                {server.config.hostIp}:{server.config.port}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Trạng thái:{' '}
              <span
                className={
                  server.powerStatus === 'running'
                    ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                    : 'font-semibold text-red-600 dark:text-red-400'
                }
              >
                {server.powerStatus === 'running'
                  ? 'Đang hoạt động'
                  : 'Đang tạm dừng'}
              </span>{' '}
              · Kết nối:{' '}
              <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                {connectedCount}/{clients.length} máy con
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              serverNodeService.setPowerStatus(
                server.powerStatus === 'running' ? 'stopped' : 'running'
              )
            }
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 font-medium whitespace-nowrap shrink-0 transition-colors ${
              server.powerStatus === 'running'
                ? 'border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
                : 'border-emerald-300 dark:border-emerald-800 bg-emerald-600 text-white hover:bg-emerald-700'
            }`}
          >
            {server.powerStatus === 'running' ? (
              <>
                <PowerOff className="h-3.5 w-3.5" />
                Tạm dừng Máy chủ
              </>
            ) : (
              <>
                <Power className="h-3.5 w-3.5" />
                Bật Máy chủ
              </>
            )}
          </button>

          {onOpenWorkbench && (
            <button
              type="button"
              onClick={onOpenWorkbench}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 font-medium whitespace-nowrap shrink-0 transition-colors"
            >
              <Network className="h-3.5 w-3.5" />
              Mở Khu vực Kiểm thử Trực quan
            </button>
          )}
        </div>
      </div>

      {savedNotice && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 text-emerald-800 dark:text-emerald-300 font-medium">
          <Check className="h-3.5 w-3.5 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Bảng giám sát LAN Bridge thật (WebSocket 8765 / UDP Beacon / Firewall / Gọi lại giao diện máy con) */}
      <LanBridgeLivePanel />

      {/* A. Đầu vào cấu hình phía Máy chủ */}
      <form
        onSubmit={handleSaveServerConfig}
        className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
          <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Radio className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            Cấu hình phía Máy chủ (Phòng máy &amp; Định danh)
          </div>
          <button
            type="button"
            onClick={() => {
              serverNodeService.resetDefaultConfig();
              void browserLanBridgeClient.syncBeaconConfig({
                serverName: 'phongtinhoc',
                roomName: 'Phòng Tin học 1',
                roomCode: 'PTH01',
              });
              triggerManualPulse();
              showNotice(
                'Đã khôi phục mặc định: phongtinhoc · PTH01 · cổng 8765.'
              );
            }}
            className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3 w-3" />
            Khôi phục mặc định
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Tên Máy chủ (mặc định: phongtinhoc)
            </label>
            <input
              type="text"
              value={draft.serverName}
              onChange={(e) => setDraft({ ...draft, serverName: e.target.value })}
              placeholder="phongtinhoc"
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Tên Phòng học
            </label>
            <input
              type="text"
              value={draft.roomName}
              onChange={(e) => setDraft({ ...draft, roomName: e.target.value })}
              placeholder="Phòng Tin học 1"
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Mã Phòng
            </label>
            <input
              type="text"
              value={draft.roomCode}
              onChange={(e) => setDraft({ ...draft, roomCode: e.target.value })}
              placeholder="PTH01"
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Card mạng (Tự động phát hiện theo LAN / Wi-Fi / Tuyến mạng)
            </label>
            <select
              value={draft.networkInterface}
              onChange={(e) => handleSelectNic(e.target.value)}
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
            >
              {NETWORK_INTERFACE_PRESETS.map((nic) => (
                <option key={nic.id} value={nic.id}>
                  {nic.label} ({nic.hostIp})
                </option>
              ))}
              <option value="custom">Nhập IP máy chủ tùy chỉnh</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              IP Máy chủ (Host IP)
            </label>
            <input
              type="text"
              value={draft.hostIp}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  hostIp: e.target.value,
                  manualServerIp: e.target.value,
                })
              }
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Cổng kết nối (mặc định 8765)
            </label>
            <input
              type="number"
              min={1024}
              max={65535}
              value={draft.port}
              onChange={(e) =>
                setDraft({ ...draft, port: Number(e.target.value) || 8765 })
              }
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Dải mạng (Subnet)
            </label>
            <input
              type="text"
              value={draft.subnetCidr}
              onChange={(e) =>
                setDraft({ ...draft, subnetCidr: e.target.value })
              }
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Chu kỳ nhịp tim (ms)
            </label>
            <input
              type="number"
              min={1000}
              step={500}
              value={draft.heartbeatIntervalMs}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  heartbeatIntervalMs: Number(e.target.value) || 2500,
                })
              }
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Tự kết nối lại (ms)
            </label>
            <input
              type="number"
              min={500}
              step={500}
              value={draft.reconnectBackoffMs}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  reconnectBackoffMs: Number(e.target.value) || 2000,
                })
              }
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="flex-1">
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Chế độ dò tìm (LAN / Wi-Fi / Khác router chung dải hoặc thông tuyến)
            </label>
            <select
              value={draft.discoveryMode}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  discoveryMode: e.target.value as DiscoveryMode,
                })
              }
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
            >
              {DISCOVERY_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-1.5 font-medium whitespace-nowrap shrink-0 hover:opacity-90"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Lưu cấu hình
          </button>
        </div>
      </form>

      {/* B. Đầu vào cấu hình riêng cho từng Máy con */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
          <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Wifi className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            Cấu hình kết nối riêng phía Máy con
          </div>

          <button
            type="button"
            onClick={() => {
              clientAgentManager.applyDefaultServerTargetToAll({
                targetServerName: draft.serverName,
                port: draft.port,
                discoveryMode: draft.discoveryMode,
                manualServerIp: draft.hostIp,
              });
              triggerManualPulse();
              showNotice(
                `Đã đồng bộ đích "${draft.serverName}:${draft.port}" xuống toàn bộ ${clients.length} máy con.`
              );
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 hover:bg-indigo-100 dark:hover:bg-indigo-900/60"
          >
            Đồng bộ tên &amp; cổng Máy chủ xuống tất cả máy con
          </button>
        </div>

        {/* Chọn máy con để chỉnh cấu hình riêng */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {clients.map((c) => (
            <button
              key={c.config.clientId}
              type="button"
              onClick={() => setSelectedClientId(c.config.clientId)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-mono font-semibold whitespace-nowrap shrink-0 transition-colors ${
                activeClient?.config.clientId === c.config.clientId
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:border-blue-400'
              }`}
            >
              {c.config.machineCode} ({c.config.transport})
            </button>
          ))}
        </div>

        {activeClient && (
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tên máy con
              </label>
              <input
                type="text"
                value={activeClient.config.machineCode}
                onChange={(e) =>
                  clientAgentManager.updateClientConfig(
                    activeClient.config.clientId,
                    { machineCode: e.target.value }
                  )
                }
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Máy chủ mục tiêu
              </label>
              <input
                type="text"
                value={activeClient.config.targetServerName}
                onChange={(e) =>
                  clientAgentManager.updateClientConfig(
                    activeClient.config.clientId,
                    { targetServerName: e.target.value }
                  )
                }
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Cổng kết nối
              </label>
              <input
                type="number"
                value={activeClient.config.port}
                onChange={(e) =>
                  clientAgentManager.updateClientConfig(
                    activeClient.config.clientId,
                    { port: Number(e.target.value) || 8765 }
                  )
                }
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                IP / Host dự phòng
              </label>
              <input
                type="text"
                value={activeClient.config.manualServerIp}
                onChange={(e) =>
                  clientAgentManager.updateClientConfig(
                    activeClient.config.clientId,
                    { manualServerIp: e.target.value }
                  )
                }
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Kiểu đường truyền
              </label>
              <select
                value={activeClient.config.transport}
                onChange={(e) =>
                  clientAgentManager.updateClientConfig(
                    activeClient.config.clientId,
                    { transport: e.target.value as TransportType }
                  )
                }
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5"
              >
                <option value="LAN">LAN</option>
                <option value="Wi-Fi">Wi-Fi</option>
                <option value="Khác router">Khác router</option>
              </select>
            </div>
          </div>
        )}

        {/* Bảng danh sách máy con kết nối */}
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <th className="px-2.5 py-1.5 font-semibold">Tên máy con</th>
                <th className="px-2.5 py-1.5 font-semibold">IP</th>
                <th className="px-2.5 py-1.5 font-semibold">Loại kết nối</th>
                <th className="px-2.5 py-1.5 font-semibold">Đích kết nối</th>
                <th className="px-2.5 py-1.5 font-semibold text-right">
                  Độ trễ
                </th>
                <th className="px-2.5 py-1.5 font-semibold">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {clients.map((c) => {
                const session = server.sessions[c.config.clientId];
                const statusLabel =
                  c.connectionStatus === 'connected'
                    ? 'Đã kết nối'
                    : c.connectionStatus === 'reconnecting'
                    ? 'Đang kết nối lại'
                    : 'Chưa kết nối với máy chủ';
                const statusColor =
                  c.connectionStatus === 'connected'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : c.connectionStatus === 'reconnecting'
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-red-600 dark:text-red-400';

                return (
                  <tr
                    key={c.config.clientId}
                    className="bg-white dark:bg-slate-900"
                  >
                    <td className="px-2.5 py-1.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {c.config.machineCode}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {c.config.localIp}
                    </td>
                    <td className="px-2.5 py-1.5 text-slate-700 dark:text-slate-300">
                      {c.config.transport}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono text-slate-700 dark:text-slate-300">
                      {c.config.targetServerName}:{c.config.port}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300">
                      {session?.rttMs ?? c.rttMs} ms
                    </td>
                    <td className={`px-2.5 py-1.5 font-semibold ${statusColor}`}>
                      {statusLabel}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
