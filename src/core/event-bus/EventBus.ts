import { ENVELOPE_SCHEMA_VERSION, EnvelopeChannel, ModuleEnvelope } from '../types';

export type EventBusHandler<TPayload = Record<string, unknown>> = (
  envelope: ModuleEnvelope<TPayload>
) => void;

interface Subscription {
  id: string;
  eventOrCommand: string; // '*' để nghe mọi sự kiện
  moduleId: string;
  handler: EventBusHandler<Record<string, unknown>>;
}

function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

class CoreEventBus {
  private subscriptions: Subscription[] = [];
  private history: ModuleEnvelope[] = [];
  private historyListeners: Set<() => void> = new Set();
  private maxHistory = 120;

  emit<TPayload = Record<string, unknown>>(params: {
    fromModule: string;
    toModule?: string;
    channel?: EnvelopeChannel;
    eventOrCommand: string;
    targetMachineIds?: string[];
    correlationId?: string;
    payload: TPayload;
  }): ModuleEnvelope<TPayload> {
    const envelope: ModuleEnvelope<TPayload> = {
      envelopeId: generateId('env'),
      correlationId: params.correlationId ?? generateId('cor'),
      schemaVersion: ENVELOPE_SCHEMA_VERSION,
      channel: params.channel ?? 'event',
      fromModule: params.fromModule,
      toModule: params.toModule ?? '*',
      eventOrCommand: params.eventOrCommand,
      targetMachineIds: params.targetMachineIds ?? ['*'],
      timestamp: new Date().toISOString(),
      payload: params.payload,
    };

    this.history = [envelope as ModuleEnvelope, ...this.history].slice(0, this.maxHistory);

    for (const sub of this.subscriptions) {
      const eventMatches =
        sub.eventOrCommand === '*' || sub.eventOrCommand === envelope.eventOrCommand;
      const targetMatches =
        envelope.toModule === '*' ||
        envelope.toModule === sub.moduleId ||
        sub.moduleId === '*';

      if (eventMatches && targetMatches) {
        try {
          sub.handler(envelope as ModuleEnvelope<Record<string, unknown>>);
        } catch (err) {
          console.error(
            `[EventBus] Lỗi khi module "${sub.moduleId}" xử lý "${envelope.eventOrCommand}":`,
            err
          );
        }
      }
    }

    this.notifyHistoryListeners();
    return envelope;
  }

  on<TPayload = Record<string, unknown>>(
    moduleId: string,
    eventOrCommand: string,
    handler: EventBusHandler<TPayload>
  ): () => void {
    const id = generateId('sub');
    this.subscriptions.push({
      id,
      moduleId,
      eventOrCommand,
      handler: handler as EventBusHandler<Record<string, unknown>>,
    });
    return () => this.off(id);
  }

  off(subscriptionId: string): void {
    this.subscriptions = this.subscriptions.filter((s) => s.id !== subscriptionId);
  }

  getHistory(): ModuleEnvelope[] {
    return this.history;
  }

  clearHistory(): void {
    this.history = [];
    this.notifyHistoryListeners();
  }

  subscribeHistory(listener: () => void): () => void {
    this.historyListeners.add(listener);
    return () => {
      this.historyListeners.delete(listener);
    };
  }

  private notifyHistoryListeners(): void {
    for (const listener of this.historyListeners) {
      listener();
    }
  }
}

export const eventBus = new CoreEventBus();
