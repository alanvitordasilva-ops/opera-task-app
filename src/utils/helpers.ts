import {
  Priority,
  WorkspaceRole,
  Task,
  Project,
  ChecklistItem,
  ChecklistPatch,
  User,
  WorkspaceActivity,
  ProductionRecord,
  StockWithdrawalRecord,
  StockWithdrawalLog,
} from '../types/index.ts';

export const PRIORITY_CONFIG: Record<
  Priority,
  {
    label: string;
    color: string;
    bgLight: string;
    textLight: string;
    darkBg: string;
    darkText: string;
    dotColor: string;
  }
> = {
  urgent: {
    label: 'Urgente',
    color: '#dc2626',
    bgLight: 'bg-zinc-100',
    textLight: 'text-zinc-800',
    darkBg: 'dark:bg-zinc-800',
    darkText: 'dark:text-zinc-100',
    dotColor: 'bg-red-500',
  },
  high: {
    label: 'Alta',
    color: '#ea580c',
    bgLight: 'bg-zinc-100',
    textLight: 'text-zinc-800',
    darkBg: 'dark:bg-zinc-800',
    darkText: 'dark:text-zinc-100',
    dotColor: 'bg-orange-500',
  },
  medium: {
    label: 'Média',
    color: '#2563eb',
    bgLight: 'bg-zinc-100',
    textLight: 'text-zinc-800',
    darkBg: 'dark:bg-zinc-800',
    darkText: 'dark:text-zinc-100',
    dotColor: 'bg-blue-500',
  },
  low: {
    label: 'Baixa',
    color: '#059669',
    bgLight: 'bg-zinc-100',
    textLight: 'text-zinc-800',
    darkBg: 'dark:bg-zinc-800',
    darkText: 'dark:text-zinc-100',
    dotColor: 'bg-emerald-500',
  },
  none: {
    label: 'Sem prioridade',
    color: '#94a3b8',
    bgLight: 'bg-zinc-100',
    textLight: 'text-zinc-500',
    darkBg: 'dark:bg-zinc-800',
    darkText: 'dark:text-zinc-400',
    dotColor: 'bg-zinc-400',
  },
};

export function getPriorityInfo(priority?: Priority | null | string) {
  if (!priority || priority === 'none' || !(priority in PRIORITY_CONFIG)) {
    return PRIORITY_CONFIG.none;
  }
  return PRIORITY_CONFIG[priority as Priority];
}

export const ROLE_CONFIG: Record<
  WorkspaceRole,
  { label: string; description: string; badgeClass: string }
> = {
  owner: {
    label: 'Dono',
    description: 'Controle total do workspace, cobrança e exclusão',
    badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300',
  },
  dono: {
    label: 'Dono',
    description: 'Controle total do workspace, cobrança e exclusão',
    badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300',
  },
  admin: {
    label: 'Administrador',
    description: 'Gerencia projetos, colunas e convida membros',
    badgeClass: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-300',
  },
  administrador: {
    label: 'Administrador',
    description: 'Gerencia projetos, colunas e convida membros',
    badgeClass: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-300',
  },
  member: {
    label: 'Membro',
    description: 'Cria, edita tarefas e comenta nos projetos',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300',
  },
  membro: {
    label: 'Membro',
    description: 'Cria, edita tarefas e comenta nos projetos',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300',
  },
  production: {
    label: 'Produção',
    description: 'Cria, edita tarefas, move cards e colabora na produção',
    badgeClass: 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 border-teal-300',
  },
  producao: {
    label: 'Produção',
    description: 'Cria, edita tarefas, move cards e colabora na produção',
    badgeClass: 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 border-teal-300',
  },
  viewer: {
    label: 'Visualizador',
    description: 'Apenas visualiza e adiciona comentários',
    badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-300',
  },
  visualizador: {
    label: 'Visualizador',
    description: 'Apenas visualiza e adiciona comentários',
    badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-300',
  },
  master: {
    label: 'Master (Super Admin)',
    description: 'Acesso total e irrestrito ao sistema',
    badgeClass: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-300',
  },
};

export function isUserMaster(user?: Partial<User> | null): boolean {
  if (!user) return false;
  const email = (user.email || '').trim().toLowerCase();
  const username = (user.username || '').trim().toLowerCase();
  const id = (user.id || '').trim().toLowerCase();

  return (
    user.systemRole === 'master' ||
    user.isSuperAdmin === true ||
    (user as any).tipo === 'master' ||
    id === 'user-master-alan' ||
    email === 'alanvitordasilva@gmail.com' ||
    email === 'alanvitordasilva@gmail.com.br' ||
    email.startsWith('alanvitordasilva@') ||
    username === 'alan' ||
    username === 'alanvitordasilva' ||
    username === 'alanvitordasilva@gmail.com' ||
    username === 'alanvitordasilva@gmail.com.br'
  );
}

/**
 * Coleta todos os identificadores normalizados possíveis de um usuário (id, email, username e variações sem @),
 * incluindo IDs de registros equivalentes na lista de usuários (ex: UUID do Supabase Auth vs user-... local).
 */
export function getUserIdentifiers(user?: Partial<User> | null, allUsers?: Partial<User>[]): Set<string> {
  const ids = new Set<string>();
  if (!user) return ids;

  const addVal = (val?: string | null) => {
    if (!val || typeof val !== 'string') return;
    const norm = val.trim().toLowerCase();
    if (!norm) return;
    ids.add(norm);
    const noAt = norm.replace(/^@/, '');
    if (noAt) ids.add(noAt);
  };

  addVal(user.id);
  addVal(user.email);
  addVal(user.username);

  if (Array.isArray(allUsers) && allUsers.length > 0) {
    const emailNorm = (user.email || '').trim().toLowerCase();
    const userNorm = (user.username || '').trim().toLowerCase().replace(/^@/, '');
    allUsers.forEach((other) => {
      if (!other) return;
      const otherEmail = (other.email || '').trim().toLowerCase();
      const otherUser = (other.username || '').trim().toLowerCase().replace(/^@/, '');
      if (
        (user.id && other.id === user.id) ||
        (emailNorm && otherEmail && emailNorm === otherEmail) ||
        (userNorm && otherUser && userNorm === otherUser) ||
        (emailNorm && otherUser && emailNorm.replace(/^@/, '') === otherUser) ||
        (userNorm && otherEmail && userNorm === otherEmail)
      ) {
        addVal(other.id);
        addVal(other.email);
        addVal(other.username);
      }
    });
  }

  return ids;
}

/**
 * Verifica se o usuário pertence ao workspace (como dono, membro, ou por vínculo de empresa/workspace).
 */
export function isWorkspaceMemberOrOwner(
  ws: {
    id?: string;
    ownerId?: string;
    companyId?: string;
    tenantId?: string;
    members?: Array<{ userId: string; role?: WorkspaceRole | string }>;
  } | null | undefined,
  user?: Partial<User> | null,
  allUsers?: Partial<User>[]
): boolean {
  if (!ws || !user) return false;
  if (isUserMaster(user)) return true;

  const identifiers = getUserIdentifiers(user, allUsers);
  const ownerNorm = (ws.ownerId || '').trim().toLowerCase().replace(/^@/, '');
  if (ownerNorm && (identifiers.has(ownerNorm) || identifiers.has((ws.ownerId || '').trim().toLowerCase()))) {
    return true;
  }

  if (Array.isArray(ws.members)) {
    const isMember = ws.members.some((m) => {
      if (!m?.userId) return false;
      const mNorm = m.userId.trim().toLowerCase();
      return identifiers.has(mNorm) || identifiers.has(mNorm.replace(/^@/, ''));
    });
    if (isMember) return true;
  }

  if (ws.id) {
    if (user.workspaceId && ws.id === user.workspaceId) return true;
    if (Array.isArray(user.workspaceIds) && user.workspaceIds.includes(ws.id)) return true;
  }

  const userCompany = user.companyId || user.tenantId;
  const wsCompany = ws.companyId || ws.tenantId;
  if (userCompany && ws.id && (ws.id === userCompany || (wsCompany && wsCompany === userCompany))) {
    return true;
  }

  return false;
}

/**
 * Resolve o papel (WorkspaceRole) do usuário dentro de um workspace considerando ID, e-mail e username.
 */
export function getUserRoleInWorkspace(
  ws: {
    id?: string;
    ownerId?: string;
    members?: Array<{ userId: string; role: WorkspaceRole }>;
  } | null | undefined,
  user?: Partial<User> | null,
  allUsers?: Partial<User>[]
): WorkspaceRole {
  if (isUserMaster(user)) return 'owner';
  if (!ws || !user) return 'member';

  const identifiers = getUserIdentifiers(user, allUsers);
  const member = (ws.members || []).find((m) => {
    if (!m?.userId) return false;
    const mNorm = m.userId.trim().toLowerCase();
    return identifiers.has(mNorm) || identifiers.has(mNorm.replace(/^@/, ''));
  });
  if (member?.role) return member.role;

  const ownerNorm = (ws.ownerId || '').trim().toLowerCase().replace(/^@/, '');
  if (ownerNorm && (identifiers.has(ownerNorm) || identifiers.has((ws.ownerId || '').trim().toLowerCase()))) {
    return 'owner';
  }

  return (user.tipo as WorkspaceRole) || 'member';
}

export function canManageWorkspace(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return role === 'owner' || role === 'dono' || role === 'admin' || role === 'administrador';
}

/**
 * Ordena uma lista de workspaces preservando o campo orderIndex (quando definido)
 * e mantendo a ordem relativa original como critério de desempate.
 */
export function sortWorkspacesByOrder<T extends { id: string; orderIndex?: number }>(list: T[]): T[] {
  if (!Array.isArray(list) || list.length <= 1) return Array.isArray(list) ? [...list] : [];
  const hasExplicitOrder = list.some((w) => typeof w?.orderIndex === 'number' && !Number.isNaN(w.orderIndex));
  if (!hasExplicitOrder) return [...list];

  return list
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const aOrder =
        typeof a.item?.orderIndex === 'number' && !Number.isNaN(a.item.orderIndex)
          ? a.item.orderIndex
          : Number.MAX_SAFE_INTEGER;
      const bOrder =
        typeof b.item?.orderIndex === 'number' && !Number.isNaN(b.item.orderIndex)
          ? b.item.orderIndex
          : Number.MAX_SAFE_INTEGER;
      if (aOrder !== bOrder) return aOrder - bOrder;
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

export function canCreateProject(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return role === 'owner' || role === 'dono' || role === 'admin' || role === 'administrador';
}

export function canEditTask(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return (
    role === 'owner' ||
    role === 'dono' ||
    role === 'admin' ||
    role === 'administrador' ||
    role === 'member' ||
    role === 'membro' ||
    role === 'production' ||
    role === 'producao'
  );
}

export function canManageMembers(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return role === 'owner' || role === 'dono' || role === 'admin' || role === 'administrador';
}

export function canDeleteTask(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return (
    role === 'owner' ||
    role === 'dono' ||
    role === 'admin' ||
    role === 'administrador' ||
    role === 'member' ||
    role === 'membro' ||
    role === 'production' ||
    role === 'producao'
  );
}

export function canDeleteColumn(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return role === 'owner' || role === 'dono' || role === 'admin' || role === 'administrador';
}

export function canDeleteProject(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return role === 'owner' || role === 'dono' || role === 'admin' || role === 'administrador';
}

export function canDeleteComment(role: WorkspaceRole, isAuthor: boolean, isMaster = false): boolean {
  if (isMaster) return true;
  if (role === 'viewer' || role === 'visualizador') return false;
  return role === 'owner' || role === 'dono' || role === 'admin' || role === 'administrador' || isAuthor;
}

export function canDeleteAttachment(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return (
    role === 'owner' ||
    role === 'dono' ||
    role === 'admin' ||
    role === 'administrador' ||
    role === 'member' ||
    role === 'membro' ||
    role === 'production' ||
    role === 'producao'
  );
}

export function canDeleteChecklist(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return (
    role === 'owner' ||
    role === 'dono' ||
    role === 'admin' ||
    role === 'administrador' ||
    role === 'member' ||
    role === 'membro' ||
    role === 'production' ||
    role === 'producao'
  );
}

export function canManageFichaTecnica(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return role === 'owner' || role === 'dono' || role === 'admin' || role === 'administrador';
}

export function canAccessProduction(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return (
    role === 'owner' ||
    role === 'dono' ||
    role === 'admin' ||
    role === 'administrador' ||
    role === 'production' ||
    role === 'producao'
  );
}

export function canRegisterUser(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return role === 'owner' || role === 'dono' || role === 'admin' || role === 'administrador';
}

export function canAccessStock(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return (
    role === 'owner' ||
    role === 'dono' ||
    role === 'admin' ||
    role === 'administrador' ||
    role === 'production' ||
    role === 'producao'
  );
}

export function canAccessFichaTecnicaAndProduction(role: WorkspaceRole, isMaster = false): boolean {
  return canManageFichaTecnica(role, isMaster) || canAccessProduction(role, isMaster);
}

export function canAccessDashboard(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return role === 'owner' || role === 'dono' || role === 'admin' || role === 'administrador';
}

/**
 * Regra estrita de permissão para remover membros do Workspace:
 * - Master e Dono podem remover qualquer membro (inclusive Administradores).
 * - Administrador NÃO pode remover outro Administrador nem o Dono.
 * - Ninguém pode remover o Dono ou Master do sistema através do workspace.
 */
export function canRemoveWorkspaceMember(
  actorRole: WorkspaceRole,
  targetRole: WorkspaceRole,
  isMaster = false,
  isWorkspaceOwner = false
): boolean {
  if (isMaster) return true;

  const targetIsOwner = targetRole === 'owner' || targetRole === 'dono';
  const targetIsAdmin = targetRole === 'admin' || targetRole === 'administrador';

  // Ninguém remove o dono do workspace
  if (targetIsOwner) return false;

  // Dono do workspace tem poder total sobre o workspace (pode remover administradores e qualquer membro)
  if (isWorkspaceOwner || actorRole === 'owner' || actorRole === 'dono') {
    return true;
  }

  // Administrador pode remover membros operacionais, mas NÃO outros administradores nem o dono
  if (actorRole === 'admin' || actorRole === 'administrador') {
    return !targetIsAdmin;
  }

  return false;
}

/**
 * Normaliza textos de autenticação (remove acentuações, espaços múltiplos, arroba, e caixa)
 */
export function normalizeAuthText(text: string): string {
  if (!text) return '';
  return text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Validação inteligente e tolerante para identificar se o login corresponde a um usuário
 */
export function matchUserIdentifier(user: Partial<User>, searchInput: string): boolean {
  const normSearch = normalizeAuthText(searchInput);
  if (!normSearch) return false;

  const searchWithoutAt = normSearch.replace(/^@/, '');
  const searchSlug = searchWithoutAt.replace(/[^a-z0-9]/g, '');

  const normUser = normalizeAuthText(user.username || '');
  const normUserWithoutAt = normUser.replace(/^@/, '');
  const userSlug = normUserWithoutAt.replace(/[^a-z0-9]/g, '');

  const normEmail = normalizeAuthText(user.email || '');
  const emailPrefix = normEmail.split('@')[0] || '';
  const emailSlug = emailPrefix.replace(/[^a-z0-9]/g, '');
  const emailDotForm = normEmail.replace('@', '.');

  const normName = normalizeAuthText(user.name || '');
  const nameParts = normName.split(' ');
  const firstName = nameParts[0] || '';
  const nameSlug = normName.replace(/[^a-z0-9]/g, '');

  // 1. Username exato ou sem @ ou sem pontuação
  if (normUser && (normUser === normSearch || normUserWithoutAt === searchWithoutAt)) return true;
  if (userSlug && searchSlug && userSlug === searchSlug) return true;

  // 2. Email exato ou prefixo do e-mail
  if (normEmail && normEmail === normSearch) return true;
  if (emailPrefix && (emailPrefix === searchWithoutAt || emailSlug === searchSlug)) return true;

  // 3. Email com ponto em vez de @ (Ex: usuário digita "Davi.tantan.com.br" para o e-mail "davi@tantan.com.br")
  if (normEmail && (emailDotForm === normSearch || emailDotForm === searchWithoutAt)) return true;

  // 4. Se a busca contém um ponto e parece um e-mail sem @ (Ex: "davi.tantan.com.br" -> primeiro ponto vira @: "davi@tantan.com.br")
  if (!normSearch.includes('@') && normSearch.includes('.')) {
    const searchAsEmail = normSearch.replace(/\./, '@');
    if (normEmail && (normEmail === searchAsEmail || normEmail.startsWith(searchAsEmail))) return true;
  }

  // 5. E-mail com domínio padrão da plataforma
  if (!normSearch.includes('@') && normEmail === `${searchWithoutAt}@operatask.app`) return true;
  if (normEmail && normEmail.split('@')[0] === searchWithoutAt) return true;

  // 6. Prefixo antes do primeiro ponto ou domínio (Ex: "davi.tantan.com.br" -> prefixo "davi" acha usuário "davi")
  const searchPrefix = searchWithoutAt.split('.')[0] || '';
  if (searchPrefix && searchPrefix.length >= 3) {
    if (normUser && (normUser === searchPrefix || normUserWithoutAt === searchPrefix || userSlug === searchPrefix)) return true;
    if (emailPrefix && (emailPrefix === searchPrefix || emailSlug === searchPrefix)) return true;
    if (firstName && firstName === searchPrefix) return true;
  }

  // 7. Nome completo ou primeiro nome (ex: "Carlos" acha "Carlos Silva", "Davi" acha "Davi")
  if (normName && (normName === normSearch || nameSlug === searchSlug)) return true;
  if (firstName && firstName.length >= 3 && (firstName === searchWithoutAt || firstName === searchPrefix)) return true;

  return false;
}

export function canModifyCompletedTask(role: WorkspaceRole, isMaster = false): boolean {
  if (isMaster) return true;
  return role === 'owner' || role === 'admin';
}

/**
 * Normaliza títulos de colunas/quadros para comparação insensível a maiúsculas,
 * acentos, espaços extras e pontuação decorativa nas bordas.
 */
export function normalizeBoardTitle(title?: string | null): string {
  if (!title || typeof title !== 'string') return '';
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const COMPLETED_NOMENCLATURE_EXACT = new Set([
  'concluido',
  'concluidos',
  'concluida',
  'concluidas',
  'finalizado',
  'finalizados',
  'finalizada',
  'finalizadas',
  'feito',
  'feitos',
  'done',
  'completed',
  'finished',
  'tarefas concluidas',
  'cards concluidos',
  'itens concluidos',
  'quadro concluido',
  'quadro de concluidos',
  'tarefas finalizadas',
  'cards finalizados',
  'itens finalizados',
  'quadro finalizado',
  'quadro de finalizados',
]);

/**
 * Verifica de forma normalizada se o nome de uma coluna ou quadro corresponde
 * à nomenclatura de concluídos (ex.: "Concluído", "Concluídos", "Finalizado",
 * "Finalizados" ou um nome customizado configurado no board/workspace).
 */
export function isCompletedColumnTitle(
  title?: string | null,
  configuredName?: string | null
): boolean {
  const norm = normalizeBoardTitle(title);
  if (!norm) return false;

  if (configuredName) {
    const normConfigured = normalizeBoardTitle(configuredName);
    if (normConfigured && norm === normConfigured) return true;
  }

  if (COMPLETED_NOMENCLATURE_EXACT.has(norm)) return true;

  // Evita falsos positivos como "Não concluído", "A concluir" ou "Pendentes de conclusão"
  if (/\b(nao|pendente|pendentes|a concluir|em andamento)\b/.test(norm)) {
    return false;
  }

  return /\b(concluid[oa]s?|finalizad[oa]s?)\b/.test(norm);
}

/**
 * Verifica se uma coluna é considerada coluna de concluídos (por flag explícita
 * `isCompletedColumn` ou por nomenclatura normalizada).
 */
export function isColumnCompleted(
  col?: { title?: string; isCompletedColumn?: boolean; isArchived?: boolean } | null,
  configuredName?: string | null
): boolean {
  if (!col || col.isArchived) return false;
  return Boolean(col.isCompletedColumn) || isCompletedColumnTitle(col.title, configuredName);
}

export function isTaskInDoneColumn(
  task: { isCompleted?: boolean; columnId: string },
  columns?: { id: string; title: string; isCompletedColumn?: boolean; isArchived?: boolean }[]
): boolean {
  if (task.isCompleted) return true;
  if (!columns || columns.length === 0) return false;
  const col = columns.find((c) => c.id === task.columnId);
  if (!col) return false;
  return isColumnCompleted(col);
}

export interface CompletedDestinationResolution {
  found: boolean;
  alreadyAtDestination: boolean;
  projectId: string;
  columnId: string;
  columnTitle?: string;
  projectName?: string;
  movedProject: boolean;
  movedColumn: boolean;
}

/**
 * Resolve o quadro/coluna de destino ao concluir um card:
 * 1. Se o card já estiver em uma coluna de concluídos, mantém-no lá (sem duplicar nem causar loop).
 * 2. Procura no projeto/quadro atual uma coluna ativa configurada como concluídos ou cuja
 *    nomenclatura normalizada corresponda ("Concluído", "Concluídos", "Finalizado", "Finalizados", etc.).
 * 3. Se não houver coluna no projeto atual, verifica se existe no mesmo workspace um quadro/projeto ativo
 *    cuja nomenclatura normalizada corresponda a concluídos.
 * 4. Fallback seguro: caso não exista destino compatível, NÃO cria colunas e mantém o card
 *    exatamente no seu próprio quadro/coluna atual.
 */
export function resolveCompletedDestination(params: {
  task: Pick<Task, 'id' | 'workspaceId' | 'projectId' | 'columnId'>;
  currentProject?: Project | null;
  workspaceProjects?: Project[];
  configuredCompletedName?: string | null;
}): CompletedDestinationResolution {
  const { task, currentProject, workspaceProjects = [], configuredCompletedName } = params;
  const activeCols = (currentProject?.columns || []).filter((c) => c && !c.isArchived);
  const currentCol = activeCols.find((c) => c.id === task.columnId);

  // 1. Já está em uma coluna/quadro de destino de concluídos -> não move nem gera loop
  if (currentCol && isColumnCompleted(currentCol, configuredCompletedName)) {
    return {
      found: true,
      alreadyAtDestination: true,
      projectId: task.projectId,
      columnId: task.columnId,
      columnTitle: currentCol.title,
      projectName: currentProject?.name,
      movedProject: false,
      movedColumn: false,
    };
  }

  // 2. Busca coluna correspondente no projeto/quadro atual
  const normConfigured = normalizeBoardTitle(configuredCompletedName);
  const targetColInProject =
    (normConfigured
      ? activeCols.find((c) => normalizeBoardTitle(c.title) === normConfigured)
      : undefined) ||
    activeCols.find((c) => Boolean(c.isCompletedColumn)) ||
    activeCols.find((c) => isCompletedColumnTitle(c.title, configuredCompletedName));

  if (currentProject && targetColInProject) {
    return {
      found: true,
      alreadyAtDestination: targetColInProject.id === task.columnId,
      projectId: currentProject.id,
      columnId: targetColInProject.id,
      columnTitle: targetColInProject.title,
      projectName: currentProject.name,
      movedProject: currentProject.id !== task.projectId,
      movedColumn: targetColInProject.id !== task.columnId,
    };
  }

  // 3. Se o projeto atual já é um quadro de concluídos, mantém o card onde está
  if (currentProject && isCompletedColumnTitle(currentProject.name, configuredCompletedName)) {
    return {
      found: true,
      alreadyAtDestination: true,
      projectId: task.projectId,
      columnId: task.columnId,
      columnTitle: currentCol?.title,
      projectName: currentProject.name,
      movedProject: false,
      movedColumn: false,
    };
  }

  // 4. Verifica se há no workspace atual um quadro/projeto ativo dedicado a concluídos
  const targetCompletedProject = workspaceProjects.find((p) => {
    if (!p || p.isArchived || p.id === task.projectId) return false;
    if (task.workspaceId && p.workspaceId && p.workspaceId !== task.workspaceId) return false;
    const pActiveCols = (p.columns || []).filter((c) => c && !c.isArchived);
    if (pActiveCols.length === 0) return false;
    return isCompletedColumnTitle(p.name, configuredCompletedName);
  });

  if (targetCompletedProject) {
    const pActiveCols = (targetCompletedProject.columns || []).filter((c) => c && !c.isArchived);
    const destCol =
      pActiveCols.find((c) => isColumnCompleted(c, configuredCompletedName)) || pActiveCols[0];

    if (destCol) {
      return {
        found: true,
        alreadyAtDestination: false,
        projectId: targetCompletedProject.id,
        columnId: destCol.id,
        columnTitle: destCol.title,
        projectName: targetCompletedProject.name,
        movedProject: true,
        movedColumn: true,
      };
    }
  }

  // 5. Fallback seguro: mantém o card exatamente no seu quadro/coluna atual
  return {
    found: false,
    alreadyAtDestination: true,
    projectId: task.projectId,
    columnId: task.columnId,
    columnTitle: currentCol?.title,
    projectName: currentProject?.name,
    movedProject: false,
    movedColumn: false,
  };
}

/**
 * Calcula a próxima posição (`order`) disponível na coluna de destino para um card movido.
 */
export function computeNextColumnOrder(
  allTasks: Task[],
  projectId: string,
  columnId: string,
  excludeTaskId?: string
): number {
  const siblings = allTasks.filter(
    (t) =>
      t &&
      t.id !== excludeTaskId &&
      !t.isArchived &&
      !t.isInStock &&
      t.projectId === projectId &&
      t.columnId === columnId
  );
  if (siblings.length === 0) return 0;
  const maxOrder = siblings.reduce(
    (max, item) => Math.max(max, typeof item.order === 'number' ? item.order : 0),
    -1
  );
  return maxOrder + 1;
}

export interface ParsedDueDate {
  datePart: string; // YYYY-MM-DD
  timePart: string; // HH:MM
  dateTime: Date;
  hasSpecificTime: boolean;
  hasSpecificDate: boolean;
}

export function parseTaskDueDate(dueDateString?: string): ParsedDueDate | null {
  if (!dueDateString || typeof dueDateString !== 'string') return null;

  const trimmed = dueDateString.trim();
  if (!trimmed) return null;

  // Se vier apenas horário, ex: "T14:30" ou "14:30"
  if (trimmed.startsWith('T') || /^\d{1,2}:\d{2}$/.test(trimmed)) {
    const rawTime = trimmed.replace(/^T/, '').slice(0, 5);
    const [h, m] = rawTime.split(':');
    const timePart = `${h.padStart(2, '0')}:${m}`;
    const now = new Date();
    const dateTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), parseInt(h, 10), parseInt(m, 10), 0, 0);
    return {
      datePart: '',
      timePart,
      dateTime,
      hasSpecificTime: true,
      hasSpecificDate: false,
    };
  }

  const parts = trimmed.split('T');
  const datePart = parts[0];
  if (!datePart || datePart.length < 10) return null;

  const [yearStr, monthStr, dayStr] = datePart.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const day = parseInt(dayStr, 10);

  if (isNaN(year) || isNaN(month) || isNaN(day)) return null;

  let timePart = '';
  let hasSpecificTime = false;

  if (parts.length > 1 && parts[1]) {
    const rawTime = parts[1].slice(0, 5);
    if (/^\d{1,2}:\d{2}$/.test(rawTime)) {
      const [h, m] = rawTime.split(':');
      timePart = `${h.padStart(2, '0')}:${m}`;
      hasSpecificTime = true;
    }
  }

  // Se não foi definido horário específico, consideramos o fim do dia (23:59:59) para conferência de atraso
  const hours = hasSpecificTime ? parseInt(timePart.split(':')[0], 10) : 23;
  const minutes = hasSpecificTime ? parseInt(timePart.split(':')[1], 10) : 59;
  const seconds = hasSpecificTime ? 0 : 59;
  const dateTime = new Date(year, month - 1, day, hours, minutes, seconds, 0);

  return {
    datePart,
    timePart,
    dateTime,
    hasSpecificTime,
    hasSpecificDate: true,
  };
}

export function isTaskOverdue(task: Task): boolean {
  if (task.isCompleted || !task.dueDate) return false;
  const parsed = parseTaskDueDate(task.dueDate);
  if (!parsed || !parsed.hasSpecificDate) return false;

  const now = new Date();
  return parsed.dateTime.getTime() < now.getTime();
}

export function isTaskDueToday(task: Task): boolean {
  if (!task.dueDate) return false;
  const parsed = parseTaskDueDate(task.dueDate);
  if (!parsed || !parsed.hasSpecificDate) return false;

  const now = new Date();
  return (
    parsed.dateTime.getFullYear() === now.getFullYear() &&
    parsed.dateTime.getMonth() === now.getMonth() &&
    parsed.dateTime.getDate() === now.getDate()
  );
}

export function isTaskDueSoon(task: Task, days: number = 7): boolean {
  if (task.isCompleted || !task.dueDate) return false;
  const parsed = parseTaskDueDate(task.dueDate);
  if (!parsed || !parsed.hasSpecificDate) return false;

  const now = new Date();
  const maxDate = new Date();
  maxDate.setDate(maxDate.getDate() + days);

  return parsed.dateTime.getTime() >= now.getTime() && parsed.dateTime.getTime() <= maxDate.getTime();
}

export function calculateChecklistProgress(checklist?: ChecklistItem[]): {
  completed: number;
  total: number;
  percentage: number;
} {
  if (!checklist || checklist.length === 0) {
    return { completed: 0, total: 0, percentage: 0 };
  }
  const completed = checklist.filter((c) => c.isCompleted).length;
  const total = checklist.length;
  const percentage = Math.round((completed / total) * 100);
  return { completed, total, percentage };
}

export function formatDueDatePTBR(dueDateString?: string): {
  text: string;
  fullText: string;
  formattedDate: string;
  timeText: string;
  hasDate: boolean;
  hasTime: boolean;
  isOverdue: boolean;
  isToday: boolean;
  isTomorrow: boolean;
  isYesterday: boolean;
} {
  if (!dueDateString || !dueDateString.trim()) {
    return {
      text: 'Definir data',
      fullText: 'Sem data de execução',
      formattedDate: '',
      timeText: 'Definir hora',
      hasDate: false,
      hasTime: false,
      isOverdue: false,
      isToday: false,
      isTomorrow: false,
      isYesterday: false,
    };
  }

  const parsed = parseTaskDueDate(dueDateString);
  if (!parsed) {
    return {
      text: 'Definir data',
      fullText: 'Sem data de execução',
      formattedDate: '',
      timeText: 'Definir hora',
      hasDate: false,
      hasTime: false,
      isOverdue: false,
      isToday: false,
      isTomorrow: false,
      isYesterday: false,
    };
  }

  // Apenas horário sem data
  if (!parsed.hasSpecificDate && parsed.hasSpecificTime) {
    return {
      text: `Às ${parsed.timePart}`,
      fullText: `Horário definido: ${parsed.timePart}`,
      formattedDate: '',
      timeText: parsed.timePart,
      hasDate: false,
      hasTime: true,
      isOverdue: false,
      isToday: false,
      isTomorrow: false,
      isYesterday: false,
    };
  }

  const now = new Date();
  const isOverdue = parsed.dateTime.getTime() < now.getTime();

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const targetDay = new Date(parsed.dateTime.getFullYear(), parsed.dateTime.getMonth(), parsed.dateTime.getDate());
  const diffDays = Math.round((targetDay.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  const isToday = diffDays === 0;
  const isTomorrow = diffDays === 1;
  const isYesterday = diffDays === -1;

  const dayStr = String(parsed.dateTime.getDate()).padStart(2, '0');
  const monthStr = String(parsed.dateTime.getMonth() + 1).padStart(2, '0');
  const yearStr = String(parsed.dateTime.getFullYear());
  const formattedDate = `${dayStr}/${monthStr}/${yearStr}`;

  let datePrefix = `${dayStr}/${monthStr}`;
  if (parsed.dateTime.getFullYear() !== now.getFullYear()) {
    datePrefix = `${dayStr}/${monthStr}/${yearStr.slice(2)}`;
  }

  if (isToday) {
    datePrefix = 'Hoje';
  } else if (isTomorrow) {
    datePrefix = 'Amanhã';
  } else if (isYesterday) {
    datePrefix = 'Ontem';
  }

  const timeSuffix = parsed.hasSpecificTime ? ` • ${parsed.timePart}` : '';
  const text = `${datePrefix}${timeSuffix}${isOverdue ? ' (Atrasada)' : ''}`;

  const fullText = parsed.hasSpecificTime
    ? `${dayStr}/${monthStr}/${yearStr} às ${parsed.timePart}${isOverdue ? ' (Atrasada)' : ''}`
    : `${dayStr}/${monthStr}/${yearStr}${isOverdue ? ' (Atrasada)' : ''}`;

  return {
    text,
    fullText,
    formattedDate,
    timeText: parsed.hasSpecificTime ? parsed.timePart : 'Definir hora',
    hasDate: true,
    hasTime: parsed.hasSpecificTime,
    isOverdue,
    isToday,
    isTomorrow,
    isYesterday,
  };
}

export function getInitials(name: string): string {
  if (!name) return 'U';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

export function formatTimeAgoPTBR(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'agora há pouco';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours}h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'ontem';
  if (days < 7) return `há ${days} dias`;
  return new Date(isoDate).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

export const AVAILABLE_ICONS = [
  'briefcase',
  'user',
  'book',
  'code',
  'star',
  'target',
  'zap',
  'heart',
  'shopping-bag',
  'folder',
] as const;

export { EXPANDED_PALETTE, FLAT_COLOR_LIST, COLOR_CATEGORIES, getColorName, isLightColor } from './colors.ts';
import { FLAT_COLOR_LIST } from './colors.ts';

export const COLOR_PALETTE = FLAT_COLOR_LIST;

export function buildUniqueTaskId(prefix: string = 'task'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
}

/**
 * Compara dois objetos e retorna EXCLUSIVAMENTE os campos que realmente mudaram.
 * Garante mutações parciais (campo a campo) evitando sobrescrever propriedades
 * editadas concorrentemente por outros usuários.
 */
export function diffObjectFields<T extends Record<string, any>>(
  prev: Partial<T> | null | undefined,
  next: Partial<T>,
  allowedKeys?: Array<keyof T>
): Partial<T> {
  const diff: Partial<T> = {};
  const keys = (allowedKeys || (Object.keys(next) as Array<keyof T>)) as Array<keyof T>;

  for (const key of keys) {
    if (!(key in next)) continue;
    const nextVal = next[key];
    if (nextVal === undefined && (!prev || prev[key] === undefined)) continue;

    const prevVal = prev ? prev[key] : undefined;
    const isEqual =
      prevVal === nextVal ||
      (prevVal !== undefined &&
        nextVal !== undefined &&
        typeof prevVal === 'object' &&
        typeof nextVal === 'object' &&
        JSON.stringify(prevVal) === JSON.stringify(nextVal));

    if (!isEqual) {
      diff[key] = nextVal;
    }
  }

  return diff;
}

/**
 * Aplica uma mutação isolada em um único item do checklist (por ID do item),
 * preservando integralmente o estado e progresso de todos os demais itens.
 */
export function applyChecklistPatch(
  checklist: ChecklistItem[] | undefined,
  patch: ChecklistPatch
): ChecklistItem[] {
  const list = Array.isArray(checklist) ? [...checklist] : [];
  const patchTs = patch.updatedAt || new Date().toISOString();

  if (patch.op === 'add') {
    const itemToAdd: ChecklistItem = patch.item
      ? { ...patch.item, updatedAt: patch.item.updatedAt || patchTs }
      : {
          id: patch.itemId,
          title: (patch.title || '').trim(),
          isCompleted: Boolean(patch.isCompleted),
          updatedAt: patchTs,
        };
    if (!itemToAdd.id) return list;
    const existingIdx = list.findIndex((i) => i.id === itemToAdd.id);
    if (existingIdx !== -1) {
      list[existingIdx] = { ...list[existingIdx], ...itemToAdd, updatedAt: patchTs };
      return list;
    }
    return [...list, itemToAdd];
  }

  if (patch.op === 'delete') {
    return list.filter((i) => i.id !== patch.itemId);
  }

  if (patch.op === 'toggle') {
    return list.map((i) => {
      if (i.id !== patch.itemId) return i;
      const nextCompleted =
        typeof patch.isCompleted === 'boolean' ? patch.isCompleted : !i.isCompleted;
      return { ...i, isCompleted: nextCompleted, updatedAt: patchTs };
    });
  }

  if (patch.op === 'update') {
    return list.map((i) => {
      if (i.id !== patch.itemId) return i;
      return {
        ...i,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(typeof patch.isCompleted === 'boolean' ? { isCompleted: patch.isCompleted } : {}),
        updatedAt: patchTs,
      };
    });
  }

  return list;
}

/**
 * Mescla dois checklists item a item pelo `id`, usando `updatedAt` de cada item
 * para impedir que dois usuários marcando itens diferentes do mesmo cartão
 * sobrescrevam o progresso um do outro.
 */
export function mergeChecklistsById(
  baseChecklist: ChecklistItem[] | undefined,
  incomingChecklist: ChecklistItem[] | undefined,
  preferIncomingOnTie = true
): ChecklistItem[] {
  const base = Array.isArray(baseChecklist) ? baseChecklist : [];
  const incoming = Array.isArray(incomingChecklist) ? incomingChecklist : [];

  if (base.length === 0) return incoming;
  if (incoming.length === 0) return base;

  const parseTs = (val?: string): number => {
    if (!val) return 0;
    const ts = Date.parse(val);
    return Number.isNaN(ts) ? 0 : ts;
  };

  const baseMap = new Map<string, ChecklistItem>();
  base.forEach((item) => {
    if (item?.id) baseMap.set(item.id, item);
  });

  const incomingMap = new Map<string, ChecklistItem>();
  incoming.forEach((item) => {
    if (item?.id) incomingMap.set(item.id, item);
  });

  // Mantém a ordem da lista mais recente (incoming) e reconcilia cada item por timestamp
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  incoming.forEach((item) => {
    if (item?.id && !seen.has(item.id)) {
      seen.add(item.id);
      orderedIds.push(item.id);
    }
  });

  // Se algum item local possui timestamp mais novo que o incoming, preserva-o apenas se ainda existir em incoming
  // (respeitando exclusões explícitas feitas no servidor quando o item não está no incoming mais recente)
  const merged: ChecklistItem[] = [];
  for (const id of orderedIds) {
    const bItem = baseMap.get(id);
    const iItem = incomingMap.get(id);
    if (bItem && iItem) {
      const bTs = parseTs(bItem.updatedAt);
      const iTs = parseTs(iItem.updatedAt);
      if (bTs > iTs) {
        merged.push(bItem);
      } else if (iTs > bTs) {
        merged.push(iItem);
      } else {
        merged.push(preferIncomingOnTie ? iItem : bItem);
      }
    } else if (iItem) {
      merged.push(iItem);
    }
  }

  return merged;
}

/**
 * Mescla comentários por ID mantendo ordem cronológica sem duplicatas.
 */
export function mergeCommentsById<T extends { id: string; createdAt?: string }>(
  baseComments: T[] | undefined,
  incomingComments: T[] | undefined
): T[] {
  const base = Array.isArray(baseComments) ? baseComments : [];
  const incoming = Array.isArray(incomingComments) ? incomingComments : [];
  if (base.length === 0) return incoming;
  if (incoming.length === 0) return base;

  const map = new Map<string, T>();
  base.forEach((c) => {
    if (c?.id) map.set(c.id, c);
  });
  incoming.forEach((c) => {
    if (c?.id) map.set(c.id, { ...map.get(c.id), ...c });
  });

  return Array.from(map.values()).sort((a, b) => {
    const ta = Date.parse(a.createdAt || '') || 0;
    const tb = Date.parse(b.createdAt || '') || 0;
    return ta - tb;
  });
}

/**
 * Reconcilia duas versões do mesmo card respeitando `updatedAt` (e `version`),
 * preservando atualizações concorrentes de itens distintos do checklist e comentários.
 */
export function mergeTaskRecord(existing: Task, incoming: Task): Task {
  const parseTs = (t?: Partial<Task>): number => {
    if (!t) return 0;
    const raw = t.updatedAt || t.createdAt;
    if (!raw) return 0;
    const parsed = Date.parse(raw);
    return Number.isNaN(parsed) ? 0 : parsed;
  };

  const existingTs = parseTs(existing);
  const incomingTs = parseTs(incoming);
  const existingVer = typeof existing.version === 'number' ? existing.version : 0;
  const incomingVer = typeof incoming.version === 'number' ? incoming.version : 0;

  let incomingIsNewer: boolean;
  if (incomingVer > 0 && existingVer > 0 && incomingVer !== existingVer) {
    incomingIsNewer = incomingVer > existingVer;
  } else {
    incomingIsNewer = incomingTs >= existingTs;
  }

  const winner = incomingIsNewer ? { ...existing, ...incoming } : { ...incoming, ...existing };

  // Mescla checklist item a item quando ambos os lados possuem timestamps por item
  const hasItemTimestamps =
    (existing.checklist || []).some((c) => Boolean(c.updatedAt)) ||
    (incoming.checklist || []).some((c) => Boolean(c.updatedAt));

  if (hasItemTimestamps) {
    winner.checklist = incomingIsNewer
      ? mergeChecklistsById(existing.checklist, incoming.checklist, true)
      : mergeChecklistsById(incoming.checklist, existing.checklist, true);
  }

  // Mescla comentários de forma idempotente pelo ID
  if (Array.isArray(existing.comments) && Array.isArray(incoming.comments)) {
    const maxLen = Math.max(existing.comments.length, incoming.comments.length);
    if (maxLen > 0) {
      // Se o vencedor removeu explicitamente um comentário (timestamp mais novo e menos itens), respeita o vencedor
      if (incomingIsNewer && incoming.comments.length < existing.comments.length) {
        winner.comments = incoming.comments;
      } else if (!incomingIsNewer && existing.comments.length < incoming.comments.length) {
        winner.comments = existing.comments;
      } else {
        winner.comments = mergeCommentsById(existing.comments, incoming.comments);
      }
    }
  }

  // Proteção de anexos: nunca sobrescrever uma URL persistente (nuvem/servidor/data) com uma URL temporária blob:
  if (Array.isArray(winner.attachments) && winner.attachments.length > 0) {
    const otherAttachments = incomingIsNewer ? existing.attachments : incoming.attachments;
    if (Array.isArray(otherAttachments) && otherAttachments.length > 0) {
      const otherById = new Map(otherAttachments.filter((a) => a?.id).map((a) => [a.id, a]));
      const isEphemeral = (u?: string) =>
        !u || /^(blob:|file:|content:|capacitor:|ph:|assets-library:)/i.test(u.trim());

      winner.attachments = winner.attachments.map((att) => {
        if (!att?.id) return att;
        const alt = otherById.get(att.id);
        if (alt && isEphemeral(att.url) && !isEphemeral(alt.url)) {
          return {
            ...att,
            url: alt.url,
            thumbnailUrl: !isEphemeral(alt.thumbnailUrl) ? alt.thumbnailUrl : alt.url,
            storageBucket: att.storageBucket || alt.storageBucket,
            storagePath: att.storagePath || alt.storagePath,
            storageProvider: alt.storageProvider || att.storageProvider,
          };
        }
        return att;
      });
    }
  }

  return winner;
}

/**
 * Deduplica colunas de um quadro estritamente pelo `id` para garantir idempotência
 * em eventos INSERT/UPDATE do Realtime e evitar colunas duplicadas na interface.
 */
export function dedupeColumnsById<T extends { id: string; order?: number }>(columns?: T[] | null): T[] {
  if (!Array.isArray(columns)) return [];
  const map = new Map<string, T>();
  for (const col of columns) {
    if (!col || !col.id) continue;
    const prev = map.get(col.id);
    map.set(col.id, prev ? { ...prev, ...col } : col);
  }
  return Array.from(map.values());
}

/**
 * Mescla duas versões do mesmo quadro/projeto de forma idempotente respeitando
 * `version` e `updatedAt`, garantindo que colunas nunca sejam duplicadas.
 */
export function mergeProjectRecord(existing: Project, incoming: Project): Project {
  const parseTs = (p?: Partial<Project>): number => {
    if (!p) return 0;
    const raw = p.updatedAt || p.createdAt;
    if (!raw) return 0;
    const ts = Date.parse(raw);
    return Number.isNaN(ts) ? 0 : ts;
  };

  const existingTs = parseTs(existing);
  const incomingTs = parseTs(incoming);
  const existingVer = typeof existing.version === 'number' ? existing.version : 0;
  const incomingVer = typeof incoming.version === 'number' ? incoming.version : 0;

  let incomingIsNewer: boolean;
  if (incomingVer > 0 && existingVer > 0 && incomingVer !== existingVer) {
    incomingIsNewer = incomingVer > existingVer;
  } else if (incomingTs !== existingTs) {
    incomingIsNewer = incomingTs > existingTs;
  } else if (existingVer !== incomingVer) {
    incomingIsNewer = incomingVer > existingVer;
  } else {
    incomingIsNewer = true;
  }

  const winner = incomingIsNewer ? { ...existing, ...incoming } : { ...incoming, ...existing };
  winner.columns = dedupeColumnsById(winner.columns);
  return winner;
}

const PROJECT_FIELD_LABELS: Record<string, string> = {
  name: 'nome do quadro',
  description: 'descrição',
  color: 'cor',
  icon: 'ícone',
  columns: 'colunas',
  memberIds: 'membros',
  isArchived: 'arquivamento',
};

export function getProjectFieldLabel(field: string): string {
  return PROJECT_FIELD_LABELS[field] || field;
}

/**
 * Reconciliação 3-way coluna por coluna (por ID) para que arquivar, restaurar,
 * renomear, adicionar ou remover uma coluna nunca seja descartado por edição
 * concorrente em outra coluna do mesmo projeto.
 */
function reconcileProjectColumns3Way(
  localCols: Project['columns'],
  serverCols: Project['columns'],
  baseCols?: Project['columns'] | null
): { mergedColumns: Project['columns']; changedVsServer: boolean; hadConflict: boolean } {
  const safeLocal = dedupeColumnsById(localCols);
  const safeServer = dedupeColumnsById(serverCols);
  const safeBase = Array.isArray(baseCols) ? dedupeColumnsById(baseCols) : null;

  if (!safeBase) {
    // Sem base para comparação 3-way: preserva o servidor em conflito
    return {
      mergedColumns: safeServer,
      changedVsServer: false,
      hadConflict: JSON.stringify(safeLocal) !== JSON.stringify(safeServer),
    };
  }

  const baseMap = new Map(safeBase.map((c) => [c.id, c]));
  const localMap = new Map(safeLocal.map((c) => [c.id, c]));
  const serverMap = new Map(safeServer.map((c) => [c.id, c]));

  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const col of safeLocal) {
    if (!seen.has(col.id)) {
      seen.add(col.id);
      orderedIds.push(col.id);
    }
  }
  for (const col of safeServer) {
    if (!seen.has(col.id)) {
      seen.add(col.id);
      orderedIds.push(col.id);
    }
  }

  let hadConflict = false;
  const result: Project['columns'] = [];

  for (const id of orderedIds) {
    const baseCol = baseMap.get(id);
    const localCol = localMap.get(id);
    const serverCol = serverMap.get(id);

    const eq = (a: any, b: any) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

    if (localCol && serverCol) {
      if (eq(localCol, serverCol)) {
        result.push(serverCol);
      } else {
        const localChanged = !baseCol || !eq(baseCol, localCol);
        const serverChanged = !baseCol || !eq(baseCol, serverCol);
        if (localChanged && !serverChanged) {
          result.push(localCol);
        } else if (!localChanged && serverChanged) {
          result.push(serverCol);
        } else {
          // Ambos editaram a mesma coluna de formas diferentes -> prioriza servidor
          hadConflict = true;
          result.push(serverCol);
        }
      }
    } else if (localCol && !serverCol) {
      if (!baseCol) {
        // Coluna recém-adicionada localmente
        result.push(localCol);
      } else if (!eq(baseCol, localCol)) {
        // Excluída no servidor enquanto editada localmente -> prioriza exclusão do servidor
        hadConflict = true;
      }
      // Caso contrário, excluída no servidor e intocada localmente -> omite
    } else if (!localCol && serverCol) {
      if (!baseCol) {
        // Coluna recém-adicionada no servidor
        result.push(serverCol);
      } else if (eq(baseCol, serverCol)) {
        // Excluída localmente e intocada no servidor -> mantém exclusão local
      } else {
        // Excluída localmente enquanto editada no servidor -> prioriza servidor
        hadConflict = true;
        result.push(serverCol);
      }
    }
  }

  const deduped = dedupeColumnsById(result);
  return {
    mergedColumns: deduped,
    changedVsServer: JSON.stringify(deduped) !== JSON.stringify(safeServer),
    hadConflict,
  };
}

/**
 * Reconcilia uma atualização parcial local de projeto/quadro com a versão mais recente do servidor:
 * - Campos alterados localmente que NÃO mudaram no servidor desde `baseProject` são aplicados normalmente.
 * - Para `columns`, faz mesclagem 3-way por ID de coluna (preservando arquivamento/restauração/edição isolada).
 * - Em conflito no mesmo campo, prioriza o dado mais recente do servidor e registra em `conflictedFields`.
 */
export function reconcileProjectUpdateWithServer(
  localUpdates: Partial<Project>,
  serverProject: Project,
  baseProject?: Partial<Project> | null
): {
  safeUpdatesToApply: Partial<Project>;
  conflictedFields: string[];
  authoritativeProject: Project;
} {
  const safeUpdatesToApply: Partial<Project> = {};
  const conflictedFields: string[] = [];
  const ignoredKeys = new Set(['id', 'updatedAt', 'version', 'createdAt', 'workspaceId', 'tenantId']);
  const keys = Object.keys(localUpdates) as Array<keyof Project>;

  for (const key of keys) {
    if (ignoredKeys.has(String(key))) continue;
    const localVal = localUpdates[key];
    if (localVal === undefined) continue;

    const serverVal = serverProject[key];
    const baseVal = baseProject ? baseProject[key] : undefined;

    const sameAsServer =
      localVal === serverVal ||
      (typeof localVal === 'object' &&
        typeof serverVal === 'object' &&
        JSON.stringify(localVal) === JSON.stringify(serverVal));

    if (sameAsServer) continue;

    if (key === 'columns' && Array.isArray(localVal)) {
      const colRec = reconcileProjectColumns3Way(
        localVal as Project['columns'],
        serverProject.columns || [],
        (baseVal as Project['columns'] | undefined) || null
      );
      if (colRec.changedVsServer) {
        safeUpdatesToApply.columns = colRec.mergedColumns;
      }
      if (colRec.hadConflict) {
        conflictedFields.push('columns');
      }
      continue;
    }

    const serverChangedThisField =
      baseProject !== undefined && baseProject !== null
        ? !(
            baseVal === serverVal ||
            (typeof baseVal === 'object' &&
              typeof serverVal === 'object' &&
              JSON.stringify(baseVal) === JSON.stringify(serverVal))
          )
        : true;

    if (!serverChangedThisField) {
      (safeUpdatesToApply as any)[key] = localVal;
    } else {
      conflictedFields.push(String(key));
    }
  }

  const authoritativeProject: Project = {
    ...serverProject,
    ...safeUpdatesToApply,
    columns: dedupeColumnsById(
      (safeUpdatesToApply.columns || serverProject.columns) as Project['columns']
    ),
  };

  return {
    safeUpdatesToApply,
    conflictedFields,
    authoritativeProject,
  };
}

const TASK_FIELD_LABELS: Record<string, string> = {
  title: 'título',
  description: 'descrição',
  priority: 'prioridade',
  columnId: 'coluna',
  projectId: 'quadro',
  dueDate: 'data de entrega',
  assigneeIds: 'responsáveis',
  tags: 'etiquetas',
  checklist: 'checklist',
  attachments: 'anexos',
  frameColor: 'cor do card',
  fichaTecnica: 'Ficha de Requisição',
  spreadsheet: 'planilha',
  isCompleted: 'status de conclusão',
  isInStock: 'estoque',
  isArchived: 'arquivamento',
};

export function getTaskFieldLabel(field: string): string {
  return TASK_FIELD_LABELS[field] || field;
}

/**
 * Reconcilia uma atualização parcial local com uma versão mais recente do servidor (detecção de conflitos):
 * - Campos alterados no servidor que NÃO foram alterados localmente permanecem intactos no servidor.
 * - Campos alterados localmente que NÃO mudaram no servidor desde `baseTask` são aplicados normalmente.
 * - Em caso de conflito no MESMO campo, prioriza o dado mais recente do servidor e lista o campo em `conflictedFields`.
 */
export function reconcileTaskUpdateWithServer(
  localUpdates: Partial<Task>,
  serverTask: Task,
  baseTask?: Partial<Task> | null
): {
  safeUpdatesToApply: Partial<Task>;
  conflictedFields: string[];
  authoritativeTask: Task;
} {
  const safeUpdatesToApply: Partial<Task> = {};
  const conflictedFields: string[] = [];

  const ignoredKeys = new Set(['id', 'updatedAt', 'version', 'createdAt', 'activities']);
  const keys = Object.keys(localUpdates) as Array<keyof Task>;

  for (const key of keys) {
    if (ignoredKeys.has(String(key))) continue;
    const localVal = localUpdates[key];
    if (localVal === undefined) continue;

    const serverVal = serverTask[key];
    const baseVal = baseTask ? baseTask[key] : undefined;

    const sameAsServer =
      localVal === serverVal ||
      (typeof localVal === 'object' &&
        typeof serverVal === 'object' &&
        JSON.stringify(localVal) === JSON.stringify(serverVal));

    if (sameAsServer) continue;

    // Se temos baseTask, verificamos se o servidor realmente alterou este campo desde que o usuário começou a editar
    const serverChangedThisField =
      baseTask !== undefined && baseTask !== null
        ? !(
            baseVal === serverVal ||
            (typeof baseVal === 'object' &&
              typeof serverVal === 'object' &&
              JSON.stringify(baseVal) === JSON.stringify(serverVal))
          )
        : true;

    if (!serverChangedThisField) {
      // Sem conflito neste campo: o outro usuário editou OUTRO campo! Podemos gravar com segurança.
      (safeUpdatesToApply as any)[key] = localVal;
    } else if (key === 'checklist' && Array.isArray(localVal) && Array.isArray(serverVal)) {
      // Para checklist, tenta mesclar por item ID para preservar ambos os progressos
      const mergedChecklist = mergeChecklistsById(
        localVal as ChecklistItem[],
        serverVal as ChecklistItem[],
        true
      );
      if (JSON.stringify(mergedChecklist) !== JSON.stringify(serverVal)) {
        safeUpdatesToApply.checklist = mergedChecklist;
      }
      conflictedFields.push('checklist');
    } else {
      // Conflito no mesmo campo: prioriza o valor mais recente do servidor
      conflictedFields.push(String(key));
    }
  }

  const authoritativeTask: Task = {
    ...serverTask,
    ...safeUpdatesToApply,
  };

  return {
    safeUpdatesToApply,
    conflictedFields,
    authoritativeTask,
  };
}

/**
 * Mescla duas listas de cards/tarefas de forma não-destrutiva e idempotente:
 * - Respeita tombstones de exclusão explícita (`deletedTaskIds`)
 * - Nunca duplica cards com o mesmo `id`
 * - Preserva cards locais que ainda não subiram para o servidor/nuvem
 * - Entre versões com o mesmo ID, mantém a versão com `updatedAt` mais recente e mescla checklist/comentários
 */
export function mergeTaskLists(
  baseTasks: Task[],
  incomingTasks: Task[],
  deletedTaskIds?: Iterable<string> | null
): Task[] {
  const deletedSet = new Set<string>(deletedTaskIds ? Array.from(deletedTaskIds) : []);
  const map = new Map<string, Task>();
  const orderKeys: string[] = [];

  if (Array.isArray(baseTasks)) {
    for (const task of baseTasks) {
      if (!task || !task.id || deletedSet.has(task.id)) continue;
      if (!map.has(task.id)) orderKeys.push(task.id);
      map.set(task.id, task);
    }
  }

  if (Array.isArray(incomingTasks)) {
    for (const incoming of incomingTasks) {
      if (!incoming || !incoming.id || deletedSet.has(incoming.id)) continue;
      const existing = map.get(incoming.id);
      if (!existing) {
        map.set(incoming.id, incoming);
        orderKeys.unshift(incoming.id);
      } else {
        map.set(incoming.id, mergeTaskRecord(existing, incoming));
      }
    }
  }

  const seen = new Set<string>();
  const result: Task[] = [];
  for (const id of orderKeys) {
    if (seen.has(id) || deletedSet.has(id)) continue;
    const item = map.get(id);
    if (item) {
      seen.add(id);
      result.push(item);
    }
  }
  return result;
}

const DELETED_TASKS_STORAGE_KEY = 'operatask_deleted_task_ids_v1';

export function getDeletedTaskIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(DELETED_TASKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function markTaskDeleted(taskId: string): void {
  if (typeof window === 'undefined' || !taskId) return;
  try {
    const existing = getDeletedTaskIds().filter((id) => id !== taskId);
    const next = [taskId, ...existing].slice(0, 2000);
    localStorage.setItem(DELETED_TASKS_STORAGE_KEY, JSON.stringify(next));
  } catch {}
}

export function clearTaskDeleted(taskId: string): void {
  if (typeof window === 'undefined' || !taskId) return;
  try {
    const next = getDeletedTaskIds().filter((id) => id !== taskId);
    localStorage.setItem(DELETED_TASKS_STORAGE_KEY, JSON.stringify(next));
  } catch {}
}

const DELETED_PROJECTS_STORAGE_KEY = 'operatask_deleted_project_ids_v1';

export function getDeletedProjectIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(DELETED_PROJECTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function markProjectDeleted(projectId: string): void {
  if (typeof window === 'undefined' || !projectId) return;
  try {
    const existing = getDeletedProjectIds().filter((id) => id !== projectId);
    const next = [projectId, ...existing].slice(0, 2000);
    localStorage.setItem(DELETED_PROJECTS_STORAGE_KEY, JSON.stringify(next));
  } catch {}
}

export function clearProjectDeleted(projectId: string): void {
  if (typeof window === 'undefined' || !projectId) return;
  try {
    const next = getDeletedProjectIds().filter((id) => id !== projectId);
    localStorage.setItem(DELETED_PROJECTS_STORAGE_KEY, JSON.stringify(next));
  } catch {}
}

const DELETED_WORKSPACES_STORAGE_KEY = 'operatask_deleted_workspace_ids_v1';

export function getDeletedWorkspaceIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(DELETED_WORKSPACES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function markWorkspaceDeleted(workspaceId: string): void {
  if (typeof window === 'undefined' || !workspaceId) return;
  try {
    const existing = getDeletedWorkspaceIds().filter((id) => id !== workspaceId);
    const next = [workspaceId, ...existing].slice(0, 500);
    localStorage.setItem(DELETED_WORKSPACES_STORAGE_KEY, JSON.stringify(next));
  } catch {}
}

export function clearWorkspaceDeleted(workspaceId: string): void {
  if (typeof window === 'undefined' || !workspaceId) return;
  try {
    const next = getDeletedWorkspaceIds().filter((id) => id !== workspaceId);
    localStorage.setItem(DELETED_WORKSPACES_STORAGE_KEY, JSON.stringify(next));
  } catch {}
}

/**
 * Filtra estritamente tarefas ativas:
 * - exclui tarefas arquivadas ou marcadas como excluídas (tombstones)
 * - exclui tarefas cujo projeto foi excluído ou arquivado
 * - exclui tarefas órfãs cuja coluna foi excluída ou arquivada
 */
export function filterActiveTasksForProjects(
  tasks: Task[],
  activeProjects: Project[],
  deletedTaskIds?: Iterable<string> | null
): Task[] {
  const deletedSet = new Set<string>(deletedTaskIds ? Array.from(deletedTaskIds) : getDeletedTaskIds());
  const projectColMap = new Map<string, Set<string>>();

  activeProjects.forEach((p) => {
    if (!p || !p.id || p.isArchived) return;
    const activeCols = (p.columns || []).filter((c) => c && c.id && !c.isArchived);
    projectColMap.set(p.id, new Set(activeCols.map((c) => c.id)));
  });

  return tasks.filter((t) => {
    if (!t || !t.id || t.isArchived || t.isInStock || deletedSet.has(t.id)) return false;
    const colSet = projectColMap.get(t.projectId);
    if (!colSet) return false;
    return colSet.size === 0 || colSet.has(t.columnId);
  });
}

/**
 * Mescla colunas de um projeto preservando colunas locais caso a fonte remota venha vazia
 * ou ainda não contenha uma coluna recém-duplicada que já possua cards locais.
 */
export function mergeProjectColumns<T extends { id: string; order?: number }>(
  localCols: T[] | undefined,
  incomingCols: T[] | undefined,
  projectId: string,
  localTasks?: Array<{ projectId?: string; columnId?: string; id?: string }>
): T[] {
  const safeLocal = Array.isArray(localCols) ? localCols : [];
  const safeIncoming = Array.isArray(incomingCols) ? incomingCols : [];
  if (safeIncoming.length === 0) return safeLocal;
  if (safeLocal.length === 0) return safeIncoming;

  const incomingIds = new Set(safeIncoming.map((c) => c?.id).filter(Boolean));
  const merged = [...safeIncoming];

  if (Array.isArray(localTasks) && localTasks.length > 0) {
    const deletedTaskIds = new Set(getDeletedTaskIds());
    const activeLocalColIds = new Set(
      localTasks
        .filter((t) => t && t.projectId === projectId && t.columnId && (!t.id || !deletedTaskIds.has(t.id)))
        .map((t) => String(t.columnId))
    );
    safeLocal.forEach((col) => {
      if (col?.id && !incomingIds.has(col.id) && activeLocalColIds.has(col.id)) {
        merged.push(col);
      }
    });
  }

  return merged;
}

/**
 * Mescla duas listas de atividades do feed de forma não-destrutiva:
 * - Deduplica por `id` preservando o registro mais completo
 * - Remove atividades pertencentes a workspaces excluídos
 * - Ordena estritamente da mais recente para a mais antiga (`timestamp` descendente)
 * - Limita o total retido para manter performance e histórico amplo por workspace
 */
export function mergeActivityLists(
  baseActivities: WorkspaceActivity[],
  incomingActivities: WorkspaceActivity[],
  deletedWorkspaceIds?: Iterable<string> | null,
  maxItems: number = 500
): WorkspaceActivity[] {
  const deletedWsSet = new Set<string>(deletedWorkspaceIds ? Array.from(deletedWorkspaceIds) : []);
  const map = new Map<string, WorkspaceActivity>();

  const ingest = (list?: WorkspaceActivity[]) => {
    if (!Array.isArray(list)) return;
    for (const act of list) {
      if (!act || !act.id) continue;
      if (act.workspaceId && deletedWsSet.has(act.workspaceId)) continue;
      const existing = map.get(act.id);
      if (!existing) {
        map.set(act.id, act);
      } else {
        map.set(act.id, {
          ...existing,
          ...act,
          userName: act.userName || existing.userName,
          projectId: act.projectId || existing.projectId,
          taskId: act.taskId || existing.taskId,
          taskTitle: act.taskTitle || existing.taskTitle,
          details: act.details || existing.details,
        });
      }
    }
  };

  ingest(baseActivities);
  ingest(incomingActivities);

  const getTs = (a: WorkspaceActivity): number => {
    const parsed = Date.parse(a.timestamp || '');
    return Number.isNaN(parsed) ? 0 : parsed;
  };

  return Array.from(map.values())
    .sort((a, b) => getTs(b) - getTs(a))
    .slice(0, maxItems);
}

/**
 * Formata quantidades de estoque em pt-BR sem ruído de ponto flutuante (ex.: 150 -> "150", 12.5 -> "12,5").
 */
export function formatStockQty(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
}

export interface TaskStockBalance {
  hasQuantity: boolean;
  available: number;
  originalQty: number;
  unit: string;
  base: number;
  fator: number;
  hasWithdrawals: boolean;
  latestRecord: ProductionRecord | null;
}

/**
 * Obtém o saldo atual disponível em estoque de um card a partir do registro de produção mais recente.
 */
export function getTaskStockBalance(task: Pick<Task, 'productionRecords'>): TaskStockBalance {
  const latestRecord =
    Array.isArray(task.productionRecords) && task.productionRecords.length > 0
      ? task.productionRecords[0]
      : null;

  if (!latestRecord) {
    return {
      hasQuantity: false,
      available: 0,
      originalQty: 0,
      unit: 'Lotes / Receitas',
      base: 1,
      fator: 0,
      hasWithdrawals: false,
      latestRecord: null,
    };
  }

  const rawQty = Number(latestRecord.quantidadeDesejada);
  const available = Number.isFinite(rawQty) && rawQty > 0 ? Math.round(rawQty * 1e6) / 1e6 : 0;
  const base =
    Number.isFinite(Number(latestRecord.quantidadeBase)) && Number(latestRecord.quantidadeBase) > 0
      ? Number(latestRecord.quantidadeBase)
      : 1;
  const rawOriginal = Number(latestRecord.quantidadeOriginalProduzida);
  const originalQty =
    Number.isFinite(rawOriginal) && rawOriginal > 0 ? rawOriginal : available;
  const fator =
    Number.isFinite(Number(latestRecord.fator)) && Number(latestRecord.fator) >= 0
      ? Number(latestRecord.fator)
      : Math.round((available / base) * 1e6) / 1e6;
  const hasWithdrawals =
    (Array.isArray(latestRecord.retiradasEstoque) && latestRecord.retiradasEstoque.length > 0) ||
    (originalQty > 0 && available < originalQty);

  return {
    hasQuantity: available > 0,
    available,
    originalQty,
    unit: latestRecord.unidadeProducao || 'Lotes / Receitas',
    base,
    fator,
    hasWithdrawals,
    latestRecord,
  };
}

export interface StockWithdrawalResult {
  valid: boolean;
  depleted: boolean;
  previous: number;
  withdrawn: number;
  remaining: number;
  unit: string;
  updatedRecords?: ProductionRecord[];
  partialUpdates: Partial<Task>;
}

/**
 * Calcula a subtração segura de estoque de um card e gera o patch estritamente parcial para o Supabase.
 * - Se saldo restante > 0: mantém o card na aba Estoque enviando apenas `productionRecords` e `updatedAt`.
 * - Se saldo restante === 0 (ou card sem quantidade): sinaliza `depleted: true` para seguir o fluxo de exclusão.
 */
export function applyStockWithdrawal(
  task: Task,
  withdrawQuantity: number | undefined,
  user?: Pick<User, 'id' | 'name'> | null,
  nowIso: string = new Date().toISOString()
): StockWithdrawalResult {
  const balance = getTaskStockBalance(task);

  // Card sem quantidade registrada: retirada completa integral
  if (!balance.hasQuantity || !balance.latestRecord || withdrawQuantity === undefined) {
    return {
      valid: true,
      depleted: true,
      previous: balance.available,
      withdrawn: balance.available,
      remaining: 0,
      unit: balance.unit,
      partialUpdates: {
        isInStock: false,
        stockedAt: null,
        stockedByUserId: undefined,
        stockedByUserName: undefined,
        updatedAt: nowIso,
      },
    };
  }

  const normalizedQty = Math.round(Number(withdrawQuantity) * 1e6) / 1e6;
  if (!Number.isFinite(normalizedQty) || normalizedQty <= 0 || normalizedQty > balance.available) {
    return {
      valid: false,
      depleted: false,
      previous: balance.available,
      withdrawn: 0,
      remaining: balance.available,
      unit: balance.unit,
      partialUpdates: {},
    };
  }

  const remaining = Math.max(0, Math.round((balance.available - normalizedQty) * 1e6) / 1e6);
  const nextFator = Math.max(0, Math.round((remaining / balance.base) * 1e6) / 1e6);
  const originalQty = balance.latestRecord.quantidadeOriginalProduzida ?? balance.available;

  const withdrawalLog: StockWithdrawalRecord = {
    id: `wd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    quantidade: normalizedQty,
    saldoAnterior: balance.available,
    saldoRestante: remaining,
    userId: user?.id,
    userName: user?.name,
    createdAt: nowIso,
  };

  const updatedLatest: ProductionRecord = {
    ...balance.latestRecord,
    quantidadeDesejada: remaining,
    fator: nextFator,
    quantidadeOriginalProduzida: originalQty,
    retiradasEstoque: [withdrawalLog, ...(balance.latestRecord.retiradasEstoque || [])],
  };

  const updatedRecords = [updatedLatest, ...(task.productionRecords || []).slice(1)];
  const depleted = remaining <= 0;

  // Patch estritamente parcial: se ainda houver saldo, envia apenas `productionRecords` + `updatedAt`
  const partialUpdates: Partial<Task> = depleted
    ? {
        productionRecords: updatedRecords,
        isInStock: false,
        stockedAt: null,
        stockedByUserId: undefined,
        stockedByUserName: undefined,
        updatedAt: nowIso,
      }
    : {
        productionRecords: updatedRecords,
        updatedAt: nowIso,
      };

  return {
    valid: true,
    depleted,
    previous: balance.available,
    withdrawn: normalizedQty,
    remaining,
    unit: balance.unit,
    updatedRecords,
    partialUpdates,
  };
}

/**
 * Constrói o registro estruturado de retirada de estoque para o quadro "Registros"
 * ANTES de atualizar ou excluir o card.
 */
export function buildStockWithdrawalLog(
  task: Task,
  result: StockWithdrawalResult,
  user?: Pick<User, 'id' | 'name'> | null,
  nowIso: string = new Date().toISOString()
): StockWithdrawalLog {
  const itemName = task.fichaTecnica?.nomeItem?.trim() || task.title || 'Item em estoque';
  return {
    id: `stock-reg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    workspaceId: task.workspaceId,
    boardId: task.projectId,
    taskId: task.id,
    taskTitle: task.title || itemName,
    itemName,
    withdrawalType: result.depleted ? 'full' : 'partial',
    quantityWithdrawn: result.withdrawn,
    quantityPrevious: result.previous,
    quantityRemaining: result.depleted ? 0 : result.remaining,
    unit: result.unit || 'Lotes / Receitas',
    userId: user?.id,
    userName: user?.name || 'Usuário',
    createdAt: nowIso,
  };
}

/**
 * Mescla idempotente por ID dos registros de retirada de estoque ordenados do mais recente ao mais antigo.
 */
export function mergeStockWithdrawalLogs(
  baseLogs: StockWithdrawalLog[],
  incomingLogs: StockWithdrawalLog[],
  deletedWorkspaceIds?: Iterable<string>,
  maxItems: number = 500
): StockWithdrawalLog[] {
  const deletedWsSet = new Set<string>(deletedWorkspaceIds ? Array.from(deletedWorkspaceIds) : []);
  const map = new Map<string, StockWithdrawalLog>();

  const ingest = (list?: StockWithdrawalLog[]) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || !item.id) continue;
      if (item.workspaceId && deletedWsSet.has(item.workspaceId)) continue;
      const existing = map.get(item.id);
      if (!existing) {
        map.set(item.id, item);
      } else {
        map.set(item.id, {
          ...existing,
          ...item,
          userName: item.userName || existing.userName,
          itemName: item.itemName || existing.itemName,
          taskTitle: item.taskTitle || existing.taskTitle,
        });
      }
    }
  };

  ingest(baseLogs);
  ingest(incomingLogs);

  const getTs = (entry: StockWithdrawalLog): number => {
    const parsed = Date.parse(entry.createdAt || '');
    return Number.isNaN(parsed) ? 0 : parsed;
  };

  return Array.from(map.values())
    .sort((a, b) => getTs(b) - getTs(a))
    .slice(0, maxItems);
}



