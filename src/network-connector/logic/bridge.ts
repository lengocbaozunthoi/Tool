import { useSyncExternalStore } from 'react';
import { clientAgentManager } from '../../client-agent/logic/client-agent.service';
import { serverNodeService } from '../../server-node/logic/server-node.service';
import { transportChannel } from './transport-channel';

let runtimeBootstrapped = false;
let heartbeatTimerId: number | null = null;

function scheduleNextTick(): void {
  if (typeof window === 'undefined' || !runtimeBootstrapped) return;
  const intervalMs = Math.max(
    1000,
    serverNodeService.getState().config.heartbeatIntervalMs || 2500
  );
  heartbeatTimerId = window.setTimeout(() => {
    const faults = transportChannel.getFaultSettings();
    if (faults.autoTickEnabled) {
      const srvState = serverNodeService.getState();
      if (srvState.powerStatus === 'running') {
        serverNodeService.emitBeacon();
        serverNodeService.evaluateSessionTimeouts();
      }
      clientAgentManager.tickAllClients();
    }
    scheduleNextTick();
  }, intervalMs);
}

/**
 * Khởi động vòng lặp mô phỏng Beacon (Máy chủ) & Heartbeat / Auto-Reconnect (Máy con).
 * Tự động bám theo chu kỳ `heartbeatIntervalMs` trong Cài đặt phòng (mặc định 2500ms).
 */
export function ensureNetworkRuntimeStarted(): void {
  if (runtimeBootstrapped) return;
  runtimeBootstrapped = true;

  serverNodeService.emitBeacon();
  clientAgentManager.tickAllClients();
  scheduleNextTick();
}

export function stopNetworkRuntime(): void {
  if (heartbeatTimerId !== null && typeof window !== 'undefined') {
    window.clearTimeout(heartbeatTimerId);
    heartbeatTimerId = null;
  }
  runtimeBootstrapped = false;
}

export function triggerManualPulse(): void {
  const srvState = serverNodeService.getState();
  if (srvState.powerStatus === 'running') {
    serverNodeService.emitBeacon();
    serverNodeService.evaluateSessionTimeouts();
  }
  clientAgentManager.tickAllClients();
}

export function useServerNodeState() {
  ensureNetworkRuntimeStarted();
  return useSyncExternalStore(
    (cb) => serverNodeService.subscribe(cb),
    () => serverNodeService.getState()
  );
}

export function useClientAgents() {
  ensureNetworkRuntimeStarted();
  return useSyncExternalStore(
    (cb) => clientAgentManager.subscribe(cb),
    () => clientAgentManager.getClients()
  );
}

export function useTransportFaults() {
  return useSyncExternalStore(
    (cb) => transportChannel.subscribe(cb),
    () => transportChannel.getFaultSettings()
  );
}

export function useTransportPackets() {
  return useSyncExternalStore(
    (cb) => transportChannel.subscribe(cb),
    () => transportChannel.getPackets()
  );
}

export function useConnectionLogs() {
  return useSyncExternalStore(
    (cb) => transportChannel.subscribe(cb),
    () => transportChannel.getConnectionLogs()
  );
}
