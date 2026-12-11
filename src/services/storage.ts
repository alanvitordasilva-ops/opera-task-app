import {
  User,
  Workspace,
  Project,
  Task,
  Tag,
  WorkspaceActivity,
  Notification,
  BoardColumn,
  Priority,
  SaveStatus,
  SaveState,
  FichaTecnica,
  WorkspaceRole,
  ClientCompany,
  ClientStatus,
  ClientPlan,
  PaymentStatus,
  PLAN_CONFIGS,
  SupportModeState,
  SubscriptionPlan,
  DEFAULT_SUBSCRIPTION_PLANS,
  normalizePlan,
  ChecklistPatch,
  StockWithdrawalLog,
} from '../types/index.ts';
import { SupabaseService } from './supabaseService.ts';
import { RealtimeService, SyncEntity } from './realtimeService.ts';
import {
  isUserMaster,
  getUserIdentifiers,
  sortWorkspacesByOrder,
  mergeTaskLists,
  getDeletedTaskIds,
  markTaskDeleted,
  clearTaskDeleted,
  getDeletedProjectIds,
  markProjectDeleted,
  clearProjectDeleted,
  getDeletedWorkspaceIds,
  markWorkspaceDeleted,
  clearWorkspaceDeleted,
  mergeProjectColumns,
  mergeActivityLists,
  mergeStockWithdrawalLogs,
  diffObjectFields,
  applyChecklistPatch,
  getTaskFieldLabel,
  getProjectFieldLabel,
  dedupeColumnsById,
  mergeProjectRecord,
} from '../utils/helpers.ts';

const STORAGE_KEYS = {
  USERS: 'operatask_clean_v1_users',
  CURRENT_USER_ID: 'operatask_clean_v1_current_user_id',
  AUTH_STATUS: 'operatask_clean_v1_auth_status',
  WORKSPACES: 'operatask_clean_v1_workspaces',
  CURRENT_WORKSPACE_ID: 'operatask_clean_v1_current_workspace_id',
  PROJECTS: 'operatask_clean_v1_projects',
  TASKS: 'operatask_clean_v1_tasks',
  TAGS: 'operatask_clean_v1_tags',
  ACTIVITIES: 'operatask_clean_v1_activities',
  NOTIFICATIONS: 'operatask_clean_v1_notifications',
  THEME: 'operatask_clean_v1_theme',
  VIEW_MODE: 'operatask_clean_v1_view_mode',
  FICHAS_TECNICAS: 'operatask_clean_v1_fichas_tecnicas',
  CLIENTS: 'operatask_clean_v1_clients',
  SUPPORT_MODE: 'operatask_clean_v1_support_mode',
  SUBSCRIPTION_PLANS: 'operatask_clean_v1_subscription_plans',
  STOCK_WITHDRAWALS: 'operatask_clean_v1_stock_withdrawals',
  LAST_RESET_AT: 'operatask_clean_v1_last_reset_at',
};

const CORE_SYSTEM_IDS = new Set([
  'user-master-alan',
  'ws-principal',
  'proj-ws-principal-principal',
  'client-matriz',
  'tenant-matriz',
]);

function getLocalLastResetAtMs(): number {
  try {
    if (typeof window === 'undefined') return 0;
    const raw = localStorage.getItem(STORAGE_KEYS.LAST_RESET_AT);
    if (!raw) return 0;
    const ts = Date.parse(raw);
    return Number.isNaN(ts) ? 0 : ts;
  } catch {
    return 0;
  }
}

function isPreResetZombieRecord(record: any, resetMs: number): boolean {
  if (!resetMs || !record || typeof record !== 'object') return false;
  if (record.id && CORE_SYSTEM_IDS.has(String(record.id))) return false;
  const createdRaw = record.createdAt || record.created_at || record.updatedAt || record.updated_at;
  if (!createdRaw) return false;
  const ts = Date.parse(String(createdRaw));
  if (Number.isNaN(ts)) return false;
  return ts <= resetMs;
}

export const MASTER_USER: User = {
  id: 'user-master-alan',
  name: 'Alan Silva (Master)',
  username: 'alan',
  email: 'alanvitordasilva@gmail.com.br',
  password: '273021',
  avatarColor: '#173653',
  title: 'Super Administrador / Master',
  systemRole: 'master',
  isSuperAdmin: true,
  status: 'active',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  bio: 'Conta Master com acesso total e irrestrito a todas as configurações, workspaces e dados do OperaTask.',
};

export const DEFAULT_USERS: User[] = [
  MASTER_USER,
];

export const DEFAULT_FICHAS_TECNICAS: FichaTecnica[] = [
  {
    id: 'ft-pao-frances',
    nomeItem: 'Pão Francês Tradicional',
    rendimento: '50 unidades (aprox. 5 Kg)',
    observacoes: 'Receita padrão de panificação artesanal com fermentação biológica controlada.',
    updatedAt: '2026-01-15T10:00:00.000Z',
    ingredientes: [
      { id: 'ing-pf-1', nome: 'Farinha de Trigo Especial', quantidade: '5', unidade: 'Kg' },
      { id: 'ing-pf-2', nome: 'Água Gelada Filtrada', quantidade: '3', unidade: 'Litros' },
      { id: 'ing-pf-3', nome: 'Fermento Biológico Fresco', quantidade: '0.15', unidade: 'Kg' },
      { id: 'ing-pf-4', nome: 'Sal Refinado', quantidade: '0.10', unidade: 'Kg' },
      { id: 'ing-pf-5', nome: 'Melhorador de Farinha', quantidade: '0.05', unidade: 'Kg' },
    ],
  },
  {
    id: 'ft-bolo-cenoura',
    nomeItem: 'Bolo de Cenoura Caseiro',
    rendimento: '2 formas de 25cm (aprox. 3 Kg)',
    observacoes: 'Bolo fofinho tradicional com cobertura de chocolate.',
    updatedAt: '2026-01-20T14:30:00.000Z',
    ingredientes: [
      { id: 'ing-bc-1', nome: 'Farinha de Trigo', quantidade: '1.2', unidade: 'Kg' },
      { id: 'ing-bc-2', nome: 'Cenouras Frescas Raladas', quantidade: '0.8', unidade: 'Kg' },
      { id: 'ing-bc-3', nome: 'Açúcar Cristal', quantidade: '0.9', unidade: 'Kg' },
      { id: 'ing-bc-4', nome: 'Óleo Vegetal', quantidade: '0.4', unidade: 'Litros' },
      { id: 'ing-bc-5', nome: 'Leite Integral', quantidade: '0.3', unidade: 'Litros' },
      { id: 'ing-bc-6', nome: 'Fermento Químico em Pó', quantidade: '0.04', unidade: 'Kg' },
    ],
  },
  {
    id: 'ft-pizza-artesanal',
    nomeItem: 'Massa de Pizza Artesanal',
    rendimento: '10 discos grandes (aprox. 4.5 Kg)',
    observacoes: 'Massa leve com maturação de 24h na câmara fria.',
    updatedAt: '2026-02-01T11:15:00.000Z',
    ingredientes: [
      { id: 'ing-pz-1', nome: 'Farinha de Trigo Tipo 00', quantidade: '3.5', unidade: 'Kg' },
      { id: 'ing-pz-2', nome: 'Água Mineral Gelada', quantidade: '2.1', unidade: 'Litros' },
      { id: 'ing-pz-3', nome: 'Azeite de Oliva Extra Virgem', quantidade: '0.15', unidade: 'Litros' },
      { id: 'ing-pz-4', nome: 'Sal Marinho', quantidade: '0.07', unidade: 'Kg' },
      { id: 'ing-pz-5', nome: 'Fermento Biológico Seco', quantidade: '0.02', unidade: 'Kg' },
    ],
  },
  {
    id: 'ft-molho-pomodoro',
    nomeItem: 'Molho de Tomate Rústico Pomodoro',
    rendimento: 'Aprox. 7 Litros',
    observacoes: 'Cozimento lento em fogo brando por 4 horas.',
    updatedAt: '2026-02-10T09:00:00.000Z',
    ingredientes: [
      { id: 'ing-mp-1', nome: 'Tomates San Marzano Frescos', quantidade: '8', unidade: 'Kg' },
      { id: 'ing-mp-2', nome: 'Água Mineral', quantidade: '1.5', unidade: 'Litros' },
      { id: 'ing-mp-3', nome: 'Azeite de Oliva Extra Virgem', quantidade: '0.35', unidade: 'Litros' },
      { id: 'ing-mp-4', nome: 'Alho Fresco Picado', quantidade: '0.12', unidade: 'Kg' },
      { id: 'ing-mp-5', nome: 'Manjericão Fresco', quantidade: '0.10', unidade: 'Kg' },
      { id: 'ing-mp-6', nome: 'Sal Marinho', quantidade: '0.08', unidade: 'Kg' },
    ],
  },
  {
    id: 'ft-recheio-chocolate',
    nomeItem: 'Recheio de Chocolate Trufado',
    rendimento: 'Aprox. 5.5 Kg',
    observacoes: 'Emulsão homogênea a 45°C.',
    updatedAt: '2026-02-15T16:45:00.000Z',
    ingredientes: [
      { id: 'ing-rc-1', nome: 'Chocolate Meio Amargo 54%', quantidade: '2.5', unidade: 'Kg' },
      { id: 'ing-rc-2', nome: 'Creme de Leite Fresco', quantidade: '1.8', unidade: 'Litros' },
      { id: 'ing-rc-3', nome: 'Leite Condensado', quantidade: '1.2', unidade: 'Kg' },
      { id: 'ing-rc-4', nome: 'Manteiga sem Sal', quantidade: '0.25', unidade: 'Kg' },
    ],
  },
];

export const DEFAULT_TAGS: Tag[] = [
  { id: 'tag-frontend', name: 'Frontend', color: '#2563eb' },
  { id: 'tag-design', name: 'Design & UX', color: '#db2777' },
  { id: 'tag-backend', name: 'Backend & API', color: '#ea580c' },
  { id: 'tag-bug', name: 'Bug Crítico', color: '#dc2626' },
  { id: 'tag-feature', name: 'Nova Feature', color: '#059669' },
  { id: 'tag-devops', name: 'Infra / Cloud', color: '#7c3aed' },
];

export const DEFAULT_WORKSPACES: Workspace[] = [
  {
    id: 'ws-principal',
    name: 'Meu Workspace',
    slug: 'meu-workspace',
    description: 'Espaço de trabalho corporativo',
    logoColor: '#173653',
    ownerId: MASTER_USER.id,
    members: [
      { userId: MASTER_USER.id, role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export const DEFAULT_CLIENTS: ClientCompany[] = [
  {
    id: 'client-matriz',
    name: 'OperaTask Matriz (Workspace Principal)',
    legalName: 'OperaTask Tecnologia & Gestão',
    status: 'active',
    plan: 'enterprise',
    paymentStatus: 'paid',
    primaryWorkspaceId: 'ws-principal',
    workspaceIds: ['ws-principal'],
    ownerId: MASTER_USER.id,
    ownerName: MASTER_USER.name,
    ownerEmail: MASTER_USER.email,
    createdAt: '2026-01-01T00:00:00.000Z',
    lastAccessAt: new Date().toISOString(),
    planStartDate: '2026-01-01T00:00:00.000Z',
    planExpiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
    nextBillingDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    maxUsers: 999,
    monthlyFee: 0,
    notes: 'Empresa Matriz principal da plataforma OperaTask (Super Administrador)',
  },
];

// Limpeza total garantida de contas antigas e dados mockados para deixar a plataforma 100% limpa
try {
  if (typeof window !== 'undefined' && localStorage.getItem('operatask_clean_system_v1') !== 'true') {
    const legacyKeys = [
      'taskflow_v2_users',
      'taskflow_v2_current_user_id',
      'taskflow_v2_workspaces',
      'taskflow_v2_current_workspace_id',
      'taskflow_v2_projects',
      'taskflow_v2_tasks',
      'taskflow_v2_tags',
      'taskflow_v2_activities',
      'taskflow_v2_notifications',
      'operatask_v3_auth_status',
      'operatask_v3_cleaned_quadros',
    ];
    legacyKeys.forEach((k) => localStorage.removeItem(k));

    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(DEFAULT_USERS));
    localStorage.setItem(STORAGE_KEYS.CURRENT_USER_ID, MASTER_USER.id);
    localStorage.setItem(STORAGE_KEYS.WORKSPACES, JSON.stringify(DEFAULT_WORKSPACES));
    localStorage.setItem(STORAGE_KEYS.CURRENT_WORKSPACE_ID, DEFAULT_WORKSPACES[0].id);
    localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.ACTIVITIES, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.AUTH_STATUS, 'false'); // Inicia deslogado na tela limpa
    localStorage.setItem('operatask_clean_system_v1', 'true');
  }
} catch (e) {
  console.warn('Storage initial cleanup note:', e);
}

// Data e horário relativo auxiliar (formato YYYY-MM-DDTHH:mm)
const getFormattedDate = (offsetDays: number = 0, timeStr: string = '18:00'): string => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const dateStr = d.toISOString().split('T')[0];
  return `${dateStr}T${timeStr}`;
};

const DEFAULT_COLUMNS_1: BoardColumn[] = [
  { id: 'col-backlog', title: 'Backlog', color: '#64748b', order: 0 },
  { id: 'col-progress', title: 'Em Andamento', color: '#2563eb', order: 1 },
  { id: 'col-review', title: 'Revisão / QA', color: '#d97706', order: 2 },
  { id: 'col-done', title: 'Concluído', color: '#059669', order: 3, isCompletedColumn: true },
];

const DEFAULT_COLUMNS_2: BoardColumn[] = [
  { id: 'col-concept', title: 'Pesquisa & Briefing', color: '#64748b', order: 0 },
  { id: 'col-wireframe', title: 'Wireframing & UI', color: '#7c3aed', order: 1 },
  { id: 'col-approved', title: 'Aprovado para Dev', color: '#059669', order: 2, isCompletedColumn: true },
];

export const DEFAULT_PROJECTS: Project[] = [];

export const DEFAULT_TASKS: Task[] = [];

export const DEFAULT_ACTIVITIES: WorkspaceActivity[] = [];

export const DEFAULT_NOTIFICATIONS: Notification[] = [];

export const createSampleBoardData = (workspaceId: string, currentUserId: string): { project: Project; tasks: Task[] } => {
  const sampleProjectId = `proj-sample-${Date.now()}`;
  const columns: BoardColumn[] = [
    { id: `col-${sampleProjectId}-backlog`, title: "Backlog", color: "#64748b", order: 0 },
    { id: `col-${sampleProjectId}-progress`, title: "Em Andamento", color: "#34B1AC", order: 1 },
    { id: `col-${sampleProjectId}-review`, title: "Revisão", color: "#f59e0b", order: 2 },
    { id: `col-${sampleProjectId}-done`, title: "Concluído", color: "#10b981", order: 3, isCompletedColumn: true },
  ];

  const project: Project = {
    id: sampleProjectId,
    workspaceId,
    name: "Quadro Modelo de Demonstração",
    description: "Quadro de exemplo para familiarização com o OperaTask. Sinta-se à vontade para editar ou excluir!",
    color: "#34B1AC",
    icon: "LayoutDashboard",
    columns,
    memberIds: [currentUserId],
    createdAt: new Date().toISOString(),
    isArchived: false,
  };

  const tasks: Task[] = [
    {
      id: `task-${sampleProjectId}-1`,
      workspaceId,
      projectId: sampleProjectId,
      columnId: columns[0].id,
      title: "Mapear primeiras demandas da equipe",
      description: "Criar cartões para as tarefas prioritárias da semana e definir responsáveis.",
      priority: "medium",
      assigneeIds: [currentUserId],
      dueDate: getFormattedDate(2, "18:00"),
      tags: [DEFAULT_TAGS[0] || { id: "tag-sample", name: "Planejamento", color: "#34B1AC" }],
      checklist: [
        { id: "c1", title: "Listar tarefas pendentes", isCompleted: true },
        { id: "c2", title: "Definir prazos e prioridades", isCompleted: false },
      ],
      comments: [],
      activities: [
        {
          id: `act-${Date.now()}-1`,
          userId: currentUserId,
          action: "criou o quadro de exemplo",
          timestamp: new Date().toISOString(),
        },
      ],
      attachments: [],
      isCompleted: false,
      order: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: `task-${sampleProjectId}-2`,
      workspaceId,
      projectId: sampleProjectId,
      columnId: columns[1].id,
      title: "Personalizar colunas e cores do quadro",
      description: "Ajuste os nomes das colunas de acordo com as etapas do seu fluxo operacional.",
      priority: "urgent",
      assigneeIds: [currentUserId],
      dueDate: getFormattedDate(1, "12:00"),
      tags: [DEFAULT_TAGS[1] || { id: "tag-sample-2", name: "Configuração", color: "#173653" }],
      checklist: [
        { id: "c3", title: "Renomear colunas", isCompleted: false },
        { id: "c4", title: "Testar arrastar e soltar cartões", isCompleted: false },
      ],
      comments: [],
      activities: [],
      attachments: [],
      isCompleted: false,
      order: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: `task-${sampleProjectId}-3`,
      workspaceId,
      projectId: sampleProjectId,
      columnId: columns[3].id,
      title: "Boas-vindas ao OperaTask!",
      description: "Sua conta e ambiente foram configurados com sucesso. Comece a gerenciar suas tarefas.",
      priority: "low",
      assigneeIds: [currentUserId],
      dueDate: getFormattedDate(0, "10:00"),
      tags: [],
      checklist: [
        { id: "c5", title: "Acessar o sistema OperaTask", isCompleted: true },
        { id: "c6", title: "Conhecer a interface dos Quadros", isCompleted: true },
      ],
      comments: [],
      activities: [],
      attachments: [],
      isCompleted: true,
      completedAt: new Date().toISOString(),
      order: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];

  return { project, tasks };
};


// ============================================================
// MOTOR DE PERSISTÊNCIA MULTI-TIER (IndexedDB + LocalStorage)
// ============================================================
const IDB_NAME = 'operatask_persistence_v2';
const IDB_STORE = 'app_entities';
const IDB_VERSION = 1;

let idbInstance: IDBDatabase | null = null;

async function getIndexedDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) return null;
  if (idbInstance) return idbInstance;

  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = (e: any) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      request.onsuccess = (e: any) => {
        idbInstance = e.target.result;
        resolve(idbInstance);
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeIndexedDB(key: string, value: any): Promise<void> {
  try {
    const db = await getIndexedDB();
    if (!db) return;
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch (e) {
    console.warn('Falha na gravação IndexedDB:', e);
  }
}

async function readIndexedDB<T = any>(key: string): Promise<T | null> {
  try {
    const db = await getIndexedDB();
    if (!db) return null;
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

// ============================================================
// GERENCIADOR DE ESTADO DE SALVAMENTO AUTOMÁTICO (Auto-Save State)
// ============================================================
let currentSaveStatus: SaveStatus = {
  state: 'saved',
  lastSavedAt: new Date().toISOString(),
  pendingCount: 0,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  cloudSyncEnabled: SupabaseService.getConfig().enabled,
};

const statusListeners = new Set<(status: SaveStatus) => void>();

function emitSaveStatus(partial: Partial<SaveStatus>) {
  currentSaveStatus = {
    ...currentSaveStatus,
    ...partial,
  };
  statusListeners.forEach((listener) => {
    try {
      listener(currentSaveStatus);
    } catch (e) {
      console.warn('Erro em listener de salvamento:', e);
    }
  });
}

// Configuração de listeners de conectividade
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    emitSaveStatus({ isOnline: true });
    // Reenvia imediatamente mutações acumuladas durante queda de sinal/offline
    StorageService.flushPendingSyncQueue().catch(() => {});
  });

  window.addEventListener('offline', () => {
    emitSaveStatus({ isOnline: false, state: 'offline' });
  });
}

const debounceTimers: Record<string, any> = {};
const debounceRunners: Record<string, () => void> = {};
let pendingCount = 0;

/**
 * Gera um timestamp ISO estritamente monotônico em relação aos timestamps anteriores conhecidos,
 * evitando que diferenças de relógio (clock skew) entre iOS, Android, Windows e Mac façam
 * uma edição mais recente ser descartada como "mais antiga".
 */
function getMonotonicIsoTimestamp(...previousTimestamps: Array<string | null | undefined>): string {
  let maxPrevMs = 0;
  for (const ts of previousTimestamps) {
    if (!ts) continue;
    const parsed = Date.parse(ts);
    if (!Number.isNaN(parsed) && parsed > maxPrevMs) {
      maxPrevMs = parsed;
    }
  }
  return new Date(Math.max(Date.now(), maxPrevMs + 1)).toISOString();
}

// ============================================================
// FILA PERSISTENTE DE REENVIO OFFLINE / REDE MÓVEL INSTÁVEL
// ============================================================
const PENDING_SYNC_QUEUE_KEY = 'operatask_pending_sync_queue_v1';

interface PendingSyncOp {
  key: string;
  type:
    | 'create_task'
    | 'update_task'
    | 'patch_checklist'
    | 'delete_task'
    | 'create_project'
    | 'update_project'
    | 'delete_project'
    | 'stock_withdrawal';
  id: string;
  payload?: any;
  createdAt: string;
}

let isFlushingPendingQueue = false;
const inFlightProjectMutations = new Map<string, number>();
const inFlightTaskMutations = new Map<string, number>();

function readPendingSyncQueue(): PendingSyncOp[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PENDING_SYNC_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingSyncQueue(ops: PendingSyncOp[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (ops.length === 0) {
      localStorage.removeItem(PENDING_SYNC_QUEUE_KEY);
    } else {
      localStorage.setItem(PENDING_SYNC_QUEUE_KEY, JSON.stringify(ops.slice(-150)));
    }
  } catch {}
}

function enqueuePendingSync(op: Omit<PendingSyncOp, 'key' | 'createdAt'>): void {
  if (typeof window === 'undefined') return;
  const key = op.type === 'patch_checklist' ? `${op.type}:${op.id}:${op.payload?.itemId || Date.now()}` : `${op.type}:${op.id}`;
  const queue = readPendingSyncQueue();
  const idx = queue.findIndex((item) => item.key === key);
  const entry: PendingSyncOp = {
    ...op,
    key,
    createdAt: new Date().toISOString(),
  };

  if (idx !== -1 && (op.type === 'update_task' || op.type === 'update_project')) {
    // Mescla campos parciais pendentes do mesmo registro
    queue[idx] = {
      ...queue[idx],
      payload: {
        ...(queue[idx].payload || {}),
        ...(op.payload || {}),
        updates: {
          ...(queue[idx].payload?.updates || {}),
          ...(op.payload?.updates || {}),
        },
      },
      createdAt: entry.createdAt,
    };
  } else if (idx !== -1) {
    queue[idx] = entry;
  } else {
    queue.push(entry);
  }
  writePendingSyncQueue(queue);
}

let _serverApiAvailable: boolean = true;

export function isServerApiAvailable(): boolean {
  return _serverApiAvailable;
}

export function setServerApiAvailable(val: boolean): void {
  _serverApiAvailable = val;
}

interface SaveMutationOptions {
  action?: string;
  targetId?: string;
  replaceAll?: boolean;
  deletedTaskIds?: string[];
  deletedProjectIds?: string[];
  deletedWorkspaceIds?: string[];
  skipCloudPush?: boolean;
  skipBroadcast?: boolean;
}

function handleSaveMutation(
  entityKey: string,
  data: any,
  immediate: boolean = false,
  options?: SaveMutationOptions
) {
  pendingCount++;
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  // Broadcast em tempo real para todos os clientes conectados (Android, iOS, Web e Desktop)
  const keyToEntityMap: Record<string, SyncEntity> = {
    [STORAGE_KEYS.TASKS]: 'tasks',
    [STORAGE_KEYS.PROJECTS]: 'projects',
    [STORAGE_KEYS.WORKSPACES]: 'workspaces',
    [STORAGE_KEYS.FICHAS_TECNICAS]: 'fichas_tecnicas',
    [STORAGE_KEYS.USERS]: 'users',
    [STORAGE_KEYS.TAGS]: 'tags',
    [STORAGE_KEYS.ACTIVITIES]: 'activities',
    [STORAGE_KEYS.NOTIFICATIONS]: 'notifications',
    [STORAGE_KEYS.CLIENTS]: 'clients',
    [STORAGE_KEYS.STOCK_WITHDRAWALS]: 'stock_withdrawals',
  };
  const entity = keyToEntityMap[entityKey];
  if (entity && !options?.skipBroadcast) {
    RealtimeService.broadcast(
      entity,
      data,
      options?.action ? { action: options.action, targetId: options.targetId } : undefined
    );
  }

  emitSaveStatus({
    state: isOnline ? 'saving' : 'offline',
    pendingCount,
    isOnline,
  });

  const runPersistence = async () => {
    try {
      // 1. Grava no IndexedDB de forma assíncrona para suporte ilimitado
      await writeIndexedDB(entityKey, data);

      // 2. Se estiver online e Supabase habilitado, sincroniza (exceto quando operação CRUD individual já está persistindo diretamente)
      const currentOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
      const supaConfig = SupabaseService.getConfig();

      if (currentOnline && supaConfig.enabled && supaConfig.url && !options?.skipCloudPush && !options?.skipBroadcast) {
        // Dispara sync em background sem travar
        StorageService.syncWithCloud().catch(() => {});
      }

      // 3. Persistência Centralizada e Compartilhada no Servidor (com clientId + no-store + keepalive)
      if (
        currentOnline &&
        typeof window !== 'undefined' &&
        entity &&
        !options?.skipBroadcast &&
        isServerApiAvailable()
      ) {
        const bodyPayload: Record<string, any> = {
          [entity]: data,
          clientId: RealtimeService.getClientId(),
        };
        if (options?.replaceAll) bodyPayload.replaceAll = true;
        if (options?.action) bodyPayload.action = options.action;
        if (options?.deletedTaskIds && options.deletedTaskIds.length > 0) {
          bodyPayload.deletedTaskIds = options.deletedTaskIds;
        }
        if (options?.deletedProjectIds && options.deletedProjectIds.length > 0) {
          bodyPayload.deletedProjectIds = options.deletedProjectIds;
        }
        if (options?.deletedWorkspaceIds && options.deletedWorkspaceIds.length > 0) {
          bodyPayload.deletedWorkspaceIds = options.deletedWorkspaceIds;
        }
        const serialized = JSON.stringify(bodyPayload);
        fetch('/api/sync/state', {
          method: 'POST',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: serialized,
          keepalive: serialized.length < 60000,
        })
          .then(async (res) => {
            if (res.status === 404) {
              setServerApiAvailable(false);
              return;
            }
            if (res.ok) {
              const json = await res.json().catch(() => null);
              if (json?.version) RealtimeService.updateKnownServerVersion(Number(json.version));
            }
          })
          .catch((err) => {
            // Nunca desabilita permanentemente o servidor por oscilação transitória de rede mobile
            console.warn('[OperaTask] Falha temporária ao sincronizar com o servidor:', err);
          });
      }

      pendingCount = Math.max(0, pendingCount - 1);
      emitSaveStatus({
        state: currentOnline ? 'saved' : 'offline',
        lastSavedAt: new Date().toISOString(),
        pendingCount,
        isOnline: currentOnline,
        errorMessage: undefined,
      });
    } catch (err: any) {
      console.error('Erro ao persistir dados:', err);
      pendingCount = Math.max(0, pendingCount - 1);
      emitSaveStatus({
        state: 'error',
        errorMessage: err.message || 'Falha ao salvar dados.',
        pendingCount,
      });
    }
  };

  if (immediate) {
    if (debounceTimers[entityKey]) {
      clearTimeout(debounceTimers[entityKey]);
      delete debounceTimers[entityKey];
      delete debounceRunners[entityKey];
    }
    runPersistence();
  } else {
    if (debounceTimers[entityKey]) clearTimeout(debounceTimers[entityKey]);
    debounceRunners[entityKey] = runPersistence;
    debounceTimers[entityKey] = setTimeout(() => {
      delete debounceTimers[entityKey];
      delete debounceRunners[entityKey];
      runPersistence();
    }, 300);
  }
}

// Migração única para zerar membros cadastrados mantendo exclusivamente a conta Master (Alan Silva)
if (typeof window !== 'undefined') {
  try {
    const migrationKey = 'operatask_v5_members_zeroed_to_master';
    if (!localStorage.getItem(migrationKey)) {
      localStorage.setItem(migrationKey, 'true');
      localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify([MASTER_USER]));
      const wsData = localStorage.getItem(STORAGE_KEYS.WORKSPACES);
      if (wsData) {
        const parsedWs: Workspace[] = JSON.parse(wsData);
        const cleanedWs = parsedWs.map((w) => ({
          ...w,
          ownerId: MASTER_USER.id,
          members: [{ userId: MASTER_USER.id, role: 'owner' as const, joinedAt: '2026-01-01T00:00:00.000Z' }],
        }));
        localStorage.setItem(STORAGE_KEYS.WORKSPACES, JSON.stringify(cleanedWs));
      }
      localStorage.setItem(STORAGE_KEYS.CURRENT_USER_ID, MASTER_USER.id);
    }
  } catch (e) {
    console.warn('[OperaTask] Migração de membros:', e);
  }
}

export const StorageService = {
  // Listener do status de salvamento (usado pelo indicador visual)
  subscribeToSaveStatus(callback: (status: SaveStatus) => void): () => void {
    statusListeners.add(callback);
    callback(currentSaveStatus);
    return () => {
      statusListeners.delete(callback);
    };
  },

  getSaveStatus(): SaveStatus {
    return currentSaveStatus;
  },

  // Forçar nova tentativa de salvamento
  async retrySave(): Promise<void> {
    emitSaveStatus({ state: 'saving', errorMessage: undefined });
    try {
      const tasks = this.getTasks();
      const projects = this.getProjects();
      const workspaces = this.getWorkspaces();

      await Promise.all([
        writeIndexedDB(STORAGE_KEYS.TASKS, tasks),
        writeIndexedDB(STORAGE_KEYS.PROJECTS, projects),
        writeIndexedDB(STORAGE_KEYS.WORKSPACES, workspaces),
      ]);

      const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
      if (online && SupabaseService.getConfig().enabled) {
        await this.syncWithCloud();
      }

      emitSaveStatus({
        state: online ? 'saved' : 'offline',
        lastSavedAt: new Date().toISOString(),
        pendingCount: 0,
        errorMessage: undefined,
      });
    } catch (err: any) {
      emitSaveStatus({
        state: 'error',
        errorMessage: err.message || 'Erro ao tentar salvar novamente.',
      });
    }
  },

  /**
   * Executa imediatamente qualquer salvamento debounced pendente (essencial ao trocar de app ou bloquear tela no iOS/Android).
   */
  flushPendingDebounce(): void {
    const keys = Object.keys(debounceTimers);
    keys.forEach((key) => {
      const timer = debounceTimers[key];
      const runner = debounceRunners[key];
      if (timer) clearTimeout(timer);
      delete debounceTimers[key];
      delete debounceRunners[key];
      if (typeof runner === 'function') {
        try {
          runner();
        } catch {}
      }
    });
  },

  hasPendingSyncQueue(): boolean {
    return readPendingSyncQueue().length > 0;
  },

  /**
   * Reenvia todas as mutações pendentes acumuladas durante quedas de rede ou modo offline (4G/5G/iOS/Android).
   */
  async flushPendingSyncQueue(): Promise<void> {
    if (typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (isFlushingPendingQueue) return;

    const queue = readPendingSyncQueue();
    if (queue.length === 0) return;

    isFlushingPendingQueue = true;
    const remaining: PendingSyncOp[] = [];

    try {
      for (const op of queue) {
        let ok = true;
        try {
          if (op.type === 'create_project') {
            const proj = this.getProjects().find((p) => p.id === op.id) || op.payload?.project;
            if (proj && SupabaseService.isConfigured()) {
              const ws = this.getWorkspaces().find((w) => w.id === proj.workspaceId);
              const res = await SupabaseService.createProject(proj, ws);
              ok = res.success;
            }
          } else if (op.type === 'update_project') {
            const proj = this.getProjects().find((p) => p.id === op.id);
            if (proj && SupabaseService.isConfigured()) {
              const ws = this.getWorkspaces().find((w) => w.id === proj.workspaceId);
              const res = await SupabaseService.updateProject(op.id, op.payload?.updates || proj, proj, ws);
              ok = res.success;
            }
          } else if (op.type === 'delete_project') {
            if (SupabaseService.isConfigured()) {
              const res = await SupabaseService.deleteProject(op.id);
              ok = res.success;
            }
          } else if (op.type === 'create_task') {
            const task = this.getTasks().find((t) => t.id === op.id) || op.payload?.task;
            if (task && SupabaseService.isConfigured()) {
              const proj = this.getProjects().find((p) => p.id === task.projectId);
              const ws = this.getWorkspaces().find((w) => w.id === task.workspaceId);
              const res = await SupabaseService.createTask(task, proj, ws);
              ok = res.success;
            }
          } else if (op.type === 'update_task') {
            const latestTask = this.getTasks().find((t) => t.id === op.id);
            if (latestTask && SupabaseService.isConfigured()) {
              const updates = op.payload?.updates || {};
              const res = await SupabaseService.updateTask(op.id, updates);
              if (!res.success || !res.task) {
                const proj = this.getProjects().find((p) => p.id === latestTask.projectId);
                const ws = this.getWorkspaces().find((w) => w.id === latestTask.workspaceId);
                const createRes = await SupabaseService.createTask(latestTask, proj, ws);
                ok = createRes.success;
              }
            }
          } else if (op.type === 'patch_checklist') {
            if (SupabaseService.isConfigured() && op.payload) {
              const res = await SupabaseService.patchTaskChecklistItem(op.id, op.payload);
              ok = res.success;
            }
          } else if (op.type === 'delete_task') {
            if (SupabaseService.isConfigured()) {
              const res = await SupabaseService.deleteTask(op.id);
              ok = res.success;
            }
          } else if (op.type === 'stock_withdrawal') {
            if (SupabaseService.isConfigured() && op.payload) {
              const res = await SupabaseService.createStockWithdrawalRecord(op.payload);
              ok = res.success;
            }
          }
        } catch {
          ok = false;
        }

        if (!ok) {
          remaining.push(op);
        }
      }
      writePendingSyncQueue(remaining);
      if (remaining.length === 0) {
        emitSaveStatus({ state: 'saved', lastSavedAt: new Date().toISOString(), errorMessage: undefined });
      }
    } finally {
      isFlushingPendingQueue = false;
    }
  },

  // Sincronizar dados completos com a nuvem (Supabase)
  async syncWithCloud(): Promise<{ success: boolean; error?: string }> {
    const config = SupabaseService.getConfig();
    if (!config.enabled || !config.url) {
      return { success: true };
    }

    emitSaveStatus({ state: 'saving' });
    const res = await SupabaseService.syncAllToCloud({
      workspaces: this.getWorkspaces(),
      projects: this.getProjects(),
      tasks: this.getTasks(),
      users: this.getUsers(),
      tags: this.getTags(),
      activities: this.getActivities(),
      notifications: this.getNotifications(),
    });

    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (res.success) {
      emitSaveStatus({
        state: online ? 'saved' : 'offline',
        lastSavedAt: new Date().toISOString(),
        errorMessage: undefined,
      });
    } else {
      emitSaveStatus({
        state: 'error',
        errorMessage: res.error || 'Falha ao sincronizar com Supabase',
      });
    }
    return res;
  },

  /**
   * Recupera automaticamente dados salvos no IndexedDB caso o localStorage tenha sido limpo/reduzido
   */
  async rehydrateFromIndexedDBIfNeeded(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    let recovered = false;
    try {
      const [idbUsers, idbWorkspaces, idbProjects, idbTasks, idbClients, idbActivities] = await Promise.all([
        readIndexedDB<User[]>(STORAGE_KEYS.USERS),
        readIndexedDB<Workspace[]>(STORAGE_KEYS.WORKSPACES),
        readIndexedDB<Project[]>(STORAGE_KEYS.PROJECTS),
        readIndexedDB<Task[]>(STORAGE_KEYS.TASKS),
        readIndexedDB<ClientCompany[]>(STORAGE_KEYS.CLIENTS),
        readIndexedDB<WorkspaceActivity[]>(STORAGE_KEYS.ACTIVITIES),
      ]);

      const localWs = this.getWorkspaces();
      if (Array.isArray(idbWorkspaces) && idbWorkspaces.length > localWs.length) {
        const wsMap = new Map<string, Workspace>();
        idbWorkspaces.forEach((w) => w?.id && wsMap.set(w.id, w));
        localWs.forEach((w) => w?.id && wsMap.set(w.id, { ...wsMap.get(w.id), ...w }));
        localStorage.setItem(
          STORAGE_KEYS.WORKSPACES,
          JSON.stringify(sortWorkspacesByOrder(Array.from(wsMap.values())))
        );
        recovered = true;
      }

      const localProjs = this.getProjects();
      if (Array.isArray(idbProjects) && idbProjects.length > localProjs.length) {
        const deletedProjIds = new Set(getDeletedProjectIds());
        const projMap = new Map<string, Project>();
        idbProjects.forEach((p) => p?.id && !deletedProjIds.has(p.id) && projMap.set(p.id, p));
        localProjs.forEach((p) => p?.id && !deletedProjIds.has(p.id) && projMap.set(p.id, { ...projMap.get(p.id), ...p }));
        localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(Array.from(projMap.values())));
        recovered = true;
      }

      const localTasks = this.getTasks();
      if (Array.isArray(idbTasks) && idbTasks.length > localTasks.length) {
        const merged = mergeTaskLists(localTasks, idbTasks, getDeletedTaskIds());
        localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(merged));
        recovered = true;
      }

      const localUsers = this.getUsers();
      if (Array.isArray(idbUsers) && idbUsers.length > localUsers.length) {
        const userMap = new Map<string, User>();
        idbUsers.forEach((u) => u?.id && userMap.set(u.id, u));
        localUsers.forEach((u) => u?.id && userMap.set(u.id, { ...userMap.get(u.id), ...u }));
        localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(Array.from(userMap.values())));
        recovered = true;
      }

      const localClients = this.getClients();
      if (Array.isArray(idbClients) && idbClients.length > localClients.length) {
        const clientMap = new Map<string, ClientCompany>();
        idbClients.forEach((c) => c?.id && clientMap.set(c.id, c));
        localClients.forEach((c) => c?.id && clientMap.set(c.id, { ...clientMap.get(c.id), ...c }));
        localStorage.setItem(STORAGE_KEYS.CLIENTS, JSON.stringify(Array.from(clientMap.values())));
        recovered = true;
      }

      const localActivities = this.getActivities();
      if (Array.isArray(idbActivities) && idbActivities.length > localActivities.length) {
        const mergedActs = mergeActivityLists(localActivities, idbActivities, getDeletedWorkspaceIds(), 500);
        localStorage.setItem(STORAGE_KEYS.ACTIVITIES, JSON.stringify(mergedActs));
        recovered = true;
      }
    } catch (e) {
      console.warn('[StorageService] Aviso ao verificar backup no IndexedDB:', e);
    }
    return recovered;
  },

  /**
   * Envia o estado atual local/nuvem para repovoar o servidor central caso tenha reiniciado vazio
   */
  async pushLocalStateToServer(): Promise<void> {
    if (typeof window === 'undefined' || !isServerApiAvailable()) return;
    try {
      const res = await fetch('/api/sync/state', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: RealtimeService.getClientId(),
          action: 'rehydrate_server',
          users: this.getUsers(),
          workspaces: this.getWorkspaces(),
          projects: this.getProjects(),
          tasks: this.getTasks(),
          clients: this.getClients(),
          tags: this.getTags(),
          activities: this.getActivities(),
          notifications: this.getNotifications(),
          fichas_tecnicas: this.getFichasTecnicas(),
          stock_withdrawals: this.getStockWithdrawals(),
          deletedTaskIds: getDeletedTaskIds(),
          deletedProjectIds: getDeletedProjectIds(),
          deletedWorkspaceIds: getDeletedWorkspaceIds(),
        }),
      });
      if (res.ok) {
        const json = await res.json().catch(() => null);
        if (json?.version) RealtimeService.updateKnownServerVersion(Number(json.version));
      }
    } catch {}
  },

  // Sincronização centralizada e bidirecional com o banco remoto compartilhado (sempre não-destrutiva para registros pós-reset)
  async syncWithServer(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    try {
      const res = await fetch('/api/sync/state', {
        method: 'GET',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      });
      if (res.ok) {
        const json = await res.json();
        const nextVersion = Number(json.version || json.data?.version || 0);
        if (nextVersion > 0) {
          RealtimeService.updateKnownServerVersion(nextVersion);
        }
        const data = json.data || json;
        if (data && typeof data === 'object') {
          if (Array.isArray(data.deletedTaskIds)) {
            data.deletedTaskIds.forEach((id: any) => id && markTaskDeleted(String(id)));
          }
          if (Array.isArray(data.deletedProjectIds)) {
            data.deletedProjectIds.forEach((id: any) => id && markProjectDeleted(String(id)));
          }
          if (Array.isArray(data.deletedWorkspaceIds)) {
            data.deletedWorkspaceIds.forEach((id: any) => id && markWorkspaceDeleted(String(id)));
          }

          const serverResetRaw = data.lastResetAt || json.lastResetAt || null;
          const serverResetTs = serverResetRaw ? Date.parse(String(serverResetRaw)) : 0;
          const localResetTs = getLocalLastResetAtMs();

          // Atualiza apenas o marcador de reset sem apagar dados criados DEPOIS do reset (ex: após reinício do servidor)
          if (!Number.isNaN(serverResetTs) && serverResetTs > localResetTs && serverResetRaw) {
            try {
              localStorage.setItem(STORAGE_KEYS.LAST_RESET_AT, String(serverResetRaw));
            } catch {}
          }

          const effectiveResetMs = Math.max(
            Number.isNaN(localResetTs) ? 0 : localResetTs,
            Number.isNaN(serverResetTs) ? 0 : serverResetTs
          );

          const serverUsersCount = Array.isArray(data.users) ? data.users.length : 0;
          const serverWsCount = Array.isArray(data.workspaces) ? data.workspaces.length : 0;
          const serverProjCount = Array.isArray(data.projects) ? data.projects.length : 0;
          const serverTasksCount = Array.isArray(data.tasks) ? data.tasks.length : 0;
          const serverActivitiesCount = Array.isArray(data.activities) ? data.activities.length : 0;
          const deletedWsIds = new Set(getDeletedWorkspaceIds());

          if (Array.isArray(data.users) && data.users.length > 0) {
            const current = this.getUsers().filter((cu) => !isPreResetZombieRecord(cu, effectiveResetMs));
            const userMap = new Map<string, User>();
            current.forEach((cu) => userMap.set(cu.id, cu));
            data.users
              .filter((ru: User) => !isPreResetZombieRecord(ru, effectiveResetMs))
              .forEach((ru: User) => {
                const prev = userMap.get(ru.id);
                userMap.set(ru.id, prev ? { ...prev, ...ru } : ru);
              });
            const mergedUsers = Array.from(userMap.values());
            localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(mergedUsers));
            writeIndexedDB(STORAGE_KEYS.USERS, mergedUsers).catch(() => {});
          }
          if (Array.isArray(data.workspaces) && data.workspaces.length > 0) {
            const currentWs = this.getWorkspaces().filter(
              (cw) => cw?.id && !deletedWsIds.has(cw.id) && !isPreResetZombieRecord(cw, effectiveResetMs)
            );
            const wsMap = new Map<string, Workspace>();
            currentWs.forEach((cw) => wsMap.set(cw.id, cw));
            data.workspaces
              .filter((rw: Workspace) => rw?.id && !deletedWsIds.has(rw.id) && !isPreResetZombieRecord(rw, effectiveResetMs))
              .forEach((rw: Workspace) => {
                const prev = wsMap.get(rw.id);
                wsMap.set(rw.id, prev ? { ...prev, ...rw } : rw);
              });
            const sortedWs = sortWorkspacesByOrder(Array.from(wsMap.values()));
            localStorage.setItem(STORAGE_KEYS.WORKSPACES, JSON.stringify(sortedWs));
            writeIndexedDB(STORAGE_KEYS.WORKSPACES, sortedWs).catch(() => {});
          }
          if (Array.isArray(data.projects) && data.projects.length > 0) {
            const currentProj = this.getProjects().filter((cp) => !isPreResetZombieRecord(cp, effectiveResetMs));
            const deletedProjIds = new Set(getDeletedProjectIds());
            const filteredServerProj = data.projects.filter(
              (mp: Project) =>
                mp?.id &&
                !deletedProjIds.has(mp.id) &&
                !deletedWsIds.has(mp.workspaceId) &&
                !isPreResetZombieRecord(mp, effectiveResetMs)
            );
            const projMap = new Map<string, Project>();
            currentProj.forEach((cp) => {
              if (cp?.id && !deletedProjIds.has(cp.id) && !deletedWsIds.has(cp.workspaceId)) {
                projMap.set(cp.id, cp);
              }
            });
            const currentTasksForCols = this.getTasks();
            filteredServerProj.forEach((sp: Project) => {
              const prev = projMap.get(sp.id);
              if (prev) {
                const resolvedCols = Array.isArray(sp.columns) && sp.columns.length > 0
                  ? sp.columns
                  : mergeProjectColumns(prev.columns, sp.columns, sp.id, currentTasksForCols);
                projMap.set(sp.id, { ...prev, ...sp, columns: resolvedCols });
              } else {
                projMap.set(sp.id, sp);
              }
            });
            const mergedProjects = Array.from(projMap.values());
            localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(mergedProjects));
            writeIndexedDB(STORAGE_KEYS.PROJECTS, mergedProjects).catch(() => {});
          }
          if (Array.isArray(data.tasks) && data.tasks.length > 0) {
            const currentTasks = this.getTasks().filter((ct) => !isPreResetZombieRecord(ct, effectiveResetMs));
            const filteredServerTasks = data.tasks.filter(
              (rt: Task) => !deletedWsIds.has(rt.workspaceId) && !isPreResetZombieRecord(rt, effectiveResetMs)
            );
            const mergedTasks = mergeTaskLists(currentTasks, filteredServerTasks, getDeletedTaskIds());
            localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(mergedTasks));
            writeIndexedDB(STORAGE_KEYS.TASKS, mergedTasks).catch(() => {});
          }
          if (Array.isArray(data.tags) && data.tags.length > 0) {
            localStorage.setItem(STORAGE_KEYS.TAGS, JSON.stringify(data.tags));
          }
          if (Array.isArray(data.activities) && data.activities.length > 0) {
            const currentActivities = this.getActivities().filter((ca) => {
              const ts = Date.parse(ca?.timestamp || '');
              return !(effectiveResetMs > 0 && !Number.isNaN(ts) && ts < effectiveResetMs);
            });
            const filteredServerActivities = data.activities.filter((ra: WorkspaceActivity) => {
              const ts = Date.parse(ra?.timestamp || '');
              return !(effectiveResetMs > 0 && !Number.isNaN(ts) && ts < effectiveResetMs);
            });
            const mergedActivities = mergeActivityLists(
              currentActivities,
              filteredServerActivities,
              deletedWsIds,
              500
            );
            localStorage.setItem(STORAGE_KEYS.ACTIVITIES, JSON.stringify(mergedActivities));
            writeIndexedDB(STORAGE_KEYS.ACTIVITIES, mergedActivities).catch(() => {});
          }
          if (Array.isArray(data.notifications) && data.notifications.length > 0) {
            localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(data.notifications));
          }
          if (Array.isArray(data.fichas_tecnicas) && data.fichas_tecnicas.length > 0) {
            localStorage.setItem(STORAGE_KEYS.FICHAS_TECNICAS, JSON.stringify(data.fichas_tecnicas));
          }
          if (Array.isArray(data.stock_withdrawals) && data.stock_withdrawals.length > 0) {
            const currentLogs = this.getStockWithdrawals().filter((cl) => {
              const ts = Date.parse(cl?.createdAt || '');
              return !(effectiveResetMs > 0 && !Number.isNaN(ts) && ts < effectiveResetMs);
            });
            const incomingLogs = data.stock_withdrawals.filter((rl: StockWithdrawalLog) => {
              const ts = Date.parse(rl?.createdAt || '');
              return !(effectiveResetMs > 0 && !Number.isNaN(ts) && ts < effectiveResetMs);
            });
            const mergedLogs = mergeStockWithdrawalLogs(currentLogs, incomingLogs, deletedWsIds, 500);
            localStorage.setItem(STORAGE_KEYS.STOCK_WITHDRAWALS, JSON.stringify(mergedLogs));
            writeIndexedDB(STORAGE_KEYS.STOCK_WITHDRAWALS, mergedLogs).catch(() => {});
          }
          if (Array.isArray(data.clients) && data.clients.length > 0) {
            const currentClients = this.getClients().filter((cc) => !isPreResetZombieRecord(cc, effectiveResetMs));
            const filteredServerClients = data.clients.filter(
              (mc: ClientCompany) => !isPreResetZombieRecord(mc, effectiveResetMs)
            );
            const mergedClients = [...filteredServerClients];
            currentClients.forEach((cc) => {
              if (!mergedClients.some((mc) => mc.id === cc.id)) {
                mergedClients.push(cc);
              }
            });
            localStorage.setItem(STORAGE_KEYS.CLIENTS, JSON.stringify(mergedClients));
            writeIndexedDB(STORAGE_KEYS.CLIENTS, mergedClients).catch(() => {});
          }

          // Se o servidor reiniciou vazio/desatualizado mas este cliente possui dados reais salvos, repovoa o servidor automaticamente
          const finalWsCount = this.getWorkspaces().length;
          const finalProjCount = this.getProjects().length;
          const finalTasksCount = this.getTasks().length;
          const finalUsersCount = this.getUsers().length;
          const finalActivitiesCount = this.getActivities().length;
          if (
            finalWsCount > serverWsCount ||
            finalProjCount > serverProjCount ||
            finalTasksCount > serverTasksCount ||
            finalUsersCount > serverUsersCount ||
            finalActivitiesCount > serverActivitiesCount
          ) {
            this.pushLocalStateToServer().catch(() => {});
          }

          return true;
        }
      } else if (res.status === 404) {
        setServerApiAvailable(false);
      }
    } catch (e) {
      console.warn('[OperaTask] Servidor de sincronização temporariamente indisponível:', e);
    }
    return false;
  },

  // Atualizar dados de usuário no servidor central e parcialmente no Supabase (profiles)
  async updateUserOnServer(userData: Partial<User> & { id: string }): Promise<boolean> {
    const existingLocal = this.getUsers().find((u) => u.id === userData.id);
    const partialUserDiff: Partial<User> = existingLocal
      ? diffObjectFields<User>(existingLocal, userData, [
          'name',
          'username',
          'email',
          'title',
          'avatarColor',
          'avatarUrl',
          'phone',
          'bio',
          'password',
          'tipo',
          'workspaceId',
          'workspaceIds',
          'status',
          'isActive',
        ])
      : { ...userData };
    delete partialUserDiff.id;

    if (SupabaseService.isConfigured() && Object.keys(partialUserDiff).length > 0) {
      SupabaseService.updateProfilePartial(userData.id, partialUserDiff).catch((err) => {
        console.warn('[StorageService] Aviso ao atualizar perfil parcialmente no Supabase:', err);
      });
    }

    if (!isServerApiAvailable()) return SupabaseService.isConfigured();
    try {
      const resp = await fetch('/api/users/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: userData.id, ...partialUserDiff }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.users)) {
          this.saveUsers(data.users, true);
        }
        return true;
      } else if (resp.status === 404) {
        setServerApiAvailable(false);
      }
    } catch (err) {
      setServerApiAvailable(false);
      console.warn('Erro ao atualizar usuário no servidor:', err);
    }
    return false;
  },

  // Excluir usuário no servidor central
  async deleteUserOnServer(userId: string): Promise<boolean> {
    if (!isServerApiAvailable()) return false;
    try {
      const resp = await fetch('/api/users/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: userId }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.users)) {
          this.saveUsers(data.users, true);
        }
        // Remove o membro excluído dos workspaces locais sem sobrescrever a lista inteira
        const currentWs = this.getWorkspaces();
        const updatedWs = currentWs.map((w) => ({
          ...w,
          members: (w.members || []).filter((m) => m.userId !== userId),
        }));
        this.saveWorkspaces(updatedWs, true);
        return true;
      } else if (resp.status === 404) {
        setServerApiAvailable(false);
      }
    } catch (err) {
      setServerApiAvailable(false);
      console.warn('Erro ao excluir usuário no servidor:', err);
    }
    return false;
  },

  getUsers(): User[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.USERS);
      let list: User[] = data ? JSON.parse(data) : DEFAULT_USERS;

      // Filtra e remove contas de demonstração antigas
      const mockIds = [
        'user-beatriz',
        'user-lucas',
        'user-mariana',
        'user-rafael',
        'user-alan',
        'user-1793786775388-zb8a',
        'user-1793787546280-fcia',
        'user-1793788666090-6lfr',
        'user-1793792108304-72mo',
        'user-davi-tantan',
      ];
      list = list.filter((u) => !mockIds.includes(u.id) && !u.email.endsWith('@taskflow.dev'));

      // Garante que TODOS os DEFAULT_USERS estejam presentes na lista
      let modified = false;
      DEFAULT_USERS.forEach((defUser) => {
        const hasUser = list.some(
          (u) =>
            u.id === defUser.id ||
            (u.username && defUser.username && u.username.toLowerCase() === defUser.username.toLowerCase()) ||
            u.email.toLowerCase() === defUser.email.toLowerCase()
        );
        if (!hasUser) {
          list.push(defUser);
          modified = true;
        }
      });

      // Garante presença da Conta Master com papel master
      const masterIdx = list.findIndex(
        (u) =>
          u.email.trim().toLowerCase() === 'alanvitordasilva@gmail.com.br' ||
          u.email.trim().toLowerCase() === 'alanvitordasilva@gmail.com'
      );
      if (masterIdx === -1) {
        list = [MASTER_USER, ...list];
        modified = true;
      } else if (!list[masterIdx].systemRole || !list[masterIdx].isSuperAdmin) {
        list[masterIdx] = {
          ...list[masterIdx],
          systemRole: 'master',
          isSuperAdmin: true,
          title: list[masterIdx].title || 'Super Administrador / Master',
        };
        modified = true;
      }

      if (modified || !data) {
        localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(list));
      }
      return list;
    } catch {
      return DEFAULT_USERS;
    }
  },

  saveUsers(users: User[], immediate = false, options?: SaveMutationOptions): void {
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
    handleSaveMutation(STORAGE_KEYS.USERS, users, immediate, options);
  },

  /**
   * Retorna estritamente os utilizadores elegíveis para alternância de sessão rápida
   * dentro do workspace ou empresa atual, garantindo isolamento total multi-tenant
   * e ocultando totalmente o Master para utilizadores comuns de clientes.
   */
  getSwitchableUsers(
    workspace: Workspace | null | undefined,
    currentViewingUser: User,
    allUsersList?: User[]
  ): User[] {
    const users = allUsersList || this.getUsers();
    const isViewerMaster = isUserMaster(currentViewingUser);

    if (!workspace) {
      if (!isViewerMaster) {
        return users.filter(
          (u) =>
            !isUserMaster(u) &&
            u.systemRole !== 'master' &&
            !u.isSuperAdmin &&
            !u.email?.toLowerCase().includes('alanvitordasilva') &&
            u.username?.toLowerCase() !== 'alan'
        );
      }
      return users;
    }

    const wsCompanyId = workspace.companyId || (workspace as any)?.tenantId;

    return users.filter((u) => {
      // 1. Se o visualizador não for Master, contas com privilégios globais ou Master são 100% ocultas
      if (!isViewerMaster) {
        if (
          isUserMaster(u) ||
          u.systemRole === 'master' ||
          u.isSuperAdmin ||
          u.email?.toLowerCase().includes('alanvitordasilva') ||
          u.username?.toLowerCase() === 'alan'
        ) {
          return false;
        }
      }

      // 2. Se for membro registrado deste workspace (verifica id, e-mail e username)
      const uIds = getUserIdentifiers(u, users);
      const isMember =
        Array.isArray(workspace.members) &&
        workspace.members.some((m) => {
          const mid = (m?.userId || '').trim().toLowerCase();
          return mid && (uIds.has(mid) || uIds.has(mid.replace(/^@/, '')));
        });
      if (isMember) return true;

      // 3. Se for o dono do workspace
      const ownerNorm = (workspace.ownerId || '').trim().toLowerCase();
      if (ownerNorm && (uIds.has(ownerNorm) || uIds.has(ownerNorm.replace(/^@/, '')))) return true;

      // 4. Se pertencer à mesma empresa/tenant do workspace
      if (wsCompanyId) {
        if (u.companyId && (u.companyId === wsCompanyId || u.companyId === workspace.id)) return true;
        if (u.tenantId && (u.tenantId === wsCompanyId || u.tenantId === workspace.id)) return true;
      }

      // 5. Se pertencer à mesma empresa/tenant do usuário atual (equipe da mesma empresa)
      const viewerCompanyId = currentViewingUser.companyId || currentViewingUser.tenantId;
      if (viewerCompanyId) {
        if (u.companyId && u.companyId === viewerCompanyId) return true;
        if (u.tenantId && u.tenantId === viewerCompanyId) return true;
      }

      // 6. O próprio usuário atual
      if (u.id === currentViewingUser.id) return true;

      // Master visualizando pode ver a si próprio
      if (isViewerMaster && isUserMaster(u)) {
        return true;
      }

      return false;
    });
  },

  /**
   * Retorna todos os usuários cadastrados no banco de dados elegíveis para inscrição
   * em workspaces novos ou existentes (ocultando contas Master para usuários não-Master).
   */
  getEnrollableUsers(currentViewingUser: User, allUsersList?: User[]): User[] {
    const users = allUsersList || this.getUsers();
    const isViewerMaster = isUserMaster(currentViewingUser);

    return users.filter((u) => {
      if (!u || !u.id) return false;
      if (u.status === 'inactive' || u.isActive === false) return false;
      if (!isViewerMaster) {
        if (
          isUserMaster(u) ||
          u.systemRole === 'master' ||
          u.isSuperAdmin ||
          u.email?.toLowerCase().includes('alanvitordasilva') ||
          u.username?.toLowerCase() === 'alan'
        ) {
          return false;
        }
      }
      return true;
    });
  },

  /**
   * Atualiza o cache local de usuários cadastrados consultando o servidor central e o Supabase (tabela profiles),
   * garantindo que a lista de inscrição reflita o banco de dados real.
   */
  async fetchRegisteredUsersCloud(): Promise<User[]> {
    const mergedMap = new Map<string, User>();
    const existing = this.getUsers();
    for (const u of existing) {
      if (u?.id) mergedMap.set(u.id, u);
    }

    let changed = false;

    // 1. Consulta servidor central (/api/sync/state)
    if (isServerApiAvailable()) {
      try {
        const resp = await fetch('/api/sync/state', {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
        if (resp.ok) {
          const json = await resp.json().catch(() => null);
          const serverUsers: User[] = Array.isArray(json?.users)
            ? json.users
            : Array.isArray(json?.data?.users)
            ? json.data.users
            : [];
          for (const su of serverUsers) {
            if (!su?.id) continue;
            const prev = mergedMap.get(su.id);
            if (!prev) {
              mergedMap.set(su.id, { ...su, status: 'active', isActive: true });
              changed = true;
            } else {
              const combinedWs = Array.from(
                new Set([...(prev.workspaceIds || []), ...(su.workspaceIds || [])])
              );
              mergedMap.set(su.id, {
                ...prev,
                ...su,
                workspaceIds: combinedWs.length > 0 ? combinedWs : prev.workspaceIds || su.workspaceIds,
              });
            }
          }
        }
      } catch {
        // fallback silencioso
      }
    }

    // 2. Consulta Supabase (tabela profiles) se conectado
    if (SupabaseService.isConfigured()) {
      try {
        const profiles = await SupabaseService.fetchProfiles();
        for (const p of profiles) {
          if (!p?.id) continue;
          const prev =
            mergedMap.get(p.id) ||
            Array.from(mergedMap.values()).find(
              (u) => p.email && u.email && u.email.toLowerCase() === p.email.toLowerCase()
            );
          const pAny = p as any;
          const mappedUser: User = {
            ...(prev || {}),
            id: prev?.id || p.id,
            name: p.nome || prev?.name || p.email?.split('@')[0] || 'Usuário',
            username: p.username || prev?.username || p.email || p.id,
            email: p.email || prev?.email || `${p.id}@operatask.app`,
            avatarColor: pAny.avatar_color || prev?.avatarColor || '#34B1AC',
            title: pAny.title || prev?.title || 'Membro da Equipe',
            tipo: (p.tipo || prev?.tipo || 'membro') as User['tipo'],
            systemRole: p.tipo === 'master' ? 'master' : prev?.systemRole,
            isSuperAdmin: p.tipo === 'master' ? true : prev?.isSuperAdmin,
            companyId: p.company_id || prev?.companyId,
            tenantId: p.tenant_id || p.company_id || prev?.tenantId,
            status: 'active',
            isActive: true,
            createdAt: p.created_at || prev?.createdAt || new Date().toISOString(),
          };
          if (!prev) changed = true;
          mergedMap.set(mappedUser.id, mappedUser);
        }
      } catch {
        // fallback silencioso
      }
    }

    const finalList = Array.from(mergedMap.values());
    if (changed || finalList.length > existing.length) {
      localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(finalList));
      writeIndexedDB(STORAGE_KEYS.USERS, finalList).catch(() => {});
    }
    return finalList;
  },

  /**
   * Zera todos os membros cadastrados no sistema, mantendo exclusivamente a conta Master (Alan Silva).
   * Não apaga a estrutura de Workspaces, Quadros, Colunas, Fichas Técnicas ou Cards.
   */
  resetMembersToMasterOnly(): { users: User[]; workspaces: Workspace[] } {
    // 1. Zera a lista de usuários para conter unicamente a conta Master
    const masterOnlyUsers: User[] = [MASTER_USER];
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(masterOnlyUsers));
    handleSaveMutation(STORAGE_KEYS.USERS, masterOnlyUsers, true);

    // 2. Limpa membros dos workspaces mantendo a estrutura dos workspaces e apenas o Master como membro/owner
    const currentWorkspaces = this.getWorkspaces();
    const updatedWorkspaces = currentWorkspaces.map((w) => ({
      ...w,
      ownerId: MASTER_USER.id,
      members: [{ userId: MASTER_USER.id, role: 'owner' as const, joinedAt: '2026-01-01T00:00:00.000Z' }],
    }));
    this.saveWorkspaces(updatedWorkspaces, true);

    // 3. Atualiza projetos para que os memberIds contenham apenas o Master
    const currentProjects = this.getProjects();
    const updatedProjects = currentProjects.map((p) => ({
      ...p,
      memberIds: [MASTER_USER.id],
    }));
    this.saveProjects(updatedProjects, true);

    // 4. Se Supabase estiver conectado, limpa membros não-master nas tabelas
    if (SupabaseService.isConfigured()) {
      try {
        const client = SupabaseService.getClient();
        if (client) {
          Promise.resolve(
            client
              .from('profiles')
              .delete()
              .neq('tipo', 'master')
              .not('email', 'in', '("alanvitordasilva@gmail.com.br","alanvitordasilva@gmail.com")')
          ).catch(() => {});
          Promise.resolve(
            client
              .from('workspace_members')
              .delete()
              .neq('user_id', MASTER_USER.id)
          ).catch(() => {});
        }
      } catch (err) {
        console.warn('[OperaTask] Limpeza de membros no Supabase:', err);
      }
    }

    // 5. Broadcast em tempo real para sincronizar todas as telas conectadas
    RealtimeService.broadcast('users', masterOnlyUsers, { action: 'reset_members' });
    RealtimeService.broadcast('workspaces', updatedWorkspaces, { action: 'reset_members' });

    return { users: masterOnlyUsers, workspaces: updatedWorkspaces };
  },

  getCurrentUser(): User {
    const users = this.getUsers();
    try {
      const savedId = localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID);
      const found = users.find((u) => u.id === savedId);
      if (found) return found;
    } catch {}
    this.setCurrentUserId(users[0]?.id || MASTER_USER.id);
    return users[0] || MASTER_USER;
  },

  setCurrentUserId(userId: string): void {
    localStorage.setItem(STORAGE_KEYS.CURRENT_USER_ID, userId);
  },

  getWorkspaces(): Workspace[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.WORKSPACES);
      if (!data) {
        this.saveWorkspaces(DEFAULT_WORKSPACES, false, { skipBroadcast: true, skipCloudPush: true });
        return DEFAULT_WORKSPACES;
      }
      const parsed: Workspace[] = JSON.parse(data);
      const deletedWsIds = new Set(getDeletedWorkspaceIds());
      let clean = parsed.filter(
        (w) => w && w.id && w.id !== 'ws-agency' && w.id !== 'ws-acme' && !deletedWsIds.has(w.id)
      );

      // Sanitização multi-tenant: remove Master apenas de workspaces de terceiros onde ele NÃO seja o dono/criador
      let sanitized = false;
      clean = clean.map((w) => {
        const isOwnedByMaster =
          w.ownerId === MASTER_USER.id ||
          w.ownerId === 'user-master-alan' ||
          w.ownerId === 'master-alan';
        if (w.id !== 'ws-principal' && !isOwnedByMaster && (w.companyId || (w as any).tenantId)) {
          const originalLen = w.members?.length || 0;
          const filteredMembers = (w.members || []).filter(
            (m) =>
              m.userId !== MASTER_USER.id &&
              m.userId !== 'user-master-alan' &&
              m.userId !== 'master-alan'
          );
          if (filteredMembers.length > 0 && filteredMembers.length !== originalLen) {
            sanitized = true;
            return { ...w, members: filteredMembers };
          }
        }
        return w;
      });
      if (sanitized) {
        localStorage.setItem(STORAGE_KEYS.WORKSPACES, JSON.stringify(clean));
      }

      if (clean.length === 0) {
        this.saveWorkspaces(DEFAULT_WORKSPACES, false, { skipBroadcast: true, skipCloudPush: true });
        return DEFAULT_WORKSPACES;
      }
      return sortWorkspacesByOrder(clean);
    } catch {
      return DEFAULT_WORKSPACES;
    }
  },

  saveWorkspaces(workspaces: Workspace[], immediate = true, options?: SaveMutationOptions): void {
    localStorage.setItem(STORAGE_KEYS.WORKSPACES, JSON.stringify(workspaces));
    handleSaveMutation(STORAGE_KEYS.WORKSPACES, workspaces, immediate, options);
  },

  getCurrentWorkspace(): Workspace {
    const workspaces = this.getWorkspaces();
    try {
      const savedId = localStorage.getItem(STORAGE_KEYS.CURRENT_WORKSPACE_ID);
      const found = workspaces.find((w) => w.id === savedId);
      if (found) return found;
    } catch {}
    const defaultWs = workspaces[0] || DEFAULT_WORKSPACES[0];
    this.setCurrentWorkspaceId(defaultWs.id);
    return defaultWs;
  },

  setCurrentWorkspaceId(workspaceId: string): void {
    localStorage.setItem(STORAGE_KEYS.CURRENT_WORKSPACE_ID, workspaceId);
  },

  /**
   * Buscar lista atualizada de Workspaces do banco de dados na nuvem (Supabase)
   */
  async fetchWorkspacesCloud(overrideUser?: User): Promise<{ success: boolean; workspaces: Workspace[]; fromCloud: boolean }> {
    if (SupabaseService.isConfigured()) {
      try {
        const user = overrideUser || this.getCurrentUser();
        const isMaster = isUserMaster(user);
        const companyId = user?.companyId || user?.tenantId;
        const userIdentifiers = Array.from(getUserIdentifiers(user, this.getUsers()));
        const explicitWsId = user?.workspaceId || (!isMaster ? undefined : this.getCurrentWorkspace()?.id);

        const res = await SupabaseService.fetchWorkspaces({
          companyId,
          tenantId: companyId,
          workspaceId: explicitWsId,
          userId: user?.id,
          userIdentifiers,
          userWorkspaceIds: user?.workspaceIds,
          isSuperAdmin: isMaster,
        });

        if (res.success && Array.isArray(res.workspaces)) {
          const resetMs = getLocalLastResetAtMs();
          const localWs = this.getWorkspaces();
          const mergedMap = new Map<string, Workspace>();
          // Preserva todos os workspaces locais para evitar desaparecimento na interface
          localWs.forEach((lw) => mergedMap.set(lw.id, lw));
          // Mescla e atualiza com os registros recebidos da nuvem (filtrando zumbis pré-reset)
          res.workspaces
            .filter((cw) => !isPreResetZombieRecord(cw, resetMs))
            .forEach((cw) => {
              const existing = mergedMap.get(cw.id);
              if (existing) {
                const mMap = new Map<string, Workspace['members'][number]>();
                (existing.members || []).forEach((m) => m?.userId && mMap.set(m.userId, m));
                (cw.members || []).forEach((m) => m?.userId && mMap.set(m.userId, m));
                mergedMap.set(cw.id, { ...existing, ...cw, members: Array.from(mMap.values()) });
              } else {
                mergedMap.set(cw.id, cw);
              }
            });
          const merged = sortWorkspacesByOrder(Array.from(mergedMap.values()));
          if (merged.length > 0) {
            this.saveWorkspaces(merged, true, { skipCloudPush: true });
            return { success: true, workspaces: merged, fromCloud: true };
          }
        }
      } catch (err) {
        console.warn('[StorageService] Falha ao carregar workspaces do Supabase:', err);
      }
    }
    return { success: false, workspaces: this.getWorkspaces(), fromCloud: false };
  },

  /**
   * Buscar projetos/quadros da nuvem do Supabase com fallback seguro anti-vazio
   */
  async fetchProjectsCloud(workspaceId?: string): Promise<{ success: boolean; projects: Project[]; fromCloud: boolean }> {
    if (SupabaseService.isConfigured()) {
      try {
        const user = this.getCurrentUser();
        const isMaster = isUserMaster(user);
        const companyId = user?.companyId || user?.tenantId;

        const res = await SupabaseService.fetchProjects({
          workspaceId,
          companyId,
          tenantId: companyId,
          isSuperAdmin: isMaster,
        });

        if (res.success && Array.isArray(res.projects) && res.projects.length > 0) {
          const resetMs = getLocalLastResetAtMs();
          const deletedProjIds = new Set(getDeletedProjectIds());
          const validCloudProjects = res.projects.filter(
            (cp) => cp?.id && !deletedProjIds.has(cp.id) && !isPreResetZombieRecord(cp, resetMs)
          );
          const localProjects = this.getProjects();
          const projMap = new Map<string, Project>();

          // Preserva todos os projetos locais não-excluídos (incluindo quadros recém-duplicados)
          localProjects.forEach((lp) => {
            if (lp?.id && !deletedProjIds.has(lp.id)) {
              projMap.set(lp.id, lp);
            }
          });

          // Evita que leituras de nuvem em voo sobrescrevam arquivamentos/edições locais ainda sendo gravadas
          const nowMs = Date.now();
          inFlightProjectMutations.forEach((startedAt, pid) => {
            if (nowMs - startedAt > 15000) inFlightProjectMutations.delete(pid);
          });
          const pendingProjIds = new Set(
            readPendingSyncQueue()
              .filter((op) => op.type === 'update_project' || op.type === 'create_project')
              .map((op) => op.id)
          );

          // Mescla projetos da nuvem respeitando timestamp/versão e preservando mutações locais em andamento
          validCloudProjects.forEach((cp) => {
            const prev = projMap.get(cp.id);
            if (prev) {
              if (inFlightProjectMutations.has(cp.id) || pendingProjIds.has(cp.id)) {
                return;
              }
              // Se a tabela projects no Supabase ainda não possui coluna updated_at, confia diretamente na leitura da nuvem
              if (!cp.updatedAt) {
                projMap.set(cp.id, {
                  ...prev,
                  ...cp,
                  columns: dedupeColumnsById(cp.columns),
                });
                return;
              }
              const mergedProj = mergeProjectRecord(prev, cp);
              const prevTs = Date.parse(prev.updatedAt || prev.createdAt || '') || 0;
              const cpTs = Date.parse(cp.updatedAt || cp.createdAt || '') || 0;
              const prevVer = typeof prev.version === 'number' ? prev.version : 0;
              const cpVer = typeof cp.version === 'number' ? cp.version : 0;
              const prevIsStrictlyNewer =
                (prevVer > 0 && cpVer > 0 && prevVer > cpVer) || prevTs > cpTs;

              if (prevIsStrictlyNewer) {
                projMap.set(cp.id, { ...mergedProj, columns: dedupeColumnsById(prev.columns) });
              } else {
                projMap.set(cp.id, {
                  ...mergedProj,
                  columns: dedupeColumnsById(
                    Array.isArray(cp.columns) && cp.columns.length > 0 ? cp.columns : prev.columns
                  ),
                });
              }
            } else {
              projMap.set(cp.id, { ...cp, columns: dedupeColumnsById(cp.columns) });
            }
          });

          const merged = Array.from(projMap.values());
          localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(merged));
          writeIndexedDB(STORAGE_KEYS.PROJECTS, merged).catch(() => {});
          return { success: true, projects: merged, fromCloud: true };
        }
      } catch (err) {
        console.warn('[StorageService] Falha ao carregar projetos do Supabase:', err);
      }
    }
    const localProjects = this.getProjects();
    const filtered = workspaceId ? localProjects.filter((p) => p.workspaceId === workspaceId) : localProjects;
    return { success: false, projects: filtered, fromCloud: false };
  },

  /**
   * Garante que um Workspace possua um projeto/quadro ativo com colunas Kanban
   */
  ensureWorkspaceProject(workspaceId: string, workspaceName?: string, skipCloudPush = false): Project {
    const projects = this.getProjects();
    const existing = projects.find((p) => p.workspaceId === workspaceId && !p.isArchived);
    if (existing) return existing;

    const newProj: Project = {
      id: `proj-${workspaceId}-principal`,
      workspaceId,
      name: 'Quadro Principal',
      description: `Quadro de tarefas e fluxo operacional do espaço ${workspaceName || 'Workspace'}`,
      color: '#2563eb',
      icon: 'folder',
      columns: [
        { id: `col-${workspaceId}-backlog`, title: 'Backlog', color: '#64748b', order: 0 },
        { id: `col-${workspaceId}-progress`, title: 'Em Andamento', color: '#2563eb', order: 1 },
        { id: `col-${workspaceId}-review`, title: 'Revisão / QA', color: '#d97706', order: 2 },
        { id: `col-${workspaceId}-done`, title: 'Concluído', color: '#059669', order: 3, isCompletedColumn: true },
      ],
      memberIds: [],
      isArchived: false,
      createdAt: new Date().toISOString(),
    };

    const updated = [...projects, newProj];
    if (skipCloudPush) {
      localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(updated));
      writeIndexedDB(STORAGE_KEYS.PROJECTS, updated).catch(() => {});
    } else {
      this.saveProjects(updated, true);
      if (SupabaseService.isConfigured()) {
        SupabaseService.createProject(newProj).catch(() => {});
      }
    }
    return newProj;
  },

  /**
   * Criar Projeto / Quadro com persistência imediata local, no servidor (delta compacto keepalive)
   * e no Supabase (com auto-recuperação de FK do workspace pai e tenant_id).
   */
  async createProjectAsync(project: Project): Promise<{ success: boolean; project: Project; error?: string }> {
    clearProjectDeleted(project.id);

    const parentWorkspace = this.getWorkspaces().find((w) => w.id === project.workspaceId);
    const wsMemberIds = (parentWorkspace?.members || []).map((m) => m.userId).filter(Boolean);
    const mergedMemberIds = Array.from(
      new Set([...(Array.isArray(project.memberIds) ? project.memberIds : []), ...wsMemberIds])
    );
    const nowIso = getMonotonicIsoTimestamp(project.updatedAt, project.createdAt);
    const enrichedProject: Project = {
      ...project,
      tenantId:
        project.tenantId ||
        parentWorkspace?.tenantId ||
        parentWorkspace?.companyId ||
        undefined,
      memberIds: mergedMemberIds,
      isArchived: Boolean(project.isArchived),
      createdAt: project.createdAt || nowIso,
      updatedAt: nowIso,
    };

    // 1. Gravação local síncrona imediata + IndexedDB (sobrevive a refresh instantâneo)
    const current = this.getProjects();
    const nextList = [...current.filter((p) => p.id !== enrichedProject.id), enrichedProject];
    localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(nextList));
    writeIndexedDB(STORAGE_KEYS.PROJECTS, nextList).catch(() => {});

    // 2. Broadcast delta compacto em tempo real para outras abas / dispositivos (rápido em 4G/5G/iOS/Android)
    RealtimeService.broadcast('projects', [enrichedProject], {
      action: 'create_project',
      targetId: enrichedProject.id,
      userName: enrichedProject.name,
    });

    // 3. Persistência delta compacta no servidor central (/api/sync/state) com keepalive garantido
    if (typeof window !== 'undefined' && isServerApiAvailable()) {
      const deltaPayload = JSON.stringify({
        projects: [enrichedProject],
        clientId: RealtimeService.getClientId(),
        action: 'create_project',
      });
      fetch('/api/sync/state', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: deltaPayload,
        keepalive: deltaPayload.length < 60000,
      })
        .then(async (res) => {
          if (res.status === 404) {
            setServerApiAvailable(false);
            return;
          }
          if (res.ok) {
            const json = await res.json().catch(() => null);
            if (json?.version) RealtimeService.updateKnownServerVersion(Number(json.version));
          }
        })
        .catch(() => {});
    }

    // 4. Persistência direta no Supabase com proteção anti-corrida, auto-recuperação de FK e reenvio offline
    if (SupabaseService.isConfigured()) {
      emitSaveStatus({ state: 'saving' });
      inFlightProjectMutations.set(enrichedProject.id, Date.now());
      try {
        const cloudRes = await SupabaseService.createProject(enrichedProject, parentWorkspace);
        if (cloudRes.success) {
          const savedProject = cloudRes.project || enrichedProject;
          const latest = this.getProjects();
          const merged = [...latest.filter((p) => p.id !== savedProject.id), savedProject];
          localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(merged));
          writeIndexedDB(STORAGE_KEYS.PROJECTS, merged).catch(() => {});
          RealtimeService.broadcast('projects', [savedProject], {
            action: 'create_project',
            targetId: savedProject.id,
            userName: savedProject.name,
          });
          emitSaveStatus({ state: 'saved', lastSavedAt: new Date().toISOString() });
          return { success: true, project: savedProject };
        }
        enqueuePendingSync({ type: 'create_project', id: enrichedProject.id, payload: { project: enrichedProject } });
        const errMsg = cloudRes.error || 'Falha ao gravar o quadro no banco de dados.';
        console.warn('[StorageService] Falha ao criar projeto no Supabase:', errMsg);
        emitSaveStatus({ state: 'error', errorMessage: errMsg });
        return { success: false, project: enrichedProject, error: errMsg };
      } catch (e: any) {
        enqueuePendingSync({ type: 'create_project', id: enrichedProject.id, payload: { project: enrichedProject } });
        const errMsg = e?.message || 'Erro inesperado ao salvar quadro no Supabase.';
        console.warn('[StorageService] Falha ao criar projeto no Supabase:', e);
        emitSaveStatus({ state: 'error', errorMessage: errMsg });
        return { success: false, project: enrichedProject, error: errMsg };
      } finally {
        inFlightProjectMutations.delete(enrichedProject.id);
      }
    }

    emitSaveStatus({ state: 'saved', lastSavedAt: new Date().toISOString() });
    return { success: true, project: enrichedProject };
  },

  /**
   * Duplicar Projeto / Quadro com todos os seus cards de forma atômica:
   * 1. Grava projetos + cards imediatamente no localStorage/IndexedDB e servidor
   * 2. Faz broadcast delta compacto (projeto primeiro, cards em lotes compactos) para todos os usuários do workspace
   * 3. Persiste o novo projeto no Supabase ANTES de inserir os cards em lote, com fila de reenvio para qualquer falha
   */
  async duplicateProjectWithTasksAsync(
    newProj: Project,
    clonedTasks: Task[]
  ): Promise<{ success: boolean; project: Project; tasks: Task[] }> {
    clearProjectDeleted(newProj.id);
    const parentWorkspace = this.getWorkspaces().find((w) => w.id === newProj.workspaceId);
    const wsMemberIds = (parentWorkspace?.members || []).map((m) => m.userId).filter(Boolean);
    const mergedMemberIds = Array.from(
      new Set([...(Array.isArray(newProj.memberIds) ? newProj.memberIds : []), ...wsMemberIds])
    );
    const nowIso = getMonotonicIsoTimestamp(newProj.updatedAt, newProj.createdAt);
    const enrichedProj: Project = {
      ...newProj,
      tenantId:
        newProj.tenantId ||
        parentWorkspace?.tenantId ||
        parentWorkspace?.companyId ||
        undefined,
      columns: dedupeColumnsById(newProj.columns),
      memberIds: mergedMemberIds,
      isArchived: false,
      createdAt: newProj.createdAt || nowIso,
      updatedAt: nowIso,
    };

    const normalizedClonedTasks: Task[] = clonedTasks.map((t) => {
      clearTaskDeleted(t.id);
      return {
        ...t,
        workspaceId: enrichedProj.workspaceId,
        projectId: enrichedProj.id,
        isArchived: false,
        isInStock: false,
        createdAt: t.createdAt || nowIso,
        updatedAt: t.updatedAt || nowIso,
      };
    });

    // 1. Gravação local síncrona e imediata (sobrevive a refresh instantâneo)
    const currentProjects = this.getProjects();
    const nextProjects = [...currentProjects.filter((p) => p.id !== enrichedProj.id), enrichedProj];
    localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(nextProjects));
    writeIndexedDB(STORAGE_KEYS.PROJECTS, nextProjects).catch(() => {});

    const newTaskIds = new Set(normalizedClonedTasks.map((t) => t.id));
    const currentTasks = this.getTasks();
    const nextTasks =
      normalizedClonedTasks.length > 0
        ? [...normalizedClonedTasks, ...currentTasks.filter((t) => !newTaskIds.has(t.id))]
        : currentTasks;
    if (normalizedClonedTasks.length > 0) {
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(nextTasks));
      writeIndexedDB(STORAGE_KEYS.TASKS, nextTasks).catch(() => {});
    }

    // 2. Broadcast delta compacto em tempo real (projeto primeiro, depois cards em lotes <= 24KB)
    RealtimeService.broadcast('projects', [enrichedProj], {
      action: 'duplicate_project',
      targetId: enrichedProj.id,
      userName: enrichedProj.name,
    });
    if (normalizedClonedTasks.length > 0) {
      RealtimeService.broadcastTasksChunked(normalizedClonedTasks, {
        action: 'create_tasks_batch',
        targetId: enrichedProj.id,
      });
    }

    // 3. Persistência atômica no servidor central (/api/sync/state) com payload delta compacto
    if (typeof window !== 'undefined' && isServerApiAvailable()) {
      const payloadStr = JSON.stringify({
        projects: [enrichedProj],
        tasks: normalizedClonedTasks,
        clientId: RealtimeService.getClientId(),
        action: 'duplicate_project',
      });
      fetch('/api/sync/state', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: payloadStr,
        keepalive: payloadStr.length < 60000,
      })
        .then(async (res) => {
          if (res.ok) {
            const json = await res.json().catch(() => null);
            if (json?.version) RealtimeService.updateKnownServerVersion(Number(json.version));
          }
        })
        .catch(() => {});
    }

    // 4. Persistência sequencial no Supabase: primeiro o projeto pai (com workspace pai), depois os cards em lotes
    if (SupabaseService.isConfigured()) {
      emitSaveStatus({ state: 'saving' });
      inFlightProjectMutations.set(enrichedProj.id, Date.now());
      normalizedClonedTasks.forEach((t) => inFlightTaskMutations.set(t.id, Date.now()));
      try {
        const projRes = await SupabaseService.createProject(enrichedProj, parentWorkspace);
        const confirmedProj = projRes.project || enrichedProj;
        if (!projRes.success) {
          enqueuePendingSync({ type: 'create_project', id: enrichedProj.id, payload: { project: enrichedProj } });
        } else {
          RealtimeService.broadcast('projects', [confirmedProj], {
            action: 'duplicate_project',
            targetId: confirmedProj.id,
            userName: confirmedProj.name,
          });
        }

        if (normalizedClonedTasks.length > 0) {
          const batchRes = await SupabaseService.createTasksBatch(
            normalizedClonedTasks,
            confirmedProj,
            parentWorkspace
          );
          if (batchRes.tasks.length > 0) {
            const latest = this.getTasks();
            const updatedList = mergeTaskLists(latest, batchRes.tasks, getDeletedTaskIds());
            localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(updatedList));
            writeIndexedDB(STORAGE_KEYS.TASKS, updatedList).catch(() => {});
            RealtimeService.broadcastTasksChunked(batchRes.tasks, {
              action: 'create_tasks_batch',
              targetId: confirmedProj.id,
            });
          }
          if (Array.isArray(batchRes.failedTasks) && batchRes.failedTasks.length > 0) {
            batchRes.failedTasks.forEach((ft) => {
              enqueuePendingSync({ type: 'create_task', id: ft.id, payload: { task: ft } });
            });
          } else if (!batchRes.success && batchRes.tasks.length === 0) {
            normalizedClonedTasks.forEach((ft) => {
              enqueuePendingSync({ type: 'create_task', id: ft.id, payload: { task: ft } });
            });
          }
        }
        emitSaveStatus({ state: 'saved', lastSavedAt: new Date().toISOString() });
      } catch (e: any) {
        enqueuePendingSync({ type: 'create_project', id: enrichedProj.id, payload: { project: enrichedProj } });
        normalizedClonedTasks.forEach((ft) => {
          enqueuePendingSync({ type: 'create_task', id: ft.id, payload: { task: ft } });
        });
        console.warn('[StorageService] Erro ao duplicar quadro com cards no Supabase:', e);
        emitSaveStatus({ state: 'error', errorMessage: e?.message || 'Erro ao sincronizar duplicação.' });
      } finally {
        inFlightProjectMutations.delete(enrichedProj.id);
        normalizedClonedTasks.forEach((t) => inFlightTaskMutations.delete(t.id));
      }
    }

    return { success: true, project: enrichedProj, tasks: normalizedClonedTasks };
  },

  /**
   * Duplicar Coluna com todos os seus cards de forma atômica:
   * 1. Grava colunas atualizadas + cards imediatamente no localStorage/IndexedDB e servidor
   * 2. Faz broadcast delta compacto (projeto atualizado primeiro, cards clonados em lotes <= 24KB)
   * 3. Atualiza o projeto no Supabase ANTES de inserir os cards clonados em lote, com fila de reenvio
   */
  async duplicateColumnWithTasksAsync(
    projectId: string,
    updatedColumns: BoardColumn[],
    clonedTasks: Task[]
  ): Promise<{ success: boolean; tasks: Task[] }> {
    const dedupedColumns = dedupeColumnsById(updatedColumns);

    // 1. Gravação local síncrona e imediata
    const currentProjects = this.getProjects();
    const targetProjBefore = currentProjects.find((p) => p.id === projectId);
    const nextUpdatedAt = getMonotonicIsoTimestamp(
      targetProjBefore?.updatedAt,
      targetProjBefore?.createdAt
    );
    const nextVersion =
      typeof targetProjBefore?.version === 'number' ? targetProjBefore.version + 1 : undefined;
    const nextProjects = currentProjects.map((p) =>
      p.id === projectId
        ? {
            ...p,
            columns: dedupedColumns,
            updatedAt: nextUpdatedAt,
            ...(nextVersion !== undefined ? { version: nextVersion } : {}),
          }
        : p
    );
    const updatedProject = nextProjects.find((p) => p.id === projectId);
    localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(nextProjects));
    writeIndexedDB(STORAGE_KEYS.PROJECTS, nextProjects).catch(() => {});

    const normalizedClonedTasks: Task[] = clonedTasks.map((t) => {
      clearTaskDeleted(t.id);
      return {
        ...t,
        workspaceId: updatedProject?.workspaceId || t.workspaceId,
        projectId,
        isArchived: false,
        isInStock: false,
        createdAt: t.createdAt || nextUpdatedAt,
        updatedAt: t.updatedAt || nextUpdatedAt,
      };
    });

    const newTaskIds = new Set(normalizedClonedTasks.map((t) => t.id));
    const currentTasks = this.getTasks();
    const nextTasks =
      normalizedClonedTasks.length > 0
        ? [...normalizedClonedTasks, ...currentTasks.filter((t) => !newTaskIds.has(t.id))]
        : currentTasks;
    if (normalizedClonedTasks.length > 0) {
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(nextTasks));
      writeIndexedDB(STORAGE_KEYS.TASKS, nextTasks).catch(() => {});
    }

    // 2. Broadcast delta compacto em tempo real (projeto com nova coluna primeiro, depois cards em lotes <= 24KB)
    if (updatedProject) {
      RealtimeService.broadcast('projects', [updatedProject], {
        action: 'update_project',
        targetId: projectId,
      });
    }
    if (normalizedClonedTasks.length > 0) {
      RealtimeService.broadcastTasksChunked(normalizedClonedTasks, {
        action: 'create_tasks_batch',
        targetId: projectId,
      });
    }

    // 3. Persistência atômica no servidor central (/api/sync/state) com payload delta compacto
    if (typeof window !== 'undefined' && isServerApiAvailable()) {
      const payloadStr = JSON.stringify({
        projects: updatedProject ? [updatedProject] : nextProjects,
        tasks: normalizedClonedTasks,
        clientId: RealtimeService.getClientId(),
        action: 'duplicate_column',
      });
      fetch('/api/sync/state', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: payloadStr,
        keepalive: payloadStr.length < 60000,
      })
        .then(async (res) => {
          if (res.ok) {
            const json = await res.json().catch(() => null);
            if (json?.version) RealtimeService.updateKnownServerVersion(Number(json.version));
          }
        })
        .catch(() => {});
    }

    // 4. Persistência sequencial no Supabase: primeiro as colunas do projeto, depois os cards em lotes
    if (SupabaseService.isConfigured()) {
      emitSaveStatus({ state: 'saving' });
      inFlightProjectMutations.set(projectId, Date.now());
      normalizedClonedTasks.forEach((t) => inFlightTaskMutations.set(t.id, Date.now()));
      try {
        const parentWorkspace = updatedProject
          ? this.getWorkspaces().find((w) => w.id === updatedProject.workspaceId)
          : undefined;
        const projRes = await SupabaseService.updateProject(
          projectId,
          { columns: dedupedColumns, updatedAt: nextUpdatedAt },
          updatedProject,
          parentWorkspace,
          {
            expectedUpdatedAt: targetProjBefore?.updatedAt,
            expectedVersion: targetProjBefore?.version,
            baseProject: targetProjBefore,
          }
        );

        const confirmedProject = projRes.project || updatedProject;
        if (projRes.success && projRes.project) {
          const latestProjects = this.getProjects();
          const reconciledProjects = latestProjects.map((p) =>
            p.id === projectId ? projRes.project! : p
          );
          localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(reconciledProjects));
          writeIndexedDB(STORAGE_KEYS.PROJECTS, reconciledProjects).catch(() => {});
          RealtimeService.broadcast('projects', [projRes.project], {
            action: 'update_project',
            targetId: projectId,
          });
        } else if (!projRes.success) {
          enqueuePendingSync({
            type: 'update_project',
            id: projectId,
            payload: { updates: { columns: dedupedColumns, updatedAt: nextUpdatedAt } },
          });
        }

        if (normalizedClonedTasks.length > 0) {
          const batchRes = await SupabaseService.createTasksBatch(
            normalizedClonedTasks,
            confirmedProject,
            parentWorkspace
          );
          if (batchRes.tasks.length > 0) {
            const latest = this.getTasks();
            const updatedList = mergeTaskLists(latest, batchRes.tasks, getDeletedTaskIds());
            localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(updatedList));
            writeIndexedDB(STORAGE_KEYS.TASKS, updatedList).catch(() => {});
            RealtimeService.broadcastTasksChunked(batchRes.tasks, {
              action: 'create_tasks_batch',
              targetId: projectId,
            });
          }
          if (Array.isArray(batchRes.failedTasks) && batchRes.failedTasks.length > 0) {
            batchRes.failedTasks.forEach((ft) => {
              enqueuePendingSync({ type: 'create_task', id: ft.id, payload: { task: ft } });
            });
          } else if (!batchRes.success && batchRes.tasks.length === 0) {
            normalizedClonedTasks.forEach((ft) => {
              enqueuePendingSync({ type: 'create_task', id: ft.id, payload: { task: ft } });
            });
          }
        }
        emitSaveStatus({ state: 'saved', lastSavedAt: new Date().toISOString() });
      } catch (e: any) {
        enqueuePendingSync({
          type: 'update_project',
          id: projectId,
          payload: { updates: { columns: dedupedColumns, updatedAt: nextUpdatedAt } },
        });
        normalizedClonedTasks.forEach((ft) => {
          enqueuePendingSync({ type: 'create_task', id: ft.id, payload: { task: ft } });
        });
        console.warn('[StorageService] Erro ao duplicar coluna com cards no Supabase:', e);
        emitSaveStatus({ state: 'error', errorMessage: e?.message || 'Erro ao sincronizar coluna duplicada.' });
      } finally {
        inFlightProjectMutations.delete(projectId);
        normalizedClonedTasks.forEach((t) => inFlightTaskMutations.delete(t.id));
      }
    }

    return { success: true, tasks: normalizedClonedTasks };
  },

  /**
   * Atualizar Projeto / Quadro enviando EXCLUSIVAMENTE os campos alterados para Supabase e servidor
   */
  async updateProjectAsync(
    projectId: string,
    updates: Partial<Project>,
    action: string = 'update_project',
    options?: { baseProject?: Project; updatedAt?: string; version?: number }
  ): Promise<{ success: boolean; project?: Project; conflict?: boolean; error?: string }> {
    const current = this.getProjects();
    const existingLocal = current.find((p) => p.id === projectId);
    const existingProject = options?.baseProject || existingLocal;
    const sanitizedUpdates: Partial<Project> = {
      ...updates,
      ...(Array.isArray(updates.columns) ? { columns: dedupeColumnsById(updates.columns) } : {}),
    };
    const minimalUpdates: Partial<Project> = existingProject
      ? diffObjectFields<Project>(existingProject, sanitizedUpdates, [
          'name',
          'description',
          'color',
          'icon',
          'columns',
          'memberIds',
          'isArchived',
        ])
      : sanitizedUpdates;

    if (existingProject && Object.keys(minimalUpdates).length === 0) {
      return { success: true, project: existingProject };
    }

    const nowIso =
      options?.updatedAt ||
      getMonotonicIsoTimestamp(existingProject?.updatedAt, existingProject?.createdAt);
    const nextVersion =
      typeof options?.version === 'number'
        ? options.version
        : typeof existingProject?.version === 'number'
        ? existingProject.version + 1
        : undefined;
    const nextList = current.map((p) =>
      p.id === projectId
        ? {
            ...p,
            ...minimalUpdates,
            updatedAt: nowIso,
            ...(nextVersion !== undefined ? { version: nextVersion } : {}),
          }
        : p
    );
    const updatedProject = nextList.find((p) => p.id === projectId);
    localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(nextList));
    writeIndexedDB(STORAGE_KEYS.PROJECTS, nextList).catch(() => {});

    if (updatedProject) {
      RealtimeService.broadcast('projects', [updatedProject], {
        action,
        targetId: projectId,
      });
    }

    if (updatedProject && typeof window !== 'undefined' && isServerApiAvailable()) {
      const deltaPayload = JSON.stringify({
        projects: [updatedProject],
        clientId: RealtimeService.getClientId(),
        action,
      });
      fetch('/api/sync/state', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: deltaPayload,
        keepalive: deltaPayload.length < 60000,
      })
        .then(async (res) => {
          if (res.ok) {
            const json = await res.json().catch(() => null);
            if (json?.version) RealtimeService.updateKnownServerVersion(Number(json.version));
          }
        })
        .catch(() => {});
    }

    if (SupabaseService.isConfigured()) {
      inFlightProjectMutations.set(projectId, Date.now());
      try {
        const parentWorkspace = updatedProject
          ? this.getWorkspaces().find((w) => w.id === updatedProject.workspaceId)
          : undefined;
        const cloudRes = await SupabaseService.updateProject(
          projectId,
          { ...minimalUpdates, updatedAt: nowIso },
          updatedProject,
          parentWorkspace,
          {
            expectedUpdatedAt: existingProject?.updatedAt,
            expectedVersion: existingProject?.version,
            baseProject: existingProject,
          }
        );

        if (cloudRes.success && cloudRes.project) {
          const serverProj: Project = cloudRes.project;

          const latestProjects = this.getProjects();
          const reconciledList = latestProjects.map((p) =>
            p.id === projectId ? serverProj : p
          );
          localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(reconciledList));
          writeIndexedDB(STORAGE_KEYS.PROJECTS, reconciledList).catch(() => {});

          if (!cloudRes.conflict && serverProj.updatedAt && serverProj.updatedAt !== nowIso) {
            RealtimeService.broadcast('projects', [serverProj], {
              action,
              targetId: projectId,
            });
          }

          if (cloudRes.conflict) {
            RealtimeService.notifyLocalEntityUpdate('projects', reconciledList, {
              action: 'conflict_reconciled',
              targetId: projectId,
            });
            const fieldsList = cloudRes.conflictedFields || [];
            const labels = fieldsList.map(getProjectFieldLabel).join(', ');
            RealtimeService.emitConflict({
              entity: 'project',
              entityId: projectId,
              entityTitle: serverProj.name,
              conflictedFields: fieldsList,
              resolvedAt: new Date().toISOString(),
              message: labels
                ? `Quadro "${serverProj.name}" atualizado com a edição mais recente (${labels}).`
                : `Quadro "${serverProj.name}" atualizado com a versão mais recente da equipe.`,
            });
          }

          return {
            success: true,
            project: serverProj,
            conflict: cloudRes.conflict,
          };
        }

        if (!cloudRes.success) {
          enqueuePendingSync({ type: 'update_project', id: projectId, payload: { updates: minimalUpdates } });
        }
      } catch (e: any) {
        enqueuePendingSync({ type: 'update_project', id: projectId, payload: { updates: minimalUpdates } });
        console.warn('[StorageService] Falha ao atualizar projeto no Supabase:', e);
      } finally {
        inFlightProjectMutations.delete(projectId);
      }
    }

    return { success: true, project: updatedProject };
  },

  /**
   * Excluir Projeto / Quadro com remoção imediata de tarefas locais, no servidor e no Supabase
   */
  async deleteProjectAsync(projectId: string): Promise<{ success: boolean; error?: string }> {
    markProjectDeleted(projectId);
    // 1. Remove tarefas associadas e registra tombstones para evitar ressurreição no sync
    const currentTasks = this.getTasks();
    const deletedTaskIds = currentTasks.filter((t) => t.projectId === projectId).map((t) => t.id);
    deletedTaskIds.forEach((id) => markTaskDeleted(id));
    const filteredTasks = currentTasks.filter((t) => t.projectId !== projectId);

    // 2. Remove do estado local de projetos
    const current = this.getProjects();
    const filteredProjects = current.filter((p) => p.id !== projectId);

    this.saveProjects(filteredProjects, true, {
      action: 'delete_project',
      targetId: projectId,
      replaceAll: true,
      skipCloudPush: true,
    });

    this.saveTasks(filteredTasks, true, {
      action: 'delete_project_tasks',
      targetId: projectId,
      replaceAll: true,
      deletedTaskIds,
      skipCloudPush: true,
    });

    // Envio imediato com keepalive garantindo que tombstones sobrevivam a refresh instantâneo
    if (typeof window !== 'undefined' && isServerApiAvailable()) {
      const deltaPayload = JSON.stringify({
        deletedProjectIds: [projectId],
        deletedTaskIds,
        clientId: RealtimeService.getClientId(),
        action: 'delete_project',
      });
      fetch('/api/sync/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: deltaPayload,
        keepalive: deltaPayload.length < 60000,
      }).catch(() => {});
    }

    // 3. Exclui no Supabase
    if (SupabaseService.isConfigured()) {
      try {
        await SupabaseService.deleteProject(projectId);
      } catch (e: any) {
        console.warn('[StorageService] Falha ao excluir projeto no Supabase:', e);
      }
    }

    return { success: true };
  },

  /**
   * Criar Workspace com persistência imediata local, no servidor e no Supabase
   * (inicia limpo, sem projetos ou quadros pré-definidos)
   */
  async createWorkspaceAsync(
    workspace: Workspace
  ): Promise<{ success: boolean; workspace: Workspace; project?: Project; error?: string }> {
    let savedWorkspace = workspace;

    // 1. Grava imediatamente em localStorage/IndexedDB para resposta instantânea
    const current = this.getWorkspaces();
    let nextList = [...current.filter((w) => w.id !== workspace.id), savedWorkspace];
    localStorage.setItem(STORAGE_KEYS.WORKSPACES, JSON.stringify(nextList));
    writeIndexedDB(STORAGE_KEYS.WORKSPACES, nextList).catch(() => {});
    this.setCurrentWorkspaceId(savedWorkspace.id);

    // 2. Persiste o Workspace no Supabase (sem criar projeto ou quadros pré-definidos)
    if (SupabaseService.isConfigured()) {
      try {
        const cloudRes = await SupabaseService.createWorkspace(savedWorkspace);
        if (cloudRes.success && cloudRes.workspace) {
          savedWorkspace = cloudRes.workspace;
          nextList = [...current.filter((w) => w.id !== savedWorkspace.id), savedWorkspace];
          localStorage.setItem(STORAGE_KEYS.WORKSPACES, JSON.stringify(nextList));
          writeIndexedDB(STORAGE_KEYS.WORKSPACES, nextList).catch(() => {});
        } else if (!cloudRes.success) {
          console.warn('[StorageService] Falha na nuvem ao criar workspace:', cloudRes.error);
        }
      } catch (e: any) {
        console.warn('[StorageService] Erro ao gravar workspace no Supabase:', e);
      }
    }

    // 3. Transmite via Realtime para todos os dispositivos conectados e atualiza o servidor central
    RealtimeService.broadcast('workspaces', nextList, {
      action: 'create_workspace',
      targetId: savedWorkspace.id,
      userName: savedWorkspace.name,
    });

    if (isServerApiAvailable()) {
      const payload = JSON.stringify({
        workspaces: nextList,
        clientId: RealtimeService.getClientId(),
        action: 'create_workspace',
      });
      fetch('/api/sync/state', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: payload.length < 60000,
      }).catch(() => {});
    }

    return { success: true, workspace: savedWorkspace };
  },

  /**
   * Atualizar metadados do Workspace enviando EXCLUSIVAMENTE os campos alterados
   */
  async updateWorkspaceAsync(
    workspaceId: string,
    updates: Partial<Workspace>,
    action: string = 'update_workspace'
  ): Promise<{ success: boolean; workspace?: Workspace }> {
    const current = this.getWorkspaces();
    const existingWs = current.find((w) => w.id === workspaceId);
    const minimalUpdates: Partial<Workspace> = existingWs
      ? diffObjectFields<Workspace>(existingWs, updates, [
          'name',
          'slug',
          'description',
          'logoColor',
          'members',
          'orderIndex',
          'clientStatus',
          'clientPlan',
          'paymentStatus',
          'companyName',
        ])
      : updates;

    if (existingWs && Object.keys(minimalUpdates).length === 0) {
      return { success: true, workspace: existingWs };
    }

    const nowIso = getMonotonicIsoTimestamp(existingWs?.updatedAt, existingWs?.createdAt);
    let updatedWorkspace: Workspace | undefined;
    const nextList = sortWorkspacesByOrder(
      current.map((w) => {
        if (w.id !== workspaceId) return w;
        updatedWorkspace = { ...w, ...minimalUpdates, updatedAt: nowIso };
        return updatedWorkspace;
      })
    );

    localStorage.setItem(STORAGE_KEYS.WORKSPACES, JSON.stringify(nextList));
    writeIndexedDB(STORAGE_KEYS.WORKSPACES, nextList).catch(() => {});

    // Broadcast delta compacto (apenas o workspace alterado)
    if (updatedWorkspace) {
      RealtimeService.broadcast('workspaces', [updatedWorkspace], {
        action,
        targetId: workspaceId,
      });

      if (typeof window !== 'undefined' && isServerApiAvailable()) {
        const deltaPayload = JSON.stringify({
          workspaces: [updatedWorkspace],
          clientId: RealtimeService.getClientId(),
          action,
        });
        fetch('/api/sync/state', {
          method: 'POST',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: deltaPayload,
          keepalive: deltaPayload.length < 60000,
        })
          .then(async (res) => {
            if (res.ok) {
              const json = await res.json().catch(() => null);
              if (json?.version) RealtimeService.updateKnownServerVersion(Number(json.version));
            }
          })
          .catch(() => {});
      }
    }

    if (SupabaseService.isConfigured()) {
      SupabaseService.updateWorkspace(workspaceId, { ...minimalUpdates, updatedAt: nowIso }).catch((err) => {
        console.warn('[StorageService] Erro ao atualizar workspace no Supabase:', err);
      });
    }

    return { success: true, workspace: updatedWorkspace };
  },

  /**
   * Atualizar perfil do usuário enviando EXCLUSIVAMENTE os campos alterados
   */
  async updateUserProfileAsync(
    userId: string,
    updates: Partial<User>
  ): Promise<{ success: boolean; user?: User }> {
    const currentUsers = this.getUsers();
    const existingUser = currentUsers.find((u) => u.id === userId);
    const minimalUpdates: Partial<User> = existingUser
      ? diffObjectFields<User>(existingUser, updates, [
          'name',
          'username',
          'email',
          'title',
          'avatarColor',
          'avatarUrl',
          'phone',
          'bio',
          'password',
          'tipo',
          'workspaceId',
          'workspaceIds',
          'status',
          'isActive',
        ])
      : updates;

    if (existingUser && Object.keys(minimalUpdates).length === 0) {
      return { success: true, user: existingUser };
    }

    let updatedUser: User | undefined;
    const nextUsers = currentUsers.map((u) => {
      if (u.id !== userId) return u;
      updatedUser = { ...u, ...minimalUpdates };
      return updatedUser;
    });

    this.saveUsers(nextUsers, true, {
      action: 'update_user',
      targetId: userId,
      skipCloudPush: true,
    });

    if (SupabaseService.isConfigured()) {
      SupabaseService.updateProfilePartial(userId, minimalUpdates).catch((err) => {
        console.warn('[StorageService] Erro ao atualizar perfil parcialmente no Supabase:', err);
      });
    }

    return { success: true, user: updatedUser };
  },

  /**
   * Inscrever um ou mais usuários já cadastrados no banco em um workspace existente,
   * atualizando workspace.members, user.workspaceIds, servidor central, Realtime e Supabase.
   */
  async enrollUsersInWorkspaceAsync(
    workspaceId: string,
    entries: Array<{ userId: string; role: WorkspaceRole }>
  ): Promise<{ workspaces: Workspace[]; users: User[]; updatedWorkspace?: Workspace; enrolledIds: string[] }> {
    const cleanEntries = entries.filter((e) => e && e.userId);
    if (!workspaceId || cleanEntries.length === 0) {
      return {
        workspaces: this.getWorkspaces(),
        users: this.getUsers(),
        enrolledIds: [],
      };
    }

    const nowIso = new Date().toISOString();
    const currentWorkspaces = this.getWorkspaces();
    const currentUsers = this.getUsers();
    const enrolledIds: string[] = [];
    let updatedWorkspace: Workspace | undefined;

    const nextWorkspaces = currentWorkspaces.map((ws) => {
      if (ws.id !== workspaceId) return ws;
      const membersMap = new Map<string, Workspace['members'][number]>();
      for (const m of ws.members || []) {
        if (m?.userId) membersMap.set(m.userId, m);
      }

      for (const entry of cleanEntries) {
        const existingMember = membersMap.get(entry.userId);
        if (!existingMember) {
          membersMap.set(entry.userId, {
            userId: entry.userId,
            role: entry.role || 'member',
            joinedAt: nowIso,
          });
          enrolledIds.push(entry.userId);
        } else if (existingMember.role !== 'owner' && entry.role && existingMember.role !== entry.role) {
          membersMap.set(entry.userId, {
            ...existingMember,
            role: entry.role,
          });
          enrolledIds.push(entry.userId);
        }
      }

      updatedWorkspace = {
        ...ws,
        members: Array.from(membersMap.values()),
      };
      return updatedWorkspace;
    });

    const entryMap = new Map(cleanEntries.map((e) => [e.userId, e.role]));
    const nextUsers = currentUsers.map((u) => {
      if (!entryMap.has(u.id)) return u;
      const existingWsIds = Array.isArray(u.workspaceIds)
        ? u.workspaceIds
        : u.workspaceId
        ? [u.workspaceId]
        : [];
      const mergedWsIds = Array.from(new Set([...existingWsIds, workspaceId]));
      return {
        ...u,
        workspaceId: u.workspaceId || workspaceId,
        workspaceIds: mergedWsIds,
        status: 'active' as const,
        isActive: true,
      };
    });

    this.saveWorkspaces(nextWorkspaces, true, { action: 'enroll_members', targetId: workspaceId, skipCloudPush: true });
    this.saveUsers(nextUsers, true, { action: 'enroll_members', targetId: workspaceId, skipCloudPush: true });

    if (SupabaseService.isConfigured()) {
      await Promise.all(
        cleanEntries.map((entry) =>
          SupabaseService.upsertWorkspaceMember(workspaceId, entry.userId, entry.role || 'member').catch(() => false)
        )
      );
    }

    return {
      workspaces: nextWorkspaces,
      users: nextUsers,
      updatedWorkspace,
      enrolledIds,
    };
  },

  /**
   * Sincroniza todos os vínculos de workspaces de um usuário específico (inscreve nos selecionados
   * e remove dos desmarcados, preservando vínculos de Dono).
   */
  async syncUserWorkspacesAsync(
    userId: string,
    assignments: Array<{ workspaceId: string; role: WorkspaceRole }>
  ): Promise<{ workspaces: Workspace[]; users: User[]; addedCount: number; removedCount: number }> {
    const nowIso = new Date().toISOString();
    const assignmentMap = new Map<string, WorkspaceRole>();
    for (const a of assignments) {
      if (a?.workspaceId) assignmentMap.set(a.workspaceId, a.role || 'member');
    }

    const currentWorkspaces = this.getWorkspaces();
    const currentUsers = this.getUsers();
    const toUpsertCloud: Array<{ workspaceId: string; role: WorkspaceRole }> = [];
    const toRemoveCloud: string[] = [];
    let addedCount = 0;
    let removedCount = 0;

    const finalUserWsIds: string[] = [];

    const nextWorkspaces = currentWorkspaces.map((ws) => {
      const members = Array.isArray(ws.members) ? [...ws.members] : [];
      const existingIdx = members.findIndex((m) => m.userId === userId);
      const isOwnerOfWs =
        ws.ownerId === userId ||
        (existingIdx !== -1 && (members[existingIdx].role === 'owner' || members[existingIdx].role === 'dono'));

      if (assignmentMap.has(ws.id)) {
        const chosenRole = isOwnerOfWs ? 'owner' : assignmentMap.get(ws.id) || 'member';
        finalUserWsIds.push(ws.id);
        if (existingIdx === -1) {
          members.push({ userId, role: chosenRole, joinedAt: nowIso });
          toUpsertCloud.push({ workspaceId: ws.id, role: chosenRole });
          addedCount += 1;
        } else if (!isOwnerOfWs && members[existingIdx].role !== chosenRole) {
          members[existingIdx] = { ...members[existingIdx], role: chosenRole };
          toUpsertCloud.push({ workspaceId: ws.id, role: chosenRole });
        }
        return { ...ws, members };
      }

      // Não está selecionado: se for dono, preserva vínculo; senão remove
      if (isOwnerOfWs) {
        finalUserWsIds.push(ws.id);
        return ws;
      }

      if (existingIdx !== -1) {
        removedCount += 1;
        toRemoveCloud.push(ws.id);
        return {
          ...ws,
          members: members.filter((m) => m.userId !== userId),
        };
      }
      return ws;
    });

    const nextUsers = currentUsers.map((u) => {
      if (u.id !== userId) return u;
      return {
        ...u,
        workspaceId: finalUserWsIds[0] || u.workspaceId,
        workspaceIds: finalUserWsIds,
      };
    });

    this.saveWorkspaces(nextWorkspaces, true, {
      action: 'sync_user_workspaces',
      targetId: userId,
      replaceAll: true,
      skipCloudPush: true,
    });
    this.saveUsers(nextUsers, true, {
      action: 'sync_user_workspaces',
      targetId: userId,
      replaceAll: true,
      skipCloudPush: true,
    });

    if (SupabaseService.isConfigured()) {
      await Promise.all([
        ...toUpsertCloud.map((item) =>
          SupabaseService.upsertWorkspaceMember(item.workspaceId, userId, item.role).catch(() => false)
        ),
        ...toRemoveCloud.map((wsId) =>
          SupabaseService.removeWorkspaceMember(wsId, userId).catch(() => false)
        ),
      ]);
    }

    return {
      workspaces: nextWorkspaces,
      users: nextUsers,
      addedCount,
      removedCount,
    };
  },

  /**
   * Persistir a nova ordem dos Workspaces com orderIndex sequencial
   */
  async reorderWorkspacesAsync(
    orderedWorkspaces: Workspace[]
  ): Promise<{ success: boolean; workspaces: Workspace[] }> {
    const indexed = orderedWorkspaces.map((w, idx) => ({
      ...w,
      orderIndex: idx,
    }));

    this.saveWorkspaces(indexed, true, {
      action: 'reorder_workspaces',
      targetId: 'all',
      replaceAll: true,
      skipCloudPush: true,
    });

    if (SupabaseService.isConfigured()) {
      SupabaseService.updateWorkspacesOrder(
        indexed.map((w, idx) => ({ id: w.id, orderIndex: idx }))
      ).catch((err) => {
        console.warn('[StorageService] Erro ao atualizar ordem dos workspaces no Supabase:', err);
      });
    }

    return { success: true, workspaces: indexed };
  },

  /**
   * Excluir Workspace localmente e no banco de dados
   */
  async deleteWorkspaceAsync(workspaceId: string): Promise<{ success: boolean }> {
    markWorkspaceDeleted(workspaceId);
    const current = this.getWorkspaces();
    const filtered = current.filter((w) => w.id !== workspaceId);

    if (this.getCurrentWorkspace().id === workspaceId && filtered.length > 0) {
      this.setCurrentWorkspaceId(filtered[0].id);
    }

    // Remove também quadros e tarefas associados a este workspace no estado local e registra tombstones
    const currentProjects = this.getProjects();
    const deletedProjectIds = currentProjects.filter((p) => p.workspaceId === workspaceId).map((p) => p.id);
    deletedProjectIds.forEach((pid) => markProjectDeleted(pid));
    const filteredProjects = currentProjects.filter((p) => p.workspaceId !== workspaceId);

    const currentTasks = this.getTasks();
    const deletedTaskIds = currentTasks.filter((t) => t.workspaceId === workspaceId).map((t) => t.id);
    deletedTaskIds.forEach((tid) => markTaskDeleted(tid));
    const filteredTasks = currentTasks.filter((t) => t.workspaceId !== workspaceId);

    this.saveWorkspaces(filtered, true, {
      action: 'delete_workspace',
      targetId: workspaceId,
      replaceAll: true,
      deletedWorkspaceIds: [workspaceId],
      skipCloudPush: true,
    });
    this.saveProjects(filteredProjects, true, {
      action: 'delete_workspace_projects',
      targetId: workspaceId,
      replaceAll: true,
      deletedProjectIds,
      skipCloudPush: true,
    });
    this.saveTasks(filteredTasks, true, {
      action: 'delete_workspace_tasks',
      targetId: workspaceId,
      replaceAll: true,
      deletedTaskIds,
      skipCloudPush: true,
    });

    if (SupabaseService.isConfigured()) {
      try {
        await SupabaseService.deleteWorkspace(workspaceId);
      } catch (e) {
        console.warn('[StorageService] Erro ao excluir workspace no Supabase:', e);
      }
    }

    return { success: true };
  },

  // ==========================================================================
  // GESTÃO MACRO DE CLIENTES & EMPRESAS (PAINEL MASTER / SUPER ADMIN)
  // ==========================================================================

  getClients(): ClientCompany[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.CLIENTS);
      let list: ClientCompany[] = data ? JSON.parse(data) : [];

      if (!Array.isArray(list) || list.length === 0) {
        list = [...DEFAULT_CLIENTS];
      }

      // Garante que a Empresa Matriz esteja sempre presente
      const hasMatriz = list.some((c) => c.id === 'client-matriz' || c.primaryWorkspaceId === 'ws-principal');
      if (!hasMatriz) {
        list.unshift(DEFAULT_CLIENTS[0]);
      }

      // Sincroniza com workspaces existentes para garantir que todos os workspaces tenham sua empresa mapeada
      const workspaces = this.getWorkspaces();
      const users = this.getUsers();
      let modified = false;

      workspaces.forEach((ws) => {
        if (ws.id === 'ws-principal') return;
        const alreadyLinked = list.some(
          (c) => c.primaryWorkspaceId === ws.id || c.workspaceIds.includes(ws.id)
        );
        if (!alreadyLinked) {
          const ownerUser = users.find((u) => u.id === ws.ownerId);
          const newClient: ClientCompany = {
            id: `client-${ws.id}`,
            name: ws.name || 'Nova Empresa',
            legalName: ws.description || ws.name,
            status: ws.clientStatus || 'active',
            plan: ws.clientPlan || 'profissional',
            paymentStatus: (ws.clientStatus === 'suspended' ? 'past_due' : 'paid') as PaymentStatus,
            primaryWorkspaceId: ws.id,
            workspaceIds: [ws.id],
            ownerId: ws.ownerId || MASTER_USER.id,
            ownerName: ownerUser?.name || 'Administrador',
            ownerEmail: ownerUser?.email || ownerUser?.username || 'admin@empresa.com',
            ownerPhone: ownerUser?.phone,
            createdAt: ws.createdAt || new Date().toISOString(),
            lastAccessAt: ws.lastAccessAt || new Date().toISOString(),
            planStartDate: ws.createdAt || new Date().toISOString(),
            planExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
            nextBillingDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
            maxUsers: 30,
            notes: `Workspace autovinculado: ${ws.name}`,
          };
          list.push(newClient);
          modified = true;
        }
      });

      if (modified || !data) {
        localStorage.setItem(STORAGE_KEYS.CLIENTS, JSON.stringify(list));
      }
      return list;
    } catch {
      return DEFAULT_CLIENTS;
    }
  },

  /**
   * Buscar lista atualizada de Clientes / Tenants do banco de dados na nuvem (Supabase)
   */
  async fetchClientsCloud(): Promise<{ success: boolean; clients: ClientCompany[]; fromCloud: boolean }> {
    if (SupabaseService.isConfigured()) {
      try {
        const res = await SupabaseService.fetchTenants();
        if (res.success && Array.isArray(res.clients) && res.clients.length > 0) {
          const resetMs = getLocalLastResetAtMs();
          const validCloudClients = res.clients.filter((mc) => !isPreResetZombieRecord(mc, resetMs));
          const localClients = this.getClients();
          const merged = [...validCloudClients];
          localClients.forEach((lc) => {
            if (!merged.some((mc) => mc.id === lc.id)) {
              merged.push(lc);
            }
          });
          const hasMatriz = merged.some((c) => c.id === 'client-matriz' || c.primaryWorkspaceId === 'ws-principal');
          if (!hasMatriz) {
            merged.unshift(DEFAULT_CLIENTS[0]);
          }
          localStorage.setItem(STORAGE_KEYS.CLIENTS, JSON.stringify(merged));
          return { success: true, clients: merged, fromCloud: true };
        }
      } catch (e) {
        console.warn('[StorageService] Erro ao buscar clientes do Supabase:', e);
      }
    }
    return { success: true, clients: this.getClients(), fromCloud: false };
  },

  saveClients(clients: ClientCompany[], immediate = true, options?: SaveMutationOptions): void {
    localStorage.setItem(STORAGE_KEYS.CLIENTS, JSON.stringify(clients));
    handleSaveMutation(STORAGE_KEYS.CLIENTS, clients, immediate, options);

    if (SupabaseService.isConfigured() && !options?.skipCloudPush) {
      SupabaseService.upsertTenants(clients).catch((err) => {
        console.warn('[OperaTask] Erro ao persistir tenants no Supabase:', err);
      });
    }
  },

  async createClientCompany(params: {
    name: string;
    legalName?: string;
    cnpjOrDoc?: string;
    plan: ClientPlan;
    status: ClientStatus;
    ownerName: string;
    ownerEmail: string;
    ownerPassword: string;
    ownerPhone?: string;
    workspaceName?: string;
    maxUsers?: number;
    monthlyFee?: number;
    notes?: string;
  }): Promise<{
    success: boolean;
    client?: ClientCompany;
    workspace?: Workspace;
    ownerUser?: User;
    rawPassword?: string;
    error?: string;
  }> {
    try {
      const cleanCompanyName = params.name.trim();
      const cleanOwnerName = params.ownerName.trim();
      const rawEmail = params.ownerEmail.trim().toLowerCase();
      const cleanPassword = params.ownerPassword.trim();
      const cleanWsName = (params.workspaceName || cleanCompanyName).trim();

      if (!cleanCompanyName) {
        return { success: false, error: 'O nome da empresa cliente é obrigatório.' };
      }
      if (!cleanOwnerName) {
        return { success: false, error: 'O nome do responsável/dono é obrigatório.' };
      }
      if (!rawEmail || !rawEmail.includes('@')) {
        return { success: false, error: 'O login/e-mail do responsável deve conter o caractere @.' };
      }
      if (!cleanPassword || cleanPassword.length < 4) {
        return { success: false, error: 'A senha inicial deve conter pelo menos 4 caracteres.' };
      }

      const clientId = `client-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      const workspaceId = `ws-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      const userId = `user-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

      // 1. Cria usuário Dono já com vínculo explícito de companyId / tenantId / workspaceId
      const cleanUsername = rawEmail.replace(/\s+/g, '');
      const userResult = await this.registerUser({
        name: cleanOwnerName,
        username: cleanUsername,
        email: cleanUsername,
        password: cleanPassword,
        role: 'dono',
        workspaceIds: [workspaceId],
        workspaceId,
        companyId: clientId,
        tenantId: clientId,
      });

      const finalUser: User = userResult.user || {
        id: userId,
        name: cleanOwnerName,
        username: cleanUsername,
        email: cleanUsername,
        password: cleanPassword,
        avatarColor: '#34B1AC',
        title: 'Dono do Workspace',
        tipo: 'dono',
        status: 'active',
        isActive: true,
        companyId: clientId,
        tenantId: clientId,
        workspaceId,
        workspaceIds: [workspaceId],
        createdAt: new Date().toISOString(),
      };
      finalUser.companyId = clientId;
      finalUser.tenantId = clientId;
      finalUser.workspaceId = workspaceId;
      finalUser.workspaceIds = Array.from(new Set([...(finalUser.workspaceIds || []), workspaceId]));

      // Garante persistência do vínculo de empresa/workspace no usuário salvo
      const currentUsersList = this.getUsers();
      const updatedUsersList = currentUsersList.some((u) => u.id === finalUser.id)
        ? currentUsersList.map((u) => (u.id === finalUser.id ? { ...u, ...finalUser } : u))
        : [...currentUsersList, finalUser];
      this.saveUsers(updatedUsersList, true);

      // 2. Cria Workspace inicial do Cliente (sem poluir membros com Master global)
      const newWs: Workspace = {
        id: workspaceId,
        name: cleanWsName,
        slug: cleanWsName.toLowerCase().replace(/\s+/g, '-'),
        description: `Espaço de trabalho corporativo da empresa ${cleanCompanyName}`,
        logoColor: '#34B1AC',
        ownerId: finalUser.id,
        members: [
          { userId: finalUser.id, role: 'owner', joinedAt: new Date().toISOString() },
        ],
        createdAt: new Date().toISOString(),
        companyId: clientId,
        companyName: cleanCompanyName,
        clientStatus: params.status,
        clientPlan: params.plan,
        lastAccessAt: new Date().toISOString(),
      };

      await this.createWorkspaceAsync(newWs);

      // 3. Cria registro ClientCompany / Tenant
      const initialPaymentStatus: PaymentStatus =
        params.status === 'trial' ? 'trialing' : params.status === 'suspended' ? 'past_due' : 'paid';
      const trialDays = 14;
      const initialExpiresAt = params.status === 'trial'
        ? new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000).toISOString()
        : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

      const newClient: ClientCompany = {
        id: clientId,
        name: cleanCompanyName,
        legalName: params.legalName?.trim() || cleanCompanyName,
        cnpjOrDoc: params.cnpjOrDoc?.trim(),
        status: params.status,
        plan: params.plan,
        paymentStatus: initialPaymentStatus,
        primaryWorkspaceId: workspaceId,
        workspaceIds: [workspaceId],
        ownerId: finalUser.id,
        ownerName: cleanOwnerName,
        ownerEmail: cleanUsername,
        ownerPhone: params.ownerPhone?.trim(),
        createdAt: new Date().toISOString(),
        lastAccessAt: new Date().toISOString(),
        planStartDate: new Date().toISOString(),
        planExpiresAt: initialExpiresAt,
        nextBillingDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        maxUsers: params.maxUsers || (PLAN_CONFIGS[params.plan]?.maxUsers ?? (params.plan === 'enterprise' ? 9999 : params.plan === 'profissional' ? 30 : params.plan === 'basico' ? 10 : 5)),
        monthlyFee: params.monthlyFee ?? PLAN_CONFIGS[params.plan]?.priceMonthly ?? 0,
        notes: params.notes?.trim(),
      };

      const currentClients = this.getClients();
      const updatedClients = [newClient, ...currentClients.filter((c) => c.id !== clientId)];
      this.saveClients(updatedClients, true);

      return {
        success: true,
        client: newClient,
        workspace: newWs,
        ownerUser: finalUser,
        rawPassword: cleanPassword,
      };
    } catch (err: any) {
      console.error('[StorageService] Erro ao criar cliente/empresa:', err);
      return { success: false, error: err.message || 'Erro inesperado ao criar cliente.' };
    }
  },

  updateClientStatus(clientId: string, status: ClientStatus): ClientCompany | null {
    const clients = this.getClients();
    const idx = clients.findIndex((c) => c.id === clientId);
    if (idx === -1) return null;

    clients[idx] = {
      ...clients[idx],
      status,
      lastAccessAt: new Date().toISOString(),
    };
    this.saveClients(clients, true);

    // Atualiza status nos workspaces vinculados
    const workspaces = this.getWorkspaces();
    const wsIds = clients[idx].workspaceIds || [clients[idx].primaryWorkspaceId];
    let wsModified = false;
    const updatedWs = workspaces.map((w) => {
      if (wsIds.includes(w.id) || w.companyId === clientId) {
        wsModified = true;
        return { ...w, clientStatus: status };
      }
      return w;
    });

    if (wsModified) {
      this.saveWorkspaces(updatedWs, true);
    }

    return clients[idx];
  },

  updateClientPlan(
    clientId: string,
    plan: ClientPlan,
    maxUsers?: number,
    notes?: string
  ): ClientCompany | null {
    const clients = this.getClients();
    const idx = clients.findIndex((c) => c.id === clientId);
    if (idx === -1) return null;

    const planConfig = PLAN_CONFIGS[plan];
    const calculatedMaxUsers =
      maxUsers !== undefined
        ? maxUsers
        : planConfig?.maxUsers || (plan === 'enterprise' ? 9999 : plan === 'profissional' ? 30 : plan === 'basico' ? 10 : 5);

    clients[idx] = {
      ...clients[idx],
      plan,
      maxUsers: calculatedMaxUsers,
      monthlyFee: planConfig?.priceMonthly ?? clients[idx].monthlyFee ?? 0,
      paymentStatus: clients[idx].paymentStatus === 'past_due' ? 'paid' : (clients[idx].paymentStatus || 'paid'),
      planStartDate: clients[idx].planStartDate || new Date().toISOString(),
      planExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      nextBillingDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      ...(notes !== undefined ? { notes } : {}),
    };
    this.saveClients(clients, true);

    // Atualiza nos workspaces
    const workspaces = this.getWorkspaces();
    const wsIds = clients[idx].workspaceIds || [clients[idx].primaryWorkspaceId];
    let wsModified = false;
    const updatedWs = workspaces.map((w) => {
      if (wsIds.includes(w.id) || w.companyId === clientId) {
        wsModified = true;
        return { ...w, clientPlan: plan, paymentStatus: clients[idx].paymentStatus };
      }
      return w;
    });

    if (wsModified) {
      this.saveWorkspaces(updatedWs, true);
    }

    return clients[idx];
  },

  updateClientPaymentStatus(
    clientId: string,
    paymentStatus: PaymentStatus,
    extra?: Partial<ClientCompany>
  ): ClientCompany | null {
    const clients = this.getClients();
    const idx = clients.findIndex((c) => c.id === clientId);
    if (idx === -1) return null;

    const newClientStatus: ClientStatus =
      paymentStatus === 'past_due' || paymentStatus === 'canceled'
        ? 'suspended'
        : paymentStatus === 'trialing'
        ? 'trial'
        : 'active';

    clients[idx] = {
      ...clients[idx],
      paymentStatus,
      status: newClientStatus,
      ...extra,
      lastAccessAt: new Date().toISOString(),
    };
    this.saveClients(clients, true);

    // Sincroniza status nos workspaces vinculados
    const workspaces = this.getWorkspaces();
    const wsIds = clients[idx].workspaceIds || [clients[idx].primaryWorkspaceId];
    let wsModified = false;
    const updatedWs = workspaces.map((w) => {
      if (wsIds.includes(w.id) || w.companyId === clientId) {
        wsModified = true;
        return { ...w, clientStatus: newClientStatus, paymentStatus };
      }
      return w;
    });

    if (wsModified) {
      this.saveWorkspaces(updatedWs, true);
    }

    return clients[idx];
  },

  getCurrentTenant(user?: User, currentWsId?: string): ClientCompany | null {
    const clients = this.getClients();
    if (!clients.length) return null;

    if (currentWsId) {
      const matchWs = clients.find(
        (c) =>
          c.primaryWorkspaceId === currentWsId ||
          (Array.isArray(c.workspaceIds) && c.workspaceIds.includes(currentWsId)) ||
          c.id === currentWsId
      );
      if (matchWs) return matchWs;
    }

    if (user) {
      const isMaster = user.systemRole === 'master' || user.email.toLowerCase().includes('alanvitordasilva');
      if (isMaster) {
        const matriz = clients.find((c) => c.id === 'client-matriz' || c.primaryWorkspaceId === 'ws-principal');
        return matriz || clients[0];
      }
      const userTenant = clients.find(
        (c) =>
          c.ownerId === user.id ||
          c.ownerEmail?.toLowerCase() === user.email?.toLowerCase() ||
          (user.tenantId && c.id === user.tenantId)
      );
      if (userTenant) return userTenant;
    }

    return clients[0] || null;
  },

  async deleteClient(clientId: string): Promise<{ success: boolean; error?: string }> {
    if (clientId === 'client-matriz') {
      return { success: false, error: 'A empresa Matriz do OperaTask não pode ser excluída.' };
    }

    const clients = this.getClients();
    const target = clients.find((c) => c.id === clientId);
    if (!target) return { success: false, error: 'Cliente não encontrado.' };

    const remaining = clients.filter((c) => c.id !== clientId);
    this.saveClients(remaining, true, { action: 'delete_client', targetId: clientId, replaceAll: true, skipCloudPush: true });

    if (SupabaseService.isConfigured()) {
      await SupabaseService.deleteTenant(clientId).catch((err) => {
        console.warn('[OperaTask] Erro ao excluir tenant no Supabase:', err);
      });
    }

    return { success: true };
  },

  getSupportMode(): SupportModeState | null {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.SUPPORT_MODE);
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  },

  setSupportMode(state: SupportModeState | null): void {
    try {
      if (state) {
        localStorage.setItem(STORAGE_KEYS.SUPPORT_MODE, JSON.stringify(state));
      } else {
        localStorage.removeItem(STORAGE_KEYS.SUPPORT_MODE);
      }
    } catch {}
  },

  clearSupportMode(): void {
    this.setSupportMode(null);
  },

  // ==========================================================================
  // GESTÃO DINÂMICA DE PLANOS E ASSINATURAS (CONFIGURADOS PELO MASTER)
  // ==========================================================================

  getSubscriptionPlans(): SubscriptionPlan[] {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.SUBSCRIPTION_PLANS);
      let list: SubscriptionPlan[] = stored ? JSON.parse(stored) : [];

      if (!Array.isArray(list) || list.length === 0) {
        list = [...DEFAULT_SUBSCRIPTION_PLANS];
        localStorage.setItem(STORAGE_KEYS.SUBSCRIPTION_PLANS, JSON.stringify(list));
      }

      // Garante que os 4 planos pré-definidos essenciais existam
      const requiredPlanIds: ('gratuito' | 'basico' | 'intermediario' | 'profissional')[] = [
        'gratuito',
        'basico',
        'intermediario',
        'profissional',
      ];

      let modified = false;
      for (const reqId of requiredPlanIds) {
        if (!list.some((p) => p.id === reqId)) {
          const defaultPlan = DEFAULT_SUBSCRIPTION_PLANS.find((dp) => dp.id === reqId);
          if (defaultPlan) {
            list.push(defaultPlan);
            modified = true;
          }
        }
      }

      list.sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));

      if (modified) {
        localStorage.setItem(STORAGE_KEYS.SUBSCRIPTION_PLANS, JSON.stringify(list));
      }
      return list;
    } catch {
      return DEFAULT_SUBSCRIPTION_PLANS;
    }
  },

  saveSubscriptionPlans(plans: SubscriptionPlan[], immediate = true): void {
    localStorage.setItem(STORAGE_KEYS.SUBSCRIPTION_PLANS, JSON.stringify(plans));
    handleSaveMutation(STORAGE_KEYS.SUBSCRIPTION_PLANS, plans, immediate);

    // 1. Broadcast em tempo real para sincronização instantânea
    RealtimeService.broadcast('subscription_plans', plans, {
      action: 'update_subscription_plans',
      targetId: 'all',
    });

    // 2. Persiste em segundo plano no Supabase
    if (SupabaseService.isConfigured()) {
      for (const p of plans) {
        SupabaseService.saveSubscriptionPlan(p).catch((err) => {
          console.warn('[StorageService] Falha ao persistir plano no Supabase:', err);
        });
      }
    }

    // 3. Persiste no servidor backend se disponível
    if (isServerApiAvailable()) {
      fetch('/api/sync/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription_plans: plans }),
      }).catch(() => {});
    }
  },

  getPlanById(planId: string): SubscriptionPlan {
    const plans = this.getSubscriptionPlans();
    const normalized = normalizePlan(planId);
    const found = plans.find((p) => p.id === normalized || p.id === planId);
    if (found) return found;
    return DEFAULT_SUBSCRIPTION_PLANS.find((p) => p.id === normalized) || DEFAULT_SUBSCRIPTION_PLANS[0];
  },

  getPlanForClient(client?: ClientCompany | null, workspaceId?: string): SubscriptionPlan {
    if (client) {
      return this.getPlanById(client.plan);
    }
    if (workspaceId) {
      const tenant = this.getCurrentTenant(undefined, workspaceId);
      if (tenant) return this.getPlanById(tenant.plan);
      const workspaces = this.getWorkspaces();
      const ws = workspaces.find((w) => w.id === workspaceId);
      if (ws?.clientPlan) return this.getPlanById(ws.clientPlan);
    }
    return this.getPlanById('gratuito');
  },

  /**
   * Validação estrita de limites do plano da empresa
   * Chamado antes de criar novo quadro ou cadastrar novo membro
   */
  validateWorkspaceLimit(
    workspaceId: string,
    action: 'create_board' | 'invite_member'
  ): {
    allowed: boolean;
    reason?: string;
    currentCount: number;
    maxLimit: number;
    planName: string;
    planId: string;
  } {
    const currentUser = this.getCurrentUser();
    // Administrador Master tem acesso irrestrito
    if (isUserMaster(currentUser)) {
      return {
        allowed: true,
        currentCount: 0,
        maxLimit: 9999,
        planName: 'Master (Irrestrito)',
        planId: 'master',
      };
    }

    const tenant = this.getCurrentTenant(currentUser, workspaceId);
    const plan = this.getPlanForClient(tenant, workspaceId);

    if (action === 'create_board') {
      const projects = this.getProjects();
      const workspaceProjects = projects.filter((p) => p.workspaceId === workspaceId && !p.isArchived);
      const currentCount = workspaceProjects.length;
      // Quadros e cards são ilimitados em todos os workspaces
      return {
        allowed: true,
        currentCount,
        maxLimit: 999999,
        planName: plan.name,
        planId: String(plan.id),
      };
    }

    if (action === 'invite_member') {
      const workspaces = this.getWorkspaces();
      const targetWs = workspaces.find((w) => w.id === workspaceId);
      const members = Array.isArray(targetWs?.members) ? targetWs!.members : [];
      const currentCount = members.length;
      const maxLimit = plan.maxUsers ?? 5;

      if (currentCount >= maxLimit) {
        return {
          allowed: false,
          reason: `Limite de membros atingido: O plano ${plan.name} da sua empresa permite até ${maxLimit} usuários na equipe. A equipe atual já possui ${currentCount} membros. Faça upgrade para adicionar novos colaboradores.`,
          currentCount,
          maxLimit,
          planName: plan.name,
          planId: String(plan.id),
        };
      }

      return {
        allowed: true,
        currentCount,
        maxLimit,
        planName: plan.name,
        planId: String(plan.id),
      };
    }

    return {
      allowed: true,
      currentCount: 0,
      maxLimit: 9999,
      planName: plan.name,
      planId: String(plan.id),
    };
  },

  /**
   * Buscar planos de assinatura atualizados na nuvem do Supabase
   */
  async fetchSubscriptionPlansCloud(): Promise<{ success: boolean; plans: SubscriptionPlan[]; fromCloud: boolean }> {
    if (SupabaseService.isConfigured()) {
      try {
        const res = await SupabaseService.fetchSubscriptionPlans();
        if (res.success && Array.isArray(res.plans) && res.plans.length > 0) {
          this.saveSubscriptionPlans(res.plans, true);
          return { success: true, plans: res.plans, fromCloud: true };
        }
      } catch (err) {
        console.warn('[StorageService] Falha ao carregar subscription_plans do Supabase:', err);
      }
    }
    return { success: false, plans: this.getSubscriptionPlans(), fromCloud: false };
  },

  /**
   * Limpeza Geral de Dados de Teste (Reset para Lançamento Oficial)
   * Apaga todas as empresas, workspaces e usuários criados durante os testes.
   * PRESERVA ESTREITAMENTE:
   * - Master (Super Admin Alan Silva)
   * - Empresa Matriz e Workspace Padrão
   * - Configurações e Tabela de Planos de Assinatura
   */
  async resetTestDataToProduction(): Promise<{
    success: boolean;
    usersCount: number;
    workspacesCount: number;
    clientsCount: number;
  }> {
    // 0. Cancela qualquer salvamento automático pendente para evitar gravações tardias com dados antigos
    Object.keys(debounceTimers).forEach((key) => {
      clearTimeout(debounceTimers[key]);
      delete debounceTimers[key];
    });
    pendingCount = 0;

    try {
      localStorage.removeItem('operatask_deleted_task_ids');
      localStorage.removeItem('operatask_deleted_task_ids_v1');
      localStorage.removeItem('operatask_deleted_project_ids_v1');
    } catch {}

    const resetAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEYS.LAST_RESET_AT, resetAt);
    } catch {}

    // 1. Zera usuários deixando estritamente o Master
    const masterOnlyUsers: User[] = [MASTER_USER];

    // 2. Reseta workspaces mantendo unicamente ws-principal com Master como owner
    const initialWorkspace: Workspace = {
      id: 'ws-principal',
      name: 'Meu Workspace',
      slug: 'meu-workspace',
      description: 'Espaço de trabalho corporativo',
      logoColor: '#173653',
      ownerId: MASTER_USER.id,
      companyId: 'client-matriz',
      companyName: 'OperaTask Matriz',
      clientPlan: 'profissional',
      clientStatus: 'active',
      members: [
        { userId: MASTER_USER.id, role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const resetWorkspaces: Workspace[] = [initialWorkspace];

    // 3. Reseta projetos mantendo o Quadro Principal ativo no ws-principal
    const initialProject: Project = {
      id: 'proj-ws-principal-principal',
      workspaceId: 'ws-principal',
      name: 'Quadro Principal',
      description: 'Quadro de tarefas e fluxo operacional do espaço Meu Workspace',
      color: '#2563eb',
      icon: 'folder',
      columns: [
        { id: 'col-ws-principal-backlog', title: 'Backlog', color: '#64748b', order: 0 },
        { id: 'col-ws-principal-progress', title: 'Em Andamento', color: '#2563eb', order: 1 },
        { id: 'col-ws-principal-review', title: 'Revisão / QA', color: '#d97706', order: 2 },
        { id: 'col-ws-principal-done', title: 'Concluído', color: '#059669', order: 3, isCompletedColumn: true },
      ],
      memberIds: [MASTER_USER.id],
      isArchived: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const resetProjects: Project[] = [initialProject];

    // 4. Limpa empresas/clientes mantendo unicamente a Matriz
    const matrizClient: ClientCompany = {
      id: 'client-matriz',
      name: 'OperaTask Matriz',
      legalName: 'OperaTask Tecnologia Ltda',
      status: 'active',
      plan: 'profissional',
      paymentStatus: 'paid',
      primaryWorkspaceId: 'ws-principal',
      workspaceIds: ['ws-principal'],
      ownerId: MASTER_USER.id,
      ownerName: 'Alan Silva (Master)',
      ownerEmail: 'alanvitordasilva@gmail.com.br',
      createdAt: '2026-01-01T00:00:00.000Z',
      planStartDate: '2026-01-01T00:00:00.000Z',
      planExpiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
      maxUsers: 9999,
      notes: 'Empresa Matriz Padrão da Plataforma',
    };
    const resetClients: ClientCompany[] = [matrizClient];

    // 5. Persiste diretamente no localStorage e IndexedDB sem disparar rajada assíncrona inconsistente
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(masterOnlyUsers));
    localStorage.setItem(STORAGE_KEYS.CURRENT_USER_ID, MASTER_USER.id);
    localStorage.setItem(STORAGE_KEYS.WORKSPACES, JSON.stringify(resetWorkspaces));
    localStorage.setItem(STORAGE_KEYS.CURRENT_WORKSPACE_ID, initialWorkspace.id);
    localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(resetProjects));
    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.ACTIVITIES, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.FICHAS_TECNICAS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.CLIENTS, JSON.stringify(resetClients));

    await Promise.all([
      writeIndexedDB(STORAGE_KEYS.USERS, masterOnlyUsers),
      writeIndexedDB(STORAGE_KEYS.WORKSPACES, resetWorkspaces),
      writeIndexedDB(STORAGE_KEYS.PROJECTS, resetProjects),
      writeIndexedDB(STORAGE_KEYS.TASKS, []),
      writeIndexedDB(STORAGE_KEYS.ACTIVITIES, []),
      writeIndexedDB(STORAGE_KEYS.NOTIFICATIONS, []),
      writeIndexedDB(STORAGE_KEYS.FICHAS_TECNICAS, []),
      writeIndexedDB(STORAGE_KEYS.CLIENTS, resetClients),
    ]);

    // 6. Sincroniza limpeza no Supabase se configurado ANTES de qualquer nova escrita
    if (SupabaseService.isConfigured()) {
      await SupabaseService.resetTestDataOnSupabase().catch(() => {});
      await SupabaseService.saveTenant(matrizClient).catch(() => {});
      await SupabaseService.createWorkspace(initialWorkspace).catch(() => {});
      await SupabaseService.createProject(initialProject).catch(() => {});
    }

    // 7. Reset atômico e aguardado no servidor central (.operatask_db.json e sharedCache)
    if (typeof window !== 'undefined' && isServerApiAvailable()) {
      try {
        await fetch('/api/sync/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            resetTestData: true,
            replaceAll: true,
            resetAt,
            clientId: RealtimeService.getClientId(),
            users: masterOnlyUsers,
            workspaces: resetWorkspaces,
            projects: resetProjects,
            tasks: [],
            activities: [],
            notifications: [],
            fichas_tecnicas: [],
            stock_withdrawals: [],
            clients: resetClients,
          }),
        });
      } catch (err) {
        console.warn('[OperaTask] Erro ao executar reset no servidor central:', err);
      }
    }

    localStorage.setItem(STORAGE_KEYS.STOCK_WITHDRAWALS, JSON.stringify([]));
    writeIndexedDB(STORAGE_KEYS.STOCK_WITHDRAWALS, []).catch(() => {});

    // 8. Broadcast via WebSocket e eventos locais para todas as abas
    RealtimeService.broadcast('users', masterOnlyUsers, { action: 'reset_test_data', lastResetAt: resetAt });
    RealtimeService.broadcast('workspaces', resetWorkspaces, { action: 'reset_test_data', lastResetAt: resetAt });
    RealtimeService.broadcast('clients', resetClients, { action: 'reset_test_data', lastResetAt: resetAt });
    RealtimeService.broadcast('projects', resetProjects, { action: 'reset_test_data', lastResetAt: resetAt });
    RealtimeService.broadcast('tasks', [], { action: 'reset_test_data', lastResetAt: resetAt });
    RealtimeService.broadcast('activities', [], { action: 'reset_test_data', lastResetAt: resetAt });
    RealtimeService.broadcast('fichas_tecnicas', [], { action: 'reset_test_data', lastResetAt: resetAt });
    RealtimeService.broadcast('stock_withdrawals', [], { action: 'reset_test_data', lastResetAt: resetAt });

    emitSaveStatus({
      state: typeof navigator !== 'undefined' && navigator.onLine ? 'saved' : 'offline',
      lastSavedAt: resetAt,
      pendingCount: 0,
      errorMessage: undefined,
    });

    return {
      success: true,
      usersCount: 1,
      workspacesCount: 1,
      clientsCount: 1,
    };
  },

  getProjects(): Project[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.PROJECTS);
      let list: Project[] = data ? JSON.parse(data) : [];
      if (!Array.isArray(list)) list = [];

      // Garante que exista ao menos 1 quadro padrão caso a lista esteja vazia
      if (list.length === 0) {
        const defaultProj: Project = {
          id: 'proj-principal-default',
          workspaceId: 'ws-principal',
          name: 'Quadro Principal',
          description: 'Quadro operacional e gestão de tarefas',
          color: '#2563eb',
          icon: 'folder',
          columns: [
            { id: 'col-backlog', title: 'Backlog', color: '#64748b', order: 0 },
            { id: 'col-progress', title: 'Em Andamento', color: '#2563eb', order: 1 },
            { id: 'col-review', title: 'Revisão / QA', color: '#d97706', order: 2 },
            { id: 'col-done', title: 'Concluído', color: '#059669', order: 3, isCompletedColumn: true },
          ],
          memberIds: [],
          isArchived: false,
          createdAt: new Date().toISOString(),
        };
        list = [defaultProj];
        this.saveProjects(list, true);
      }
      return list;
    } catch {
      return [];
    }
  },

  saveProjects(projects: Project[], immediate = true, options?: SaveMutationOptions): void {
    localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(projects));
    handleSaveMutation(STORAGE_KEYS.PROJECTS, projects, immediate, options);
  },

  getTasks(): Task[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.TASKS);
      if (!data) {
        localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(DEFAULT_TASKS));
        return DEFAULT_TASKS;
      }
      const parsed: Task[] = JSON.parse(data);
      if (!Array.isArray(parsed)) return DEFAULT_TASKS;
      const deletedSet = new Set(getDeletedTaskIds());
      if (deletedSet.size === 0) return parsed;
      return parsed.filter((t) => t && t.id && !deletedSet.has(t.id));
    } catch {
      return DEFAULT_TASKS;
    }
  },

  saveTasks(tasks: Task[], immediate = false, options?: SaveMutationOptions): void {
    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
    handleSaveMutation(STORAGE_KEYS.TASKS, tasks, immediate, options);
  },

  // ========================================================================
  // OPERAÇÕES ASSÍNCRONAS CONECTADAS DIRETAMENTE AO SUPABASE (CLOUD-FIRST)
  // ========================================================================

  isProjectMutationInFlight(projectId: string): boolean {
    if (!projectId) return false;
    const startedAt = inFlightProjectMutations.get(projectId);
    if (startedAt) {
      if (Date.now() - startedAt > 15000) {
        inFlightProjectMutations.delete(projectId);
      } else {
        return true;
      }
    }
    return readPendingSyncQueue().some(
      (op) => (op.type === 'update_project' || op.type === 'create_project') && op.id === projectId
    );
  },

  isTaskMutationInFlight(taskId: string): boolean {
    if (!taskId) return false;
    const startedAt = inFlightTaskMutations.get(taskId);
    if (startedAt) {
      if (Date.now() - startedAt > 15000) {
        inFlightTaskMutations.delete(taskId);
      } else {
        return true;
      }
    }
    return readPendingSyncQueue().some(
      (op) =>
        (op.type === 'update_task' || op.type === 'create_task' || op.type === 'patch_checklist') &&
        op.id === taskId
    );
  },

  /**
   * Buscar tarefas da nuvem do Supabase de forma assíncrona com fallback local
   * Sem apagar cards locais mais recentes ou ainda não sincronizados.
   */
  async fetchTasksCloud(workspaceId?: string, projectId?: string): Promise<{ success: boolean; tasks: Task[]; fromCloud: boolean }> {
    if (SupabaseService.isConfigured()) {
      try {
        const res = await SupabaseService.fetchTasks(workspaceId, projectId);
        if (res.success && Array.isArray(res.tasks)) {
          const resetMs = getLocalLastResetAtMs();
          const nowMs = Date.now();
          inFlightTaskMutations.forEach((startedAt, tid) => {
            if (nowMs - startedAt > 15000) inFlightTaskMutations.delete(tid);
          });
          const pendingTaskIds = new Set(
            readPendingSyncQueue()
              .filter(
                (op) =>
                  op.type === 'update_task' ||
                  op.type === 'create_task' ||
                  op.type === 'patch_checklist'
              )
              .map((op) => op.id)
          );
          const validCloudTasks = res.tasks.filter(
            (rt) =>
              rt?.id &&
              !isPreResetZombieRecord(rt, resetMs) &&
              !inFlightTaskMutations.has(rt.id) &&
              !pendingTaskIds.has(rt.id)
          );
          const localTasks = this.getTasks();
          const merged = mergeTaskLists(localTasks, validCloudTasks, getDeletedTaskIds());
          localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(merged));
          writeIndexedDB(STORAGE_KEYS.TASKS, merged).catch(() => {});
          return { success: true, tasks: merged, fromCloud: true };
        }
      } catch (err) {
        console.warn('[StorageService] Falha ao carregar tarefas do Supabase:', err);
      }
    }
    // Fallback: retorna dados locais
    const tasks = this.getTasks();
    const filtered = workspaceId ? tasks.filter((t) => t.workspaceId === workspaceId) : tasks;
    return { success: false, tasks: filtered, fromCloud: false };
  },

  /**
   * Criar tarefa diretamente no Supabase e refletir no armazenamento local
   */
  async createTaskAsync(task: Task): Promise<{ success: boolean; task: Task }> {
    clearTaskDeleted(task.id);
    const normalizedTask: Task = {
      ...task,
      createdAt: task.createdAt || new Date().toISOString(),
      updatedAt: getMonotonicIsoTimestamp(task.updatedAt, task.createdAt),
    };

    // 1. Atualiza estado local imediatamente
    const current = this.getTasks();
    const nextList = [normalizedTask, ...current.filter((t) => t.id !== normalizedTask.id)];
    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(nextList));
    writeIndexedDB(STORAGE_KEYS.TASKS, nextList).catch(() => {});

    // 2. Broadcast delta compacto (apenas o card criado) + persistência delta com keepalive
    RealtimeService.broadcastTasksChunked([normalizedTask], {
      action: 'create_task',
      targetId: normalizedTask.id,
    });

    if (typeof window !== 'undefined' && isServerApiAvailable()) {
      const deltaPayload = JSON.stringify({
        tasks: [normalizedTask],
        clientId: RealtimeService.getClientId(),
        action: 'create_task',
      });
      fetch('/api/sync/state', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: deltaPayload,
        keepalive: deltaPayload.length < 60000,
      })
        .then(async (res) => {
          if (res.ok) {
            const json = await res.json().catch(() => null);
            if (json?.version) RealtimeService.updateKnownServerVersion(Number(json.version));
          }
        })
        .catch(() => {});
    }

    // 3. Persiste diretamente no Supabase se configurado (com proteção in-flight, auto-recuperação de FK e reenvio offline)
    if (SupabaseService.isConfigured()) {
      inFlightTaskMutations.set(normalizedTask.id, Date.now());
      try {
        const fallbackProject = this.getProjects().find((p) => p.id === normalizedTask.projectId);
        const fallbackWorkspace = this.getWorkspaces().find((w) => w.id === normalizedTask.workspaceId);
        const cloudRes = await SupabaseService.createTask(normalizedTask, fallbackProject, fallbackWorkspace);
        if (cloudRes.success && cloudRes.task) {
          // Re-lê a lista MAIS RECENTE do storage após await para jamais perder outros cards adicionados concorrentemente
          const latest = this.getTasks();
          const updatedList = mergeTaskLists(latest, [cloudRes.task], getDeletedTaskIds());
          localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(updatedList));
          writeIndexedDB(STORAGE_KEYS.TASKS, updatedList).catch(() => {});
          return { success: true, task: cloudRes.task };
        }
        enqueuePendingSync({ type: 'create_task', id: normalizedTask.id, payload: { task: normalizedTask } });
      } catch (e) {
        enqueuePendingSync({ type: 'create_task', id: normalizedTask.id, payload: { task: normalizedTask } });
        console.warn('[StorageService] Erro ao criar tarefa no Supabase:', e);
      } finally {
        inFlightTaskMutations.delete(normalizedTask.id);
      }
    }
    return { success: true, task: normalizedTask };
  },

  /**
   * Criar lote de tarefas (ex: duplicação de quadro ou coluna com todos os cards)
   */
  async batchCreateTasksAsync(
    newTasks: Task[],
    fallbackProject?: Project
  ): Promise<{ success: boolean; tasks: Task[] }> {
    if (!Array.isArray(newTasks) || newTasks.length === 0) {
      return { success: true, tasks: [] };
    }

    newTasks.forEach((t) => clearTaskDeleted(t.id));
    const newIds = new Set(newTasks.map((t) => t.id));
    const current = this.getTasks();
    const nextList = [...newTasks, ...current.filter((t) => !newIds.has(t.id))];

    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(nextList));
    writeIndexedDB(STORAGE_KEYS.TASKS, nextList).catch(() => {});
    RealtimeService.broadcastTasksChunked(newTasks, {
      action: 'create_tasks_batch',
      targetId: newTasks[0]?.projectId,
    });

    if (typeof window !== 'undefined' && isServerApiAvailable()) {
      const deltaPayload = JSON.stringify({
        tasks: newTasks,
        clientId: RealtimeService.getClientId(),
        action: 'create_tasks_batch',
      });
      fetch('/api/sync/state', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: deltaPayload,
        keepalive: deltaPayload.length < 60000,
      }).catch(() => {});
    }

    if (SupabaseService.isConfigured()) {
      newTasks.forEach((t) => inFlightTaskMutations.set(t.id, Date.now()));
      try {
        const parentProj =
          fallbackProject ||
          this.getProjects().find((p) => p.id === newTasks[0]?.projectId);
        const parentWs = this.getWorkspaces().find(
          (w) => w.id === (parentProj?.workspaceId || newTasks[0]?.workspaceId)
        );
        const batchRes = await SupabaseService.createTasksBatch(newTasks, parentProj, parentWs);
        if (batchRes.tasks.length > 0) {
          const latest = this.getTasks();
          const updatedList = mergeTaskLists(latest, batchRes.tasks, getDeletedTaskIds());
          localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(updatedList));
          writeIndexedDB(STORAGE_KEYS.TASKS, updatedList).catch(() => {});
          RealtimeService.broadcastTasksChunked(batchRes.tasks, {
            action: 'create_tasks_batch',
            targetId: parentProj?.id || newTasks[0]?.projectId,
          });
        }
        if (Array.isArray(batchRes.failedTasks) && batchRes.failedTasks.length > 0) {
          batchRes.failedTasks.forEach((ft) => {
            enqueuePendingSync({ type: 'create_task', id: ft.id, payload: { task: ft } });
          });
        }
      } catch (e) {
        newTasks.forEach((ft) => {
          enqueuePendingSync({ type: 'create_task', id: ft.id, payload: { task: ft } });
        });
        console.warn('[StorageService] Erro ao criar lote de tarefas no Supabase:', e);
      } finally {
        newTasks.forEach((t) => inFlightTaskMutations.delete(t.id));
      }
    }

    return { success: true, tasks: newTasks };
  },

  /**
   * Atualizar tarefa enviando EXCLUSIVAMENTE os campos alterados (mutação parcial campo a campo),
   * com detecção de conflitos por `updatedAt` e reconciliação transparente em favor do servidor mais recente.
   */
  async updateTaskAsync(
    taskId: string,
    updates: Partial<Task>,
    fallbackFullTask?: Task,
    options?: { expectedUpdatedAt?: string; baseTask?: Partial<Task> }
  ): Promise<{ success: boolean; task?: Task; conflict?: boolean; conflictedFields?: string[] }> {
    const current = this.getTasks();
    const existingLocal = current.find((t) => t.id === taskId);
    const baseForDiff = options?.baseTask || existingLocal;

    // Garante estritamente envio parcial (campo a campo), removendo propriedades inalteradas
    const partialDiff: Partial<Task> = baseForDiff
      ? diffObjectFields<Task>(baseForDiff, updates, [
          'projectId',
          'columnId',
          'title',
          'description',
          'priority',
          'assigneeIds',
          'dueDate',
          'tags',
          'checklist',
          'comments',
          'activities',
          'attachments',
          'fichaTecnica',
          'productionRecords',
          'spreadsheet',
          'isCompleted',
          'completedAt',
          'isInStock',
          'stockedAt',
          'stockedByUserId',
          'stockedByUserName',
          'isArchived',
          'archivedAt',
          'order',
          'frameColor',
        ])
      : { ...updates };

    delete partialDiff.id;
    const changedKeys = Object.keys(partialDiff);
    if (existingLocal && changedKeys.length === 0) {
      return { success: true, task: existingLocal };
    }

    const expectedUpdatedAt = options?.expectedUpdatedAt || existingLocal?.updatedAt;
    const expectedVersion = existingLocal?.version;
    // Timestamp monotônico protege contra clock skew entre dispositivos iOS/Android/Desktop
    const nowIso = getMonotonicIsoTimestamp(
      updates.updatedAt,
      existingLocal?.updatedAt,
      existingLocal?.createdAt,
      options?.expectedUpdatedAt
    );
    const normalizedUpdates: Partial<Task> = { ...partialDiff, updatedAt: nowIso };

    // Extrai somente os valores base dos campos modificados para reconciliação 3-way no servidor
    const compactBaseFields: Partial<Task> = {};
    if (baseForDiff) {
      changedKeys.forEach((k) => {
        (compactBaseFields as any)[k] = (baseForDiff as any)[k];
      });
    }

    // 1. Atualiza estado local imediatamente (otimista) sem inventar versão inexistente no schema
    const optimisticVersion =
      typeof existingLocal?.version === 'number' ? existingLocal.version + 1 : undefined;
    const optimisticTask: Task | undefined = existingLocal
      ? {
          ...existingLocal,
          ...normalizedUpdates,
          ...(optimisticVersion !== undefined ? { version: optimisticVersion } : {}),
        }
      : fallbackFullTask
      ? {
          ...fallbackFullTask,
          ...normalizedUpdates,
          ...(typeof fallbackFullTask.version === 'number' ? { version: fallbackFullTask.version } : {}),
        }
      : undefined;

    const updatedList = existingLocal
      ? current.map((t) => (t.id === taskId ? (optimisticTask as Task) : t))
      : optimisticTask
      ? [optimisticTask, ...current]
      : current;

    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(updatedList));
    writeIndexedDB(STORAGE_KEYS.TASKS, updatedList).catch(() => {});

    // Broadcast delta compacto (apenas o card alterado) para resposta instantânea em 4G/5G/iOS/Android
    if (optimisticTask) {
      RealtimeService.broadcast('tasks', [optimisticTask], {
        action: 'update_task',
        targetId: taskId,
      });
    }

    // 2. Envia patch parcial ao servidor central (/api/sync/state) com verificação de conflito por updatedAt e 3-way merge
    if (typeof window !== 'undefined' && isServerApiAvailable()) {
      const patchPayload = JSON.stringify({
        taskPatch: {
          id: taskId,
          updates: normalizedUpdates,
          expectedUpdatedAt,
          baseTask: Object.keys(compactBaseFields).length > 0 ? compactBaseFields : undefined,
          fallbackTask: !existingLocal ? fallbackFullTask : undefined,
        },
        clientId: RealtimeService.getClientId(),
        action: 'update_task',
      });
      fetch('/api/sync/state', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: patchPayload,
        keepalive: patchPayload.length < 60000,
      })
        .then(async (res) => {
          if (!res.ok) return;
          const json = await res.json().catch(() => null);
          if (typeof json?.version === 'number') {
            RealtimeService.updateKnownServerVersion(json.version);
          }
          if (json?.conflict && json?.task) {
            // Substituição autoritativa pelo registro reconciliado do servidor (evita manter otimista obsoleto)
            const latest = this.getTasks();
            const reconciledList = latest.map((t) => (t.id === taskId ? json.task : t));
            localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(reconciledList));
            writeIndexedDB(STORAGE_KEYS.TASKS, reconciledList).catch(() => {});
            RealtimeService.notifyLocalEntityUpdate('tasks', reconciledList, {
              action: 'conflict_reconciled',
              targetId: taskId,
            });
            const fieldsList: string[] = Array.isArray(json.conflictedFields) ? json.conflictedFields : [];
            const labels = fieldsList.map(getTaskFieldLabel).join(', ');
            RealtimeService.emitConflict({
              entity: 'task',
              entityId: taskId,
              entityTitle: json.task.title,
              conflictedFields: fieldsList,
              resolvedAt: new Date().toISOString(),
              message: labels
                ? `Card "${json.task.title}" sincronizado com edição mais recente (${labels}).`
                : `Card "${json.task.title}" sincronizado com a versão mais recente da equipe.`,
            });
          }
        })
        .catch(() => {});
    }

    // 3. Persiste parcialmente no Supabase com CAS por `updated_at`/`version` e reconciliação 3-way
    if (SupabaseService.isConfigured()) {
      inFlightTaskMutations.set(taskId, Date.now());
      try {
        const cloudRes = await SupabaseService.updateTask(taskId, normalizedUpdates, {
          expectedUpdatedAt,
          expectedVersion,
          baseTask: baseForDiff,
        });

        if (cloudRes.success && cloudRes.task) {
          const latest = this.getTasks();
          // Em caso de conflito, substitui autoritativamente o registro pelo retorno do servidor
          // (evitando que o timestamp otimista local descarte a edição mais recente de outro usuário)
          const nextTasks = cloudRes.conflict
            ? latest.map((t) => (t.id === taskId ? cloudRes.task! : t))
            : mergeTaskLists(latest, [cloudRes.task], getDeletedTaskIds());
          localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(nextTasks));
          writeIndexedDB(STORAGE_KEYS.TASKS, nextTasks).catch(() => {});

          if (!cloudRes.conflict && cloudRes.task.updatedAt !== nowIso) {
            RealtimeService.broadcast('tasks', [cloudRes.task], {
              action: 'update_task',
              targetId: taskId,
            });
          }

          if (cloudRes.conflict) {
            RealtimeService.notifyLocalEntityUpdate('tasks', nextTasks, {
              action: 'conflict_reconciled',
              targetId: taskId,
            });
            const fieldsList = cloudRes.conflictedFields || [];
            const labels = fieldsList.map(getTaskFieldLabel).join(', ');
            RealtimeService.emitConflict({
              entity: 'task',
              entityId: taskId,
              entityTitle: cloudRes.task.title,
              conflictedFields: fieldsList,
              resolvedAt: new Date().toISOString(),
              message: labels
                ? `Card "${cloudRes.task.title}" atualizado com a edição mais recente (${labels}).`
                : `Card "${cloudRes.task.title}" atualizado com a versão mais recente do servidor.`,
            });
          }

          return {
            success: true,
            task: cloudRes.task,
            conflict: cloudRes.conflict,
            conflictedFields: cloudRes.conflictedFields,
          };
        }

        // Se a linha ainda não existia no Supabase (.update afetou 0 linhas), faz upsert inicial completo
        if (!cloudRes.success || !cloudRes.task) {
          const fullTask = this.getTasks().find((t) => t.id === taskId) || fallbackFullTask;
          if (fullTask) {
            const fallbackProject = this.getProjects().find((p) => p.id === fullTask.projectId);
            const fallbackWorkspace = this.getWorkspaces().find((w) => w.id === fullTask.workspaceId);
            const createRes = await SupabaseService.createTask(
              { ...fullTask, ...normalizedUpdates },
              fallbackProject,
              fallbackWorkspace
            );
            if (!createRes.success) {
              enqueuePendingSync({ type: 'update_task', id: taskId, payload: { updates: normalizedUpdates } });
            }
          }
        }
      } catch (e) {
        enqueuePendingSync({ type: 'update_task', id: taskId, payload: { updates: normalizedUpdates } });
        console.warn('[StorageService] Erro ao atualizar tarefa no Supabase:', e);
      } finally {
        inFlightTaskMutations.delete(taskId);
      }
    }
    return { success: true };
  },

  /**
   * Mutação isolada de um único item da checklist (por ID do item).
   * Permite que dois usuários marquem ou editem itens diferentes do mesmo cartão
   * simultaneamente sem sobrescrever o progresso um do outro.
   */
  async patchTaskChecklistItemAsync(
    taskId: string,
    patch: ChecklistPatch
  ): Promise<{ success: boolean; task?: Task }> {
    const current = this.getTasks();
    const existingTask = current.find((t) => t.id === taskId);
    if (!existingTask) {
      return { success: false };
    }

    const nowIso = getMonotonicIsoTimestamp(patch.updatedAt, existingTask.updatedAt, existingTask.createdAt);
    const safePatch: ChecklistPatch = { ...patch, updatedAt: nowIso };

    // 1. Aplica apenas a alteração do item específico no estado local
    let updatedTask: Task | undefined;
    const nextList = current.map((t) => {
      if (t.id !== taskId) return t;
      const nextChecklist = applyChecklistPatch(t.checklist, safePatch);
      updatedTask = {
        ...t,
        checklist: nextChecklist,
        updatedAt: nowIso,
      };
      return updatedTask;
    });

    if (!updatedTask) {
      return { success: false };
    }

    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(nextList));
    writeIndexedDB(STORAGE_KEYS.TASKS, nextList).catch(() => {});

    // 2. Broadcast delta compacto (apenas o card modificado) para dispositivos conectados
    RealtimeService.broadcast('tasks', [updatedTask], {
      action: 'patch_checklist_item',
      targetId: taskId,
    });

    // 3. Patch atômico por ID do item no servidor central (/api/sync/state)
    if (typeof window !== 'undefined' && isServerApiAvailable()) {
      const payloadStr = JSON.stringify({
        checklistPatch: {
          taskId,
          patch: safePatch,
        },
        clientId: RealtimeService.getClientId(),
        action: 'patch_checklist_item',
      });
      fetch('/api/sync/state', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: payloadStr,
        keepalive: payloadStr.length < 60000,
      })
        .then(async (res) => {
          if (!res.ok) return;
          const json = await res.json().catch(() => null);
          if (typeof json?.version === 'number') {
            RealtimeService.updateKnownServerVersion(json.version);
          }
          if (json?.task) {
            const latest = this.getTasks();
            const merged = mergeTaskLists(latest, [json.task], getDeletedTaskIds());
            localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(merged));
            writeIndexedDB(STORAGE_KEYS.TASKS, merged).catch(() => {});
          }
        })
        .catch(() => {});
    }

    // 4. Patch isolado no Supabase (RPC atômica ou read-merge-write enviando apenas checklist + updated_at)
    if (SupabaseService.isConfigured()) {
      inFlightTaskMutations.set(taskId, Date.now());
      try {
        const cloudRes = await SupabaseService.patchTaskChecklistItem(taskId, safePatch);
        if (cloudRes.success && cloudRes.task) {
          const latest = this.getTasks();
          const merged = mergeTaskLists(latest, [cloudRes.task], getDeletedTaskIds());
          localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(merged));
          writeIndexedDB(STORAGE_KEYS.TASKS, merged).catch(() => {});
          RealtimeService.notifyLocalEntityUpdate('tasks', merged, {
            action: 'supabase_db_sync',
            targetId: taskId,
          });
          return { success: true, task: cloudRes.task };
        }
        enqueuePendingSync({ type: 'patch_checklist', id: taskId, payload: safePatch });
      } catch (e) {
        enqueuePendingSync({ type: 'patch_checklist', id: taskId, payload: safePatch });
        console.warn('[StorageService] Erro ao aplicar patch isolado de checklist no Supabase:', e);
      } finally {
        inFlightTaskMutations.delete(taskId);
      }
    }

    return { success: true, task: updatedTask };
  },

  /**
   * Atualização em lote (reordenação / mudança de coluna) sem rajada concorrente
   */
  async batchUpdateTasksAsync(
    updates: Array<{
      id: string;
      columnId?: string;
      order?: number;
      isCompleted?: boolean;
      completedAt?: string | null;
      activities?: any[];
    }>
  ): Promise<{ success: boolean }> {
    if (!Array.isArray(updates) || updates.length === 0) return { success: true };
    const updateMap = new Map(updates.map((u) => [u.id, u]));
    const current = this.getTasks();
    const prevById = new Map<string, Task>(current.map((t) => [t.id, t]));
    const changedTasks: Task[] = [];
    const partialPerId = new Map<string, Partial<Task>>();

    const updatedList = current.map((t) => {
      const u = updateMap.get(t.id);
      if (!u) return t;
      const partial: Partial<Task> = {};
      if (u.columnId !== undefined && u.columnId !== t.columnId) partial.columnId = u.columnId;
      if (u.order !== undefined && u.order !== t.order) partial.order = u.order;
      if (u.isCompleted !== undefined && u.isCompleted !== t.isCompleted) partial.isCompleted = u.isCompleted;
      if (u.completedAt !== undefined && u.completedAt !== t.completedAt) partial.completedAt = u.completedAt;
      if (u.activities !== undefined) partial.activities = u.activities;
      if (Object.keys(partial).length === 0) return t;

      const ts = getMonotonicIsoTimestamp(t.updatedAt, t.createdAt);
      partial.updatedAt = ts;
      partialPerId.set(t.id, partial);

      const nextTask: Task = {
        ...t,
        ...partial,
        ...(typeof t.version === 'number' ? { version: t.version + 1 } : {}),
      };
      changedTasks.push(nextTask);
      return nextTask;
    });

    if (changedTasks.length === 0) return { success: true };

    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(updatedList));
    writeIndexedDB(STORAGE_KEYS.TASKS, updatedList).catch(() => {});

    // Broadcast delta compacto contendo APENAS os cartões efetivamente alterados
    RealtimeService.broadcast('tasks', changedTasks, {
      action: 'reorder_tasks',
    });

    if (typeof window !== 'undefined' && isServerApiAvailable()) {
      const deltaPayload = JSON.stringify({
        tasks: changedTasks,
        clientId: RealtimeService.getClientId(),
        action: 'reorder_tasks',
      });
      fetch('/api/sync/state', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: deltaPayload,
        keepalive: deltaPayload.length < 60000,
      })
        .then(async (res) => {
          if (res.ok) {
            const json = await res.json().catch(() => null);
            if (json?.version) RealtimeService.updateKnownServerVersion(Number(json.version));
          }
        })
        .catch(() => {});
    }

    if (SupabaseService.isConfigured()) {
      const nowInFlight = Date.now();
      changedTasks.forEach((ct) => inFlightTaskMutations.set(ct.id, nowInFlight));
      try {
        await Promise.all(
          Array.from(partialPerId.entries()).map(([id, partial]) => {
            const prev = prevById.get(id);
            return SupabaseService.updateTask(id, partial, {
              expectedUpdatedAt: prev?.updatedAt,
              expectedVersion: prev?.version,
              baseTask: prev,
            });
          })
        );
      } catch (e) {
        console.warn('[StorageService] Erro ao atualizar lote de tarefas no Supabase:', e);
      } finally {
        changedTasks.forEach((ct) => inFlightTaskMutations.delete(ct.id));
      }
    }
    return { success: true };
  },

  /**
   * Excluir tarefa diretamente no Supabase e refletir no armazenamento local e servidor
   */
  async deleteTaskAsync(taskId: string): Promise<{ success: boolean }> {
    markTaskDeleted(taskId);
    // 1. Remove do estado local com tombstone explícito
    const current = this.getTasks();
    const filtered = current.filter((t) => t.id !== taskId);
    this.saveTasks(filtered, true, {
      action: 'delete_task',
      targetId: taskId,
      replaceAll: true,
      deletedTaskIds: [taskId],
      skipCloudPush: true,
    });

    // 2. Delta compacto com keepalive no servidor central para resistir a refresh imediato
    if (typeof window !== 'undefined' && isServerApiAvailable()) {
      const deltaPayload = JSON.stringify({
        deletedTaskIds: [taskId],
        clientId: RealtimeService.getClientId(),
        action: 'delete_task',
      });
      fetch('/api/sync/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: deltaPayload,
        keepalive: true,
      }).catch(() => {});
    }

    // 3. Exclui diretamente no Supabase se configurado
    if (SupabaseService.isConfigured()) {
      try {
        await SupabaseService.deleteTask(taskId);
      } catch (e) {
        console.warn('[StorageService] Erro ao excluir tarefa no Supabase:', e);
      }
    }
    return { success: true };
  },

  /**
   * Excluir lote de tarefas (ex: cards de coluna excluída nas configurações do quadro)
   */
  async batchDeleteTasksAsync(
    taskIds: string[],
    columnScope?: { projectId: string; columnId: string }
  ): Promise<{ success: boolean }> {
    const uniqueIds = Array.from(new Set(taskIds.filter(Boolean)));
    if (uniqueIds.length === 0 && !columnScope) return { success: true };

    uniqueIds.forEach((id) => markTaskDeleted(id));
    const deleteSet = new Set(uniqueIds);
    const current = this.getTasks();
    const filtered = current.filter((t) => {
      if (deleteSet.has(t.id)) return false;
      if (columnScope && t.projectId === columnScope.projectId && t.columnId === columnScope.columnId) {
        markTaskDeleted(t.id);
        return false;
      }
      return true;
    });

    const allDeletedIds = Array.from(
      new Set([
        ...uniqueIds,
        ...current
          .filter(
            (t) =>
              columnScope &&
              t.projectId === columnScope.projectId &&
              t.columnId === columnScope.columnId
          )
          .map((t) => t.id),
      ])
    );

    if (allDeletedIds.length > 0) {
      this.saveTasks(filtered, true, {
        action: 'delete_task_batch',
        replaceAll: true,
        deletedTaskIds: allDeletedIds,
        skipCloudPush: true,
      });

      if (typeof window !== 'undefined' && isServerApiAvailable()) {
        const deltaPayload = JSON.stringify({
          deletedTaskIds: allDeletedIds,
          clientId: RealtimeService.getClientId(),
          action: 'delete_task_batch',
        });
        fetch('/api/sync/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: deltaPayload,
          keepalive: deltaPayload.length < 60000,
        }).catch(() => {});
      }
    }

    if (SupabaseService.isConfigured()) {
      try {
        if (allDeletedIds.length > 0) {
          await SupabaseService.deleteTasksBatch(allDeletedIds);
        }
        if (columnScope) {
          await SupabaseService.deleteTasksByColumn(columnScope.projectId, columnScope.columnId);
        }
      } catch (e) {
        console.warn('[StorageService] Erro ao excluir lote de tarefas no Supabase:', e);
      }
    }
    return { success: true };
  },

  getTags(): Tag[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.TAGS);
      if (!data) {
        this.saveTags(DEFAULT_TAGS, false, { skipBroadcast: true, skipCloudPush: true });
        return DEFAULT_TAGS;
      }
      return JSON.parse(data);
    } catch {
      return DEFAULT_TAGS;
    }
  },

  saveTags(tags: Tag[], immediate = true, options?: SaveMutationOptions): void {
    localStorage.setItem(STORAGE_KEYS.TAGS, JSON.stringify(tags));
    handleSaveMutation(STORAGE_KEYS.TAGS, tags, immediate, options);
  },

  getActivities(): WorkspaceActivity[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.ACTIVITIES);
      if (!data) {
        this.saveActivities(DEFAULT_ACTIVITIES, true, { skipBroadcast: true });
        return DEFAULT_ACTIVITIES;
      }
      return JSON.parse(data);
    } catch {
      return DEFAULT_ACTIVITIES;
    }
  },

  saveActivities(activities: WorkspaceActivity[], immediate = true, options?: SaveMutationOptions): void {
    localStorage.setItem(STORAGE_KEYS.ACTIVITIES, JSON.stringify(activities));
    handleSaveMutation(STORAGE_KEYS.ACTIVITIES, activities, immediate, options);
  },

  addActivity(activity: Omit<WorkspaceActivity, 'id' | 'timestamp'>): void {
    const list = this.getActivities();
    const newAct: WorkspaceActivity = {
      ...activity,
      id: `act-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      timestamp: new Date().toISOString(),
    };
    this.saveActivities([newAct, ...list.slice(0, 499)], true);
  },

  // ============================================================================
  // REGISTROS DE RETIRADA DE ESTOQUE (Quadro "Registros" na aba Estoque)
  // ============================================================================
  getStockWithdrawals(): StockWithdrawalLog[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.STOCK_WITHDRAWALS);
      if (!data) return [];
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  saveStockWithdrawals(
    records: StockWithdrawalLog[],
    immediate = true,
    options?: SaveMutationOptions
  ): void {
    const merged = mergeStockWithdrawalLogs([], records, getDeletedWorkspaceIds(), 500);
    localStorage.setItem(STORAGE_KEYS.STOCK_WITHDRAWALS, JSON.stringify(merged));
    handleSaveMutation(STORAGE_KEYS.STOCK_WITHDRAWALS, merged, immediate, options);
  },

  async addStockWithdrawalRecordAsync(
    record: StockWithdrawalLog
  ): Promise<{ success: boolean; records: StockWithdrawalLog[] }> {
    const current = this.getStockWithdrawals();
    const merged = mergeStockWithdrawalLogs(current, [record], getDeletedWorkspaceIds(), 500);

    // 1. Persiste imediatamente no armazenamento local e transmite delta compacto em tempo real
    localStorage.setItem(STORAGE_KEYS.STOCK_WITHDRAWALS, JSON.stringify(merged));
    writeIndexedDB(STORAGE_KEYS.STOCK_WITHDRAWALS, merged).catch(() => {});
    RealtimeService.broadcast('stock_withdrawals', [record], {
      action: 'add_stock_withdrawal',
      targetId: record.id,
    });

    if (typeof window !== 'undefined' && isServerApiAvailable()) {
      const deltaPayload = JSON.stringify({
        stock_withdrawals: [record],
        clientId: RealtimeService.getClientId(),
        action: 'add_stock_withdrawal',
      });
      fetch('/api/sync/state', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: deltaPayload,
        keepalive: deltaPayload.length < 60000,
      })
        .then(async (res) => {
          if (res.ok) {
            const json = await res.json().catch(() => null);
            if (json?.version) RealtimeService.updateKnownServerVersion(Number(json.version));
          }
        })
        .catch(() => {});
    }

    // 2. Persiste diretamente no Supabase vinculado a workspace_id e board_id (com fila offline)
    if (SupabaseService.isConfigured()) {
      try {
        const res = await SupabaseService.createStockWithdrawalRecord(record);
        if (!res.success) {
          enqueuePendingSync({ type: 'stock_withdrawal', id: record.id, payload: record });
        }
      } catch (err) {
        enqueuePendingSync({ type: 'stock_withdrawal', id: record.id, payload: record });
        console.warn('[StorageService] Aviso ao gravar registro de retirada no Supabase:', err);
      }
    }

    return { success: true, records: merged };
  },

  async fetchStockWithdrawalsCloud(
    workspaceId?: string,
    boardId?: string
  ): Promise<{ success: boolean; records: StockWithdrawalLog[] }> {
    if (!SupabaseService.isConfigured()) {
      return { success: false, records: this.getStockWithdrawals() };
    }
    const res = await SupabaseService.fetchStockWithdrawalRecords(workspaceId, boardId);
    if (res.success && Array.isArray(res.records)) {
      const merged = mergeStockWithdrawalLogs(
        this.getStockWithdrawals(),
        res.records,
        getDeletedWorkspaceIds(),
        500
      );
      localStorage.setItem(STORAGE_KEYS.STOCK_WITHDRAWALS, JSON.stringify(merged));
      writeIndexedDB(STORAGE_KEYS.STOCK_WITHDRAWALS, merged).catch(() => {});
      return { success: true, records: merged };
    }
    return { success: false, records: this.getStockWithdrawals() };
  },

  getNotifications(): Notification[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);
      if (!data) {
        this.saveNotifications(DEFAULT_NOTIFICATIONS, true, { skipBroadcast: true });
        return DEFAULT_NOTIFICATIONS;
      }
      return JSON.parse(data);
    } catch {
      return DEFAULT_NOTIFICATIONS;
    }
  },

  saveNotifications(notifications: Notification[], immediate = true, options?: SaveMutationOptions): void {
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(notifications));
    handleSaveMutation(STORAGE_KEYS.NOTIFICATIONS, notifications, immediate, options);
  },

  addNotification(notif: Omit<Notification, 'id' | 'read' | 'createdAt'>): void {
    const list = this.getNotifications();
    const newNotif: Notification = {
      ...notif,
      id: `notif-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      read: false,
      createdAt: new Date().toISOString(),
    };
    this.saveNotifications([newNotif, ...list], true);
  },

  getTheme(): 'light' | 'dark' {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.THEME);
      if (saved === 'dark' || saved === 'light') return saved;
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  },

  saveTheme(theme: 'light' | 'dark'): void {
    localStorage.setItem(STORAGE_KEYS.THEME, theme);
  },

  getViewMode(): string {
    return localStorage.getItem(STORAGE_KEYS.VIEW_MODE) || 'kanban';
  },

  saveViewMode(mode: string): void {
    localStorage.setItem(STORAGE_KEYS.VIEW_MODE, mode);
  },

  exportBackup(): string {
    const data = {
      version: '2.0-operatask',
      exportedAt: new Date().toISOString(),
      users: this.getUsers(),
      workspaces: this.getWorkspaces(),
      projects: this.getProjects(),
      tasks: this.getTasks(),
      tags: this.getTags(),
      activities: this.getActivities(),
      notifications: this.getNotifications(),
    };
    return JSON.stringify(data, null, 2);
  },

  importBackup(jsonString: string): boolean {
    try {
      const parsed = JSON.parse(jsonString);
      if (Array.isArray(parsed.tasks) && Array.isArray(parsed.projects)) {
        if (parsed.users) this.saveUsers(parsed.users, true);
        if (parsed.workspaces) this.saveWorkspaces(parsed.workspaces, true);
        this.saveProjects(parsed.projects, true);
        this.saveTasks(parsed.tasks, true);
        if (parsed.tags) this.saveTags(parsed.tags, true);
        if (parsed.activities) this.saveActivities(parsed.activities, true);
        if (parsed.notifications) this.saveNotifications(parsed.notifications, true);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  },

  isAuthenticated(): boolean {
    try {
      return localStorage.getItem(STORAGE_KEYS.AUTH_STATUS) === 'true';
    } catch {
      return false;
    }
  },

  setAuthenticated(status: boolean): void {
    localStorage.setItem(STORAGE_KEYS.AUTH_STATUS, String(status));
  },

  cleanAllQuadros(): void {
    this.saveProjects([], true);
    this.saveTasks([], true);
    this.saveActivities([], true);
  },

  loadSampleBoard(workspaceId: string, currentUserId: string): { project: Project; tasks: Task[] } {
    const { project, tasks } = createSampleBoardData(workspaceId, currentUserId);
    const parentWorkspace = this.getWorkspaces().find((w) => w.id === workspaceId);
    const enrichedProject: Project = {
      ...project,
      tenantId: parentWorkspace?.tenantId || parentWorkspace?.companyId || undefined,
    };
    this.duplicateProjectWithTasksAsync(enrichedProject, tasks).catch(() => {});
    return { project: enrichedProject, tasks };
  },

  // ==========================================
  // Gestão de Fichas Técnicas & Persistência
  // ==========================================
  getFichasTecnicas(): FichaTecnica[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.FICHAS_TECNICAS);
      if (data) {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
      // Se não houver nada salvo ainda, inicializa com receitas padrão localmente sem sobrescrever outros usuários
      this.saveFichasTecnicas(DEFAULT_FICHAS_TECNICAS, false, { skipBroadcast: true, skipCloudPush: true });
      return DEFAULT_FICHAS_TECNICAS;
    } catch {
      return DEFAULT_FICHAS_TECNICAS;
    }
  },

  saveFichasTecnicas(fichas: FichaTecnica[], immediate = false, options?: SaveMutationOptions): void {
    localStorage.setItem(STORAGE_KEYS.FICHAS_TECNICAS, JSON.stringify(fichas));
    handleSaveMutation(STORAGE_KEYS.FICHAS_TECNICAS, fichas, immediate, options);
  },

  saveFichaTecnica(ficha: FichaTecnica, immediate = true): FichaTecnica {
    const list = this.getFichasTecnicas();
    const cleanName = ficha.nomeItem.trim();
    const existingIndex = list.findIndex(
      (f) =>
        (ficha.id && f.id === ficha.id) ||
        f.nomeItem.trim().toLowerCase() === cleanName.toLowerCase()
    );

    const updatedFicha: FichaTecnica = {
      ...ficha,
      id: ficha.id || (existingIndex !== -1 ? list[existingIndex].id : `ficha-${Date.now()}`),
      nomeItem: cleanName,
      updatedAt: new Date().toISOString(),
    };

    let updatedList: FichaTecnica[];
    if (existingIndex !== -1) {
      updatedList = [...list];
      updatedList[existingIndex] = updatedFicha;
    } else {
      updatedList = [updatedFicha, ...list];
    }

    this.saveFichasTecnicas(updatedList, immediate, { action: 'update_ficha_tecnica', targetId: updatedFicha.id });
    return updatedFicha;
  },

  deleteFichaTecnica(idOrName: string): boolean {
    const list = this.getFichasTecnicas();
    const clean = idOrName.trim().toLowerCase();
    const filtered = list.filter(
      (f) => f.id !== idOrName && f.nomeItem.trim().toLowerCase() !== clean
    );

    if (filtered.length !== list.length) {
      this.saveFichasTecnicas(filtered, true);
      return true;
    }
    return false;
  },

  searchFichasTecnicas(query: string): FichaTecnica[] {
    const clean = query.trim().toLowerCase();
    if (!clean) return [];
    const list = this.getFichasTecnicas();
    return list.filter((f) => f.nomeItem.toLowerCase().includes(clean));
  },

  // ==========================================
  // Cadastro de Novo Usuário (Apenas Dono/Admin)
  // ==========================================
  async registerUser(params: {
    name: string;
    username?: string;
    usernameOrEmail?: string;
    email?: string;
    password?: string;
    role: WorkspaceRole;
    workspaceId?: string;
    workspaceIds?: string[];
    companyId?: string;
    tenantId?: string;
  }): Promise<{ success: boolean; user?: User; error?: string }> {
    const cleanName = params.name.trim();
    const rawUsername = (params.username || params.usernameOrEmail || '').trim().toLowerCase();
    // Preserva o caractere @ obrigatório para o login, mantendo caracteres válidos de login/email
    const cleanUsername = rawUsername.replace(/\s+/g, '').replace(/[^a-z0-9._@+-]/g, '');
    const cleanEmail = (params.email || (cleanUsername.includes('@') ? cleanUsername : `${cleanUsername}@operatask.app`)).trim().toLowerCase();
    const cleanPassword = params.password?.trim() || '';

    const targetWorkspaceIds: string[] = Array.isArray(params.workspaceIds) && params.workspaceIds.length > 0
      ? params.workspaceIds.map((w) => w.trim()).filter(Boolean)
      : params.workspaceId?.trim()
      ? [params.workspaceId.trim()]
      : [];

    if (!cleanName) {
      return { success: false, error: 'O nome completo do usuário é obrigatório.' };
    }
    if (!cleanUsername) {
      return { success: false, error: 'O nome de usuário para login é obrigatório.' };
    }
    if (!cleanUsername.includes('@')) {
      return {
        success: false,
        error: 'O nome de usuário (login) deve conter obrigatoriamente o caractere @ (ex: usuario@operatask.app ou seu e-mail).',
      };
    }
    if (cleanUsername.length < 5) {
      return { success: false, error: 'O nome de usuário deve conter pelo menos 5 caracteres (incluindo o @).' };
    }
    if (targetWorkspaceIds.length === 0) {
      return { success: false, error: 'A seleção de pelo menos um Workspace é obrigatória.' };
    }
    if (!cleanPassword || cleanPassword.length < 4) {
      return { success: false, error: 'A senha deve ter no mínimo 4 caracteres.' };
    }

    const currentUsers = this.getUsers();
    // Valida se o nome de usuário ou e-mail já existe
    const exists = currentUsers.some(
      (u) =>
        (u.username && u.username.toLowerCase() === cleanUsername) ||
        u.email.trim().toLowerCase() === cleanEmail ||
        u.email.trim().toLowerCase().split('@')[0] === cleanUsername
    );

    if (exists) {
      return {
        success: false,
        error: 'Já existe um usuário cadastrado com este nome de usuário ou e-mail.',
      };
    }

    // Cores agradáveis para avatar
    const avatarColors = [
      '#173653',
      '#34B1AC',
      '#059669',
      '#2563eb',
      '#7c3aed',
      '#db2777',
      '#ea580c',
      '#0891b2',
    ];
    const chosenColor = avatarColors[Math.floor(Math.random() * avatarColors.length)];

    const roleTitleMap: Record<string, string> = {
      master: 'Super Administrador / Master',
      dono: 'Dono do Workspace',
      owner: 'Dono do Workspace',
      administrador: 'Administrador',
      admin: 'Administrador',
      producao: 'Produção',
      production: 'Produção',
      membro: 'Membro da Equipe',
      member: 'Membro da Equipe',
      visualizador: 'Visualizador',
      viewer: 'Visualizador',
    };

    // Snapshot obrigatório dos workspaces ANTES de qualquer chamada de rede ou WebSocket
    const workspacesBefore = this.getWorkspaces();
    const primaryWs = workspacesBefore.find((w) => targetWorkspaceIds.includes(w.id));
    const assignedCompanyId = params.companyId || params.tenantId || primaryWs?.companyId || (primaryWs as any)?.tenantId || primaryWs?.id;

    let newUser: User = {
      id: `user-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      name: cleanName,
      username: cleanUsername,
      email: cleanEmail,
      password: cleanPassword,
      avatarColor: chosenColor,
      title: roleTitleMap[params.role] || 'Membro da Equipe',
      tipo: (params.role as any) || 'membro',
      status: 'active',
      isActive: true,
      tenantId: assignedCompanyId,
      companyId: assignedCompanyId,
      workspaceId: targetWorkspaceIds[0],
      workspaceIds: targetWorkspaceIds,
      createdAt: new Date().toISOString(),
    };

    const workspaceObjects = workspacesBefore.filter((w) => targetWorkspaceIds.includes(w.id));

    // 0. Se Supabase estiver configurado, garante que os workspaces alvo existam no Supabase (evita erro FK) e registra o usuário
    if (SupabaseService.isConfigured()) {
      for (const wsObj of workspaceObjects) {
        try {
          await SupabaseService.createWorkspace(wsObj);
        } catch {}
      }
      try {
        const sbResult = await SupabaseService.registerUser({
          name: cleanName,
          username: cleanUsername,
          email: cleanEmail,
          password: cleanPassword,
          tipo: (params.role as any) || 'membro',
          workspaceId: targetWorkspaceIds[0],
          workspaceIds: targetWorkspaceIds,
          companyId: assignedCompanyId,
          tenantId: assignedCompanyId,
          avatarColor: chosenColor,
        });
        if (sbResult.success && sbResult.user) {
          newUser = {
            ...newUser,
            ...sbResult.user,
            id: sbResult.user.id,
            companyId: sbResult.user.companyId || assignedCompanyId,
            tenantId: sbResult.user.tenantId || assignedCompanyId,
            workspaceId: targetWorkspaceIds[0],
            workspaceIds: targetWorkspaceIds,
          };
        }
      } catch (sbErr) {
        console.warn('[OperaTask] Supabase registration notice:', sbErr);
      }
    }

    // 1. Grava no servidor central via POST /api/auth/register enviando os objetos completos dos workspaces selecionados
    if (typeof window !== 'undefined') {
      try {
        const resp = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: newUser.id,
            name: cleanName,
            username: cleanUsername,
            email: cleanEmail,
            password: cleanPassword,
            role: params.role,
            workspaceId: targetWorkspaceIds[0],
            workspaceIds: targetWorkspaceIds,
            workspaceObjects,
            avatarColor: chosenColor,
            tenantId: assignedCompanyId,
            companyId: assignedCompanyId,
          }),
        });

        if (resp.ok) {
          const resData = await resp.json();
          if (resData.user) {
            newUser = {
              ...newUser,
              ...resData.user,
              companyId: resData.user.companyId || assignedCompanyId,
              tenantId: resData.user.tenantId || assignedCompanyId,
              workspaceId: targetWorkspaceIds[0],
              workspaceIds: targetWorkspaceIds,
              status: 'active',
              isActive: true,
            };
          }
          if (Array.isArray(resData.users)) {
            this.saveUsers(resData.users, true);
          }
        }
      } catch (e) {
        console.warn('[OperaTask] Falha ao registrar no servidor central (modo offline):', e);
      }
    }

    // 2. Garante persistência local do novo usuário com metadados completos no navegador atual
    const freshUsers = this.getUsers();
    const existingIdx = freshUsers.findIndex((u) => u.id === newUser.id);
    if (existingIdx !== -1) {
      freshUsers[existingIdx] = { ...freshUsers[existingIdx], ...newUser };
    } else {
      freshUsers.push(newUser);
    }
    this.saveUsers(freshUsers, true);

    // 3. Reconcilia workspaces locais + snapshot pré-rede por ID para jamais perder nenhum workspace criado
    const workspacesAfter = this.getWorkspaces();
    const mergedMap = new Map<string, Workspace>();
    for (const ws of workspacesBefore) {
      mergedMap.set(ws.id, {
        ...ws,
        members: Array.isArray(ws.members) ? [...ws.members] : [],
      });
    }
    for (const ws of workspacesAfter) {
      const prev = mergedMap.get(ws.id);
      if (!prev) {
        mergedMap.set(ws.id, {
          ...ws,
          members: Array.isArray(ws.members) ? [...ws.members] : [],
        });
      } else {
        const membersMap = new Map<string, Workspace['members'][number]>();
        for (const m of prev.members || []) {
          if (m?.userId) membersMap.set(m.userId, m);
        }
        for (const m of ws.members || []) {
          if (m?.userId) membersMap.set(m.userId, m);
        }
        mergedMap.set(ws.id, {
          ...prev,
          ...ws,
          members: Array.from(membersMap.values()),
        });
      }
    }

    const mergedWorkspaces = Array.from(mergedMap.values());
    let workspacesChanged = mergedWorkspaces.length !== workspacesAfter.length;
    for (const wsId of targetWorkspaceIds) {
      const wsIndex = mergedWorkspaces.findIndex((w) => w.id === wsId);
      if (wsIndex !== -1) {
        const ws = mergedWorkspaces[wsIndex];
        const memberExists = ws.members.some((m) => m.userId === newUser.id);
        if (!memberExists) {
          ws.members.push({
            userId: newUser.id,
            role: params.role,
            joinedAt: new Date().toISOString(),
          });
          workspacesChanged = true;
        }
      }
    }

    // Salva sempre os workspaces reconciliados para garantir integridade local e remota
    if (workspacesChanged || workspacesBefore.length > workspacesAfter.length) {
      this.saveWorkspaces(mergedWorkspaces, true);
    }

    if (SupabaseService.isConfigured()) {
      for (const wsId of targetWorkspaceIds) {
        await SupabaseService.upsertWorkspaceMember(wsId, newUser.id, params.role).catch(() => {});
      }
    }

    return { success: true, user: newUser };
  },

  resetAll(): void {
    this.saveUsers(DEFAULT_USERS, true);
    this.setCurrentUserId(DEFAULT_USERS[0].id);
    this.saveWorkspaces(DEFAULT_WORKSPACES, true);
    this.setCurrentWorkspaceId(DEFAULT_WORKSPACES[0].id);
    this.saveProjects(DEFAULT_PROJECTS, true);
    this.saveTasks(DEFAULT_TASKS, true);
    this.saveTags(DEFAULT_TAGS, true);
    this.saveActivities(DEFAULT_ACTIVITIES, true);
    this.saveNotifications(DEFAULT_NOTIFICATIONS, true);
    this.saveFichasTecnicas(DEFAULT_FICHAS_TECNICAS, true);
  },
};

