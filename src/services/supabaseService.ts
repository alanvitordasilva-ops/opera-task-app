import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  Workspace,
  Project,
  Task,
  User,
  Tag,
  Priority,
  WorkspaceActivity,
  Notification,
  SupabaseConfig,
  ProfileTipo,
  WorkspaceRole,
  SupabaseProfile,
  BoardColumn,
  SubscriptionPlan,
  DEFAULT_SUBSCRIPTION_PLANS,
  ClientCompany,
  PaymentStatus,
  ChecklistItem,
  ChecklistPatch,
  StockWithdrawalLog,
} from '../types/index.ts';
import {
  applyChecklistPatch,
  dedupeColumnsById,
  reconcileProjectUpdateWithServer,
  reconcileTaskUpdateWithServer,
} from '../utils/helpers.ts';

const SUPABASE_CONFIG_KEY = 'operatask_supabase_config_v1';

export class SupabaseService {
  private static client: SupabaseClient | null = null;
  private static cachedConfig: SupabaseConfig | null = null;

  // Obter configurações do Supabase (do localStorage ou variáveis de ambiente NEXT_PUBLIC_* / VITE_*)
  static getConfig(): SupabaseConfig {
    if (this.cachedConfig) return this.cachedConfig;

    const env = (import.meta as any).env || {};
    const proc = typeof process !== 'undefined' ? process.env || {} : {};

    // Prioridade máxima para as variáveis públicas padrão:
    // process.env.NEXT_PUBLIC_SUPABASE_URL e process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    const envUrl = (
      proc.NEXT_PUBLIC_SUPABASE_URL ||
      env.NEXT_PUBLIC_SUPABASE_URL ||
      proc.VITE_SUPABASE_URL ||
      env.VITE_SUPABASE_URL ||
      ''
    ).trim();

    const envKey = (
      proc.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      proc.VITE_SUPABASE_ANON_KEY ||
      env.VITE_SUPABASE_ANON_KEY ||
      ''
    ).trim();

    try {
      const stored = localStorage.getItem(SUPABASE_CONFIG_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        this.cachedConfig = {
          url: parsed.url || envUrl,
          anonKey: parsed.anonKey || envKey,
          enabled: parsed.enabled ?? Boolean(parsed.url || envUrl),
          lastSyncedAt: parsed.lastSyncedAt || null,
        };
        return this.cachedConfig;
      }
    } catch (e) {
      console.warn('Erro ao carregar configurações salvas do Supabase:', e);
    }

    this.cachedConfig = {
      url: envUrl,
      anonKey: envKey,
      enabled: Boolean(envUrl && envKey),
      lastSyncedAt: null,
    };
    return this.cachedConfig;
  }

  // Salvar configurações do Supabase no storage local
  static saveConfig(config: SupabaseConfig): void {
    this.cachedConfig = config;
    try {
      localStorage.setItem(SUPABASE_CONFIG_KEY, JSON.stringify(config));
      this.client = null; // Reinicializa o client com os novos parâmetros
    } catch (e) {
      console.error('Falha ao salvar configuração do Supabase:', e);
    }
  }

  // Obter ou inicializar o cliente Supabase
  static getClient(): SupabaseClient | null {
    if (this.client) return this.client;

    const config = this.getConfig();
    if (config.url && config.anonKey) {
      try {
        this.client = createClient(config.url, config.anonKey, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
          },
          realtime: {
            params: {
              eventsPerSecond: 20,
            },
            heartbeatIntervalMs: 15000,
            timeout: 10000,
          },
        });
        return this.client;
      } catch (err) {
        console.warn('Erro ao inicializar cliente Supabase:', err);
        return null;
      }
    }
    return null;
  }

  // Verifica se o Supabase está ativado e com credenciais válidas
  static isConfigured(): boolean {
    const config = this.getConfig();
    return Boolean(config.url && config.anonKey && config.enabled !== false);
  }

  // Testar conexão com o banco de dados Supabase
  static async testConnection(url?: string, key?: string): Promise<{ success: boolean; message: string }> {
    const testUrl = (url || this.getConfig().url || '').trim();
    const testKey = (key || this.getConfig().anonKey || '').trim();

    if (!testUrl || !testKey) {
      return { success: false, message: 'URL e Anon Key do Supabase são obrigatórios.' };
    }

    try {
      const tempClient = createClient(testUrl, testKey);
      // Consulta básica na tabela profiles ou auth
      const { error } = await tempClient.from('profiles').select('id').limit(1);

      if (error && error.code !== 'PGRST116') {
        if (error.message?.includes('does not exist') || error.code === '42P01') {
          return {
            success: true,
            message: 'Conectado à API do Supabase! Execute o script SQL no Supabase para criar as tabelas.',
          };
        }
        return { success: false, message: `Erro do Supabase: ${error.message}` };
      }

      return { success: true, message: 'Conexão com o Supabase estabelecida com sucesso!' };
    } catch (err: any) {
      return {
        success: false,
        message: err.message || 'Falha ao conectar ao servidor Supabase. Verifique a URL e a chave.',
      };
    }
  }

  // ==========================================================================
  // Autenticação Real no Supabase (Aceita Nome de Usuário OU E-mail)
  // ==========================================================================
  static async login(
    identifier: string,
    password: string
  ): Promise<{ success: boolean; user?: User; error?: string }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, error: 'Supabase não está configurado ou habilitado.' };
    }

    const rawIdent = identifier.trim();
    const cleanIdent = rawIdent.toLowerCase();
    const cleanIdentWithoutAt = cleanIdent.replace(/^@/, '');

    try {
      let targetEmail = cleanIdent;

      // Se não contiver '@', é nome de usuário -> busca o e-mail na tabela profiles
      if (!cleanIdent.includes('@')) {
        const { data: profileMatch } = await client
          .from('profiles')
          .select('*')
          .or(`email.ilike.${cleanIdentWithoutAt}@%,nome.ilike.%${cleanIdentWithoutAt}%`)
          .limit(1)
          .maybeSingle();

        if (profileMatch?.email) {
          targetEmail = profileMatch.email;
        } else {
          // Padrão interno gerado no cadastro para usuários sem e-mail próprio
          targetEmail = `${cleanIdentWithoutAt}@operatask.app`;
        }
      }

      // Autentica via Supabase Auth
      const { data: authData, error: authError } = await client.auth.signInWithPassword({
        email: targetEmail,
        password: password.trim(),
      });

      if (authError) {
        return { success: false, error: authError.message };
      }

      const authUser = authData.user;
      if (!authUser) {
        return { success: false, error: 'Falha ao recuperar sessão do usuário.' };
      }

      // Busca dados completos do perfil na tabela profiles
      let profile: SupabaseProfile | null = null;
      try {
        const { data: pData } = await client
          .from('profiles')
          .select('*')
          .eq('id', authUser.id)
          .maybeSingle();
        profile = pData;
        if (!profile && authUser.email) {
          const { data: pByEmail } = await client
            .from('profiles')
            .select('*')
            .eq('email', authUser.email.toLowerCase())
            .maybeSingle();
          profile = pByEmail;
        }
      } catch (e) {
        console.warn('Erro ao carregar perfil do usuário no Supabase:', e);
      }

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

      const tipo: ProfileTipo =
        (profile?.tipo as ProfileTipo) ||
        (authUser.user_metadata?.tipo as ProfileTipo) ||
        'membro';
      const isMaster =
        tipo === 'master' ||
        authUser.email === 'alanvitordasilva@gmail.com.br' ||
        authUser.email === 'alanvitordasilva@gmail.com' ||
        authUser.email?.startsWith('alanvitordasilva@') ||
        cleanIdentWithoutAt === 'alan';

      const resolvedCompanyId =
        profile?.company_id ||
        profile?.tenant_id ||
        authUser.user_metadata?.company_id ||
        authUser.user_metadata?.tenant_id ||
        undefined;
      const resolvedWorkspaceId =
        profile?.workspace_id ||
        authUser.user_metadata?.workspace_id ||
        undefined;
      const resolvedWorkspaceIds: string[] | undefined = Array.isArray(authUser.user_metadata?.workspace_ids)
        ? authUser.user_metadata.workspace_ids.filter(Boolean)
        : resolvedWorkspaceId
        ? [resolvedWorkspaceId]
        : undefined;
      const resolvedUsername =
        profile?.username ||
        authUser.user_metadata?.username ||
        (rawIdent.includes('@') ? cleanIdent : cleanIdentWithoutAt);

      const userObj: User = {
        id: authUser.id,
        name: profile?.nome || authUser.user_metadata?.nome || authUser.email?.split('@')[0] || 'Usuário',
        username: resolvedUsername,
        email: authUser.email || targetEmail,
        avatarColor: profile?.avatar_url || authUser.user_metadata?.avatar_url || '#34B1AC',
        title: roleTitleMap[tipo] || 'Membro da Equipe',
        systemRole: isMaster ? 'master' : 'user',
        isSuperAdmin: isMaster,
        tipo: tipo,
        companyId: resolvedCompanyId,
        tenantId: resolvedCompanyId,
        workspaceId: resolvedWorkspaceId,
        workspaceIds: resolvedWorkspaceIds,
        status: 'active',
        isActive: true,
        createdAt: profile?.created_at || authUser.created_at || new Date().toISOString(),
      };

      return { success: true, user: userObj };
    } catch (err: any) {
      return { success: false, error: err.message || 'Erro inesperado na autenticação Supabase.' };
    }
  }

  // ==========================================================================
  // Cadastro Real no Supabase (auth.users + profiles + workspace_members)
  // ==========================================================================
  static async registerUser(params: {
    name: string;
    username: string;
    email?: string;
    password: string;
    tipo: ProfileTipo;
    workspaceId: string;
    workspaceIds?: string[];
    companyId?: string;
    tenantId?: string;
    avatarColor?: string;
  }): Promise<{ success: boolean; user?: User; error?: string }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, error: 'Supabase não está configurado.' };
    }

    const cleanName = params.name.trim();
    // Preserva o caractere @ obrigatório no login
    const cleanUsername = params.username.trim().toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9._@+-]/g, '');
    const cleanEmail = (
      params.email ||
      (cleanUsername.includes('@') ? cleanUsername : `${cleanUsername}@operatask.app`)
    )
      .trim()
      .toLowerCase();
    const cleanPassword = params.password.trim();
    const targetWsIds =
      Array.isArray(params.workspaceIds) && params.workspaceIds.length > 0
        ? Array.from(new Set(params.workspaceIds.map((w) => w.trim()).filter(Boolean)))
        : params.workspaceId?.trim()
        ? [params.workspaceId.trim()]
        : [];
    const targetWsId = targetWsIds[0] || '';
    const chosenColor = params.avatarColor || '#34B1AC';

    // Determina o ID de empresa/tenant associado
    let effectiveTenantId = params.tenantId || params.companyId;
    if (!effectiveTenantId && targetWsId) {
      try {
        const { data: wsRow } = await client
          .from('workspaces')
          .select('tenant_id, company_id')
          .eq('id', targetWsId)
          .maybeSingle();
        if (wsRow) {
          effectiveTenantId = wsRow.tenant_id || wsRow.company_id || targetWsId;
        }
      } catch {}
    }

    try {
      const config = this.getConfig();
      // Cria um cliente isolado sem persistência de sessão para não alterar nem deslogar o Administrador
      const isolatedAuthClient = createClient(config.url, config.anonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });

      // 1. Cadastra usuário no Supabase Auth uma única vez com metadados de tenant e workspace
      const { data: authData, error: authErr } = await isolatedAuthClient.auth.signUp({
        email: cleanEmail,
        password: cleanPassword,
        options: {
          data: {
            nome: cleanName,
            name: cleanName,
            username: cleanUsername,
            tipo: params.tipo,
            avatar_url: chosenColor,
            tenant_id: effectiveTenantId || targetWsId || null,
            company_id: effectiveTenantId || targetWsId || null,
            workspace_id: targetWsId || null,
            workspace_ids: targetWsIds,
          },
        },
      });

      if (authErr) {
        const msg = authErr.message?.toLowerCase() || '';
        // Se o usuário já existir no auth, continua para localizar ID e garantir vínculos
        if (!msg.includes('already registered') && !msg.includes('already exists')) {
          return { success: false, error: authErr.message };
        }
      }

      let userId = authData?.user?.id;
      if (!userId) {
        try {
          const { data: existingProf } = await client
            .from('profiles')
            .select('id')
            .eq('email', cleanEmail)
            .maybeSingle();
          if (existingProf?.id) {
            userId = existingProf.id;
          }
        } catch {}
      }
      if (!userId) {
        userId = `user-sb-${Date.now()}`;
      }

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId);

      // 2. Garante gravação direta na tabela profiles apenas se userId for UUID válido (FK auth.users)
      if (isUuid) {
        try {
          const profilePayload: any = {
            id: userId,
            nome: cleanName,
            username: cleanUsername,
            email: cleanEmail,
            tipo: params.tipo,
            avatar_url: chosenColor,
            tenant_id: effectiveTenantId || targetWsId || null,
            company_id: effectiveTenantId || targetWsId || null,
            workspace_id: targetWsId || null,
            created_at: new Date().toISOString(),
          };

          const { error: pError } = await client.from('profiles').upsert(profilePayload);
          if (pError && (pError.message?.includes('column') || pError.message?.includes('does not exist'))) {
            // Fallback mantendo tenant_id, company_id e workspace_id (remove apenas username se ausente no schema)
            const { error: pError2 } = await client.from('profiles').upsert({
              id: userId,
              nome: cleanName,
              email: cleanEmail,
              tipo: params.tipo,
              avatar_url: chosenColor,
              tenant_id: effectiveTenantId || targetWsId || null,
              company_id: effectiveTenantId || targetWsId || null,
              workspace_id: targetWsId || null,
              created_at: new Date().toISOString(),
            });
            if (pError2 && (pError2.message?.includes('column') || pError2.message?.includes('does not exist'))) {
              await client.from('profiles').upsert({
                id: userId,
                nome: cleanName,
                email: cleanEmail,
                tipo: params.tipo,
                avatar_url: chosenColor,
                created_at: new Date().toISOString(),
              });
            }
          }
        } catch (pErr) {
          console.warn('[Supabase] Aviso ao gravar na tabela profiles:', pErr);
        }
      }

      // 3. Vincula imediatamente em TODOS os workspaces selecionados na tabela workspace_members
      if (targetWsIds.length > 0) {
        for (const wsId of targetWsIds) {
          await this.upsertWorkspaceMember(wsId, userId, params.tipo);
        }
      }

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

      const newUser: User = {
        id: userId,
        name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        avatarColor: chosenColor,
        title: roleTitleMap[params.tipo] || 'Membro da Equipe',
        tipo: params.tipo,
        status: 'active',
        isActive: true,
        companyId: effectiveTenantId || targetWsId,
        tenantId: effectiveTenantId || targetWsId,
        workspaceId: targetWsId || undefined,
        workspaceIds: targetWsIds.length > 0 ? targetWsIds : undefined,
        createdAt: new Date().toISOString(),
      };

      return { success: true, user: newUser };
    } catch (err: any) {
      return { success: false, error: err.message || 'Erro ao cadastrar usuário no Supabase.' };
    }
  }

  // ==========================================================================
  // Buscar lista de perfis do Supabase
  // ==========================================================================
  static async fetchProfiles(companyIdOrWorkspaceId?: string): Promise<SupabaseProfile[]> {
    const client = this.getClient();
    if (!client) return [];

    try {
      let query = client.from('profiles').select('*');
      if (companyIdOrWorkspaceId) {
        // Filtra por tenant_id ou company_id diretamente no Supabase
        query = query.or(`company_id.eq.${companyIdOrWorkspaceId},tenant_id.eq.${companyIdOrWorkspaceId}`);
      }
      const { data, error } = await query;
      if (error || !data) return [];
      return data as SupabaseProfile[];
    } catch {
      return [];
    }
  }

  // ==========================================================================
  // ==========================================================================
  // Workspaces CRUD no Supabase (com filtro multi-tenant e proteção anti-vazio)
  // ==========================================================================
  static async fetchWorkspaces(params?: {
    companyId?: string;
    tenantId?: string;
    workspaceId?: string;
    userId?: string;
    userIdentifiers?: string[];
    userWorkspaceIds?: string[];
    isSuperAdmin?: boolean;
  }): Promise<{ success: boolean; workspaces: Workspace[]; error?: string }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, workspaces: [], error: 'Supabase não conectado' };
    }

    try {
      const lookupIds = Array.from(
        new Set(
          [
            params?.userId,
            ...(params?.userIdentifiers || []),
          ]
            .filter((v): v is string => Boolean(v && v.trim()))
            .map((v) => v.trim())
        )
      );
      const lookupIdsLower = new Set(lookupIds.map((v) => v.toLowerCase()));

      let memberWsIds: string[] = [];
      if (lookupIds.length > 0 && !params?.isSuperAdmin) {
        try {
          const { data: memberRows } = await client
            .from('workspace_members')
            .select('workspace_id')
            .in('user_id', lookupIds);
          if (memberRows && memberRows.length > 0) {
            memberWsIds = memberRows.map((r: any) => String(r.workspace_id)).filter(Boolean);
          }
        } catch (e) {
          console.warn('[SupabaseService] Erro ao buscar vínculos em workspace_members:', e);
        }
      }

      // Consulta direta da tabela workspaces ordenando por order_index (se existir) e criação
      let wsResult: any = await client
        .from('workspaces')
        .select('*')
        .order('order_index', { ascending: true })
        .order('created_at', { ascending: true });

      if (wsResult?.error && wsResult.error.message?.includes('order_index')) {
        wsResult = await client
          .from('workspaces')
          .select('*')
          .order('created_at', { ascending: true });
      }

      const allWsRows: any[] = Array.isArray(wsResult?.data) ? wsResult.data : [];
      const wsErr = wsResult?.error;

      if (wsErr && allWsRows.length === 0) {
        if (!wsErr.message?.includes('does not exist')) {
          console.warn('[SupabaseService] Erro ao buscar workspaces no Supabase:', wsErr);
        }
        return { success: false, workspaces: [], error: wsErr.message };
      }

      // Busca todos os vínculos de membros para enriquecer os workspaces e validar permissões
      let memberRows: any[] = [];
      try {
        const { data: mData } = await client.from('workspace_members').select('*');
        if (mData) memberRows = mData;
      } catch (e) {
        console.warn('[SupabaseService] Erro ao buscar membros de workspaces:', e);
      }

      // Complementa memberWsIds usando comparação case-insensitive nos memberRows carregados
      if (lookupIdsLower.size > 0 && memberRows.length > 0) {
        memberRows.forEach((m: any) => {
          const uid = String(m.user_id || '').trim().toLowerCase();
          if (uid && (lookupIdsLower.has(uid) || lookupIdsLower.has(uid.replace(/^@/, '')))) {
            if (m.workspace_id && !memberWsIds.includes(String(m.workspace_id))) {
              memberWsIds.push(String(m.workspace_id));
            }
          }
        });
      }

      let wsRows: any[] = allWsRows;

      // Filtragem estrita multi-tenant por permissões do usuário
      const targetTenantId = params?.tenantId || params?.companyId;
      const explicitUserWsIds = new Set<string>(
        [
          ...(params?.userWorkspaceIds || []),
          ...(params?.workspaceId && params.workspaceId !== 'ws-principal' ? [params.workspaceId] : []),
        ].filter(Boolean)
      );

      if (!params?.isSuperAdmin && wsRows.length > 0) {
        const filtered = wsRows.filter((row: any) => {
          const rowId = String(row.id);
          const ownerNorm = String(row.owner_id || '').trim().toLowerCase();
          // 1. É proprietário/criador
          if (ownerNorm && (lookupIdsLower.has(ownerNorm) || lookupIdsLower.has(ownerNorm.replace(/^@/, '')))) {
            return true;
          }
          // 2. É membro registrado na tabela workspace_members
          if (memberWsIds.includes(rowId)) return true;
          // 3. Vínculo explícito nos metadados do usuário
          if (explicitUserWsIds.has(rowId)) return true;
          // 4. Vínculo por Empresa / Tenant (nunca casa client-matriz genérico a menos que o usuário seja da matriz)
          if (targetTenantId) {
            if (String(row.tenant_id) === String(targetTenantId)) return true;
            if (String(row.company_id) === String(targetTenantId)) return true;
            if (rowId === String(targetTenantId)) return true;
          }
          return false;
        });

        wsRows = filtered;
      }

      if (wsRows.length === 0) {
        return { success: true, workspaces: [] };
      }

      const workspaces: Workspace[] = wsRows.map((row: any) => {
        const rowMembers = memberRows
          .filter((m: any) => m.workspace_id === row.id)
          .map((m: any) => ({
            userId: m.user_id,
            role: m.role || 'membro',
            joinedAt: m.joined_at || row.created_at || new Date().toISOString(),
          }));

        // Se a tabela workspace_members ainda não tiver linhas, assegura o owner como membro 'owner'
        const members = rowMembers.length > 0 ? rowMembers : [
          { userId: row.owner_id, role: 'owner' as const, joinedAt: row.created_at || new Date().toISOString() }
        ];

        const mappedCompanyId = row.tenant_id || row.company_id || undefined;

        return {
          id: String(row.id),
          name: row.name || 'Workspace',
          slug: row.slug || (row.name ? row.name.toLowerCase().replace(/\s+/g, '-') : 'workspace'),
          description: row.description || '',
          logoColor: row.logo_color || '#173653',
          ownerId: row.owner_id,
          companyId: mappedCompanyId,
          companyName: row.company_name || undefined,
          clientStatus: row.client_status || 'active',
          clientPlan: row.client_plan || 'profissional',
          members,
          createdAt: row.created_at || new Date().toISOString(),
          orderIndex: typeof row.order_index === 'number' ? row.order_index : undefined,
        };
      });

      return { success: true, workspaces };
    } catch (err: any) {
      console.warn('[SupabaseService] Erro geral ao buscar workspaces:', err);
      return { success: false, workspaces: [], error: err.message };
    }
  }

  // ==========================================================================
  // Projetos / Quadros CRUD no Supabase (com proteção anti-vazio)
  // ==========================================================================
  static async fetchProjects(params?: {
    workspaceId?: string;
    companyId?: string;
    tenantId?: string;
    isSuperAdmin?: boolean;
  }): Promise<{ success: boolean; projects: Project[]; error?: string }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, projects: [], error: 'Supabase não conectado' };
    }

    try {
      const pageSize = 1000;
      const fetchAllPages = async (
        buildQuery: () => any
      ): Promise<{ rows: any[]; error: any }> => {
        const allRows: any[] = [];
        for (let page = 0; page < 50; page++) {
          const from = page * pageSize;
          const to = from + pageSize - 1;
          const { data, error } = await buildQuery().range(from, to);
          if (error) {
            return { rows: allRows, error };
          }
          if (!Array.isArray(data) || data.length === 0) break;
          allRows.push(...data);
          if (data.length < pageSize) break;
        }
        return { rows: allRows, error: null };
      };

      const buildPrimaryQuery = () => {
        let query = client.from('projects').select('*').order('created_at', { ascending: true });
        if (params?.workspaceId) {
          query = query.eq('workspace_id', params.workspaceId);
        } else if (!params?.isSuperAdmin) {
          const targetTenant = params?.tenantId || params?.companyId;
          if (targetTenant) {
            query = query.or(`tenant_id.eq.${targetTenant},workspace_id.eq.${targetTenant}`);
          }
        }
        return query;
      };

      let { rows: pRows, error: pErr } = await fetchAllPages(buildPrimaryQuery);

      // Fallback: se buscou filtrado por workspaceId ou tenantId e retornou vazio ou falhou por coluna tenant_id ausente, busca sem filtro e filtra em memória
      if (pRows.length === 0 && (params?.workspaceId || params?.tenantId || params?.companyId)) {
        try {
          const fallbackRes = await fetchAllPages(() =>
            client.from('projects').select('*').order('created_at', { ascending: true })
          );
          if (fallbackRes.rows.length > 0) {
            if (params?.workspaceId) {
              pRows = fallbackRes.rows.filter((r: any) => String(r.workspace_id || '') === String(params.workspaceId));
            } else {
              const targetTenant = String(params?.tenantId || params?.companyId || '');
              pRows = fallbackRes.rows.filter(
                (r: any) =>
                  String(r.tenant_id || '') === targetTenant ||
                  String(r.company_id || '') === targetTenant ||
                  String(r.workspace_id || '') === targetTenant
              );
            }
            if (pRows.length > 0) pErr = null;
          }
        } catch {}
      }

      if (pErr && pRows.length === 0) {
        if (!pErr.message?.includes('does not exist')) {
          console.warn('[SupabaseService] Erro ao buscar projetos:', pErr);
        }
        return { success: false, projects: [], error: pErr.message };
      }

      const projects: Project[] = pRows.map((row: any) => this.mapRowToProject(row));

      return { success: true, projects };
    } catch (err: any) {
      console.warn('[SupabaseService] Erro geral ao buscar projetos:', err);
      return { success: false, projects: [], error: err.message };
    }
  }

  static mapRowToProject(row: any): Project {
    const defaultCols: BoardColumn[] = [
      { id: 'col-backlog', title: 'Backlog', color: '#64748b', order: 0 },
      { id: 'col-progress', title: 'Em Andamento', color: '#2563eb', order: 1 },
      { id: 'col-review', title: 'Revisão / QA', color: '#d97706', order: 2 },
      { id: 'col-done', title: 'Concluído', color: '#059669', order: 3, isCompletedColumn: true },
    ];

    const parseJsonArray = (val: any): any[] => {
      if (Array.isArray(val)) return val;
      if (typeof val === 'string') {
        try {
          const parsed = JSON.parse(val);
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      }
      return [];
    };

    const parsedCols = dedupeColumnsById(parseJsonArray(row?.columns));
    const parsedMembers = parseJsonArray(row?.member_ids);
    return {
      id: String(row?.id || ''),
      tenantId: row?.tenant_id || row?.company_id || undefined,
      workspaceId: String(row?.workspace_id || ''),
      name: row?.name || 'Quadro Principal',
      description: row?.description || '',
      color: row?.color || '#2563eb',
      icon: row?.icon || 'folder',
      columns: parsedCols.length > 0 ? parsedCols : defaultCols,
      memberIds: parsedMembers,
      isArchived: Boolean(row?.is_archived),
      createdAt: row?.created_at || new Date().toISOString(),
      updatedAt: row?.updated_at || undefined,
      version: typeof row?.version === 'number' ? row.version : undefined,
    };
  }

  /**
   * Atualiza EXCLUSIVAMENTE os campos alterados do perfil do usuário em public.profiles
   */
  static async updateProfilePartial(
    userId: string,
    updates: Partial<User>
  ): Promise<{ success: boolean; error?: string }> {
    const client = this.getClient();
    if (!client) return { success: false, error: 'Supabase não conectado' };

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId || '');
    if (!isUuid) return { success: true };

    try {
      const payload: Record<string, any> = {};
      if (updates.name !== undefined) payload.nome = updates.name;
      if (updates.username !== undefined) payload.username = updates.username;
      if (updates.email !== undefined) payload.email = updates.email;
      if (updates.tipo !== undefined) payload.tipo = updates.tipo;
      if (updates.avatarUrl !== undefined) payload.avatar_url = updates.avatarUrl;
      else if (updates.avatarColor !== undefined) payload.avatar_url = updates.avatarColor;
      if (updates.workspaceId !== undefined) payload.workspace_id = updates.workspaceId;
      if (updates.tenantId !== undefined) payload.tenant_id = updates.tenantId;
      if (updates.companyId !== undefined) payload.company_id = updates.companyId;

      if (Object.keys(payload).length === 0) {
        return { success: true };
      }

      let currentPayload = { ...payload };
      let lastError: any = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        if (Object.keys(currentPayload).length === 0) return { success: true };
        const { error } = await client.from('profiles').update(currentPayload).eq('id', userId);
        if (!error) return { success: true };
        lastError = error;
        const badCol = this.extractUnknownColumn(error);
        if (badCol && badCol in currentPayload) {
          delete currentPayload[badCol];
          continue;
        }
        break;
      }

      if (lastError && !lastError.message?.includes('does not exist')) {
        console.warn('[SupabaseService] Erro ao atualizar perfil parcialmente:', lastError.message);
        return { success: false, error: lastError.message };
      }
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Erro ao atualizar perfil' };
    }
  }

  static async createProject(
    project: Project,
    fallbackWorkspace?: Workspace
  ): Promise<{ success: boolean; project?: Project; error?: string }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, error: 'Supabase não conectado' };
    }

    try {
      const resolvedTenantId =
        project.tenantId ||
        fallbackWorkspace?.tenantId ||
        fallbackWorkspace?.companyId ||
        undefined;

      const payload: Record<string, any> = {
        id: project.id,
        workspace_id: project.workspaceId,
        name: project.name,
        description: project.description || '',
        color: project.color || '#2563eb',
        icon: project.icon || 'folder',
        columns: Array.isArray(project.columns) ? project.columns : [],
        member_ids: Array.isArray(project.memberIds) ? project.memberIds : [],
        is_archived: Boolean(project.isArchived),
        created_at: project.createdAt || new Date().toISOString(),
        updated_at: project.updatedAt || project.createdAt || new Date().toISOString(),
        ...(resolvedTenantId ? { tenant_id: resolvedTenantId, company_id: resolvedTenantId } : {}),
      };

      const attemptUpsert = async (initialPayload: Record<string, any>) => {
        let currentPayload = { ...initialPayload };
        let lastError: any = null;
        for (let attempt = 0; attempt < 8; attempt++) {
          const { error } = await client.from('projects').upsert(currentPayload);
          if (!error) {
            return { ok: true, error: null, payload: currentPayload };
          }
          lastError = error;
          if (error.message?.includes('does not exist') && !this.extractUnknownColumn(error)) {
            return { ok: true, error: null, payload: currentPayload };
          }
          const badCol = this.extractUnknownColumn(error);
          if (badCol && badCol in currentPayload) {
            delete currentPayload[badCol];
            continue;
          }
          break;
        }
        return { ok: false, error: lastError, payload: currentPayload };
      };

      let result = await attemptUpsert(payload);

      // Auto-recuperação de Foreign Key (23503): se o workspace pai ainda não existe em public.workspaces, cria o workspace primeiro e reenvia o quadro
      if (
        !result.ok &&
        result.error &&
        (result.error.code === '23503' ||
          String(result.error.message || '').toLowerCase().includes('foreign key'))
      ) {
        const wsToEnsure: Workspace = fallbackWorkspace || {
          id: project.workspaceId,
          name: 'Workspace',
          slug: `workspace-${String(project.workspaceId || 'ws').slice(-6)}`,
          logoColor: '#173653',
          ownerId: (project.memberIds && project.memberIds[0]) || 'user-1',
          members: [],
          createdAt: project.createdAt || new Date().toISOString(),
          ...(resolvedTenantId ? { tenantId: resolvedTenantId, companyId: resolvedTenantId } : {}),
        };
        await this.createWorkspace(wsToEnsure).catch(() => {});
        result = await attemptUpsert(result.payload);
      }

      if (!result.ok && result.error) {
        console.warn('[SupabaseService] Erro ao gravar projeto:', result.error);
        return { success: false, error: result.error.message };
      }
      return {
        success: true,
        project: resolvedTenantId ? { ...project, tenantId: resolvedTenantId } : project,
      };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  }

  static async updateProject(
    projectId: string,
    updates: Partial<Project>,
    fallbackFullProject?: Project,
    fallbackWorkspace?: Workspace,
    options?: { expectedUpdatedAt?: string; expectedVersion?: number; baseProject?: Partial<Project> }
  ): Promise<{
    success: boolean;
    project?: Project;
    conflict?: boolean;
    conflictedFields?: string[];
    error?: string;
  }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, error: 'Supabase não conectado' };
    }

    try {
      const buildRowPayload = (patch: Partial<Project>, extraMeta?: { updatedAt?: string; version?: number }) => {
        const payload: Record<string, any> = {};
        if (patch.name !== undefined) payload.name = patch.name;
        if (patch.description !== undefined) payload.description = patch.description;
        if (patch.color !== undefined) payload.color = patch.color;
        if (patch.icon !== undefined) payload.icon = patch.icon;
        if (patch.columns !== undefined) payload.columns = dedupeColumnsById(patch.columns);
        if (patch.memberIds !== undefined) payload.member_ids = patch.memberIds;
        if (patch.isArchived !== undefined) payload.is_archived = patch.isArchived;
        if (extraMeta?.updatedAt) payload.updated_at = extraMeta.updatedAt;
        if (typeof extraMeta?.version === 'number') payload.version = extraMeta.version;
        return payload;
      };

      const runSafeProjectUpdate = async (
        rowPayload: Record<string, any>,
        guard?: { updatedAt?: string | null; version?: number }
      ): Promise<{ data: any; error: any; matched: boolean }> => {
        let currentPayload = { ...rowPayload };
        let useVersionGuard = typeof guard?.version === 'number';
        let useTimeGuard = !useVersionGuard && Boolean(guard?.updatedAt);
        let lastError: any = null;
        for (let attempt = 0; attempt < 8; attempt++) {
          const meaningful = Object.keys(currentPayload).filter(
            (k) => k !== 'updated_at' && k !== 'version'
          );
          if (meaningful.length === 0) {
            return { data: null, error: null, matched: true };
          }
          let query = client.from('projects').update(currentPayload).eq('id', projectId);
          if (useVersionGuard && typeof guard?.version === 'number') {
            query = query.eq('version', guard.version);
          } else if (useTimeGuard && guard?.updatedAt) {
            query = query.eq('updated_at', guard.updatedAt);
          }
          const { data, error } = await query.select('*');
          if (!error) {
            const matchedRow = Array.isArray(data) ? data[0] || null : data || null;
            return { data: matchedRow, error: null, matched: Boolean(matchedRow) };
          }
          lastError = error;
          const badCol = this.extractUnknownColumn(error);
          if (badCol === 'version' && useVersionGuard) {
            useVersionGuard = false;
            delete currentPayload.version;
            continue;
          }
          if (badCol === 'updated_at' && useTimeGuard) {
            useTimeGuard = false;
            delete currentPayload.updated_at;
            continue;
          }
          if (badCol && badCol in currentPayload) {
            delete currentPayload[badCol];
            continue;
          }
          break;
        }
        return { data: null, error: lastError, matched: false };
      };

      let effectiveUpdates: Partial<Project> = { ...updates };
      let conflictedFields: string[] = [];
      let conflictDetected = false;
      let expectedMs = options?.expectedUpdatedAt ? Date.parse(options.expectedUpdatedAt) : NaN;
      const expectedVersion = typeof options?.expectedVersion === 'number' ? options.expectedVersion : undefined;

      // Controle otimista por timestamp/versão com até 2 rodadas de reconciliação CAS
      for (let casAttempt = 0; casAttempt < 2; casAttempt++) {
        const sel = await client.from('projects').select('*').eq('id', projectId).maybeSingle();
        const serverRow: any = !sel.error ? sel.data : null;

        let nextUpdatedAt = new Date().toISOString();
        let nextVersion: number | undefined;

        if (serverRow) {
          const serverMs = serverRow.updated_at ? Date.parse(serverRow.updated_at) : NaN;
          const serverVer = typeof serverRow.version === 'number' ? serverRow.version : undefined;
          const isVersionConflict =
            expectedVersion !== undefined && serverVer !== undefined && serverVer > expectedVersion;
          const isTimeConflict =
            !Number.isNaN(expectedMs) && !Number.isNaN(serverMs) && serverMs > expectedMs + 50;

          if (isVersionConflict || isTimeConflict || casAttempt > 0) {
            const serverProject = this.mapRowToProject(serverRow);
            const reconciled = reconcileProjectUpdateWithServer(
              effectiveUpdates,
              serverProject,
              options?.baseProject
            );
            conflictedFields = Array.from(new Set([...conflictedFields, ...reconciled.conflictedFields]));
            conflictDetected = conflictedFields.length > 0;

            const safeKeys = Object.keys(reconciled.safeUpdatesToApply);
            if (safeKeys.length === 0) {
              return {
                success: true,
                project: serverProject,
                conflict: conflictDetected,
                conflictedFields,
              };
            }
            effectiveUpdates = reconciled.safeUpdatesToApply;
          }

          if (!Number.isNaN(serverMs)) {
            nextUpdatedAt = new Date(Math.max(Date.now(), serverMs + 1)).toISOString();
          }
          if (serverVer !== undefined) {
            nextVersion = serverVer + 1;
          }
        } else if (expectedVersion !== undefined) {
          nextVersion = expectedVersion + 1;
        }

        const rowPayload = buildRowPayload(effectiveUpdates, {
          updatedAt: nextUpdatedAt,
          version: nextVersion,
        });
        const meaningful = Object.keys(rowPayload).filter((k) => k !== 'updated_at' && k !== 'version');
        if (meaningful.length === 0) {
          return { success: true, conflict: conflictDetected, conflictedFields };
        }

        // Na primeira tentativa aplica guarda CAS (preferindo versão inteira); na rodada final já reconciliada grava sem guarda string de timestamptz para evitar falso-negativo de formatação do Postgres
        const casGuard =
          casAttempt === 0 && serverRow
            ? {
                version: typeof serverRow.version === 'number' ? serverRow.version : undefined,
                updatedAt: serverRow.updated_at || null,
              }
            : undefined;
        const { data, error, matched } = await runSafeProjectUpdate(rowPayload, casGuard);

        if (!error && matched) {
          const mapped = data ? this.mapRowToProject(data) : undefined;
          return {
            success: true,
            project: mapped,
            conflict: conflictDetected,
            conflictedFields,
          };
        }

        if (!error && !matched) {
          // Se usamos CAS guard e 0 linhas foram afetadas, outro usuário alterou no mesmo instante (ou precisão de timestamptz divergiu) -> re-lê e reconcilia!
          if (casGuard && casAttempt === 0) {
            expectedMs = 0;
            continue;
          }
          // Se o projeto ainda não existia no Supabase (0 linhas afetadas sem guarda), cria com o objeto completo
          if (fallbackFullProject) {
            const created = await this.createProject(fallbackFullProject, fallbackWorkspace);
            return { success: created.success, project: created.project, error: created.error };
          }
          return { success: true };
        }

        if (error && !error.message?.includes('does not exist')) {
          console.warn('[SupabaseService] Erro ao atualizar projeto:', error);
          if (fallbackFullProject) {
            const created = await this.createProject(fallbackFullProject, fallbackWorkspace);
            if (created.success) return { success: true, project: created.project };
          }
          return { success: false, error: error.message };
        }
        return { success: true };
      }

      return { success: true, conflict: conflictDetected, conflictedFields };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  }

  static async deleteProject(projectId: string): Promise<{ success: boolean; error?: string }> {
    const client = this.getClient();
    if (!client) return { success: false, error: 'Supabase não conectado' };

    try {
      // Limpa cards/tarefas vinculadas ao projeto
      await client.from('cards').delete().eq('project_id', projectId);
      await client.from('tasks').delete().eq('project_id', projectId);
      const { error } = await client.from('projects').delete().eq('id', projectId);
      if (error && !error.message?.includes('does not exist')) {
        console.warn('[SupabaseService] Erro ao excluir projeto no Supabase:', error);
        return { success: false, error: error.message };
      }
      return { success: true };
    } catch (err: any) {
      console.warn('[SupabaseService] Erro ao excluir projeto no Supabase:', err);
      return { success: false, error: err.message };
    }
  }

  static async createWorkspace(workspace: Workspace): Promise<{ success: boolean; workspace?: Workspace; error?: string }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, error: 'Supabase não conectado' };
    }

    try {
      const targetCompId = workspace.companyId || (workspace as any).tenantId || workspace.id;
      const baseSlug = (workspace.slug || workspace.name || 'workspace')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'workspace';
      const safeSlug = `${baseSlug}-${workspace.id.slice(-5)}`;

      // 1. Garante que o Tenant / Empresa existe na tabela tenants SEM sobrescrever empresa já existente
      try {
        const { data: existingTenant } = await client
          .from('tenants')
          .select('id')
          .eq('id', targetCompId)
          .maybeSingle();

        if (!existingTenant) {
          const { error: tErr } = await client.from('tenants').upsert({
            id: targetCompId,
            name: workspace.name,
            owner_id: workspace.ownerId,
            owner_name: workspace.name,
            owner_email: 'contato@operatask.com',
            primary_workspace_id: workspace.id,
            status: workspace.clientStatus || 'active',
            plan: workspace.clientPlan || 'profissional',
            payment_status: 'paid',
            updated_at: new Date().toISOString(),
          });
          if (tErr) {
            console.warn('[SupabaseService] Aviso ao criar tenant para workspace:', tErr.message);
          }
        }
      } catch (tErr) {
        console.warn('[SupabaseService] Aviso ao garantir tenant para workspace:', tErr);
      }

      // 2. Monta payload do Workspace gravando tanto tenant_id quanto company_id com fallbacks progressivos
      const buildWsPayload = (
        includeCompanyId: boolean,
        includeTenantId: boolean,
        slugVal: string,
        minimal = false,
        includeOrder = true
      ): any => {
        if (minimal) {
          return {
            id: workspace.id,
            name: workspace.name,
            slug: slugVal,
            owner_id: workspace.ownerId,
            created_at: workspace.createdAt || new Date().toISOString(),
          };
        }
        const payload: any = {
          id: workspace.id,
          name: workspace.name,
          slug: slugVal,
          description: workspace.description || '',
          logo_color: workspace.logoColor || '#173653',
          owner_id: workspace.ownerId,
          created_at: workspace.createdAt || new Date().toISOString(),
        };
        if (includeOrder && typeof workspace.orderIndex === 'number') {
          payload.order_index = workspace.orderIndex;
        }
        if (includeTenantId) payload.tenant_id = targetCompId;
        if (includeCompanyId) payload.company_id = targetCompId;
        return payload;
      };

      let currentSlug = safeSlug;
      let wsResult = await client.from('workspaces').upsert(buildWsPayload(true, true, currentSlug));

      if (wsResult.error && wsResult.error.message?.includes('order_index')) {
        wsResult = await client.from('workspaces').upsert(buildWsPayload(true, true, currentSlug, false, false));
      }

      if (wsResult.error && wsResult.error.message?.includes('company_id')) {
        wsResult = await client.from('workspaces').upsert(buildWsPayload(false, true, currentSlug, false, false));
      }

      if (
        wsResult.error &&
        (wsResult.error.message?.includes('tenant_id') ||
          wsResult.error.message?.includes('foreign key') ||
          wsResult.error.code === '23503')
      ) {
        wsResult = await client.from('workspaces').upsert(buildWsPayload(false, false, currentSlug, false, false));
      }

      if (wsResult.error && (wsResult.error.code === '23505' || wsResult.error.message?.includes('slug'))) {
        currentSlug = `${baseSlug}-${Date.now().toString(36)}`;
        wsResult = await client.from('workspaces').upsert(buildWsPayload(false, false, currentSlug, false, false));
      }

      if (wsResult.error && wsResult.error.message?.includes('column')) {
        wsResult = await client.from('workspaces').upsert(buildWsPayload(false, false, currentSlug, true, false));
      }

      if (wsResult.error && !wsResult.error.message?.includes('does not exist')) {
        console.error('[SupabaseService] Erro ao persistir workspace no Supabase:', wsResult.error);
        return { success: false, workspace, error: wsResult.error.message };
      }

      // 3. VINCULAÇÃO AUTOMÁTICA OBRIGATÓRIA NO CADASTRO/CRIAÇÃO:
      // O criador (ownerId) e todos os membros são obrigatoriamente vinculados na tabela workspace_members
      const membersToUpsert: Array<{ workspace_id: string; user_id: string; role: string; joined_at: string }> = [];

      if (workspace.ownerId) {
        membersToUpsert.push({
          workspace_id: workspace.id,
          user_id: workspace.ownerId,
          role: 'owner',
          joined_at: workspace.createdAt || new Date().toISOString(),
        });
      }

      if (Array.isArray(workspace.members)) {
        workspace.members.forEach((m) => {
          if (m.userId && !membersToUpsert.some((x) => x.user_id === m.userId)) {
            membersToUpsert.push({
              workspace_id: workspace.id,
              user_id: m.userId,
              role: m.role || 'membro',
              joined_at: m.joinedAt || new Date().toISOString(),
            });
          }
        });
      }

      if (membersToUpsert.length > 0) {
        const { error: mError } = await client
          .from('workspace_members')
          .upsert(membersToUpsert, { onConflict: 'workspace_id,user_id' });
        if (mError && !mError.message?.includes('does not exist')) {
          console.warn('[SupabaseService] Erro no upsert em lote de workspace_members, tentando individualmente:', mError.message);
          for (const memberRow of membersToUpsert) {
            try {
              await client.from('workspace_members').upsert(memberRow, { onConflict: 'workspace_id,user_id' });
            } catch {}
          }
        }
      }

      // 4. Atualiza perfil do criador/dono com o ID do workspace e da empresa (apenas se ownerId for UUID válido)
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        workspace.ownerId || ''
      );
      if (isUuid) {
        try {
          await client
            .from('profiles')
            .update({
              workspace_id: workspace.id,
              tenant_id: targetCompId,
              company_id: targetCompId,
            })
            .eq('id', workspace.ownerId);
        } catch {}
      }

      return { success: true, workspace: { ...workspace, slug: currentSlug } };
    } catch (err: any) {
      console.error('[SupabaseService] Falha ao criar workspace no Supabase:', err);
      return { success: false, error: err.message };
    }
  }

  static async updateWorkspace(
    workspaceId: string,
    updates: Partial<Workspace>
  ): Promise<{ success: boolean; error?: string }> {
    const client = this.getClient();
    if (!client) return { success: false, error: 'Supabase não conectado' };

    try {
      const payload: any = {};
      if (updates.name !== undefined) payload.name = updates.name;
      if (updates.slug !== undefined) payload.slug = updates.slug;
      if (updates.description !== undefined) payload.description = updates.description;
      if (updates.logoColor !== undefined) payload.logo_color = updates.logoColor;
      if (typeof updates.orderIndex === 'number') payload.order_index = updates.orderIndex;

      if (Object.keys(payload).length === 0) {
        return { success: true };
      }

      let { error } = await client.from('workspaces').update(payload).eq('id', workspaceId);

      if (error && (error.message?.includes('order_index') || error.message?.includes('column'))) {
        const { order_index: _ignored, ...withoutOrder } = payload;
        if (Object.keys(withoutOrder).length > 0) {
          const retry = await client.from('workspaces').update(withoutOrder).eq('id', workspaceId);
          error = retry.error;
        } else {
          error = null;
        }
      }

      if (error && !error.message?.includes('does not exist')) {
        console.warn('[SupabaseService] Erro ao atualizar workspace:', error);
        return { success: false, error: error.message };
      }

      return { success: true };
    } catch (err: any) {
      console.warn('[SupabaseService] Erro ao atualizar workspace no Supabase:', err);
      return { success: false, error: err.message };
    }
  }

  static async updateWorkspacesOrder(
    items: Array<{ id: string; orderIndex: number }>
  ): Promise<{ success: boolean; error?: string }> {
    const client = this.getClient();
    if (!client) return { success: false, error: 'Supabase não conectado' };

    try {
      for (const item of items) {
        const { error } = await client
          .from('workspaces')
          .update({ order_index: item.orderIndex })
          .eq('id', item.id);
        if (error && error.message?.includes('order_index')) {
          // Coluna ainda não existe no Supabase do projeto; ordem permanece persistida localmente e no servidor /api/sync/state
          return { success: true };
        }
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  static async deleteWorkspace(workspaceId: string): Promise<{ success: boolean; error?: string }> {
    const client = this.getClient();
    if (!client) return { success: false, error: 'Supabase não conectado' };

    try {
      // Limpeza em cascata no banco de dados para evitar registros órfãos
      await client.from('cards').delete().eq('workspace_id', workspaceId);
      await client.from('tasks').delete().eq('workspace_id', workspaceId);
      await client.from('fichas_tecnicas').delete().eq('workspace_id', workspaceId);
      await client.from('projects').delete().eq('workspace_id', workspaceId);
      await client.from('workspace_members').delete().eq('workspace_id', workspaceId);
      await client.from('workspaces').delete().eq('id', workspaceId);
      return { success: true };
    } catch (err: any) {
      console.warn('[SupabaseService] Erro ao excluir workspace no Supabase:', err);
      return { success: false, error: err.message };
    }
  }

  static async upsertWorkspaceMember(workspaceId: string, userId: string, role: string): Promise<boolean> {
    const client = this.getClient();
    if (!client) return false;
    try {
      const payload = {
        workspace_id: workspaceId,
        user_id: userId,
        role: role,
        joined_at: new Date().toISOString(),
      };
      const { error } = await client
        .from('workspace_members')
        .upsert(payload, { onConflict: 'workspace_id,user_id' });

      if (error) {
        console.warn('[SupabaseService] Aviso upsert workspace_members, tentando select+update/insert:', error.message);
        const { data: existing } = await client
          .from('workspace_members')
          .select('workspace_id, user_id')
          .eq('workspace_id', workspaceId)
          .eq('user_id', userId)
          .maybeSingle();

        if (existing) {
          const { error: updErr } = await client
            .from('workspace_members')
            .update({ role })
            .eq('workspace_id', workspaceId)
            .eq('user_id', userId);
          return !updErr;
        } else {
          const { error: insErr } = await client.from('workspace_members').insert(payload);
          return !insErr;
        }
      }
      return true;
    } catch (e) {
      console.warn('[SupabaseService] Erro ao sincronizar membro:', e);
      return false;
    }
  }

  static async removeWorkspaceMember(workspaceId: string, userId: string): Promise<boolean> {
    const client = this.getClient();
    if (!client) return false;
    try {
      await client.from('workspace_members').delete().match({
        workspace_id: workspaceId,
        user_id: userId,
      });
      return true;
    } catch (e) {
      console.warn('[SupabaseService] Erro ao remover membro:', e);
      return false;
    }
  }

  // ==========================================================================
  // Sincronizar todos os dados para o Supabase (Push)
  // ==========================================================================
  static async syncAllToCloud(data: {
    workspaces: Workspace[];
    projects: Project[];
    tasks: Task[];
    users: User[];
    tags: Tag[];
    activities: WorkspaceActivity[];
    notifications: Notification[];
  }): Promise<{ success: boolean; error?: string }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, error: 'Supabase não está configurado ou habilitado.' };
    }

    try {
      // 1. Workspaces
      if (data.workspaces.length > 0) {
        const wsPayload = data.workspaces.map((w, idx) => {
          const targetCompId = w.companyId || (w as any).tenantId || w.id;
          return {
            id: w.id,
            name: w.name,
            slug: w.slug || w.name.toLowerCase().replace(/\s+/g, '-'),
            description: w.description || '',
            logo_color: w.logoColor || '#173653',
            owner_id: w.ownerId,
            tenant_id: targetCompId,
            company_id: targetCompId,
            order_index: typeof w.orderIndex === 'number' ? w.orderIndex : idx,
            created_at: w.createdAt || new Date().toISOString(),
          };
        });

        let wsErr = (await client.from('workspaces').upsert(wsPayload)).error;
        if (wsErr && wsErr.message?.includes('order_index')) {
          const withoutOrder = wsPayload.map(({ order_index, ...rest }: any) => rest);
          wsErr = (await client.from('workspaces').upsert(withoutOrder)).error;
        }
        if (wsErr && wsErr.message?.includes('company_id')) {
          const fallbackWsPayload = wsPayload.map(({ company_id, order_index, ...rest }: any) => rest);
          wsErr = (await client.from('workspaces').upsert(fallbackWsPayload)).error;
        }
        if (wsErr && (wsErr.message?.includes('tenant_id') || wsErr.message?.includes('foreign key') || wsErr.code === '23503')) {
          const minimalPayload = wsPayload.map(({ company_id, tenant_id, order_index, ...rest }: any) => rest);
          wsErr = (await client.from('workspaces').upsert(minimalPayload)).error;
        }
        if (wsErr && !wsErr.message?.includes('does not exist')) {
          console.warn('Erro ao sincronizar workspaces no Supabase:', wsErr);
        }

        // Sincroniza workspace_members garantindo que o ownerId esteja presente
        for (const w of data.workspaces) {
          const membersList: Array<{ workspace_id: string; user_id: string; role: string; joined_at: string }> = [];
          if (w.ownerId) {
            membersList.push({
              workspace_id: w.id,
              user_id: w.ownerId,
              role: 'owner',
              joined_at: w.createdAt || new Date().toISOString(),
            });
          }
          if (Array.isArray(w.members)) {
            w.members.forEach((m) => {
              if (m.userId && !membersList.some((x) => x.user_id === m.userId)) {
                membersList.push({
                  workspace_id: w.id,
                  user_id: m.userId,
                  role: m.role || 'membro',
                  joined_at: m.joinedAt || new Date().toISOString(),
                });
              }
            });
          }
          if (membersList.length > 0) {
            await client.from('workspace_members').upsert(membersList, { onConflict: 'workspace_id,user_id' });
          }
        }
      }

      // 2. Projetos (com retry resiliente para colunas opcionais e inclusão de tenant_id)
      if (data.projects.length > 0) {
        const wsTenantMap = new Map<string, string>();
        data.workspaces.forEach((w) => {
          const tid = w.tenantId || w.companyId;
          if (w.id && tid) wsTenantMap.set(w.id, tid);
        });

        let projPayload: Record<string, any>[] = data.projects.map((p) => {
          const tid = p.tenantId || wsTenantMap.get(p.workspaceId);
          return {
            id: p.id,
            workspace_id: p.workspaceId,
            name: p.name,
            description: p.description || '',
            color: p.color,
            icon: p.icon,
            columns: Array.isArray(p.columns) ? p.columns : [],
            member_ids: Array.isArray(p.memberIds) ? p.memberIds : [],
            is_archived: Boolean(p.isArchived),
            created_at: p.createdAt,
            ...(tid ? { tenant_id: tid, company_id: tid } : {}),
          };
        });
        for (let attempt = 0; attempt < 8; attempt++) {
          const { error: pErr } = await client.from('projects').upsert(projPayload);
          if (!pErr) break;
          const badCol = this.extractUnknownColumn(pErr);
          if (badCol && projPayload.some((r) => badCol in r)) {
            projPayload = projPayload.map((r) => {
              const clone = { ...r };
              delete clone[badCol];
              return clone;
            });
            continue;
          }
          if (!pErr.message?.includes('does not exist')) {
            console.warn('Erro ao sincronizar projetos no Supabase:', pErr);
          }
          break;
        }
      }

      // 3. Tarefas / Cards (Grava em cards e tasks)
      if (data.tasks.length > 0) {
        const cardsPayload = data.tasks.map((t) => this.mapTaskToRow(t));
        try {
          await this.safeUpsertCards('cards', cardsPayload);
        } catch {}
        try {
          await this.safeUpsertCards('tasks', cardsPayload);
        } catch {}
      }

      // 4. Tags
      if (data.tags.length > 0) {
        try {
          await client.from('tags').upsert(data.tags);
        } catch {}
      }

      // Atualiza timestamp de sincronização
      const cfg = this.getConfig();
      cfg.lastSyncedAt = new Date().toISOString();
      this.saveConfig(cfg);

      return { success: true };
    } catch (err: any) {
      console.error('Falha geral na sincronização com Supabase:', err);
      return { success: false, error: err.message };
    }
  }

  private static extractUnknownColumn(err: any): string | null {
    const msg = String(err?.message || err?.details || '');
    const m1 = msg.match(/column\s+["']?([a-zA-Z0-9_]+)["']?\s+(?:of relation|does not exist)/i);
    if (m1?.[1]) return m1[1];
    const m2 = msg.match(/Could not find the ['"]([a-zA-Z0-9_]+)['"] column/i);
    if (m2?.[1]) return m2[1];
    return null;
  }

  private static async safeUpsertCards(
    table: 'cards' | 'tasks',
    rows: any[],
    returningSingle = false
  ): Promise<{ data: any; error: any }> {
    const client = this.getClient();
    if (!client) return { data: null, error: { message: 'Supabase não configurado' } };

    let currentRows = rows.map((r) => ({ ...r }));
    const optionalCols = [
      'frame_color',
      'ficha_tecnica',
      'production_records',
      'spreadsheet',
      'is_in_stock',
      'stocked_at',
      'stocked_by_user_id',
      'stocked_by_user_name',
      'archived_at',
      'completed_at',
      'order_index',
      'activities',
      'version',
      'tenant_id',
      'company_id',
    ];

    for (let attempt = 0; attempt < optionalCols.length + 2; attempt++) {
      const payload = returningSingle ? currentRows[0] : currentRows;
      const query = returningSingle
        ? client.from(table).upsert(payload).select().maybeSingle()
        : client.from(table).upsert(payload);
      const { data, error } = await query;
      if (!error) return { data, error: null };

      const badCol = this.extractUnknownColumn(error);
      if (badCol && currentRows.some((r) => badCol in r)) {
        currentRows = currentRows.map((r) => {
          const clone = { ...r };
          delete clone[badCol];
          return clone;
        });
        continue;
      }
      return { data, error };
    }
    return { data: null, error: { message: 'Falha ao persistir card no Supabase.' } };
  }

  // ==========================================================================
  // Mapeadores entre Modelo da Aplicação (Task) e Tabelas Supabase (cards / tasks)
  // ==========================================================================
  static mapRowToTask(row: any): Task {
    const parseJsonField = (val: any, fallback: any) => {
      if (Array.isArray(val)) return val;
      if (typeof val === 'string') {
        try { return JSON.parse(val); } catch { return fallback; }
      }
      return fallback;
    };

    return {
      id: String(row.id),
      workspaceId: row.workspace_id || 'ws-principal',
      projectId: row.project_id || 'proj-1',
      columnId: row.column_id || 'col-1',
      title: row.title || 'Sem título',
      description: row.description || '',
      priority: (row.priority as Priority) || 'none',
      assigneeIds: parseJsonField(row.assignee_ids, []),
      dueDate: row.due_date || '',
      tags: parseJsonField(row.tags, []),
      checklist: parseJsonField(row.checklist, []),
      comments: parseJsonField(row.comments, []),
      activities: parseJsonField(row.activities, []),
      attachments: parseJsonField(row.attachments, []).map((att: any) => {
        if (!att || typeof att !== 'object') return att;
        const mime = String(att.type || '').toLowerCase();
        const nameLower = String(att.name || '').toLowerCase();
        const urlLower = String(att.url || '').toLowerCase();
        const inferredCategory =
          att.mediaCategory ||
          (mime.startsWith('image/') ||
          urlLower.startsWith('data:image/') ||
          /\.(jpg|jpeg|png|webp|gif|heic|heif|avif)(\?|$)/.test(nameLower) ||
          /\.(jpg|jpeg|png|webp|gif|heic|heif|avif)(\?|$)/.test(urlLower)
            ? 'image'
            : mime.startsWith('video/') || /\.(mp4|mov|webm)(\?|$)/.test(nameLower)
            ? 'video'
            : mime.startsWith('audio/') || /\.(mp3|wav|m4a|ogg)(\?|$)/.test(nameLower)
            ? 'audio'
            : 'document');
        return {
          ...att,
          mediaCategory: inferredCategory,
        };
      }),
      fichaTecnica: row.ficha_tecnica ? (typeof row.ficha_tecnica === 'string' ? JSON.parse(row.ficha_tecnica) : row.ficha_tecnica) : null,
      productionRecords: parseJsonField(row.production_records, []),
      spreadsheet: row.spreadsheet
        ? typeof row.spreadsheet === 'string'
          ? (() => {
              try {
                return JSON.parse(row.spreadsheet);
              } catch {
                return null;
              }
            })()
          : row.spreadsheet
        : null,
      isCompleted: Boolean(row.is_completed),
      completedAt: row.completed_at || null,
      isInStock: Boolean(row.is_in_stock),
      stockedAt: row.stocked_at || null,
      stockedByUserId: row.stocked_by_user_id || undefined,
      stockedByUserName: row.stocked_by_user_name || undefined,
      isArchived: Boolean(row.is_archived),
      archivedAt: row.archived_at || null,
      order: typeof row.order_index === 'number' ? row.order_index : (row.order ?? 0),
      frameColor: row.frame_color || '',
      createdAt: row.created_at || new Date().toISOString(),
      updatedAt: row.updated_at || new Date().toISOString(),
      version: typeof row.version === 'number' ? row.version : undefined,
    };
  }

  static mapTaskToRow(task: Partial<Task>, tenantId?: string): any {
    const row: any = {};
    if (task.id !== undefined) row.id = task.id;
    if (task.workspaceId !== undefined) row.workspace_id = task.workspaceId;
    if (task.projectId !== undefined) row.project_id = task.projectId;
    if (task.columnId !== undefined) row.column_id = task.columnId;
    if (task.title !== undefined) row.title = task.title;
    if (task.description !== undefined) row.description = task.description;
    if (task.priority !== undefined) row.priority = task.priority;
    if (task.assigneeIds !== undefined) row.assignee_ids = task.assigneeIds;
    if (task.dueDate !== undefined) row.due_date = task.dueDate;
    if (task.tags !== undefined) row.tags = task.tags;
    if (task.checklist !== undefined) row.checklist = task.checklist;
    if (task.comments !== undefined) row.comments = task.comments;
    if (task.activities !== undefined) row.activities = task.activities;
    if (task.attachments !== undefined) row.attachments = task.attachments;
    if (task.fichaTecnica !== undefined) row.ficha_tecnica = task.fichaTecnica;
    if (task.productionRecords !== undefined) row.production_records = task.productionRecords;
    if (task.spreadsheet !== undefined) row.spreadsheet = task.spreadsheet;
    if (task.isCompleted !== undefined) row.is_completed = Boolean(task.isCompleted);
    if (task.completedAt !== undefined) row.completed_at = task.completedAt;
    if (task.isInStock !== undefined) row.is_in_stock = Boolean(task.isInStock);
    if (task.stockedAt !== undefined) row.stocked_at = task.stockedAt;
    if (task.stockedByUserId !== undefined) row.stocked_by_user_id = task.stockedByUserId;
    if (task.stockedByUserName !== undefined) row.stocked_by_user_name = task.stockedByUserName;
    if (task.isArchived !== undefined) row.is_archived = Boolean(task.isArchived);
    if (task.archivedAt !== undefined) row.archived_at = task.archivedAt;
    if (task.order !== undefined) row.order_index = task.order;
    if (task.frameColor !== undefined) row.frame_color = task.frameColor;
    if (task.createdAt !== undefined) row.created_at = task.createdAt;
    if (typeof task.version === 'number') row.version = task.version;
    if (tenantId) row.tenant_id = tenantId;
    row.updated_at = task.updatedAt || new Date().toISOString();
    return row;
  }

  // ==========================================================================
  // CRUD COMPLETO E ASSÍNCRONO DE TAREFAS NO SUPABASE
  // ==========================================================================

  /**
   * Listar tarefas diretamente da nuvem do Supabase (R do CRUD)
   */
  static async fetchTasks(workspaceId?: string, projectId?: string): Promise<{ success: boolean; tasks: Task[]; error?: string }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, tasks: [], error: 'Supabase não está configurado ou habilitado.' };
    }

    try {
      const pageSize = 1000;
      const fetchAllTaskPages = async (
        table: 'cards' | 'tasks',
        useOrder: boolean
      ): Promise<{ data: any[]; error: any }> => {
        const allRows: any[] = [];
        for (let page = 0; page < 50; page++) {
          const from = page * pageSize;
          const to = from + pageSize - 1;
          let q = client.from(table).select('*');
          if (workspaceId) q = q.eq('workspace_id', workspaceId);
          if (projectId && projectId !== 'all') q = q.eq('project_id', projectId);
          if (useOrder) q = q.order('order_index', { ascending: true });
          const { data: pageData, error: pageErr } = await q.range(from, to);
          if (pageErr) return { data: allRows, error: pageErr };
          if (!Array.isArray(pageData) || pageData.length === 0) break;
          allRows.push(...pageData);
          if (pageData.length < pageSize) break;
        }
        return { data: allRows, error: null };
      };

      // 1. Tenta buscar na tabela 'cards' sem limite de 1000 registros
      let { data, error } = await fetchAllTaskPages('cards', true);

      // Se der erro em order_index, tenta sem ordenação específica
      if (error && error.message?.includes('order_index')) {
        const retryRes = await fetchAllTaskPages('cards', false);
        data = retryRes.data;
        error = retryRes.error;
      }

      // Se a tabela 'cards' não existir ou der erro de tabela, tenta a tabela 'tasks'
      if (error && (error.code === '42P01' || error.message?.includes('does not exist'))) {
        const fallbackRes = await fetchAllTaskPages('tasks', true);
        data = fallbackRes.data;
        error = fallbackRes.error;
        if (error && error.message?.includes('order_index')) {
          const retryFallback = await fetchAllTaskPages('tasks', false);
          data = retryFallback.data;
          error = retryFallback.error;
        }
      }

      if (error) {
        console.warn('[Supabase CRUD] Erro ao listar tarefas:', error.message);
        return { success: false, tasks: [], error: error.message };
      }

      const tasks = Array.isArray(data) ? data.map(this.mapRowToTask) : [];
      return { success: true, tasks };
    } catch (err: any) {
      console.error('[Supabase CRUD] Exceção ao listar tarefas:', err);
      return { success: false, tasks: [], error: err.message };
    }
  }

  /**
   * Criar uma nova tarefa no Supabase (C do CRUD)
   * Com auto-recuperação de FK (23503) caso o quadro pai ainda não tenha sido gravado no banco.
   */
  static async createTask(
    task: Task,
    fallbackProject?: Project,
    fallbackWorkspace?: Workspace
  ): Promise<{ success: boolean; task?: Task; error?: string }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, error: 'Supabase não está configurado.' };
    }

    try {
      const resolvedTenantId =
        fallbackProject?.tenantId ||
        fallbackWorkspace?.tenantId ||
        fallbackWorkspace?.companyId ||
        undefined;
      const row = this.mapTaskToRow(task, resolvedTenantId);

      // Upsert resiliente na tabela 'cards'
      let { data, error } = await this.safeUpsertCards('cards', [row], true);

      // Auto-recuperação de FK (23503): garante que o projeto pai existe antes de reenviar o card
      if (
        error &&
        fallbackProject &&
        (error.code === '23503' || String(error.message || '').toLowerCase().includes('foreign key'))
      ) {
        await this.createProject(fallbackProject, fallbackWorkspace).catch(() => {});
        const retryRes = await this.safeUpsertCards('cards', [row], true);
        data = retryRes.data;
        error = retryRes.error;
      }

      // Fallback para 'tasks' se 'cards' não existir
      if (error && (error.code === '42P01' || error.message?.includes('does not exist'))) {
        const fallback = await this.safeUpsertCards('tasks', [row], true);
        data = fallback.data;
        error = fallback.error;
      } else if (!error) {
        // Tenta espelhar de forma silenciosa para 'tasks'
        this.safeUpsertCards('tasks', [row], false).catch(() => {});
      }

      if (error) {
        console.warn('[Supabase CRUD] Erro ao criar tarefa:', error.message);
        return { success: false, error: error.message };
      }

      const created = data ? this.mapRowToTask(data) : task;
      return { success: true, task: created };
    } catch (err: any) {
      console.error('[Supabase CRUD] Exceção ao criar tarefa:', err);
      return { success: false, error: err.message };
    }
  }

  /**
   * Criar lote de tarefas em lotes compactos (chunking) no Supabase
   * (usado ao duplicar quadros ou colunas com todos os cards).
   * Inclui auto-recuperação de FK com workspace pai e fallback individual por card.
   */
  static async createTasksBatch(
    tasks: Task[],
    fallbackProject?: Project,
    fallbackWorkspace?: Workspace
  ): Promise<{ success: boolean; tasks: Task[]; failedTasks?: Task[]; error?: string }> {
    if (!Array.isArray(tasks) || tasks.length === 0) {
      return { success: true, tasks: [], failedTasks: [] };
    }

    const client = this.getClient();
    if (!client) {
      return { success: false, tasks: [], failedTasks: tasks, error: 'Supabase não está configurado.' };
    }

    try {
      const resolvedTenantId =
        fallbackProject?.tenantId ||
        fallbackWorkspace?.tenantId ||
        fallbackWorkspace?.companyId ||
        undefined;

      const chunkSize = 10;
      const saved: Task[] = [];
      const failed: Task[] = [];
      let lastErrorMsg: string | undefined;
      let ensuredProjectOnce = false;

      for (let i = 0; i < tasks.length; i += chunkSize) {
        const chunk = tasks.slice(i, i + chunkSize);
        const rows = chunk.map((t) => this.mapTaskToRow(t, resolvedTenantId));
        let { error } = await this.safeUpsertCards('cards', rows, false);

        // Se houve erro de Foreign Key (23503), garante que o projeto + workspace pai existem no Supabase e tenta novamente
        if (
          error &&
          fallbackProject &&
          !ensuredProjectOnce &&
          (error.code === '23503' || String(error.message || '').toLowerCase().includes('foreign key'))
        ) {
          ensuredProjectOnce = true;
          await this.createProject(fallbackProject, fallbackWorkspace).catch(() => {});
          const retryRes = await this.safeUpsertCards('cards', rows, false);
          error = retryRes.error;
        }

        if (error && (error.code === '42P01' || error.message?.includes('does not exist'))) {
          const fallback = await this.safeUpsertCards('tasks', rows, false);
          error = fallback.error;
        } else if (!error) {
          // Espelha silenciosamente para 'tasks'
          this.safeUpsertCards('tasks', rows, false).catch(() => {});
        }

        if (!error) {
          saved.push(...chunk);
          continue;
        }

        lastErrorMsg = error.message;
        console.warn('[Supabase CRUD] Lote falhou, tentando persistência individual:', error.message);
        for (const task of chunk) {
          const res = await this.createTask(task, fallbackProject, fallbackWorkspace).catch(() => ({
            success: false,
            task: undefined,
          }));
          if (res.success && res.task) {
            saved.push(res.task);
          } else {
            failed.push(task);
          }
        }
      }

      return {
        success: failed.length === 0 && saved.length > 0,
        tasks: saved,
        failedTasks: failed,
        error: failed.length === 0 ? undefined : lastErrorMsg,
      };
    } catch (err: any) {
      console.error('[Supabase CRUD] Exceção ao criar lote de tarefas:', err);
      return { success: false, tasks: [], failedTasks: tasks, error: err.message };
    }
  }

  /**
   * Atualizar uma tarefa existente no Supabase (U do CRUD) enviando EXCLUSIVAMENTE
   * os campos alterados e protegendo contra sobrescritas por timestamp/versão (`updated_at` / `version`)
   * com bloqueio otimista (CAS) e retentativa automática de reconciliação campo a campo.
   */
  static async updateTask(
    taskId: string,
    updates: Partial<Task>,
    options?: { expectedUpdatedAt?: string; expectedVersion?: number; baseTask?: Partial<Task> }
  ): Promise<{
    success: boolean;
    task?: Task;
    conflict?: boolean;
    conflictedFields?: string[];
    error?: string;
  }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, error: 'Supabase não está configurado.' };
    }

    try {
      const runSafeUpdate = async (
        table: 'cards' | 'tasks',
        rowPayload: Record<string, any>,
        guard?: { updatedAt?: string | null; version?: number }
      ): Promise<{ data: any; error: any }> => {
        let currentUpdates = { ...rowPayload };
        let useVersionGuard = typeof guard?.version === 'number';
        let useTimeGuard = !useVersionGuard && Boolean(guard?.updatedAt);
        for (let attempt = 0; attempt < 12; attempt++) {
          const meaningful = Object.keys(currentUpdates).filter(
            (k) => k !== 'updated_at' && k !== 'version'
          );
          if (meaningful.length === 0) {
            return { data: null, error: null };
          }
          let query = client.from(table).update(currentUpdates).eq('id', taskId);
          if (useVersionGuard && typeof guard?.version === 'number') {
            query = query.eq('version', guard.version);
          } else if (useTimeGuard && guard?.updatedAt) {
            query = query.eq('updated_at', guard.updatedAt);
          }
          const res = await query.select().maybeSingle();
          if (!res.error) return res;

          const badCol = this.extractUnknownColumn(res.error);
          if (badCol === 'version' && useVersionGuard) {
            useVersionGuard = false;
            delete currentUpdates.version;
            continue;
          }
          if (badCol === 'updated_at' && useTimeGuard) {
            useTimeGuard = false;
            delete currentUpdates.updated_at;
            continue;
          }
          if (badCol && badCol in currentUpdates) {
            delete currentUpdates[badCol];
            continue;
          }
          return res;
        }
        return { data: null, error: { message: 'Falha ao atualizar card no Supabase.' } };
      };

      const fetchServerRow = async (): Promise<{ row: any | null; table: 'cards' | 'tasks' }> => {
        const res = await client.from('cards').select('*').eq('id', taskId).maybeSingle();
        if (!res.error) return { row: res.data || null, table: 'cards' };
        if (res.error.code === '42P01' || res.error.message?.includes('does not exist')) {
          const fallback = await client.from('tasks').select('*').eq('id', taskId).maybeSingle();
          return { row: fallback.data || null, table: 'tasks' };
        }
        return { row: null, table: 'cards' };
      };

      let effectiveUpdates: Partial<Task> = { ...updates };
      let conflictedFields: string[] = [];
      let conflictDetected = false;
      let targetTable: 'cards' | 'tasks' = 'cards';
      let expectedMs = options?.expectedUpdatedAt ? Date.parse(options.expectedUpdatedAt) : NaN;
      const expectedVersion =
        typeof options?.expectedVersion === 'number' ? options.expectedVersion : undefined;

      // Bloqueio otimista (CAS) com até 3 tentativas: garante que duas edições simultâneas
      // nunca se sobrescrevam silenciosamente e que divergências de formatação de timestamptz nunca descartem edições válidas.
      for (let casAttempt = 0; casAttempt < 3; casAttempt++) {
        const fetched = await fetchServerRow();
        const serverRow = fetched.row;
        targetTable = fetched.table;

        if (serverRow) {
          const serverMs = serverRow.updated_at ? Date.parse(serverRow.updated_at) : NaN;
          const serverVer = typeof serverRow.version === 'number' ? serverRow.version : undefined;
          const isVersionConflict =
            expectedVersion !== undefined && serverVer !== undefined && serverVer > expectedVersion;
          const isTimeConflict =
            !Number.isNaN(expectedMs) && !Number.isNaN(serverMs) && serverMs > expectedMs + 50;

          if (isVersionConflict || isTimeConflict || casAttempt > 0) {
            const serverTask = this.mapRowToTask(serverRow);
            const reconciled = reconcileTaskUpdateWithServer(
              effectiveUpdates,
              serverTask,
              options?.baseTask
            );
            conflictedFields = Array.from(new Set([...conflictedFields, ...reconciled.conflictedFields]));
            conflictDetected = conflictedFields.length > 0;

            const safeKeys = Object.keys(reconciled.safeUpdatesToApply);
            if (safeKeys.length === 0) {
              // Todos os campos alterados localmente colidiram com edições mais recentes no servidor:
              // não sobrescreve o servidor e retorna a versão autoritativa mais nova.
              return {
                success: true,
                task: serverTask,
                conflict: conflictDetected,
                conflictedFields,
              };
            }

            effectiveUpdates = {
              ...reconciled.safeUpdatesToApply,
              updatedAt: new Date(
                Math.max(Date.now(), !Number.isNaN(serverMs) ? serverMs + 1 : 0)
              ).toISOString(),
              ...(serverVer !== undefined ? { version: serverVer + 1 } : {}),
            };
          } else {
            effectiveUpdates = {
              ...effectiveUpdates,
              updatedAt: new Date(
                Math.max(
                  Date.now(),
                  effectiveUpdates.updatedAt ? Date.parse(effectiveUpdates.updatedAt) || 0 : 0,
                  !Number.isNaN(serverMs) ? serverMs + 1 : 0
                )
              ).toISOString(),
              ...(serverVer !== undefined ? { version: serverVer + 1 } : {}),
            };
          }
        }

        const rowUpdates = this.mapTaskToRow(effectiveUpdates);
        delete rowUpdates.id; // Garante que o ID nunca seja alterado

        // Garante que existe ao menos um campo real além de updated_at/version para enviar
        const meaningfulKeys = Object.keys(rowUpdates).filter(
          (k) => k !== 'updated_at' && k !== 'version'
        );
        if (meaningfulKeys.length === 0) {
          return { success: true, conflict: conflictDetected, conflictedFields };
        }

        // Nas 2 primeiras rodadas aplica guarda CAS (preferindo versão inteira); na última rodada já reconciliada grava diretamente pelo id
        const casGuard =
          casAttempt < 2 && serverRow
            ? {
                version: typeof serverRow.version === 'number' ? serverRow.version : undefined,
                updatedAt: serverRow.updated_at || null,
              }
            : undefined;
        let { data, error } = await runSafeUpdate(targetTable, rowUpdates, casGuard);

        if (
          targetTable === 'cards' &&
          error &&
          (error.code === '42P01' || error.message?.includes('does not exist'))
        ) {
          const fallback = await runSafeUpdate('tasks', rowUpdates, casGuard);
          data = fallback.data;
          error = fallback.error;
        } else if (!error && data && targetTable === 'cards') {
          runSafeUpdate('tasks', rowUpdates).catch(() => {});
        }

        if (error) {
          console.warn('[Supabase CRUD] Erro ao atualizar tarefa:', error.message);
          return { success: false, error: error.message };
        }

        // Se a guarda CAS retornou null (outro usuário gravou no intervalo ou formato de timestamptz divergiu), re-lê e reconcilia!
        if (!data && casGuard && casAttempt < 2) {
          expectedMs = 0;
          continue;
        }

        const updated = data ? this.mapRowToTask(data) : undefined;
        return {
          success: true,
          task: updated,
          conflict: conflictDetected,
          conflictedFields,
        };
      }

      return { success: true, conflict: conflictDetected, conflictedFields };
    } catch (err: any) {
      console.error('[Supabase CRUD] Exceção ao atualizar tarefa:', err);
      return { success: false, error: err.message };
    }
  }

  /**
   * Mutação isolada de um único item da checklist (por ID do item).
   * Tenta RPC atômica no Postgres (`patch_card_checklist_item`) e, se não instalada,
   * realiza read-merge-write com CAS (até 3 tentativas) enviando EXCLUSIVAMENTE `checklist` e `updated_at`,
   * impedindo que dois usuários marcando itens diferentes sobrescrevam o progresso um do outro.
   */
  static async patchTaskChecklistItem(
    taskId: string,
    patch: ChecklistPatch
  ): Promise<{ success: boolean; task?: Task; checklist?: ChecklistItem[]; error?: string }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, error: 'Supabase não está configurado.' };
    }

    const nowIso = patch.updatedAt || new Date().toISOString();

    try {
      // 1. Tenta RPC atômica no servidor (lock FOR UPDATE por linha no Postgres)
      try {
        const rpcRes = await client.rpc('patch_card_checklist_item', {
          p_card_id: taskId,
          p_op: patch.op,
          p_item_id: patch.itemId,
          p_title: patch.title ?? patch.item?.title ?? null,
          p_is_completed:
            typeof patch.isCompleted === 'boolean'
              ? patch.isCompleted
              : typeof patch.item?.isCompleted === 'boolean'
              ? patch.item.isCompleted
              : null,
          p_updated_at: nowIso,
        });
        if (!rpcRes.error && rpcRes.data) {
          const row = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
          if (row && row.id) {
            const mapped = this.mapRowToTask(row);
            return { success: true, task: mapped, checklist: mapped.checklist };
          }
        }
      } catch {
        // RPC opcional ausente: prossegue com read-merge-write com guarda CAS por item ID
      }

      // 2. Fallback atômico lock-free (CAS com até 3 retentativas): lê apenas `checklist` e `updated_at` atuais
      let lastError: string | undefined;
      for (let attempt = 0; attempt < 3; attempt++) {
        let table: 'cards' | 'tasks' = 'cards';
        let selectRes = await client
          .from('cards')
          .select('id, checklist, updated_at')
          .eq('id', taskId)
          .maybeSingle();

        if (
          selectRes.error &&
          (selectRes.error.code === '42P01' || selectRes.error.message?.includes('does not exist'))
        ) {
          table = 'tasks';
          selectRes = await client
            .from('tasks')
            .select('id, checklist, updated_at')
            .eq('id', taskId)
            .maybeSingle();
        }

        if (selectRes.error) {
          return { success: false, error: selectRes.error.message };
        }

        if (!selectRes.data) {
          return { success: false, error: 'Card não encontrado no servidor.' };
        }

        const rawChecklist = selectRes.data.checklist;
        const serverChecklist: ChecklistItem[] = Array.isArray(rawChecklist)
          ? rawChecklist
          : typeof rawChecklist === 'string'
          ? (() => {
              try {
                const p = JSON.parse(rawChecklist);
                return Array.isArray(p) ? p : [];
              } catch {
                return [];
              }
            })()
          : [];

        const nextChecklist = applyChecklistPatch(serverChecklist, { ...patch, updatedAt: nowIso });
        const serverUpdatedAt = selectRes.data.updated_at || null;
        const serverMs = serverUpdatedAt ? Date.parse(serverUpdatedAt) : 0;
        const nextUpdatedAt = new Date(
          Math.max(Date.now(), Number.isNaN(serverMs) ? 0 : serverMs + 1)
        ).toISOString();

        // Envia EXCLUSIVAMENTE `checklist` e `updated_at` com guarda CAS (`eq('updated_at', serverUpdatedAt)`) nas 2 primeiras tentativas
        let updQuery = client
          .from(table)
          .update({ checklist: nextChecklist, updated_at: nextUpdatedAt })
          .eq('id', taskId);
        if (serverUpdatedAt && attempt < 2) {
          updQuery = updQuery.eq('updated_at', serverUpdatedAt);
        }
        const { data, error } = await updQuery.select().maybeSingle();

        if (error) {
          lastError = error.message;
          console.warn('[Supabase CRUD] Erro ao aplicar patch isolado no checklist:', error.message);
          return { success: false, error: error.message };
        }

        // Outro usuário gravou outro item de checklist no mesmo milissegundo -> re-lê e aplica novamente!
        if (!data && serverUpdatedAt && attempt < 2) {
          continue;
        }

        if (table === 'cards') {
          client
            .from('tasks')
            .update({ checklist: nextChecklist, updated_at: nextUpdatedAt })
            .eq('id', taskId)
            .then(() => {}, () => {});
        }

        const mapped = data ? this.mapRowToTask(data) : undefined;
        return {
          success: true,
          task: mapped,
          checklist: mapped?.checklist || nextChecklist,
        };
      }

      return { success: false, error: lastError || 'Conflito concorrente ao atualizar checklist.' };
    } catch (err: any) {
      console.error('[Supabase CRUD] Exceção ao aplicar patch no checklist:', err);
      return { success: false, error: err?.message || 'Erro ao atualizar checklist' };
    }
  }

  /**
   * Apagar uma tarefa no Supabase (D do CRUD) nas tabelas 'cards' e 'tasks'
   */
  static async deleteTask(taskId: string): Promise<{ success: boolean; error?: string }> {
    const client = this.getClient();
    if (!client) return { success: false, error: 'Supabase não está configurado.' };

    try {
      const [cardsRes, tasksRes] = await Promise.allSettled([
        client.from('cards').delete().eq('id', taskId),
        client.from('tasks').delete().eq('id', taskId),
      ]);

      const cardsErr = cardsRes.status === 'fulfilled' ? cardsRes.value.error : cardsRes.reason;
      const tasksErr = tasksRes.status === 'fulfilled' ? tasksRes.value.error : tasksRes.reason;

      const isMissingTable = (err: any) =>
        err && (err.code === '42P01' || String(err.message || '').includes('does not exist'));

      if (cardsErr && !isMissingTable(cardsErr) && tasksErr && !isMissingTable(tasksErr)) {
        console.warn('[Supabase CRUD] Erro ao excluir tarefa:', cardsErr.message || tasksErr.message);
        return { success: false, error: cardsErr.message || tasksErr.message };
      }

      return { success: true };
    } catch (err: any) {
      console.error('[Supabase CRUD] Exceção ao excluir tarefa:', err);
      return { success: false, error: err.message };
    }
  }

  /**
   * Apagar um lote de tarefas no Supabase (ex: limpeza de coluna ou quadro excluído)
   */
  static async deleteTasksBatch(taskIds: string[]): Promise<{ success: boolean; error?: string }> {
    const client = this.getClient();
    if (!client) return { success: false, error: 'Supabase não está configurado.' };
    const uniqueIds = Array.from(new Set(taskIds.filter(Boolean)));
    if (uniqueIds.length === 0) return { success: true };

    try {
      await Promise.allSettled([
        client.from('cards').delete().in('id', uniqueIds),
        client.from('tasks').delete().in('id', uniqueIds),
      ]);
      return { success: true };
    } catch (err: any) {
      console.error('[Supabase CRUD] Exceção ao excluir tarefas em lote:', err);
      return { success: false, error: err.message };
    }
  }

  /**
   * Apagar todas as tarefas pertencentes a uma coluna/quadro específico no Supabase
   */
  static async deleteTasksByColumn(
    projectId: string,
    columnId: string
  ): Promise<{ success: boolean; error?: string }> {
    const client = this.getClient();
    if (!client) return { success: false, error: 'Supabase não está configurado.' };
    if (!projectId || !columnId) return { success: true };

    try {
      await Promise.allSettled([
        client.from('cards').delete().eq('project_id', projectId).eq('column_id', columnId),
        client.from('tasks').delete().eq('project_id', projectId).eq('column_id', columnId),
      ]);
      return { success: true };
    } catch (err: any) {
      console.error('[Supabase CRUD] Exceção ao excluir tarefas por coluna:', err);
      return { success: false, error: err.message };
    }
  }

  /**
   * Buscar uma tarefa individual por ID no Supabase
   */
  static async getTaskById(taskId: string): Promise<{ success: boolean; task?: Task; error?: string }> {
    const client = this.getClient();
    if (!client) return { success: false, error: 'Supabase não está configurado.' };

    try {
      let { data, error } = await client.from('cards').select('*').eq('id', taskId).maybeSingle();
      if (error && (error.code === '42P01' || error.message?.includes('does not exist'))) {
        const fallback = await client.from('tasks').select('*').eq('id', taskId).maybeSingle();
        data = fallback.data;
        error = fallback.error;
      }

      if (error) return { success: false, error: error.message };
      if (!data) return { success: false, error: 'Tarefa não encontrada.' };
      return { success: true, task: this.mapRowToTask(data) };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Sincronizar card individual em tempo real (compatibilidade)
   */
  static async syncTask(task: Task): Promise<boolean> {
    const res = await this.createTask(task);
    return res.success;
  }

  // ==========================================================================
  // REGISTROS DE RETIRADA DE ESTOQUE (stock_withdrawal_records)
  // ==========================================================================
  static mapRowToStockWithdrawalLog(row: any): StockWithdrawalLog {
    const rawType = String(row.withdrawal_type || row.withdrawalType || 'partial').toLowerCase();
    return {
      id: String(row.id),
      workspaceId: String(row.workspace_id || row.workspaceId || ''),
      boardId: String(row.board_id || row.boardId || row.project_id || ''),
      taskId: String(row.task_id || row.taskId || row.card_id || ''),
      taskTitle: String(row.task_title || row.taskTitle || row.name || 'Item em estoque'),
      itemName: String(row.item_name || row.itemName || row.task_title || row.name || 'Item em estoque'),
      withdrawalType: rawType === 'full' ? 'full' : 'partial',
      quantityWithdrawn: Number(row.quantity_withdrawn ?? row.quantityWithdrawn ?? 0) || 0,
      quantityPrevious: Number(row.quantity_previous ?? row.quantityPrevious ?? 0) || 0,
      quantityRemaining: Number(row.quantity_remaining ?? row.quantityRemaining ?? 0) || 0,
      unit: String(row.unit || row.unidade_medida || 'Lotes / Receitas'),
      userId: row.user_id || row.userId || undefined,
      userName: String(row.user_name || row.userName || 'Usuário'),
      createdAt: String(row.created_at || row.createdAt || new Date().toISOString()),
    };
  }

  static mapStockWithdrawalLogToRow(record: StockWithdrawalLog): Record<string, any> {
    return {
      id: record.id,
      workspace_id: record.workspaceId,
      board_id: record.boardId,
      task_id: record.taskId,
      task_title: record.taskTitle,
      item_name: record.itemName,
      withdrawal_type: record.withdrawalType,
      quantity_withdrawn: record.quantityWithdrawn,
      quantity_previous: record.quantityPrevious,
      quantity_remaining: record.quantityRemaining,
      unit: record.unit || 'Lotes / Receitas',
      user_id: record.userId || null,
      user_name: record.userName || 'Usuário',
      created_at: record.createdAt || new Date().toISOString(),
    };
  }

  private static isMissingTableError(error: any): boolean {
    const code = String(error?.code || '');
    const msg = String(error?.message || '').toLowerCase();
    return (
      code === '42P01' ||
      code === 'PGRST205' ||
      msg.includes('does not exist') ||
      msg.includes('could not find the table') ||
      msg.includes('schema cache')
    );
  }

  static async fetchStockWithdrawalRecords(
    workspaceId?: string,
    boardId?: string
  ): Promise<{ success: boolean; records: StockWithdrawalLog[]; error?: string }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, records: [], error: 'Supabase não está configurado.' };
    }

    try {
      let query = client
        .from('stock_withdrawal_records')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500);
      if (workspaceId) query = query.eq('workspace_id', workspaceId);
      if (boardId && boardId !== 'all') query = query.eq('board_id', boardId);

      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        return {
          success: true,
          records: data.map((r) => this.mapRowToStockWithdrawalLog(r)),
        };
      }

      // Fallback automático para projetos Supabase que ainda não executaram a nova tabela
      if (error && this.isMissingTableError(error)) {
        let fbQuery = client
          .from('fichas_tecnicas')
          .select('*')
          .eq('codigo', 'STOCK_WITHDRAWAL_LOG')
          .order('created_at', { ascending: false })
          .limit(500);
        if (workspaceId) fbQuery = fbQuery.eq('workspace_id', workspaceId);
        if (boardId && boardId !== 'all') fbQuery = fbQuery.eq('project_id', boardId);

        const fbRes = await fbQuery;
        if (!fbRes.error && Array.isArray(fbRes.data)) {
          const parsed: StockWithdrawalLog[] = [];
          fbRes.data.forEach((row: any) => {
            const meta =
              Array.isArray(row.historico_revisoes) && row.historico_revisoes[0]
                ? row.historico_revisoes[0]
                : row.historico_revisoes && typeof row.historico_revisoes === 'object'
                ? row.historico_revisoes
                : null;
            if (meta && meta.id) {
              parsed.push(this.mapRowToStockWithdrawalLog(meta));
            } else {
              parsed.push(
                this.mapRowToStockWithdrawalLog({
                  id: row.id,
                  workspace_id: row.workspace_id,
                  board_id: row.project_id,
                  task_id: row.card_id,
                  task_title: row.name,
                  item_name: row.name,
                  unit: row.unidade_medida,
                  created_at: row.created_at,
                })
              );
            }
          });
          return { success: true, records: parsed };
        }
      }

      return { success: false, records: [], error: error?.message };
    } catch (err: any) {
      return { success: false, records: [], error: err?.message };
    }
  }

  static async createStockWithdrawalRecord(
    record: StockWithdrawalLog
  ): Promise<{ success: boolean; record?: StockWithdrawalLog; error?: string }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, error: 'Supabase não está configurado.' };
    }

    try {
      const row = this.mapStockWithdrawalLogToRow(record);
      const { data, error } = await client
        .from('stock_withdrawal_records')
        .upsert(row, { onConflict: 'id' })
        .select('*')
        .maybeSingle();

      if (!error) {
        return {
          success: true,
          record: data ? this.mapRowToStockWithdrawalLog(data) : record,
        };
      }

      // Fallback transparente em public.fichas_tecnicas caso a tabela ainda não tenha sido criada no Supabase
      if (this.isMissingTableError(error)) {
        const fbRow = {
          id: record.id,
          name: record.itemName || record.taskTitle,
          workspace_id: record.workspaceId,
          project_id: record.boardId,
          card_id: record.taskId,
          codigo: 'STOCK_WITHDRAWAL_LOG',
          descricao: `${record.withdrawalType === 'full' ? 'Completa' : 'Parcial'} · Retirado: ${record.quantityWithdrawn} · Restante: ${record.quantityRemaining}`,
          unidade_medida: record.unit || 'Lotes / Receitas',
          historico_revisoes: [record],
          created_at: record.createdAt,
          updated_at: record.createdAt,
        };
        const fbRes = await client
          .from('fichas_tecnicas')
          .upsert(fbRow, { onConflict: 'id' });
        if (!fbRes.error) {
          return { success: true, record };
        }
        return { success: false, error: fbRes.error.message };
      }

      return { success: false, error: error.message };
    } catch (err: any) {
      return { success: false, error: err?.message };
    }
  }

  // ==========================================================================
  // Planos de Assinatura (Subscription Plans) CRUD
  // ==========================================================================
  static async fetchSubscriptionPlans(): Promise<{ success: boolean; plans: SubscriptionPlan[]; error?: string }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, plans: DEFAULT_SUBSCRIPTION_PLANS, error: 'Supabase não conectado' };
    }

    try {
      const { data, error } = await client
        .from('subscription_plans')
        .select('*')
        .order('order_index', { ascending: true });

      if (error) {
        if (!error.message?.includes('does not exist')) {
          console.warn('[SupabaseService] Erro ao buscar planos de assinatura:', error);
        }
        return { success: false, plans: DEFAULT_SUBSCRIPTION_PLANS, error: error.message };
      }

      if (!data || data.length === 0) {
        await this.seedDefaultSubscriptionPlans();
        return { success: true, plans: DEFAULT_SUBSCRIPTION_PLANS };
      }

      const mapped: SubscriptionPlan[] = data.map((row: any) => ({
        id: row.id,
        name: row.name,
        badge: row.badge || '',
        description: row.description || '',
        priceMonthly: Number(row.price_monthly ?? 0),
        priceAnnual: Number(row.price_annual ?? 0),
        stripeMonthlyPriceId: row.stripe_monthly_price_id || '',
        stripeAnnualPriceId: row.stripe_annual_price_id || '',
        maxUsers: Number(row.max_users ?? 5),
        maxBoards: Number(row.max_boards ?? 3),
        features: Array.isArray(row.features) ? row.features : [],
        modules: typeof row.modules === 'object' && row.modules !== null ? row.modules : {
          advancedReports: false,
          customAttachments: false,
          automations: false,
          unlimitedFichas: false,
          exportData: false,
          auditLog: false,
          prioritySupport: false,
        },
        popular: Boolean(row.popular),
        isActive: row.is_active !== false,
        orderIndex: Number(row.order_index ?? 0),
        updatedAt: row.updated_at || new Date().toISOString(),
      }));

      return { success: true, plans: mapped };
    } catch (err: any) {
      console.warn('[SupabaseService] Erro ao buscar subscription_plans:', err);
      return { success: false, plans: DEFAULT_SUBSCRIPTION_PLANS, error: err.message };
    }
  }

  static async seedDefaultSubscriptionPlans(): Promise<void> {
    const client = this.getClient();
    if (!client) return;
    try {
      for (const p of DEFAULT_SUBSCRIPTION_PLANS) {
        await client.from('subscription_plans').upsert({
          id: p.id,
          name: p.name,
          badge: p.badge,
          description: p.description,
          price_monthly: p.priceMonthly,
          price_annual: p.priceAnnual,
          stripe_monthly_price_id: p.stripeMonthlyPriceId || null,
          stripe_annual_price_id: p.stripeAnnualPriceId || null,
          max_users: p.maxUsers,
          max_boards: p.maxBoards,
          features: p.features,
          modules: p.modules,
          popular: p.popular || false,
          is_active: p.isActive,
          order_index: p.orderIndex,
          updated_at: new Date().toISOString(),
        });
      }
    } catch (e) {
      console.warn('[SupabaseService] Aviso ao semear planos padrões no Supabase:', e);
    }
  }

  static async saveSubscriptionPlan(plan: SubscriptionPlan): Promise<{ success: boolean; error?: string }> {
    const client = this.getClient();
    if (!client) return { success: false, error: 'Supabase não conectado' };

    try {
      const payload: any = {
        id: plan.id,
        name: plan.name,
        badge: plan.badge,
        description: plan.description,
        price_monthly: plan.priceMonthly,
        price_annual: plan.priceAnnual,
        stripe_monthly_price_id: plan.stripeMonthlyPriceId || null,
        stripe_annual_price_id: plan.stripeAnnualPriceId || null,
        max_users: plan.maxUsers,
        max_boards: plan.maxBoards,
        features: plan.features,
        modules: plan.modules,
        popular: Boolean(plan.popular),
        is_active: plan.isActive,
        order_index: plan.orderIndex,
        updated_at: new Date().toISOString(),
      };

      const { error } = await client.from('subscription_plans').upsert(payload);
      if (error) {
        console.warn('[SupabaseService] Erro ao salvar subscription_plan:', error);
        return { success: false, error: error.message };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Limpeza em cascata de dados de teste no Supabase (Preservando Master e Matriz)
   */
  static async resetTestDataOnSupabase(): Promise<{ success: boolean; error?: string }> {
    const client = this.getClient();
    if (!client) return { success: false, error: 'Supabase não conectado' };

    try {
      const errors: string[] = [];

      // 1. Apaga TODAS as tarefas e cards de teste (inclusive dentro do ws-principal ou com workspace_id nulo)
      const { error: tasksErr } = await client.from('tasks').delete().not('id', 'is', null);
      if (tasksErr && !tasksErr.message?.includes('does not exist')) errors.push(`tasks: ${tasksErr.message}`);

      const { error: cardsErr } = await client.from('cards').delete().not('id', 'is', null);
      if (cardsErr && !cardsErr.message?.includes('does not exist')) errors.push(`cards: ${cardsErr.message}`);

      // 2. Apaga fichas técnicas secundárias/de teste (qualquer workspace_id nulo ou != ws-principal)
      const { error: ftErr } = await client
        .from('fichas_tecnicas')
        .delete()
        .or('workspace_id.neq.ws-principal,workspace_id.is.null');
      if (ftErr && !ftErr.message?.includes('does not exist')) errors.push(`fichas_tecnicas: ${ftErr.message}`);

      // 3. Apaga projetos/quadros secundários de teste (inclusive quadros extras em ws-principal)
      const { error: projErr } = await client
        .from('projects')
        .delete()
        .neq('id', 'proj-ws-principal-principal');
      if (projErr && !projErr.message?.includes('does not exist')) errors.push(`projects: ${projErr.message}`);

      // 4. Apaga vínculos de membros que não sejam o Master
      const { error: wmUserErr } = await client.from('workspace_members').delete().neq('user_id', 'user-master-alan');
      if (wmUserErr && !wmUserErr.message?.includes('does not exist')) errors.push(`workspace_members(user): ${wmUserErr.message}`);

      const { error: wmWsErr } = await client.from('workspace_members').delete().neq('workspace_id', 'ws-principal');
      if (wmWsErr && !wmWsErr.message?.includes('does not exist')) errors.push(`workspace_members(ws): ${wmWsErr.message}`);

      // 5. Apaga workspaces de teste (mantendo ws-principal)
      const { error: wsErr } = await client.from('workspaces').delete().neq('id', 'ws-principal');
      if (wsErr && !wsErr.message?.includes('does not exist')) errors.push(`workspaces: ${wsErr.message}`);

      // 6. Apaga empresas/tenants de teste (mantendo apenas a Matriz)
      const { error: tenantsErr } = await client
        .from('tenants')
        .delete()
        .not('id', 'in', '("tenant-matriz","client-matriz")');
      if (tenantsErr && !tenantsErr.message?.includes('does not exist')) errors.push(`tenants: ${tenantsErr.message}`);

      // 7. Apaga perfis de teste na tabela profiles (sem .neq('id', 'user-master-alan') pois id é UUID!)
      const { error: profErr } = await client
        .from('profiles')
        .delete()
        .neq('tipo', 'master')
        .not('email', 'in', '("alanvitordasilva@gmail.com.br","alanvitordasilva@gmail.com")');
      if (profErr && !profErr.message?.includes('does not exist')) errors.push(`profiles: ${profErr.message}`);

      // 8. Limpa atividades e notificações de teste se existirem
      try {
        await client.from('activities').delete().not('id', 'is', null);
      } catch {}
      try {
        await client.from('notifications').delete().not('id', 'is', null);
      } catch {}

      if (errors.length > 0) {
        console.warn('[SupabaseService] Avisos durante limpeza de dados no Supabase:', errors);
        return { success: false, error: errors.join(' | ') };
      }

      return { success: true };
    } catch (err: any) {
      console.warn('[SupabaseService] Erro ao limpar dados de teste no Supabase:', err);
      return { success: false, error: err.message };
    }
  }

  // ==========================================================================
  // GESTÃO DE TENANTS / CLIENTES NO SUPABASE (MULTI-TENANT REAL & SINCRONIZAÇÃO)
  // ==========================================================================

  /**
   * Buscar lista completa de Tenants (Empresas / Clientes) no Supabase
   */
  static async fetchTenants(): Promise<{ success: boolean; clients: ClientCompany[]; error?: string }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, clients: [], error: 'Supabase não conectado' };
    }

    try {
      const { data: tenantRows, error: tErr } = await client
        .from('tenants')
        .select('*')
        .order('created_at', { ascending: false });

      if (tErr) {
        if (!tErr.message?.includes('does not exist')) {
          console.warn('[SupabaseService] Erro ao buscar tenants:', tErr);
        }
        return { success: false, clients: [], error: tErr.message };
      }

      // Busca workspaces para mapear workspaceIds vinculados
      let workspaceRows: any[] = [];
      try {
        const { data: wsData } = await client.from('workspaces').select('id, tenant_id, company_id');
        if (wsData) workspaceRows = wsData;
      } catch {}

      const clients: ClientCompany[] = (tenantRows || []).map((row: any) => {
        const linkedWsIds = workspaceRows
          .filter((w: any) => w.tenant_id === row.id || w.company_id === row.id)
          .map((w: any) => String(w.id));

        const primaryWsId =
          row.primary_workspace_id ||
          linkedWsIds[0] ||
          (row.id === 'tenant-matriz' || row.id === 'client-matriz' ? 'ws-principal' : `ws-${row.id}`);
        const wsIds = Array.from(new Set([primaryWsId, ...linkedWsIds]));

        return {
          id: String(row.id),
          name: row.name || 'Empresa',
          legalName: row.legal_name || row.name,
          cnpjOrDoc: row.cnpj_or_doc || undefined,
          plan: row.plan || 'profissional',
          status: row.status || 'active',
          paymentStatus: (row.payment_status || 'paid') as PaymentStatus,
          primaryWorkspaceId: primaryWsId,
          workspaceIds: wsIds,
          ownerId: row.owner_id || 'user-master-alan',
          ownerName: row.owner_name || 'Administrador',
          ownerEmail: row.owner_email || 'admin@empresa.com',
          ownerPhone: row.owner_phone || undefined,
          createdAt: row.created_at || new Date().toISOString(),
          lastAccessAt: row.updated_at || row.created_at || new Date().toISOString(),
          planStartDate: row.plan_start_date || row.created_at || new Date().toISOString(),
          planExpiresAt: row.plan_expires_at || undefined,
          nextBillingDate: row.next_billing_date || undefined,
          stripeCustomerId: row.stripe_customer_id || undefined,
          stripeSubscriptionId: row.stripe_subscription_id || undefined,
          maxUsers: row.max_users || 30,
          monthlyFee: 0,
          notes: row.notes || undefined,
        };
      });

      return { success: true, clients };
    } catch (err: any) {
      console.warn('[SupabaseService] Erro inesperado ao buscar tenants:', err);
      return { success: false, clients: [], error: err.message };
    }
  }

  /**
   * Salvar ou atualizar um Tenant individual no Supabase
   */
  static async saveTenant(tenant: ClientCompany): Promise<{ success: boolean; error?: string }> {
    const client = this.getClient();
    if (!client) return { success: false, error: 'Supabase não conectado' };

    try {
      const payload = {
        id: tenant.id,
        name: tenant.name,
        legal_name: tenant.legalName || tenant.name,
        cnpj_or_doc: tenant.cnpjOrDoc || null,
        plan: tenant.plan || 'profissional',
        status: tenant.status || 'active',
        payment_status: tenant.paymentStatus || 'paid',
        owner_id: tenant.ownerId,
        owner_name: tenant.ownerName,
        owner_email: tenant.ownerEmail,
        owner_phone: tenant.ownerPhone || null,
        primary_workspace_id: tenant.primaryWorkspaceId,
        max_users: tenant.maxUsers || 30,
        plan_start_date: tenant.planStartDate || new Date().toISOString(),
        plan_expires_at: tenant.planExpiresAt || null,
        next_billing_date: tenant.nextBillingDate || null,
        stripe_customer_id: tenant.stripeCustomerId || null,
        stripe_subscription_id: tenant.stripeSubscriptionId || null,
        notes: tenant.notes || null,
        updated_at: new Date().toISOString(),
      };

      const { error } = await client.from('tenants').upsert(payload);
      if (error) {
        console.warn('[SupabaseService] Erro ao fazer upsert em tenants:', error);
        return { success: false, error: error.message };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Sincronizar múltiplos tenants no Supabase
   */
  static async upsertTenants(tenants: ClientCompany[]): Promise<{ success: boolean; error?: string }> {
    const client = this.getClient();
    if (!client || !tenants.length) return { success: false, error: 'Supabase não conectado' };

    try {
      const payloads = tenants.map((tenant) => ({
        id: tenant.id,
        name: tenant.name,
        legal_name: tenant.legalName || tenant.name,
        cnpj_or_doc: tenant.cnpjOrDoc || null,
        plan: tenant.plan || 'profissional',
        status: tenant.status || 'active',
        payment_status: tenant.paymentStatus || 'paid',
        owner_id: tenant.ownerId,
        owner_name: tenant.ownerName,
        owner_email: tenant.ownerEmail,
        owner_phone: tenant.ownerPhone || null,
        primary_workspace_id: tenant.primaryWorkspaceId,
        max_users: tenant.maxUsers || 30,
        plan_start_date: tenant.planStartDate || new Date().toISOString(),
        plan_expires_at: tenant.planExpiresAt || null,
        next_billing_date: tenant.nextBillingDate || null,
        stripe_customer_id: tenant.stripeCustomerId || null,
        stripe_subscription_id: tenant.stripeSubscriptionId || null,
        notes: tenant.notes || null,
        updated_at: new Date().toISOString(),
      }));

      const { error } = await client.from('tenants').upsert(payloads);
      if (error) {
        console.warn('[SupabaseService] Erro ao sincronizar lista de tenants:', error);
        return { success: false, error: error.message };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Excluir Tenant no Supabase
   */
  static async deleteTenant(tenantId: string): Promise<{ success: boolean; error?: string }> {
    const client = this.getClient();
    if (!client) return { success: false, error: 'Supabase não conectado' };
    if (tenantId === 'tenant-matriz' || tenantId === 'client-matriz') {
      return { success: false, error: 'A Matriz não pode ser excluída.' };
    }

    try {
      const { error } = await client.from('tenants').delete().eq('id', tenantId);
      if (error) {
        console.warn('[SupabaseService] Erro ao excluir tenant:', error);
        return { success: false, error: error.message };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  // ==========================================================================
  // SUPABASE STORAGE: UPLOAD, URL PÚBLICA/ASSINADA E EXCLUSÃO DE ANEXOS
  // ==========================================================================
  static readonly CARD_ATTACHMENTS_BUCKET = 'card-attachments';

  /**
   * Extrai bucket e caminho de uma URL do Supabase Storage (public, sign ou authenticated).
   */
  static parseStorageLocation(url?: string | null): { bucket: string; path: string } | null {
    if (!url || typeof url !== 'string') return null;
    try {
      const parsed = new URL(url);
      const match = parsed.pathname.match(
        /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/
      );
      if (match && match[1] && match[2]) {
        return {
          bucket: decodeURIComponent(match[1]),
          path: decodeURIComponent(match[2]),
        };
      }
    } catch {
      // URL relativa ou inválida
    }
    return null;
  }

  /**
   * Faz upload de anexo de card (imagem/vídeo/áudio) para o Supabase Storage.
   * Valida se a URL pública está acessível; caso o bucket seja privado, gera URL assinada.
   */
  static async uploadCardAttachment(
    fileOrBlob: Blob,
    options: {
      attachmentId: string;
      fileName: string;
      contentType: string;
      workspaceId?: string;
      projectId?: string;
      taskId?: string;
    }
  ): Promise<{
    success: boolean;
    url?: string;
    storageBucket?: string;
    storagePath?: string;
    isSignedUrl?: boolean;
    error?: string;
  }> {
    const client = this.getClient();
    if (!client) {
      return { success: false, error: 'Supabase não configurado' };
    }

    const bucket = this.CARD_ATTACHMENTS_BUCKET;
    const sanitizeSegment = (val: string, fallback: string) =>
      (val || fallback)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .slice(0, 80) || fallback;

    const wsSeg = sanitizeSegment(options.workspaceId || 'workspace', 'workspace');
    const projSeg = sanitizeSegment(options.projectId || 'board', 'board');
    const taskSeg = sanitizeSegment(options.taskId || 'card', 'card');
    const cleanFileName = sanitizeSegment(options.fileName || 'anexo', 'anexo');
    const storagePath = `${wsSeg}/${projSeg}/${taskSeg}/${options.attachmentId}-${cleanFileName}`;
    const contentType = options.contentType || fileOrBlob.type || 'application/octet-stream';

    try {
      const { error: uploadErr } = await client.storage
        .from(bucket)
        .upload(storagePath, fileOrBlob, {
          contentType,
          cacheControl: '31536000',
          upsert: true,
        });

      if (uploadErr) {
        console.warn('[SupabaseService] Upload direto no Storage falhou:', uploadErr.message);
        return { success: false, error: uploadErr.message };
      }

      const { data: pubData } = client.storage.from(bucket).getPublicUrl(storagePath);
      const publicUrl = pubData?.publicUrl || '';

      // Verifica se a URL pública responde (detecta bucket privado ou bloqueio de política SELECT)
      if (publicUrl) {
        let publicAccessible = true;
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 3500);
          const headRes = await fetch(publicUrl, {
            method: 'HEAD',
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          if (headRes.status === 400 || headRes.status === 401 || headRes.status === 403 || headRes.status === 404) {
            publicAccessible = false;
          }
        } catch {
          // Em caso de erro de rede/CORS no HEAD, tenta gerar signed URL como precaução somente se necessário
          publicAccessible = true;
        }

        if (publicAccessible) {
          return {
            success: true,
            url: publicUrl,
            storageBucket: bucket,
            storagePath,
            isSignedUrl: false,
          };
        }
      }

      // Bucket privado: gera URL assinada válida (30 dias) e mantém storagePath para renovação automática
      const { data: signedData, error: signedErr } = await client.storage
        .from(bucket)
        .createSignedUrl(storagePath, 60 * 60 * 24 * 30);

      if (!signedErr && signedData?.signedUrl) {
        return {
          success: true,
          url: signedData.signedUrl,
          storageBucket: bucket,
          storagePath,
          isSignedUrl: true,
        };
      }

      if (publicUrl) {
        return {
          success: true,
          url: publicUrl,
          storageBucket: bucket,
          storagePath,
          isSignedUrl: false,
        };
      }

      return { success: false, error: signedErr?.message || 'Não foi possível obter URL do anexo' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erro no upload para Supabase Storage' };
    }
  }

  /**
   * Obtém uma URL válida (pública ou assinada renovada) para um objeto do Supabase Storage.
   */
  static async getFreshAttachmentUrl(
    bucket: string,
    storagePath: string,
    preferSigned: boolean = false
  ): Promise<string | null> {
    const client = this.getClient();

    if (client) {
      try {
        if (preferSigned) {
          const { data: signedData, error: signedErr } = await client.storage
            .from(bucket)
            .createSignedUrl(storagePath, 60 * 60 * 24 * 7);
          if (!signedErr && signedData?.signedUrl) {
            return signedData.signedUrl;
          }
        } else {
          const { data: pubData } = client.storage.from(bucket).getPublicUrl(storagePath);
          if (pubData?.publicUrl) {
            return pubData.publicUrl;
          }
        }
      } catch (err) {
        console.warn('[SupabaseService] Falha ao obter URL renovada no cliente:', err);
      }
    }

    // Fallback via rota de servidor (utiliza SUPABASE_SERVICE_ROLE_KEY quando bucket é privado/RLS restrito)
    try {
      const res = await fetch('/api/media/signed-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bucket, path: storagePath }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.success && data?.url) {
          return data.url;
        }
      }
    } catch {
      // Ignora erro de rede no fallback
    }

    return null;
  }

  /**
   * Remove um anexo do Supabase Storage quando excluído do card.
   */
  static async deleteCardAttachment(bucket: string, storagePath: string): Promise<void> {
    const client = this.getClient();
    if (!client || !bucket || !storagePath) return;
    try {
      await client.storage.from(bucket).remove([storagePath]);
    } catch (err) {
      console.warn('[SupabaseService] Aviso ao remover anexo do Storage:', err);
    }
  }

  // Gerar SQL completo para criação de tabelas no Supabase SQL Editor
  static getSchemaSQL(): string {
    return `-- ============================================================================
-- SCRIPT DE BANCO DE DADOS SUPABASE PARA OPERATASK (MULTI-USUÁRIO REAL)
-- Cole este script no "SQL Editor" do painel do seu projeto Supabase e execute.
-- ============================================================================

-- 1. Habilitar extensão de UUID se necessário
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. Tabela de Perfis de Usuários (public.profiles)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id TEXT,
  nome TEXT NOT NULL,
  email TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'membro' CHECK (tipo IN ('master', 'dono', 'administrador', 'producao', 'membro', 'visualizador')),
  avatar_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS workspace_id TEXT;

CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_nome ON public.profiles(nome);
CREATE INDEX IF NOT EXISTS idx_profiles_workspace ON public.profiles(workspace_id);

-- 3. Tabela de Espaços de Trabalho (workspaces)
CREATE TABLE IF NOT EXISTS public.workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT,
  logo_color TEXT DEFAULT '#173653',
  owner_id TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  version INTEGER DEFAULT 1
);

ALTER TABLE public.workspaces ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.workspaces ADD COLUMN IF NOT EXISTS version INTEGER DEFAULT 1;

-- 4. Tabela de Membros dos Espaços de Trabalho (workspace_members)
CREATE TABLE IF NOT EXISTS public.workspace_members (
  workspace_id TEXT REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'membro',
  joined_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON public.workspace_members(user_id);
CREATE INDEX IF NOT EXISTS idx_workspace_members_ws ON public.workspace_members(workspace_id);

-- 5. Tabela de Projetos / Quadros (projects)
CREATE TABLE IF NOT EXISTS public.projects (
  id TEXT PRIMARY KEY,
  workspace_id TEXT REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  color TEXT DEFAULT '#2563eb',
  icon TEXT DEFAULT 'folder',
  columns JSONB DEFAULT '[]'::jsonb,
  member_ids JSONB DEFAULT '[]'::jsonb,
  is_archived BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  version INTEGER DEFAULT 1
);

ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS version INTEGER DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_projects_workspace ON public.projects(workspace_id);

-- 6. Tabela de Cards / Tarefas (cards & tasks)
CREATE TABLE IF NOT EXISTS public.cards (
  id TEXT PRIMARY KEY,
  workspace_id TEXT REFERENCES public.workspaces(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES public.projects(id) ON DELETE CASCADE,
  column_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT DEFAULT 'medium',
  assignee_ids JSONB DEFAULT '[]'::jsonb,
  due_date TEXT,
  tags JSONB DEFAULT '[]'::jsonb,
  checklist JSONB DEFAULT '[]'::jsonb,
  comments JSONB DEFAULT '[]'::jsonb,
  activities JSONB DEFAULT '[]'::jsonb,
  attachments JSONB DEFAULT '[]'::jsonb,
  frame_color TEXT,
  ficha_tecnica JSONB DEFAULT NULL,
  production_records JSONB DEFAULT '[]'::jsonb,
  spreadsheet JSONB DEFAULT NULL,
  is_completed BOOLEAN DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  is_in_stock BOOLEAN DEFAULT FALSE,
  stocked_at TIMESTAMPTZ,
  stocked_by_user_id TEXT,
  stocked_by_user_name TEXT,
  is_archived BOOLEAN DEFAULT FALSE,
  archived_at TIMESTAMPTZ,
  order_index INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  version INTEGER DEFAULT 1
);

ALTER TABLE public.cards ADD COLUMN IF NOT EXISTS frame_color TEXT;
ALTER TABLE public.cards ADD COLUMN IF NOT EXISTS ficha_tecnica JSONB DEFAULT NULL;
ALTER TABLE public.cards ADD COLUMN IF NOT EXISTS production_records JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.cards ADD COLUMN IF NOT EXISTS spreadsheet JSONB DEFAULT NULL;
ALTER TABLE public.cards ADD COLUMN IF NOT EXISTS is_in_stock BOOLEAN DEFAULT FALSE;
ALTER TABLE public.cards ADD COLUMN IF NOT EXISTS stocked_at TIMESTAMPTZ;
ALTER TABLE public.cards ADD COLUMN IF NOT EXISTS stocked_by_user_id TEXT;
ALTER TABLE public.cards ADD COLUMN IF NOT EXISTS stocked_by_user_name TEXT;
ALTER TABLE public.cards ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.cards ADD COLUMN IF NOT EXISTS version INTEGER DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_cards_project ON public.cards(project_id);
CREATE INDEX IF NOT EXISTS idx_cards_workspace ON public.cards(workspace_id);
CREATE INDEX IF NOT EXISTS idx_cards_column_order ON public.cards(column_id, order_index);

CREATE TABLE IF NOT EXISTS public.tasks (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  project_id TEXT,
  column_id TEXT,
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT DEFAULT 'medium',
  assignee_ids JSONB DEFAULT '[]'::jsonb,
  due_date TEXT,
  tags JSONB DEFAULT '[]'::jsonb,
  checklist JSONB DEFAULT '[]'::jsonb,
  comments JSONB DEFAULT '[]'::jsonb,
  activities JSONB DEFAULT '[]'::jsonb,
  attachments JSONB DEFAULT '[]'::jsonb,
  frame_color TEXT,
  ficha_tecnica JSONB DEFAULT NULL,
  production_records JSONB DEFAULT '[]'::jsonb,
  spreadsheet JSONB DEFAULT NULL,
  is_completed BOOLEAN DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  is_in_stock BOOLEAN DEFAULT FALSE,
  stocked_at TIMESTAMPTZ,
  stocked_by_user_id TEXT,
  stocked_by_user_name TEXT,
  is_archived BOOLEAN DEFAULT FALSE,
  archived_at TIMESTAMPTZ,
  order_index INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  version INTEGER DEFAULT 1
);

ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS frame_color TEXT;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS ficha_tecnica JSONB DEFAULT NULL;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS production_records JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS spreadsheet JSONB DEFAULT NULL;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS is_in_stock BOOLEAN DEFAULT FALSE;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS stocked_at TIMESTAMPTZ;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS stocked_by_user_id TEXT;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS stocked_by_user_name TEXT;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS version INTEGER DEFAULT 1;

CREATE TABLE IF NOT EXISTS public.tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.stock_withdrawal_records (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  board_id TEXT NOT NULL,
  task_id TEXT,
  task_title TEXT NOT NULL,
  item_name TEXT NOT NULL,
  withdrawal_type TEXT NOT NULL CHECK (withdrawal_type IN ('partial', 'full')),
  quantity_withdrawn NUMERIC NOT NULL DEFAULT 0,
  quantity_previous NUMERIC NOT NULL DEFAULT 0,
  quantity_remaining NUMERIC NOT NULL DEFAULT 0,
  unit TEXT DEFAULT 'Lotes / Receitas',
  user_id TEXT,
  user_name TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_withdrawals_ws_board
  ON public.stock_withdrawal_records(workspace_id, board_id, created_at DESC);

-- 7. Gatilho (Trigger) para Criação Automática de Perfil após cadastro em auth.users
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, nome, email, tipo, avatar_url, created_at)
  VALUES (
    new.id,
    COALESCE(
      new.raw_user_meta_data->>'nome',
      new.raw_user_meta_data->>'name',
      split_part(new.email, '@', 1)
    ),
    new.email,
    COALESCE(new.raw_user_meta_data->>'tipo', 'membro'),
    COALESCE(
      new.raw_user_meta_data->>'avatar_url',
      new.raw_user_meta_data->>'avatarColor',
      '#34B1AC'
    ),
    NOW()
  )
  ON CONFLICT (id) DO UPDATE
  SET
    nome = EXCLUDED.nome,
    email = EXCLUDED.email,
    tipo = EXCLUDED.tipo,
    avatar_url = EXCLUDED.avatar_url;

  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 8. Políticas de Segurança (Row Level Security - RLS)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tags ENABLE ROW LEVEL SECURITY;

-- Políticas com permissões completas para chaves anon e authenticated
DO $$
BEGIN
  DROP POLICY IF EXISTS "Profiles select policy" ON public.profiles;
  CREATE POLICY "Profiles select policy" ON public.profiles FOR SELECT USING (true);

  DROP POLICY IF EXISTS "Profiles all policy" ON public.profiles;
  CREATE POLICY "Profiles all policy" ON public.profiles FOR ALL USING (true) WITH CHECK (true);

  DROP POLICY IF EXISTS "Workspaces all policy" ON public.workspaces;
  CREATE POLICY "Workspaces all policy" ON public.workspaces FOR ALL USING (true) WITH CHECK (true);

  DROP POLICY IF EXISTS "Workspace members all policy" ON public.workspace_members;
  CREATE POLICY "Workspace members all policy" ON public.workspace_members FOR ALL USING (true) WITH CHECK (true);

  DROP POLICY IF EXISTS "Projects all policy" ON public.projects;
  CREATE POLICY "Projects all policy" ON public.projects FOR ALL USING (true) WITH CHECK (true);

  DROP POLICY IF EXISTS "Cards all policy" ON public.cards;
  CREATE POLICY "Cards all policy" ON public.cards FOR ALL USING (true) WITH CHECK (true);

  DROP POLICY IF EXISTS "Tasks all policy" ON public.tasks;
  CREATE POLICY "Tasks all policy" ON public.tasks FOR ALL USING (true) WITH CHECK (true);

  DROP POLICY IF EXISTS "Tags all policy" ON public.tags;
  CREATE POLICY "Tags all policy" ON public.tags FOR ALL USING (true) WITH CHECK (true);

  ALTER TABLE public.stock_withdrawal_records ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS "Stock withdrawal records all policy" ON public.stock_withdrawal_records;
  CREATE POLICY "Stock withdrawal records all policy" ON public.stock_withdrawal_records FOR ALL USING (true) WITH CHECK (true);
END $$;

-- 9. Função RPC atômica e idempotente para edição concorrente de itens de checklist por ID
CREATE OR REPLACE FUNCTION public.patch_card_checklist_item(
  p_card_id TEXT,
  p_op TEXT,
  p_item_id TEXT,
  p_title TEXT DEFAULT NULL,
  p_is_completed BOOLEAN DEFAULT NULL,
  p_updated_at TIMESTAMPTZ DEFAULT NOW()
)
RETURNS SETOF public.cards AS $$
DECLARE
  v_checklist JSONB;
  v_next JSONB;
  v_now TIMESTAMPTZ := COALESCE(p_updated_at, NOW());
  v_bumped_at TIMESTAMPTZ;
  v_exists BOOLEAN;
BEGIN
  SELECT COALESCE(checklist, '[]'::jsonb),
         GREATEST(NOW(), COALESCE(updated_at, NOW()) + interval '1 millisecond')
    INTO v_checklist, v_bumped_at
  FROM public.cards
  WHERE id = p_card_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF p_op = 'add' THEN
    SELECT EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_checklist) elem WHERE elem->>'id' = p_item_id
    ) INTO v_exists;

    IF v_exists THEN
      SELECT COALESCE(jsonb_agg(
        CASE
          WHEN elem->>'id' = p_item_id THEN
            elem || jsonb_build_object(
              'title', COALESCE(p_title, elem->>'title'),
              'isCompleted', COALESCE(p_is_completed, COALESCE((elem->>'isCompleted')::boolean, FALSE)),
              'updatedAt', v_now
            )
          ELSE elem
        END
      ), '[]'::jsonb) INTO v_next
      FROM jsonb_array_elements(v_checklist) elem;
    ELSE
      v_next := v_checklist || jsonb_build_array(
        jsonb_build_object(
          'id', p_item_id,
          'title', COALESCE(p_title, ''),
          'isCompleted', COALESCE(p_is_completed, FALSE),
          'updatedAt', v_now
        )
      );
    END IF;
  ELSIF p_op = 'delete' THEN
    SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb) INTO v_next
    FROM jsonb_array_elements(v_checklist) elem
    WHERE elem->>'id' <> p_item_id;
  ELSIF p_op = 'toggle' THEN
    SELECT COALESCE(jsonb_agg(
      CASE
        WHEN elem->>'id' = p_item_id THEN
          elem || jsonb_build_object(
            'isCompleted', COALESCE(p_is_completed, NOT COALESCE((elem->>'isCompleted')::boolean, FALSE)),
            'updatedAt', v_now
          )
        ELSE elem
      END
    ), '[]'::jsonb) INTO v_next
    FROM jsonb_array_elements(v_checklist) elem;
  ELSIF p_op = 'update' THEN
    SELECT COALESCE(jsonb_agg(
      CASE
        WHEN elem->>'id' = p_item_id THEN
          elem || jsonb_build_object(
            'title', COALESCE(p_title, elem->>'title'),
            'isCompleted', COALESCE(p_is_completed, COALESCE((elem->>'isCompleted')::boolean, FALSE)),
            'updatedAt', v_now
          )
        ELSE elem
      END
    ), '[]'::jsonb) INTO v_next
    FROM jsonb_array_elements(v_checklist) elem;
  ELSE
    v_next := v_checklist;
  END IF;

  UPDATE public.tasks
  SET checklist = v_next,
      updated_at = v_bumped_at,
      version = COALESCE(version, 1) + 1
  WHERE id = p_card_id;

  RETURN QUERY
  UPDATE public.cards
  SET checklist = v_next,
      updated_at = v_bumped_at,
      version = COALESCE(version, 1) + 1
  WHERE id = p_card_id
  RETURNING *;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 10. Garantir REPLICA IDENTITY FULL (para DELETE filtrados no Realtime) e habilitar Supabase Realtime
ALTER TABLE public.cards REPLICA IDENTITY FULL;
ALTER TABLE public.tasks REPLICA IDENTITY FULL;
ALTER TABLE public.projects REPLICA IDENTITY FULL;
ALTER TABLE public.workspaces REPLICA IDENTITY FULL;
ALTER TABLE public.workspace_members REPLICA IDENTITY FULL;
ALTER TABLE public.profiles REPLICA IDENTITY FULL;
ALTER TABLE public.stock_withdrawal_records REPLICA IDENTITY FULL;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.cards;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.tasks;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.projects;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.workspaces;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.workspace_members;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.stock_withdrawal_records;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 11. Supabase Storage: Bucket público e políticas RLS para anexos de cards (imagens, vídeos e áudios)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'card-attachments',
  'card-attachments',
  true,
  104857600,
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif',
    'image/avif',
    'video/mp4',
    'video/quicktime',
    'video/webm',
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/m4a',
    'audio/x-m4a',
    'audio/ogg',
    'audio/webm'
  ]
)
ON CONFLICT (id) DO UPDATE
SET public = true,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
BEGIN
  DROP POLICY IF EXISTS "OperaTask card attachments public read" ON storage.objects;
  CREATE POLICY "OperaTask card attachments public read"
    ON storage.objects FOR SELECT
    USING (bucket_id = 'card-attachments');

  DROP POLICY IF EXISTS "OperaTask card attachments insert" ON storage.objects;
  CREATE POLICY "OperaTask card attachments insert"
    ON storage.objects FOR INSERT
    WITH CHECK (bucket_id = 'card-attachments');

  DROP POLICY IF EXISTS "OperaTask card attachments update" ON storage.objects;
  CREATE POLICY "OperaTask card attachments update"
    ON storage.objects FOR UPDATE
    USING (bucket_id = 'card-attachments')
    WITH CHECK (bucket_id = 'card-attachments');

  DROP POLICY IF EXISTS "OperaTask card attachments delete" ON storage.objects;
  CREATE POLICY "OperaTask card attachments delete"
    ON storage.objects FOR DELETE
    USING (bucket_id = 'card-attachments');
END $$;
`;
  }
}
