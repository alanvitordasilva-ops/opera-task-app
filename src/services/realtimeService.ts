/**
 * OperaTask Realtime Synchronization Service
 *
 * Provides unified, multi-tier real-time sync across Web, Desktop, Android, and iOS:
 * 1. Native WebSocket on /ws with active Ping/Pong zombie-socket detection & reconnect queue
 * 2. BroadcastChannel + Storage events for 0ms cross-tab synchronization
 * 3. Supabase Realtime (Broadcast + Postgres Changes across all tables) when configured
 * 4. Adaptive versioned HTTP reconciliation (?since=<version>, cache: no-store) as a zero-drift
 *    fallback for mobile networks, iOS Safari backgrounding, proxies, and serverless deploys
 */

import { SupabaseService } from './supabaseService.ts';
import { StorageService, isServerApiAvailable, setServerApiAvailable } from './storage.ts';
import { SyncConflictEvent } from '../types/index.ts';
import {
  mergeTaskLists,
  mergeTaskRecord,
  getDeletedTaskIds,
  markTaskDeleted,
  getDeletedProjectIds,
  markProjectDeleted,
  getDeletedWorkspaceIds,
  markWorkspaceDeleted,
  mergeProjectColumns,
  mergeProjectRecord,
  dedupeColumnsById,
  mergeActivityLists,
  mergeStockWithdrawalLogs,
} from '../utils/helpers.ts';

function monotonicIsoTimestamp(...timestamps: Array<string | undefined | null>): string {
  let maxMs = Date.now();
  for (const ts of timestamps) {
    if (!ts) continue;
    const parsed = Date.parse(ts);
    if (!Number.isNaN(parsed) && parsed >= maxMs) {
      maxMs = parsed + 1;
    }
  }
  return new Date(maxMs).toISOString();
}

export type SyncEntity =
  | 'tasks'
  | 'projects'
  | 'workspaces'
  | 'fichas_tecnicas'
  | 'users'
  | 'tags'
  | 'activities'
  | 'notifications'
  | 'clients'
  | 'subscription_plans'
  | 'stock_withdrawals';

export interface SyncMessage<T = any> {
  type: 'SYNC_UPDATE' | 'INITIAL_STATE' | 'PING' | 'PONG';
  entity?: SyncEntity;
  payload?: T;
  version?: number;
  clientId: string;
  timestamp: string;
  actionMeta?: {
    action: string;
    targetId?: string;
    userName?: string;
    lastResetAt?: string | null;
  };
}

type EntityListener<T = any> = (data: T, meta?: SyncMessage['actionMeta']) => void;
type ConnectionStatusListener = (status: 'connected' | 'reconnecting' | 'offline') => void;
type ConflictListener = (event: SyncConflictEvent) => void;

const ENTITY_TO_STORAGE_KEY: Record<SyncEntity, string> = {
  users: 'operatask_clean_v1_users',
  workspaces: 'operatask_clean_v1_workspaces',
  projects: 'operatask_clean_v1_projects',
  tasks: 'operatask_clean_v1_tasks',
  fichas_tecnicas: 'operatask_clean_v1_fichas_tecnicas',
  tags: 'operatask_clean_v1_tags',
  activities: 'operatask_clean_v1_activities',
  notifications: 'operatask_clean_v1_notifications',
  clients: 'operatask_clean_v1_clients',
  subscription_plans: 'operatask_clean_v1_subscription_plans',
  stock_withdrawals: 'operatask_clean_v1_stock_withdrawals',
};

const STORAGE_KEY_TO_ENTITY: Record<string, SyncEntity> = Object.entries(ENTITY_TO_STORAGE_KEY).reduce(
  (acc, [entity, key]) => {
    acc[key] = entity as SyncEntity;
    return acc;
  },
  {} as Record<string, SyncEntity>
);

class RealtimeServiceImpl {
  private clientId: string;
  private ws: WebSocket | null = null;
  private broadcastChannel: BroadcastChannel | null = null;
  private listeners: Map<SyncEntity, Set<EntityListener>> = new Map();
  private statusListeners: Set<ConnectionStatusListener> = new Set();
  private conflictListeners: Set<ConflictListener> = new Set();
  private reconnectAttempts = 0;
  private reconnectTimer: any = null;
  private pingTimer: any = null;
  private pongTimeoutTimer: any = null;
  private pollTimer: any = null;
  private pollTick = 0;
  private lastPongAt = 0;
  private lastServerVersion = 0;
  private hasConnectedWsOnce = false;
  private isFetchingServerState = false;
  private isResyncing = false;
  private lastResyncAt = 0;
  private connectionStatus: 'connected' | 'reconnecting' | 'offline' = 'offline';
  private supabaseBroadcastChannel: any = null;
  private supabasePgChannel: any = null;
  private supabaseOptChannel: any = null;
  private supabaseChannelWorkspaceId: string | null = null;
  private isBroadcastSubscribed = false;
  private isPgSubscribed = false;
  private useMinimalPgChannel = false;
  private hasSubscribedSupabaseOnce = false;
  private supabaseBroadcastReconnectTimer: any = null;
  private supabasePgReconnectTimer: any = null;
  private activeWorkspaceId: string | null = null;
  private activeProjectId: string | null = null;
  private pendingWsBroadcasts: Map<SyncEntity, SyncMessage> = new Map();
  private pendingSupabaseBroadcasts: SyncMessage[] = [];
  private wsConsecutiveFailures = 0;
  private lastHiddenAt = 0;
  private isInitialized = false;
  private lifecycleCleanups: Array<() => void> = [];
  private recentPgSignatures: Map<string, number> = new Map();
  private lastMissingProjectHealAt = 0;

  constructor() {
    this.clientId = `client_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  }

  public getClientId(): string {
    return this.clientId;
  }

  public getLastServerVersion(): number {
    return this.lastServerVersion;
  }

  public updateKnownServerVersion(version?: number) {
    if (typeof version === 'number' && version > this.lastServerVersion) {
      this.lastServerVersion = version;
    }
  }

  public onConflict(callback: ConflictListener): () => void {
    this.conflictListeners.add(callback);
    return () => {
      this.conflictListeners.delete(callback);
    };
  }

  public emitConflict(event: SyncConflictEvent) {
    this.conflictListeners.forEach((fn) => {
      try {
        fn(event);
      } catch (e) {
        console.warn('[RealtimeService] Erro no listener de conflito:', e);
      }
    });
  }

  public notifyLocalEntityUpdate<T = any>(
    entity: SyncEntity,
    data: T,
    meta?: SyncMessage['actionMeta']
  ) {
    this.notifyEntityListeners(entity, data, meta);
  }

  /**
   * Define o workspace e quadro (board) ativos no momento.
   * Mantém UM único canal Supabase Realtime por workspace (`operatask-ws-${wsId}`)
   * para que todos os usuários (iOS, Android, Web e Desktop) no mesmo workspace
   * recebam broadcasts instantâneos e eventos Postgres sem desconectar ao trocar de quadro.
   */
  public setActiveScope(workspaceId: string | null, projectId?: string | null) {
    const normWs = workspaceId && workspaceId.trim() ? workspaceId.trim() : null;
    const normProj = projectId && projectId !== 'all' && projectId.trim() ? projectId.trim() : null;

    const workspaceChanged = this.activeWorkspaceId !== normWs;

    this.activeWorkspaceId = normWs;
    this.activeProjectId = normProj;

    if (!normWs) {
      this.cleanupSupabaseChannel();
      return;
    }

    if (SupabaseService.isConfigured()) {
      const channelHealthy = this.isSupabaseChannelHealthy();
      if (workspaceChanged || !channelHealthy || this.supabaseChannelWorkspaceId !== normWs) {
        if (workspaceChanged) {
          this.useMinimalPgChannel = false;
        }
        this.setupSupabaseRealtime();
      }
    }
  }

  public getActiveScope(): { workspaceId: string | null; projectId: string | null } {
    return {
      workspaceId: this.activeWorkspaceId,
      projectId: this.activeProjectId,
    };
  }

  private isSupabaseChannelHealthy(): boolean {
    const broadcastHealthy = Boolean(
      this.supabaseBroadcastChannel &&
        this.isBroadcastSubscribed &&
        ['joined', 'joining'].includes(String(this.supabaseBroadcastChannel.state || '').toLowerCase() || 'joined')
    );
    const pgHealthy = Boolean(
      this.supabasePgChannel &&
        this.isPgSubscribed &&
        ['joined', 'joining'].includes(String(this.supabasePgChannel.state || '').toLowerCase() || 'joined')
    );
    if (!broadcastHealthy && !pgHealthy) return false;
    try {
      const client: any = SupabaseService.getClient();
      if (client?.realtime && typeof client.realtime.isConnected === 'function') {
        if (!client.realtime.isConnected()) return false;
      }
    } catch {}
    return broadcastHealthy;
  }

  public cleanupSupabaseChannel() {
    if (this.supabaseBroadcastReconnectTimer) {
      clearTimeout(this.supabaseBroadcastReconnectTimer);
      this.supabaseBroadcastReconnectTimer = null;
    }
    if (this.supabasePgReconnectTimer) {
      clearTimeout(this.supabasePgReconnectTimer);
      this.supabasePgReconnectTimer = null;
    }
    const prevChannels = [
      this.supabaseBroadcastChannel,
      this.supabasePgChannel,
      this.supabaseOptChannel,
    ].filter(Boolean);
    this.supabaseBroadcastChannel = null;
    this.supabasePgChannel = null;
    this.supabaseOptChannel = null;
    this.supabaseChannelWorkspaceId = null;
    this.isBroadcastSubscribed = false;
    this.isPgSubscribed = false;

    try {
      const client: any = SupabaseService.getClient();
      if (client) {
        prevChannels.forEach((ch) => {
          try {
            client.removeChannel(ch);
          } catch {}
        });
        // Varre quaisquer canais órfãos `operatask-*` (ex.: remount StrictMode ou troca rápida de workspace)
        if (typeof client.getChannels === 'function') {
          const allChannels = client.getChannels();
          if (Array.isArray(allChannels)) {
            allChannels.forEach((ch: any) => {
              const topic = String(ch?.topic || ch?.subTopic || '');
              if (
                (topic.includes('operatask-ws-') ||
                  topic.includes('operatask-broadcast-') ||
                  topic.includes('operatask-pg-') ||
                  topic.includes('operatask-opt-')) &&
                !prevChannels.includes(ch)
              ) {
                try {
                  client.removeChannel(ch);
                } catch {}
              }
            });
          }
        }
      } else {
        prevChannels.forEach((ch) => {
          try {
            if (typeof ch.unsubscribe === 'function') ch.unsubscribe();
          } catch {}
        });
      }
    } catch (e) {
      console.warn('[RealtimeService] Aviso ao remover canal Supabase:', e);
    }
  }

  public init() {
    if (this.isInitialized || typeof window === 'undefined') return;
    this.isInitialized = true;

    // Define escopo inicial a partir do workspace salvo
    if (!this.activeWorkspaceId) {
      try {
        this.activeWorkspaceId = StorageService.getCurrentWorkspace()?.id || null;
      } catch {}
    }

    // 1. Canal local BroadcastChannel (cross-tab / cross-window instantâneo)
    this.setupBroadcastChannel();

    // 2. Conexão WebSocket com o servidor OperaTask
    this.connectWebSocket();

    // 3. Fallback de evento de storage (outras abas no mesmo navegador)
    this.setupStorageListener();

    // 4. Canal Supabase Realtime filtrado pelo workspace/board ativo
    this.setupSupabaseRealtime();

    // 5. Carregar estado compartilhado autoritativo imediatamente
    this.fetchServerState(true);

    // 6. Polling adaptativo leve (?since=<version>) garantindo convergência em redes móveis
    this.startAdaptivePolling();

    // 7. Ouvintes de ciclo de vida (Web, PWA, iOS Safari, Android e Mobile WebView/AppState)
    const onFocus = () => this.resyncOnActive();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        this.lastHiddenAt = Date.now();
        // Garante gravação imediata antes do iOS/Android suspender o processo em segundo plano
        StorageService.flushPendingDebounce();
      } else if (document.visibilityState === 'visible') {
        const hiddenMs = this.lastHiddenAt ? Date.now() - this.lastHiddenAt : 0;
        this.lastHiddenAt = 0;
        // Se ficou em segundo plano >= 4s (comum no iOS Safari / Android), força reconexão de sockets zumbis
        this.resyncOnActive(hiddenMs >= 4000);
      }
    };
    const onPageHide = () => {
      this.lastHiddenAt = Date.now();
      StorageService.flushPendingDebounce();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      const fromBfCache = Boolean(event?.persisted);
      const hiddenMs = this.lastHiddenAt ? Date.now() - this.lastHiddenAt : 0;
      this.lastHiddenAt = 0;
      this.resyncOnActive(fromBfCache || hiddenMs >= 4000);
    };
    const onOnline = () => {
      setServerApiAvailable(true);
      this.wsConsecutiveFailures = 0;
      this.resyncOnActive(true);
    };
    const onOffline = () => {
      this.setStatus('offline');
    };
    const onMobileResume = () => this.resyncOnActive(true);

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('resume', onMobileResume);

    this.lifecycleCleanups.push(
      () => window.removeEventListener('focus', onFocus),
      () => document.removeEventListener('visibilitychange', onVisibilityChange),
      () => window.removeEventListener('pagehide', onPageHide),
      () => window.removeEventListener('pageshow', onPageShow),
      () => window.removeEventListener('online', onOnline),
      () => window.removeEventListener('offline', onOffline),
      () => document.removeEventListener('resume', onMobileResume)
    );

    // Suporte a trocas de rede móvel (Wi-Fi <-> 4G/5G no Android Chrome / PWA)
    try {
      const netConn: any = (navigator as any)?.connection || (navigator as any)?.mozConnection || (navigator as any)?.webkitConnection;
      if (netConn && typeof netConn.addEventListener === 'function') {
        const onNetworkChange = () => {
          if (typeof navigator === 'undefined' || navigator.onLine) {
            setServerApiAvailable(true);
            this.wsConsecutiveFailures = 0;
            this.resyncOnActive(true);
          }
        };
        netConn.addEventListener('change', onNetworkChange);
        this.lifecycleCleanups.push(() => {
          try {
            netConn.removeEventListener('change', onNetworkChange);
          } catch {}
        });
      }
    } catch {}

    // Suporte nativo ao AppState e Network em wrappers mobile (Capacitor iOS/Android) sem exigir dependência extra
    try {
      const capApp = (window as any)?.Capacitor?.Plugins?.App;
      if (capApp && typeof capApp.addListener === 'function') {
        const handlePromise = capApp.addListener('appStateChange', (state: { isActive?: boolean }) => {
          if (state?.isActive) {
            this.resyncOnActive(true);
          } else {
            this.lastHiddenAt = Date.now();
            StorageService.flushPendingDebounce();
          }
        });
        this.lifecycleCleanups.push(() => {
          Promise.resolve(handlePromise)
            .then((h: any) => h?.remove?.())
            .catch(() => {});
        });
      }
      const capNetwork = (window as any)?.Capacitor?.Plugins?.Network;
      if (capNetwork && typeof capNetwork.addListener === 'function') {
        const netHandlePromise = capNetwork.addListener(
          'networkStatusChange',
          (status: { connected?: boolean }) => {
            if (status?.connected) {
              setServerApiAvailable(true);
              this.wsConsecutiveFailures = 0;
              this.resyncOnActive(true);
            } else {
              this.setStatus('offline');
            }
          }
        );
        this.lifecycleCleanups.push(() => {
          Promise.resolve(netHandlePromise)
            .then((h: any) => h?.remove?.())
            .catch(() => {});
        });
      }
    } catch {}
  }

  public destroy() {
    this.cleanupSupabaseChannel();
    this.stopHeartbeat();
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.close();
      } catch {}
      this.broadcastChannel = null;
    }
    this.lifecycleCleanups.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
    this.lifecycleCleanups = [];
    this.isInitialized = false;
  }

  private startAdaptivePolling() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTick = 0;

    this.pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      this.pollTick += 1;
      const wsOpen = Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
      const supaLive = this.isSupabaseChannelHealthy();
      const supaConfigured = SupabaseService.isConfigured();

      // Reenvia automaticamente quaisquer mutações que falharam em oscilações de rede mobile
      if (StorageService.hasPendingSyncQueue()) {
        StorageService.flushPendingSyncQueue().catch(() => {});
      }

      // Garante reconexão proativa se o canal Supabase caiu silenciosamente
      if (
        supaConfigured &&
        !supaLive &&
        this.activeWorkspaceId &&
        !this.supabaseBroadcastReconnectTimer
      ) {
        this.setupSupabaseRealtime();
      }

      if (!wsOpen && !supaLive) {
        // Sem nenhum transporte realtime ativo: reconcilia rapidamente (2.5s servidor, 5s Supabase)
        if (isServerApiAvailable()) {
          this.fetchServerState(false);
        }
        if (this.pollTick % 2 === 0 && supaConfigured) {
          this.pullSupabaseEntities();
        }
      } else if (!wsOpen && supaLive) {
        // Produção com Supabase Realtime ativo (ex: Vercel + iOS/Android): safety-net a cada 7.5s
        if (this.pollTick % 2 === 0 && isServerApiAvailable()) {
          this.fetchServerState(false);
        }
        if (this.pollTick % 3 === 0 && supaConfigured) {
          this.pullSupabaseEntities();
        }
      } else {
        // WS aberto: reconciliação leve ?since=<version> a cada 10s + convergência Supabase a cada 15s
        if (this.pollTick % 4 === 0 && isServerApiAvailable()) {
          this.fetchServerState(false);
        }
        if (this.pollTick % 6 === 0 && supaConfigured) {
          this.pullSupabaseEntities();
        }
      }
    }, 2500);
  }

  private async pullSupabaseEntities() {
    if (!SupabaseService.isConfigured()) return;
    try {
      const curWsId = this.activeWorkspaceId || StorageService.getCurrentWorkspace()?.id;
      const curProjId = this.activeProjectId;

      // 1. Prioriza o quadro/projetos do workspace ANTES dos cards para evitar que cards recém-criados/duplicados
      // fiquem ocultos por coluna ou quadro ainda não sincronizados no dispositivo remoto
      if (curWsId) {
        const [projRes, activeBoardTasks, taskRes, stockLogRes] = await Promise.all([
          StorageService.fetchProjectsCloud(curWsId),
          curProjId
            ? StorageService.fetchTasksCloud(curWsId, curProjId)
            : Promise.resolve({ success: false, tasks: [], fromCloud: false }),
          StorageService.fetchTasksCloud(curWsId),
          StorageService.fetchStockWithdrawalsCloud(curWsId),
        ]);
        if (projRes.success && Array.isArray(projRes.projects)) {
          this.notifyEntityListeners('projects', projRes.projects, { action: 'cloud_resync' });
        }
        if (taskRes.success && Array.isArray(taskRes.tasks)) {
          this.notifyEntityListeners('tasks', taskRes.tasks, { action: 'cloud_resync' });
        } else if (activeBoardTasks.success && Array.isArray(activeBoardTasks.tasks)) {
          this.notifyEntityListeners('tasks', activeBoardTasks.tasks, { action: 'cloud_resync' });
        }
        if (stockLogRes.success && Array.isArray(stockLogRes.records)) {
          this.notifyEntityListeners('stock_withdrawals', stockLogRes.records, {
            action: 'cloud_resync',
          });
        }
      }

      const wsRes = await StorageService.fetchWorkspacesCloud();
      if (wsRes.success && Array.isArray(wsRes.workspaces) && wsRes.workspaces.length > 0) {
        this.notifyEntityListeners('workspaces', wsRes.workspaces, { action: 'cloud_resync' });
      }

      const [clientsRes, usersRes] = await Promise.all([
        StorageService.fetchClientsCloud(),
        StorageService.fetchRegisteredUsersCloud(),
      ]);
      if (clientsRes.success && Array.isArray(clientsRes.clients)) {
        this.notifyEntityListeners('clients', clientsRes.clients, { action: 'cloud_resync' });
      }
      if (Array.isArray(usersRes) && usersRes.length > 0) {
        this.notifyEntityListeners('users', usersRes, { action: 'cloud_resync' });
      }
    } catch (e) {
      console.warn('[RealtimeService] Aviso ao sincronizar entidades da nuvem:', e);
    }
  }

  public async resyncOnActive(force = false) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const now = Date.now();
    if (!force && (this.isResyncing || now - this.lastResyncAt < 1000)) return;
    this.isResyncing = true;
    this.lastResyncAt = now;

    try {
      // 0. Envia primeiro quaisquer mutações pendentes acumuladas durante queda de sinal/offline
      if (StorageService.hasPendingSyncQueue()) {
        await StorageService.flushPendingSyncQueue().catch(() => {});
      }

      // 1. Garante que WebSocket não ficou "zumbi" após suspensão em Android / iOS
      const wsStale =
        force ||
        !this.ws ||
        this.ws.readyState === WebSocket.CLOSED ||
        this.ws.readyState === WebSocket.CLOSING ||
        (this.ws.readyState === WebSocket.OPEN && this.lastPongAt > 0 && now - this.lastPongAt > 20000);

      if (wsStale) {
        this.forceReconnectWebSocket();
      } else if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: 'PING' }));
        } catch {
          this.forceReconnectWebSocket();
        }
      }

      // 2. Verifica estado real do canal Supabase Realtime e força reconexão após retorno do background (iOS/Android)
      if (SupabaseService.isConfigured() && (!this.isSupabaseChannelHealthy() || force)) {
        this.setupSupabaseRealtime();
      }

      // 3. Ressincronização silenciosa do quadro/workspace ativo no servidor e Supabase
      await Promise.all([
        this.fetchServerState(true),
        SupabaseService.isConfigured() ? this.pullSupabaseEntities() : Promise.resolve(),
      ]);
    } catch (e) {
      console.warn('Erro ao re-sincronizar no foco:', e);
    } finally {
      this.isResyncing = false;
    }
  }

  private recomputeConnectionStatus() {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.setStatus('offline');
      return;
    }
    const wsOpen = Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
    if (wsOpen || this.isBroadcastSubscribed || this.isPgSubscribed) {
      this.setStatus('connected');
    } else {
      this.setStatus('reconnecting');
    }
  }

  private setStatus(status: 'connected' | 'reconnecting' | 'offline') {
    if (this.connectionStatus !== status) {
      this.connectionStatus = status;
      this.statusListeners.forEach((fn) => {
        try {
          fn(status);
        } catch (e) {
          console.warn('Status listener error:', e);
        }
      });
    }
  }

  public getStatus(): 'connected' | 'reconnecting' | 'offline' {
    return this.connectionStatus;
  }

  public subscribeStatus(callback: ConnectionStatusListener): () => void {
    this.statusListeners.add(callback);
    callback(this.connectionStatus);
    return () => {
      this.statusListeners.delete(callback);
    };
  }

  // ==========================================
  // TIER 1: BroadcastChannel Local
  // ==========================================
  private setupBroadcastChannel() {
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        this.broadcastChannel = new BroadcastChannel('operatask_realtime_bus');
        this.broadcastChannel.onmessage = (event) => {
          this.handleIncomingMessage(event.data, 'broadcast');
        };
      }
    } catch (e) {
      console.warn('BroadcastChannel não suportado neste navegador:', e);
    }
  }

  // ==========================================
  // TIER 2: WebSocket Server (/ws)
  // ==========================================
  private forceReconnectWebSocket() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopHeartbeat();
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    this.reconnectAttempts = 0;
    this.connectWebSocket();
  }

  private connectWebSocket() {
    if (typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.setStatus('offline');
      return;
    }

    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;

      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      socket.onopen = () => {
        if (this.ws !== socket) return;
        const wasReconnect = this.hasConnectedWsOnce;
        this.hasConnectedWsOnce = true;
        this.reconnectAttempts = 0;
        this.wsConsecutiveFailures = 0;
        this.lastPongAt = Date.now();
        this.recomputeConnectionStatus();
        this.startHeartbeat();

        // Envia atualizações pendentes acumuladas enquanto estava desconectado
        if (this.pendingWsBroadcasts.size > 0) {
          this.pendingWsBroadcasts.forEach((queuedMsg) => {
            try {
              socket.send(JSON.stringify(queuedMsg));
            } catch {}
          });
          this.pendingWsBroadcasts.clear();
        }

        // Ao reconectar após queda ou retorno do background, reconcilia estado completo
        if (wasReconnect) {
          this.fetchServerState(true);
        }
      };

      socket.onmessage = (event) => {
        if (this.ws !== socket) return;
        this.lastPongAt = Date.now();
        if (this.pongTimeoutTimer) {
          clearTimeout(this.pongTimeoutTimer);
          this.pongTimeoutTimer = null;
        }
        try {
          const msg = JSON.parse(event.data);
          if (msg?.type === 'PONG') {
            if (typeof msg.version === 'number' && msg.version > this.lastServerVersion) {
              this.fetchServerState(true);
            }
            return;
          }
          this.handleIncomingMessage(msg, 'websocket');
        } catch (e) {
          console.warn('Erro ao decodificar mensagem WebSocket:', e);
        }
      };

      socket.onclose = () => {
        if (this.ws !== socket) return;
        this.ws = null;
        this.wsConsecutiveFailures += 1;
        this.stopHeartbeat();
        this.recomputeConnectionStatus();
        this.scheduleReconnect();
      };

      socket.onerror = () => {
        if (this.ws !== socket) return;
        try {
          socket.close();
        } catch {}
      };
    } catch {
      this.wsConsecutiveFailures += 1;
      this.recomputeConnectionStatus();
      this.scheduleReconnect();
    }
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: 'PING' }));
          if (this.pongTimeoutTimer) clearTimeout(this.pongTimeoutTimer);
          this.pongTimeoutTimer = setTimeout(() => {
            // Sem resposta do servidor em 8s (socket mobile zumbi): reconecta imediatamente
            this.forceReconnectWebSocket();
          }, 8000);
        } catch {
          this.forceReconnectWebSocket();
        }
      }
    }, 15000);
  }

  private stopHeartbeat() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.pongTimeoutTimer) {
      clearTimeout(this.pongTimeoutTimer);
      this.pongTimeoutTimer = null;
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return;
    // Em ambientes serverless sem /ws mas com Supabase Realtime ativo, reduz reconexões desnecessárias do /ws
    const supaActive = (this.isBroadcastSubscribed || this.isPgSubscribed) && SupabaseService.isConfigured();
    const maxDelay = supaActive && this.wsConsecutiveFailures >= 3 ? 60000 : 12000;
    const baseDelay = supaActive && this.wsConsecutiveFailures >= 3 ? 30000 : 1000 * Math.pow(1.5, this.reconnectAttempts);
    const delay = Math.min(baseDelay, maxDelay);
    this.reconnectAttempts++;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectWebSocket();
    }, delay);
  }

  // ==========================================
  // TIER 3: Supabase Realtime Isolado por Workspace (Android, iOS, Web e Desktop)
  // 1. Canal Broadcast puro (`operatask-broadcast-${wsId}`): nunca falha por divergência de schema/publicação
  // 2. Canal Postgres Core (`operatask-pg-${wsId}`): cards, projects, workspaces, workspace_members
  //    (com fallback automático para cards+projects caso alguma tabela auxiliar não esteja na publicação)
  // 3. Canal Postgres Opcional (`operatask-opt-${wsId}`): tasks, stock_withdrawal_records, profiles
  // ==========================================
  public setupSupabaseRealtime() {
    try {
      const client = SupabaseService.getClient();
      if (!client) return;

      // Limpeza obrigatória de qualquer canal anterior via removeChannel antes de abrir novos canais
      this.cleanupSupabaseChannel();

      const wsId = this.activeWorkspaceId || StorageService.getCurrentWorkspace()?.id || null;
      if (!wsId) return;

      this.supabaseChannelWorkspaceId = wsId;
      this.setupSupabaseBroadcastChannel(client, wsId);
      this.setupSupabasePgChannel(client, wsId);
      this.setupSupabaseOptionalChannel(client, wsId);
    } catch (e) {
      console.warn('Erro ao conectar Supabase Realtime:', e);
    }
  }

  private setupSupabaseBroadcastChannel(client: any, wsId: string) {
    if (this.supabaseBroadcastReconnectTimer) {
      clearTimeout(this.supabaseBroadcastReconnectTimer);
      this.supabaseBroadcastReconnectTimer = null;
    }
    if (this.supabaseBroadcastChannel) {
      try {
        client.removeChannel(this.supabaseBroadcastChannel);
      } catch {}
      this.supabaseBroadcastChannel = null;
      this.isBroadcastSubscribed = false;
    }

    const broadcastChannelName = `operatask-broadcast-${wsId}`;
    const bChannel = client
      .channel(broadcastChannelName, {
        config: {
          broadcast: { ack: false, self: false },
        },
      })
      .on('broadcast', { event: 'entity_sync' }, (eventData: any) => {
        if (eventData && eventData.payload) {
          this.handleIncomingMessage(eventData.payload, 'broadcast');
        }
      })
      .subscribe((status: string) => {
        if (this.supabaseBroadcastChannel !== bChannel) return;
        if (status === 'SUBSCRIBED') {
          const wasReconnect = this.hasSubscribedSupabaseOnce;
          this.hasSubscribedSupabaseOnce = true;
          this.isBroadcastSubscribed = true;
          this.recomputeConnectionStatus();

          // Descarrega broadcasts pendentes gerados durante reconexão mobile
          if (this.pendingSupabaseBroadcasts.length > 0) {
            const toFlush = [...this.pendingSupabaseBroadcasts];
            this.pendingSupabaseBroadcasts = [];
            toFlush.forEach((queued) => {
              try {
                bChannel.send({
                  type: 'broadcast',
                  event: 'entity_sync',
                  payload: queued,
                });
              } catch {}
            });
          }

          if (wasReconnect) {
            this.pullSupabaseEntities().catch(() => {});
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          this.isBroadcastSubscribed = false;
          this.recomputeConnectionStatus();
          if (!this.supabaseBroadcastReconnectTimer && SupabaseService.isConfigured()) {
            this.supabaseBroadcastReconnectTimer = setTimeout(() => {
              this.supabaseBroadcastReconnectTimer = null;
              const liveClient = SupabaseService.getClient();
              if (
                liveClient &&
                this.activeWorkspaceId === wsId &&
                (typeof navigator === 'undefined' || navigator.onLine)
              ) {
                this.setupSupabaseBroadcastChannel(liveClient, wsId);
              }
            }, 2500);
          }
        }
      });

    this.supabaseBroadcastChannel = bChannel;
  }

  private setupSupabasePgChannel(client: any, wsId: string) {
    if (this.supabasePgReconnectTimer) {
      clearTimeout(this.supabasePgReconnectTimer);
      this.supabasePgReconnectTimer = null;
    }
    if (this.supabasePgChannel) {
      try {
        client.removeChannel(this.supabasePgChannel);
      } catch {}
      this.supabasePgChannel = null;
      this.isPgSubscribed = false;
    }

    const wsFilter = `workspace_id=eq.${wsId}`;
    const pgChannelName = this.useMinimalPgChannel
      ? `operatask-pg-core-${wsId}`
      : `operatask-pg-${wsId}`;

    let pgChannel = client
      .channel(pgChannelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'cards', filter: wsFilter },
        (payload: any) => {
          this.handleSupabaseDbChange(payload);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'projects', filter: wsFilter },
        (payload: any) => {
          this.handleSupabaseProjectChange(payload);
        }
      );

    if (!this.useMinimalPgChannel) {
      pgChannel = pgChannel
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'workspaces', filter: `id=eq.${wsId}` },
          async (payload: any) => {
            if (payload?.eventType === 'DELETE' && payload?.old?.id) {
              markWorkspaceDeleted(String(payload.old.id));
            }
            if (SupabaseService.isConfigured()) {
              const cloudRes = await StorageService.fetchWorkspacesCloud();
              if (cloudRes.success && Array.isArray(cloudRes.workspaces) && cloudRes.workspaces.length > 0) {
                this.notifyEntityListeners('workspaces', cloudRes.workspaces, {
                  action: payload?.eventType === 'DELETE' ? 'delete_workspace' : 'update_workspace',
                  targetId: payload?.old?.id || payload?.new?.id,
                });
              }
            }
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'workspace_members', filter: wsFilter },
          async () => {
            if (SupabaseService.isConfigured()) {
              const cloudRes = await StorageService.fetchWorkspacesCloud();
              if (cloudRes.success && Array.isArray(cloudRes.workspaces) && cloudRes.workspaces.length > 0) {
                this.notifyEntityListeners('workspaces', cloudRes.workspaces, {
                  action: 'sync_user_workspaces',
                });
              }
            }
          }
        );
    }

    pgChannel.subscribe((status: string) => {
      if (this.supabasePgChannel !== pgChannel) return;
      if (status === 'SUBSCRIBED') {
        this.isPgSubscribed = true;
        this.recomputeConnectionStatus();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        this.isPgSubscribed = false;
        this.recomputeConnectionStatus();
        // Se o canal completo falhou (ex.: tabela auxiliar fora da publicação), faz downgrade imediato para cards + projects
        if (status === 'CHANNEL_ERROR' && !this.useMinimalPgChannel) {
          this.useMinimalPgChannel = true;
        }
        if (!this.supabasePgReconnectTimer && SupabaseService.isConfigured()) {
          this.supabasePgReconnectTimer = setTimeout(() => {
            this.supabasePgReconnectTimer = null;
            const liveClient = SupabaseService.getClient();
            if (
              liveClient &&
              this.activeWorkspaceId === wsId &&
              (typeof navigator === 'undefined' || navigator.onLine)
            ) {
              this.setupSupabasePgChannel(liveClient, wsId);
            }
          }, 3000);
        }
      }
    });

    this.supabasePgChannel = pgChannel;
  }

  private setupSupabaseOptionalChannel(client: any, wsId: string) {
    if (this.supabaseOptChannel) {
      try {
        client.removeChannel(this.supabaseOptChannel);
      } catch {}
      this.supabaseOptChannel = null;
    }

    const wsFilter = `workspace_id=eq.${wsId}`;
    const optChannel = client
      .channel(`operatask-opt-${wsId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tasks', filter: wsFilter },
        (payload: any) => {
          this.handleSupabaseDbChange(payload);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        (payload: any) => {
          this.handleSupabaseProfileChange(payload);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stock_withdrawal_records', filter: wsFilter },
        (payload: any) => {
          this.handleSupabaseStockWithdrawalChange(payload);
        }
      )
      .subscribe((status: string) => {
        // Falhas em tabelas opcionais (ex.: tabela ainda não criada/publicada) são isoladas e jamais afetam cards/projects/broadcast
        if (status === 'CHANNEL_ERROR') {
          try {
            if (this.supabaseOptChannel === optChannel) {
              client.removeChannel(optChannel);
              this.supabaseOptChannel = null;
            }
          } catch {}
        }
      });

    this.supabaseOptChannel = optChannel;
  }

  /**
   * Atualização idempotente de cards/tarefas a partir de eventos INSERT/UPDATE/DELETE do Supabase.
   * Verifica estritamente pelo `id` para jamais duplicar cartões e aplica commits reais do banco
   * mesmo quando há clock skew entre dispositivos ou tabela sem coluna `version`.
   */
  private handleSupabaseDbChange(payload: any) {
    try {
      const eventType = String(payload?.eventType || '').toUpperCase(); // INSERT, UPDATE, DELETE
      const rowData = eventType === 'DELETE' ? payload?.old : payload?.new || payload?.old;
      if (!rowData || !rowData.id) return;

      const rowId = String(rowData.id);
      // Deduplica eventos espelhados recebidos simultaneamente de public.cards e public.tasks
      const sig = `${eventType}:${rowId}:${rowData.updated_at || ''}:${rowData.version ?? ''}`;
      const now = Date.now();
      const prevSigAt = this.recentPgSignatures.get(sig);
      if (prevSigAt && now - prevSigAt < 1500) {
        return;
      }
      this.recentPgSignatures.set(sig, now);
      if (this.recentPgSignatures.size > 150) {
        this.recentPgSignatures.forEach((ts, key) => {
          if (now - ts > 3000) this.recentPgSignatures.delete(key);
        });
      }

      // Se há uma mutação local em voo para este exato card, aguarda o retorno dela para não regredir o estado otimista
      if (eventType !== 'DELETE' && StorageService.isTaskMutationInFlight(rowId)) {
        return;
      }

      const currentTasks: any[] = StorageService.getTasks();

      let nextTasks: any[];
      if (eventType === 'DELETE') {
        markTaskDeleted(rowId);
        nextTasks = currentTasks.filter((t: any) => t && t.id !== rowId);
      } else {
        const deletedIds = getDeletedTaskIds();
        if (deletedIds.includes(rowId)) return;

        const mapped = SupabaseService.mapRowToTask(rowData);
        const existingIdx = currentTasks.findIndex((t: any) => t && t.id === mapped.id);

        if (existingIdx !== -1) {
          const existing = currentTasks[existingIdx];
          // Evento postgres_changes acabou de ser confirmado no banco: garante precedência sobre cache local obsoleto
          // preservando mesclagem item a item do checklist e comentários por ID.
          const liveIncoming = {
            ...mapped,
            updatedAt: monotonicIsoTimestamp(mapped.updatedAt, existing?.updatedAt),
            version:
              typeof mapped.version === 'number'
                ? mapped.version
                : typeof existing?.version === 'number'
                ? existing.version
                : undefined,
          };
          const merged = mergeTaskRecord(existing, liveIncoming);
          nextTasks = currentTasks.map((t: any, idx: number) => (idx === existingIdx ? merged : t));
        } else {
          // INSERT de novo card remoto: adiciona uma única vez
          nextTasks = [mapped, ...currentTasks];
        }
      }

      this.notifyEntityListeners('tasks', nextTasks, {
        action: eventType === 'DELETE' ? 'delete_task' : 'supabase_db_sync',
        targetId: rowId,
      });

      // Se um card remoto chegou antes do quadro/coluna correspondente (criação ou duplicação),
      // dispara auto-recuperação imediata dos projetos do workspace para exibir o card sem atraso
      if (eventType !== 'DELETE' && rowData.project_id) {
        this.ensureProjectForIncomingTasks([
          {
            workspaceId: String(rowData.workspace_id || this.activeWorkspaceId || ''),
            projectId: String(rowData.project_id),
            columnId: rowData.column_id ? String(rowData.column_id) : undefined,
          },
        ]);
      }
    } catch (e) {
      console.warn('Erro ao processar alteração postgres_changes (tasks/cards):', e);
    }
  }

  /**
   * Auto-cura de visibilidade: caso cards recebidos em tempo real pertençam a um quadro ou coluna
   * recém-criado/duplicado que ainda não chegou no cache local, busca imediatamente os quadros
   * do workspace na nuvem/servidor para torná-los visíveis a todos os usuários.
   */
  private ensureProjectForIncomingTasks(
    incomingTasks: Array<{ workspaceId?: string; projectId?: string; columnId?: string; isArchived?: boolean }>
  ) {
    if (!Array.isArray(incomingTasks) || incomingTasks.length === 0) return;
    const now = Date.now();
    if (now - this.lastMissingProjectHealAt < 1200) return;

    const localProjects = StorageService.getProjects();
    const projectMap = new Map<string, any>();
    localProjects.forEach((p: any) => {
      if (p?.id) projectMap.set(p.id, p);
    });

    let missingWsId: string | null = null;
    for (const t of incomingTasks) {
      if (!t || !t.projectId || t.isArchived) continue;
      const proj = projectMap.get(t.projectId);
      if (!proj) {
        missingWsId = t.workspaceId || this.activeWorkspaceId || null;
        break;
      }
      if (t.columnId && Array.isArray(proj.columns) && proj.columns.length > 0) {
        const hasCol = proj.columns.some((c: any) => c && c.id === t.columnId);
        if (!hasCol) {
          missingWsId = t.workspaceId || proj.workspaceId || this.activeWorkspaceId || null;
          break;
        }
      }
    }

    if (!missingWsId) return;
    this.lastMissingProjectHealAt = now;

    if (SupabaseService.isConfigured()) {
      StorageService.fetchProjectsCloud(missingWsId)
        .then((res) => {
          if (res.success && Array.isArray(res.projects) && res.projects.length > 0) {
            this.notifyEntityListeners('projects', res.projects, { action: 'cloud_resync' });
          }
        })
        .catch(() => {});
    } else if (isServerApiAvailable()) {
      this.fetchServerState(true).catch(() => {});
    }
  }

  /**
   * Atualização idempotente de projetos/quadros a partir de eventos INSERT/UPDATE/DELETE do Supabase.
   * Nunca duplica quadros ou colunas e aplica imediatamente sem ser bloqueado por schema sem `updated_at`.
   */
  private handleSupabaseProjectChange(payload: any) {
    try {
      const eventType = String(payload?.eventType || '').toUpperCase();
      const rowData = eventType === 'DELETE' ? payload?.old : payload?.new || payload?.old;
      if (!rowData || !rowData.id) return;

      const projId = String(rowData.id);
      if (eventType !== 'DELETE' && StorageService.isProjectMutationInFlight(projId)) {
        return;
      }

      const currentProjects: any[] = StorageService.getProjects();

      let nextProjects: any[];
      if (eventType === 'DELETE') {
        markProjectDeleted(projId);
        nextProjects = currentProjects.filter((p: any) => p && p.id !== projId);
      } else {
        const deletedProjIds = getDeletedProjectIds();
        if (deletedProjIds.includes(projId)) return;

        const mapped = SupabaseService.mapRowToProject(rowData);
        const existingIdx = currentProjects.findIndex((p: any) => p && p.id === mapped.id);
        if (existingIdx !== -1) {
          const existing = currentProjects[existingIdx];
          const liveProject = {
            ...existing,
            ...mapped,
            columns: dedupeColumnsById(mapped.columns),
            updatedAt: mapped.updatedAt || monotonicIsoTimestamp(existing?.updatedAt, existing?.createdAt),
            version:
              typeof mapped.version === 'number'
                ? mapped.version
                : typeof existing?.version === 'number'
                ? existing.version
                : undefined,
          };
          nextProjects = currentProjects.map((p: any, idx: number) =>
            idx === existingIdx ? liveProject : p
          );
        } else {
          nextProjects = [
            ...currentProjects,
            { ...mapped, columns: dedupeColumnsById(mapped.columns) },
          ];
        }
      }

      this.notifyEntityListeners('projects', nextProjects, {
        action: eventType === 'DELETE' ? 'delete_project' : 'supabase_update_project',
        targetId: projId,
      });
    } catch (e) {
      console.warn('Erro ao processar alteração postgres_changes (projects):', e);
    }
  }

  /**
   * Atualização idempotente de perfis de usuário pelo `id`.
   */
  private handleSupabaseProfileChange(payload: any) {
    try {
      const eventType = String(payload?.eventType || '').toUpperCase();
      const row = eventType === 'DELETE' ? payload?.old : payload?.new;
      if (!row || !row.id) return;

      const userId = String(row.id);
      const currentUsers: any[] = StorageService.getUsers();
      if (eventType === 'DELETE') return;

      const existingIdx = currentUsers.findIndex((u: any) => u && u.id === userId);
      const partialProfile = {
        id: userId,
        ...(row.nome ? { name: row.nome } : {}),
        ...(row.username ? { username: row.username } : {}),
        ...(row.email ? { email: row.email } : {}),
        ...(row.tipo ? { tipo: row.tipo } : {}),
        ...(row.avatar_url
          ? String(row.avatar_url).startsWith('#')
            ? { avatarColor: row.avatar_url }
            : { avatarUrl: row.avatar_url }
          : {}),
      };

      let nextUsers: any[];
      if (existingIdx !== -1) {
        nextUsers = currentUsers.map((u: any, idx: number) =>
          idx === existingIdx ? { ...u, ...partialProfile } : u
        );
      } else {
        nextUsers = [
          ...currentUsers,
          {
            id: userId,
            name: row.nome || row.email || 'Usuário',
            username: row.username || row.email || userId,
            email: row.email || '',
            avatarColor:
              row.avatar_url && String(row.avatar_url).startsWith('#') ? row.avatar_url : '#34B1AC',
            avatarUrl:
              row.avatar_url && !String(row.avatar_url).startsWith('#') ? row.avatar_url : undefined,
            tipo: row.tipo || 'membro',
            status: 'active',
            isActive: true,
          },
        ];
      }

      this.notifyEntityListeners('users', nextUsers, {
        action: 'supabase_profiles_changed',
        targetId: userId,
      });
    } catch (e) {
      console.warn('Erro ao processar alteração postgres_changes (profiles):', e);
    }
  }

  /**
   * Atualização idempotente dos registros de retirada de estoque recebidos via Supabase Realtime.
   */
  private handleSupabaseStockWithdrawalChange(payload: any) {
    try {
      const eventType = String(payload?.eventType || '').toUpperCase();
      const rowData = eventType === 'DELETE' ? payload?.old : payload?.new || payload?.old;
      if (!rowData || !rowData.id) return;

      const rowId = String(rowData.id);
      const currentLogs = StorageService.getStockWithdrawals();
      let nextLogs: any[];

      if (eventType === 'DELETE') {
        nextLogs = currentLogs.filter((l) => l.id !== rowId);
      } else {
        const mapped = SupabaseService.mapRowToStockWithdrawalLog(rowData);
        nextLogs = mergeStockWithdrawalLogs(currentLogs, [mapped], getDeletedWorkspaceIds(), 500);
      }

      this.notifyEntityListeners('stock_withdrawals', nextLogs, {
        action: eventType === 'DELETE' ? 'delete_stock_withdrawal' : 'add_stock_withdrawal',
        targetId: rowId,
      });
    } catch (e) {
      console.warn('Erro ao processar alteração postgres_changes (stock_withdrawal_records):', e);
    }
  }

  // ==========================================
  // TIER 4: Window Storage Event (todas as entidades)
  // ==========================================
  private setupStorageListener() {
    window.addEventListener('storage', (e) => {
      if (!e.key || !e.newValue) return;
      const entity = STORAGE_KEY_TO_ENTITY[e.key];
      if (!entity) return;
      try {
        const parsed = JSON.parse(e.newValue);
        this.notifyEntityListeners(entity, parsed, { action: 'storage_sync' });
      } catch {}
    });
  }

  // ==========================================
  // Aplicar tombstones de exclusão vindos do servidor
  // ==========================================
  private applyServerTombstones(payload: Record<string, any>) {
    if (!payload || typeof payload !== 'object') return;
    if (Array.isArray(payload.deletedTaskIds)) {
      payload.deletedTaskIds.forEach((id: any) => {
        if (id) markTaskDeleted(String(id));
      });
    }
    if (Array.isArray(payload.deletedProjectIds)) {
      payload.deletedProjectIds.forEach((id: any) => {
        if (id) markProjectDeleted(String(id));
      });
    }
    if (Array.isArray(payload.deletedWorkspaceIds)) {
      payload.deletedWorkspaceIds.forEach((id: any) => {
        if (id) markWorkspaceDeleted(String(id));
      });
    }
  }

  // ==========================================
  // Mensagens Recebidas
  // ==========================================
  private handleIncomingMessage(msg: SyncMessage, _source: 'websocket' | 'broadcast') {
    if (!msg || typeof msg !== 'object') return;

    if (typeof msg.version === 'number') {
      this.updateKnownServerVersion(msg.version);
    }

    // Ignora mensagens enviadas por esta mesma instância
    if (msg.clientId === this.clientId) {
      return;
    }

    if (msg.type === 'INITIAL_STATE' && msg.payload) {
      const incomingAction = String(msg.actionMeta?.action || '');
      const incomingResetAt = msg.actionMeta?.lastResetAt || (msg.payload as any)?.lastResetAt || null;
      const isLiveReset = incomingAction === 'reset_test_data';

      if (incomingResetAt && typeof window !== 'undefined') {
        try {
          const localResetRaw = localStorage.getItem('operatask_clean_v1_last_reset_at');
          const localResetTs = localResetRaw ? Date.parse(localResetRaw) : 0;
          const serverResetTs = Date.parse(incomingResetAt);
          if (!Number.isNaN(serverResetTs) && serverResetTs > (Number.isNaN(localResetTs) ? 0 : localResetTs)) {
            localStorage.setItem('operatask_clean_v1_last_reset_at', incomingResetAt);
          }
        } catch {}
      }

      // Propaga tombstones ANTES de notificar entidades para que exclusões reflitam imediatamente
      this.applyServerTombstones(msg.payload as Record<string, any>);

      // Garante ordem determinística: workspaces -> projects -> demais entidades (incluindo tasks)
      const entityOrder: Record<string, number> = {
        workspaces: 0,
        users: 1,
        projects: 2,
        tasks: 3,
      };
      const orderedEntries = Object.entries(msg.payload).sort(
        ([a], [b]) => (entityOrder[a] ?? 10) - (entityOrder[b] ?? 10)
      );

      orderedEntries.forEach(([entity, data]) => {
        if (
          entity === 'lastResetAt' ||
          entity === 'version' ||
          entity === 'deletedTaskIds' ||
          entity === 'deletedProjectIds' ||
          entity === 'deletedWorkspaceIds'
        ) {
          return;
        }
        if (!(entity in ENTITY_TO_STORAGE_KEY)) return;

        const meta = isLiveReset
          ? { action: 'reset_test_data' }
          : incomingAction && incomingAction !== 'initial_sync'
          ? { action: incomingAction }
          : { action: 'initial_sync' };
        this.notifyEntityListeners(entity as SyncEntity, data, meta);
      });
      return;
    }

    if (msg.type === 'SYNC_UPDATE' && msg.entity && msg.payload !== undefined) {
      this.notifyEntityListeners(msg.entity, msg.payload, msg.actionMeta);
      if (msg.entity === 'tasks' && Array.isArray(msg.payload)) {
        this.ensureProjectForIncomingTasks(msg.payload);
      }
    }
  }

  private notifyEntityListeners(entity: SyncEntity, data: any, meta?: SyncMessage['actionMeta']) {
    const storageKey = ENTITY_TO_STORAGE_KEY[entity];
    let resolvedData = data;
    const action = String(meta?.action || '');
    const isDestructiveAction =
      action.includes('delete') || action.includes('reset') || action.includes('replace');

    const isAuthoritativeWorkspaceAction =
      isDestructiveAction ||
      action === 'update_workspace' ||
      action === 'remove_member' ||
      action === 'sync_user_workspaces' ||
      action === 'reorder_workspaces' ||
      action === 'storage_sync';

    const isAuthoritativeProjectAction =
      isDestructiveAction ||
      action === 'update_project' ||
      action === 'supabase_update_project' ||
      action === 'archive_project' ||
      action === 'delete_column' ||
      action === 'archive_column' ||
      action === 'reorder_columns' ||
      action === 'update_column' ||
      action === 'storage_sync';

    if (entity === 'tasks' && isDestructiveAction && meta?.targetId) {
      markTaskDeleted(meta.targetId);
    }
    if (entity === 'projects' && action.includes('delete') && !action.includes('column') && meta?.targetId) {
      markProjectDeleted(meta.targetId);
    }
    if (entity === 'workspaces' && action === 'delete_workspace' && meta?.targetId) {
      markWorkspaceDeleted(meta.targetId);
    }

    if (
      storageKey &&
      typeof window !== 'undefined' &&
      Array.isArray(data) &&
      entity === 'tasks'
    ) {
      const deletedIds = getDeletedTaskIds();
      const deletedSet = new Set(deletedIds);
      if ((action === 'conflict_reconciled' || action === 'supabase_db_sync') && meta?.targetId) {
        const targetTask = data.find((t: any) => t && t.id === meta.targetId);
        try {
          const existingRaw = localStorage.getItem(storageKey);
          const existingArr = existingRaw ? JSON.parse(existingRaw) : [];
          if (targetTask && Array.isArray(existingArr) && existingArr.length > 0) {
            const exists = existingArr.some((t: any) => t?.id === meta.targetId);
            resolvedData = (exists
              ? existingArr.map((t: any) => (t?.id === meta.targetId ? targetTask : t))
              : [targetTask, ...existingArr]
            ).filter((t: any) => t && t.id && !deletedSet.has(t.id));
          } else {
            resolvedData = data.filter((t: any) => t && t.id && !deletedSet.has(t.id));
          }
        } catch {
          resolvedData = data.filter((t: any) => t && t.id && !deletedSet.has(t.id));
        }
      } else if (action === 'delete_task' && meta?.targetId) {
        try {
          const existingRaw = localStorage.getItem(storageKey);
          const existingArr = existingRaw ? JSON.parse(existingRaw) : [];
          const baseList = Array.isArray(existingArr) && existingArr.length > 0 ? existingArr : data;
          resolvedData = baseList.filter(
            (t: any) => t && t.id && t.id !== meta.targetId && !deletedSet.has(t.id)
          );
        } catch {
          resolvedData = data.filter((t: any) => t && t.id && !deletedSet.has(t.id));
        }
      } else if (isDestructiveAction) {
        resolvedData = data.filter((t: any) => t && t.id && !deletedSet.has(t.id));
      } else {
        try {
          const existingRaw = localStorage.getItem(storageKey);
          const existingArr = existingRaw ? JSON.parse(existingRaw) : [];
          if (Array.isArray(existingArr)) {
            resolvedData = mergeTaskLists(existingArr, data, deletedIds);
          } else {
            resolvedData = data.filter((t: any) => t && t.id && !deletedSet.has(t.id));
          }
        } catch {}
      }
    } else if (
      storageKey &&
      typeof window !== 'undefined' &&
      Array.isArray(data) &&
      entity === 'workspaces'
    ) {
      const deletedWsSet = new Set(getDeletedWorkspaceIds());
      if (action === 'delete_workspace' && meta?.targetId) {
        try {
          const existingRaw = localStorage.getItem(storageKey);
          const existingArr = existingRaw ? JSON.parse(existingRaw) : [];
          const baseList = Array.isArray(existingArr) && existingArr.length > 0 ? existingArr : data;
          resolvedData = baseList.filter(
            (w: any) => w?.id && w.id !== meta.targetId && !deletedWsSet.has(w.id)
          );
        } catch {
          resolvedData = data.filter((w: any) => w?.id && !deletedWsSet.has(w.id));
        }
      } else if (isDestructiveAction) {
        resolvedData = data.filter((w: any) => w?.id && !deletedWsSet.has(w.id));
      } else {
        try {
          const existingRaw = localStorage.getItem(storageKey);
          const existingArr = existingRaw ? JSON.parse(existingRaw) : [];
          if (Array.isArray(existingArr) && existingArr.length > 0) {
            const map = new Map<string, any>();
            existingArr.forEach((item: any) => {
              if (item?.id && !deletedWsSet.has(item.id)) map.set(item.id, item);
            });
            data.forEach((incoming: any) => {
              if (!incoming?.id || deletedWsSet.has(incoming.id)) return;
              const prev = map.get(incoming.id);
              if (prev) {
                if (isAuthoritativeWorkspaceAction && Array.isArray(incoming.members)) {
                  map.set(incoming.id, { ...prev, ...incoming, members: incoming.members });
                } else {
                  const memberMap = new Map<string, any>();
                  (Array.isArray(prev.members) ? prev.members : []).forEach((m: any) => {
                    if (m && m.userId) memberMap.set(m.userId, m);
                  });
                  (Array.isArray(incoming.members) ? incoming.members : []).forEach((m: any) => {
                    if (m && m.userId) memberMap.set(m.userId, m);
                  });
                  map.set(incoming.id, {
                    ...prev,
                    ...incoming,
                    members: Array.from(memberMap.values()),
                  });
                }
              } else {
                map.set(incoming.id, incoming);
              }
            });
            resolvedData = Array.from(map.values());
          } else {
            resolvedData = data.filter((w: any) => w?.id && !deletedWsSet.has(w.id));
          }
        } catch {}
      }
    } else if (
      storageKey &&
      typeof window !== 'undefined' &&
      Array.isArray(data) &&
      entity === 'projects'
    ) {
      const deletedProjSet = new Set(getDeletedProjectIds());
      const deletedWsSet = new Set(getDeletedWorkspaceIds());
      const isProjectDeleteById =
        action === 'delete_project' && Boolean(meta?.targetId);
      const isNonColumnDestructive =
        (action.includes('delete') && !action.includes('column')) ||
        action.includes('reset') ||
        action.includes('replace');

      if (action === 'conflict_reconciled' && meta?.targetId) {
        const targetProj = data.find((p: any) => p && p.id === meta.targetId);
        try {
          const existingRaw = localStorage.getItem(storageKey);
          const existingArr = existingRaw ? JSON.parse(existingRaw) : [];
          if (targetProj && Array.isArray(existingArr) && existingArr.length > 0) {
            const sanitizedTarget = { ...targetProj, columns: dedupeColumnsById(targetProj.columns) };
            const exists = existingArr.some((p: any) => p?.id === meta.targetId);
            resolvedData = (exists
              ? existingArr.map((p: any) => (p?.id === meta.targetId ? sanitizedTarget : p))
              : [...existingArr, sanitizedTarget]
            ).filter((p: any) => p?.id && !deletedProjSet.has(p.id) && !deletedWsSet.has(p.workspaceId));
          } else {
            resolvedData = data.filter(
              (p: any) => p?.id && !deletedProjSet.has(p.id) && !deletedWsSet.has(p.workspaceId)
            );
          }
        } catch {
          resolvedData = data.filter(
            (p: any) => p?.id && !deletedProjSet.has(p.id) && !deletedWsSet.has(p.workspaceId)
          );
        }
      } else if (isProjectDeleteById && meta?.targetId) {
        try {
          const existingRaw = localStorage.getItem(storageKey);
          const existingArr = existingRaw ? JSON.parse(existingRaw) : [];
          const baseList = Array.isArray(existingArr) && existingArr.length > 0 ? existingArr : data;
          resolvedData = baseList.filter(
            (p: any) =>
              p?.id &&
              p.id !== meta.targetId &&
              !deletedProjSet.has(p.id) &&
              !deletedWsSet.has(p.workspaceId)
          );
        } catch {
          resolvedData = data.filter(
            (p: any) => p?.id && !deletedProjSet.has(p.id) && !deletedWsSet.has(p.workspaceId)
          );
        }
      } else if (isNonColumnDestructive) {
        resolvedData = data.filter(
          (p: any) => p?.id && !deletedProjSet.has(p.id) && !deletedWsSet.has(p.workspaceId)
        );
      } else {
        try {
          const existingRaw = localStorage.getItem(storageKey);
          const existingArr = existingRaw ? JSON.parse(existingRaw) : [];
          let localTasksForCols: any[] = [];
          if (!isAuthoritativeProjectAction) {
            try {
              const rawTasks = localStorage.getItem('operatask_clean_v1_tasks');
              const parsedTasks = rawTasks ? JSON.parse(rawTasks) : [];
              if (Array.isArray(parsedTasks)) localTasksForCols = parsedTasks;
            } catch {}
          }

          if (Array.isArray(existingArr) && existingArr.length > 0) {
            const map = new Map<string, any>();
            existingArr.forEach((item: any) => {
              if (item?.id && !deletedProjSet.has(item.id) && !deletedWsSet.has(item.workspaceId)) {
                map.set(item.id, item);
              }
            });
            data.forEach((incoming: any) => {
              if (!incoming?.id || deletedProjSet.has(incoming.id) || deletedWsSet.has(incoming.workspaceId)) {
                return;
              }
              const prev = map.get(incoming.id);
              if (prev) {
                const isLiveDbProjectEvent =
                  action === 'supabase_update_project' && (!meta?.targetId || meta.targetId === incoming.id);
                const isCloudResync = action === 'cloud_resync';
                const hasIncomingUpdatedAt = Boolean(incoming.updatedAt);

                if (isLiveDbProjectEvent) {
                  map.set(incoming.id, {
                    ...prev,
                    ...incoming,
                    columns: dedupeColumnsById(incoming.columns),
                  });
                } else if (
                  isCloudResync &&
                  !hasIncomingUpdatedAt &&
                  !StorageService.isProjectMutationInFlight(incoming.id)
                ) {
                  // Tabela projects sem coluna updated_at: confia diretamente na leitura da nuvem
                  map.set(incoming.id, {
                    ...prev,
                    ...incoming,
                    columns: dedupeColumnsById(incoming.columns),
                  });
                } else {
                  const mergedProj = mergeProjectRecord(prev, {
                    ...incoming,
                    columns: dedupeColumnsById(incoming.columns),
                  });
                  const prevTs = Date.parse(prev.updatedAt || prev.createdAt || '') || 0;
                  const incTs = Date.parse(incoming.updatedAt || incoming.createdAt || '') || 0;
                  const prevVer = typeof prev.version === 'number' ? prev.version : 0;
                  const incVer = typeof incoming.version === 'number' ? incoming.version : 0;
                  const prevIsStrictlyNewer =
                    (prevVer > 0 && incVer > 0 && prevVer > incVer) ||
                    (hasIncomingUpdatedAt && prevTs > incTs);

                  if (prevIsStrictlyNewer) {
                    // Preserva estado local mais recente (ex.: arquivamento/restauração recém-aplicado)
                    map.set(incoming.id, { ...mergedProj, columns: dedupeColumnsById(prev.columns) });
                  } else if (
                    (isAuthoritativeProjectAction || isCloudResync) &&
                    Array.isArray(incoming.columns) &&
                    incoming.columns.length > 0
                  ) {
                    map.set(incoming.id, {
                      ...mergedProj,
                      columns: dedupeColumnsById(incoming.columns),
                    });
                  } else {
                    const resolvedCols = mergeProjectColumns(
                      prev.columns,
                      incoming.columns,
                      incoming.id,
                      localTasksForCols
                    );
                    map.set(incoming.id, { ...mergedProj, columns: dedupeColumnsById(resolvedCols) });
                  }
                }
              } else {
                map.set(incoming.id, { ...incoming, columns: dedupeColumnsById(incoming.columns) });
              }
            });
            resolvedData = Array.from(map.values());
          } else {
            resolvedData = data
              .filter((p: any) => p?.id && !deletedProjSet.has(p.id) && !deletedWsSet.has(p.workspaceId))
              .map((p: any) => ({ ...p, columns: dedupeColumnsById(p.columns) }));
          }
        } catch {}
      }
    } else if (
      storageKey &&
      typeof window !== 'undefined' &&
      Array.isArray(data) &&
      !isDestructiveAction &&
      (entity === 'users' || entity === 'clients')
    ) {
      try {
        const existingRaw = localStorage.getItem(storageKey);
        const existingArr = existingRaw ? JSON.parse(existingRaw) : [];
        if (Array.isArray(existingArr) && existingArr.length > 0) {
          const map = new Map<string, any>();
          existingArr.forEach((item: any) => {
            if (item && item.id) map.set(item.id, item);
          });
          data.forEach((incoming: any) => {
            if (!incoming || !incoming.id) return;
            const prev = map.get(incoming.id);
            map.set(incoming.id, prev ? { ...prev, ...incoming } : incoming);
          });
          resolvedData = Array.from(map.values());
        }
      } catch {}
    } else if (
      storageKey &&
      typeof window !== 'undefined' &&
      Array.isArray(data) &&
      entity === 'activities'
    ) {
      const deletedWsIds = getDeletedWorkspaceIds();
      if (isDestructiveAction) {
        const deletedWsSet = new Set(deletedWsIds);
        resolvedData = data
          .filter((a: any) => a?.id && (!a.workspaceId || !deletedWsSet.has(a.workspaceId)))
          .slice(0, 500);
      } else {
        try {
          const existingRaw = localStorage.getItem(storageKey);
          const existingArr = existingRaw ? JSON.parse(existingRaw) : [];
          if (Array.isArray(existingArr)) {
            resolvedData = mergeActivityLists(existingArr, data, deletedWsIds, 500);
          } else {
            resolvedData = mergeActivityLists([], data, deletedWsIds, 500);
          }
        } catch {}
      }
    } else if (
      storageKey &&
      typeof window !== 'undefined' &&
      Array.isArray(data) &&
      entity === 'stock_withdrawals'
    ) {
      const deletedWsIds = getDeletedWorkspaceIds();
      if (isDestructiveAction) {
        const deletedWsSet = new Set(deletedWsIds);
        resolvedData = data
          .filter((item: any) => item?.id && (!item.workspaceId || !deletedWsSet.has(item.workspaceId)))
          .slice(0, 500);
      } else {
        try {
          const existingRaw = localStorage.getItem(storageKey);
          const existingArr = existingRaw ? JSON.parse(existingRaw) : [];
          resolvedData = mergeStockWithdrawalLogs(
            Array.isArray(existingArr) ? existingArr : [],
            data,
            deletedWsIds,
            500
          );
        } catch {}
      }
    }

    if (storageKey && typeof window !== 'undefined' && resolvedData !== undefined) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(resolvedData));
      } catch {}
    }

    const entityListeners = this.listeners.get(entity);
    if (!entityListeners || entityListeners.size === 0) return;

    entityListeners.forEach((callback) => {
      try {
        callback(resolvedData, meta);
      } catch (err) {
        console.error(`Erro no listener realtime de ${entity}:`, err);
      }
    });
  }

  public async fetchServerState(force = false): Promise<boolean> {
    if (typeof window === 'undefined' || !isServerApiAvailable()) return false;
    if (this.isFetchingServerState) return false;
    this.isFetchingServerState = true;

    try {
      const qs = !force && this.lastServerVersion > 0 ? `?since=${this.lastServerVersion}` : '';
      const res = await fetch(`/api/sync/state${qs}`, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
        },
      });

      if (res.ok) {
        const json = await res.json();
        const nextVersion = Number(json.version || json.data?.version || 0);
        if (nextVersion > 0) {
          this.updateKnownServerVersion(nextVersion);
        }

        if (json.unchanged === true) {
          return true;
        }

        const data = json.data || json;
        if (data && typeof data === 'object') {
          const serverResetAt = data.lastResetAt || json.lastResetAt || null;
          try {
            const localResetRaw = localStorage.getItem('operatask_clean_v1_last_reset_at');
            const localResetTs = localResetRaw ? Date.parse(localResetRaw) : 0;
            const serverResetTs = serverResetAt ? Date.parse(serverResetAt) : 0;
            if (!Number.isNaN(serverResetTs) && serverResetTs > (Number.isNaN(localResetTs) ? 0 : localResetTs)) {
              localStorage.setItem('operatask_clean_v1_last_reset_at', serverResetAt);
            }
          } catch {}

          // Aplica tombstones recebidos do servidor ANTES de notificar as entidades
          this.applyServerTombstones(data);

          const syncAction = 'http_sync';
          const entityOrder: Record<string, number> = {
            workspaces: 0,
            users: 1,
            projects: 2,
            tasks: 3,
          };
          const orderedEntries = Object.entries(data).sort(
            ([a], [b]) => (entityOrder[a] ?? 10) - (entityOrder[b] ?? 10)
          );
          orderedEntries.forEach(([entity, val]) => {
            if (
              entity === 'lastResetAt' ||
              entity === 'version' ||
              entity === 'deletedTaskIds' ||
              entity === 'deletedProjectIds' ||
              entity === 'deletedWorkspaceIds'
            ) {
              return;
            }
            if (!(entity in ENTITY_TO_STORAGE_KEY)) return;
            // Evita que instâncias serverless frias (array vazio) apaguem tags/notificações/fichas locais válidas
            if (
              Array.isArray(val) &&
              val.length === 0 &&
              (entity === 'tags' || entity === 'notifications' || entity === 'fichas_tecnicas')
            ) {
              return;
            }
            this.notifyEntityListeners(entity as SyncEntity, val, { action: syncAction });
          });
          return true;
        }
      } else if (res.status === 404) {
        setServerApiAvailable(false);
      }
    } catch (e) {
      // NUNCA desabilita permanentemente o servidor em quedas transitórias de rede mobile (4G/5G/Wi-Fi)
      console.warn('Falha temporária ao sincronizar estado com o servidor:', e);
    } finally {
      this.isFetchingServerState = false;
    }
    return false;
  }

  // ==========================================
  // Publicar Atualização
  // ==========================================
  public broadcast<T = any>(
    entity: SyncEntity,
    payload: T,
    actionMeta?: SyncMessage['actionMeta']
  ) {
    const message: SyncMessage<T> = {
      type: 'SYNC_UPDATE',
      entity,
      payload,
      clientId: this.clientId,
      timestamp: new Date().toISOString(),
      actionMeta,
    };

    // 1. BroadcastChannel (outras abas no mesmo navegador)
    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.postMessage(message);
      } catch (e) {
        console.warn('Falha no broadcast local:', e);
      }
    }

    // 2. WebSocket (outros dispositivos conectados: Android, iOS, computadores)
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(message));
      } catch (e) {
        console.warn('Falha no envio WebSocket (enfileirado para reconexão):', e);
        this.pendingWsBroadcasts.set(entity, message);
      }
    } else if (this.hasConnectedWsOnce) {
      // Guarda a atualização mais recente por entidade para enviar assim que o WS reconectar
      this.pendingWsBroadcasts.set(entity, message);
    }

    // 3. Supabase Realtime Broadcast (multiplataforma: Android, iOS, Web e Desktop no mesmo workspace)
    if (this.supabaseBroadcastChannel && this.isBroadcastSubscribed) {
      try {
        this.supabaseBroadcastChannel.send({
          type: 'broadcast',
          event: 'entity_sync',
          payload: message,
        });
      } catch (e) {
        console.warn('Falha no broadcast Supabase (enfileirado):', e);
        if (this.pendingSupabaseBroadcasts.length < 25) {
          this.pendingSupabaseBroadcasts.push(message);
        }
      }
    } else if (SupabaseService.isConfigured() && this.activeWorkspaceId) {
      // Enfileira brevemente durante reconexão mobile (limite seguro de 25 mensagens)
      if (this.pendingSupabaseBroadcasts.length < 25) {
        this.pendingSupabaseBroadcasts.push(message);
      }
    }
  }

  /**
   * Envia lotes de cards em pacotes compactos (<= 24KB por mensagem) para impedir que o
   * Supabase Realtime Broadcast descarte silenciosamente payloads grandes ao criar ou duplicar quadros.
   */
  public broadcastTasksChunked(tasks: any[], actionMeta?: SyncMessage['actionMeta']) {
    if (!Array.isArray(tasks) || tasks.length === 0) return;

    const MAX_CHUNK_BYTES = 24000;
    const compactTaskForBroadcast = (task: any): any => {
      try {
        if (JSON.stringify(task).length <= MAX_CHUNK_BYTES) return task;
      } catch {}
      // Se um único card possui anexos data:URL muito grandes, remove apenas a URL inline no broadcast
      // (o card completo continua gravado no Supabase e é reidratado normalmente).
      const safeAttachments = Array.isArray(task?.attachments)
        ? task.attachments.map((att: any) =>
            att && typeof att.url === 'string' && att.url.startsWith('data:') && att.url.length > 4000
              ? { ...att, url: '' }
              : att
          )
        : [];
      return { ...task, attachments: safeAttachments };
    };

    let currentChunk: any[] = [];
    let currentBytes = 2;

    for (const rawTask of tasks) {
      if (!rawTask) continue;
      const safeTask = compactTaskForBroadcast(rawTask);
      let itemBytes = 512;
      try {
        itemBytes = JSON.stringify(safeTask).length + 2;
      } catch {}

      if (currentChunk.length > 0 && currentBytes + itemBytes > MAX_CHUNK_BYTES) {
        this.broadcast('tasks', currentChunk, actionMeta);
        currentChunk = [];
        currentBytes = 2;
      }
      currentChunk.push(safeTask);
      currentBytes += itemBytes;
    }

    if (currentChunk.length > 0) {
      this.broadcast('tasks', currentChunk, actionMeta);
    }
  }

  // ==========================================
  // Assinar Entidade
  // ==========================================
  public subscribe<T = any>(
    entity: SyncEntity,
    callback: EntityListener<T>
  ): () => void {
    if (!this.listeners.has(entity)) {
      this.listeners.set(entity, new Set());
    }

    const set = this.listeners.get(entity)!;
    set.add(callback as EntityListener);

    return () => {
      set.delete(callback as EntityListener);
    };
  }
}

export const RealtimeService = new RealtimeServiceImpl();
