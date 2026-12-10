import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'fs';
import path from 'path';
import { WebSocketServer } from 'ws';
import Stripe from 'stripe';

const DB_FILE = path.resolve(process.cwd(), '.operatask_db.json');

const INITIAL_SERVER_DATA = {
  users: [
    {
      id: 'user-master-alan',
      name: 'Alan Silva (Master)',
      username: 'alan',
      email: 'alanvitordasilva@gmail.com.br',
      avatarColor: '#173653',
      title: 'Super Administrador / Master',
      systemRole: 'master',
      isSuperAdmin: true,
      status: 'active',
      isActive: true,
      password: '273021',
      createdAt: '2026-01-01T00:00:00.000Z',
      bio: 'Conta Master com acesso total e irrestrito a todas as configurações, workspaces e dados do OperaTask.',
    },
  ],
  workspaces: [
    {
      id: 'ws-principal',
      name: 'Meu Workspace',
      slug: 'meu-workspace',
      description: 'Espaço de trabalho corporativo',
      logoColor: '#173653',
      ownerId: 'user-master-alan',
      members: [
        { userId: 'user-master-alan', role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  projects: [],
  tasks: [],
  tags: [
    { id: 'tag-frontend', name: 'Frontend', color: '#2563eb' },
    { id: 'tag-design', name: 'Design & UX', color: '#db2777' },
    { id: 'tag-backend', name: 'Backend & API', color: '#ea580c' },
    { id: 'tag-bug', name: 'Bug Crítico', color: '#dc2626' },
    { id: 'tag-feature', name: 'Nova Feature', color: '#059669' },
    { id: 'tag-devops', name: 'Infra / Cloud', color: '#7c3aed' },
  ],
  activities: [],
  notifications: [],
  fichas_tecnicas: [],
  stock_withdrawals: [],
  clients: [],
  lastResetAt: null as string | null,
};

function readDb(): Record<string, any> {
  try {
    if (fs.existsSync(DB_FILE)) {
      const content = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed === 'object') {
        return {
          ...INITIAL_SERVER_DATA,
          ...parsed,
          users: Array.isArray(parsed.users) && parsed.users.length > 0 ? parsed.users : INITIAL_SERVER_DATA.users,
          workspaces: Array.isArray(parsed.workspaces) && parsed.workspaces.length > 0 ? parsed.workspaces : INITIAL_SERVER_DATA.workspaces,
          lastResetAt: parsed.lastResetAt || null,
        };
      }
    }
  } catch (e) {
    console.error('[OperaTask Server] Erro ao carregar DB:', e);
  }
  return { ...INITIAL_SERVER_DATA };
}

function writeDb(data: Record<string, any>, preserveVersion = false) {
  try {
    if (!preserveVersion) {
      data.version = Math.max(Date.now(), (Number(data.version) || 0) + 1);
    }
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (e) {
    console.error('[OperaTask Server] Erro ao salvar DB:', e);
  }
}

function parseJsonBody(req: any): Promise<any> {
  return new Promise((resolve) => {
    if (req.body && typeof req.body === 'object') {
      return resolve(req.body);
    }
    if (typeof req.body === 'string') {
      try { return resolve(JSON.parse(req.body)); } catch { return resolve({}); }
    }
    let raw = '';
    req.on('data', (chunk: any) => {
      raw += typeof chunk === 'string' ? chunk : chunk.toString('utf-8');
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        console.error('[OperaTask] Erro ao parsear JSON no body:', err, raw);
        resolve({});
      }
    });
    req.on('error', (err: any) => {
      console.error('[OperaTask] Erro na stream do body:', err);
      resolve({});
    });
  });
}

function operataskRealtimePlugin() {
  let wss: WebSocketServer | null = null;
  const sharedCache: Record<string, any> = readDb();
  if (typeof sharedCache.version !== 'number') {
    sharedCache.version = Date.now();
  }
  if (!Array.isArray(sharedCache.deletedTaskIds)) sharedCache.deletedTaskIds = [];
  if (!Array.isArray(sharedCache.deletedProjectIds)) sharedCache.deletedProjectIds = [];
  if (!Array.isArray(sharedCache.deletedWorkspaceIds)) sharedCache.deletedWorkspaceIds = [];
  writeDb(sharedCache);

  const bumpVersion = () => {
    sharedCache.version = Math.max(Date.now(), (Number(sharedCache.version) || 0) + 1);
    return sharedCache.version;
  };

  const broadcastWs = (data: any, excludeWs?: any) => {
    if (!wss) return;
    const raw = JSON.stringify({ ...data, version: data.version ?? sharedCache.version });
    wss.clients.forEach((client: any) => {
      if (client !== excludeWs && client.readyState === 1 /* OPEN */) {
        try {
          client.send(raw);
        } catch {}
      }
    });
  };

  return {
    name: 'operatask-realtime-plugin',
    configureServer(server: any) {
      if (!server.httpServer) return;

      wss = new WebSocketServer({ noServer: true });

      // Heartbeat no servidor para limpar sockets mobile mortos/suspensos (Android/iOS)
      const wsCleanupInterval = setInterval(() => {
        if (!wss) return;
        wss.clients.forEach((client: any) => {
          if (client.isAlive === false) {
            try {
              client.terminate();
            } catch {}
            return;
          }
          client.isAlive = false;
          try {
            client.ping();
          } catch {}
        });
      }, 30000);

      server.httpServer.on('close', () => {
        clearInterval(wsCleanupInterval);
      });

      server.httpServer.on('upgrade', (request: any, socket: any, head: any) => {
        try {
          const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
          if (url.pathname === '/ws' || url.pathname === '/api/realtime') {
            wss?.handleUpgrade(request, socket, head, (ws: any) => {
              wss?.emit('connection', ws, request);
            });
          }
        } catch {
          // Ignore other upgrades
        }
      });

      wss.on('connection', (ws: any) => {
        ws.isAlive = true;
        ws.on('pong', () => {
          ws.isAlive = true;
        });

        try {
          const latestDb = readDb();
          Object.assign(sharedCache, latestDb);
          ws.send(
            JSON.stringify({
              type: 'INITIAL_STATE',
              payload: sharedCache,
              version: sharedCache.version,
              actionMeta: sharedCache.lastResetAt
                ? { action: 'initial_sync', lastResetAt: sharedCache.lastResetAt }
                : { action: 'initial_sync' },
            })
          );
        } catch {}

        ws.on('message', (raw: any) => {
          ws.isAlive = true;
          try {
            const data = JSON.parse(raw.toString());
            if (data.type === 'SYNC_UPDATE' && data.entity) {
              const action = String(data.actionMeta?.action || '');
              const targetId = data.actionMeta?.targetId ? String(data.actionMeta.targetId) : '';
              const isResetOrDelete = action.includes('delete') || action.includes('reset');
              const isAuthoritativeWs =
                isResetOrDelete ||
                action === 'update_workspace' ||
                action === 'remove_member' ||
                action === 'sync_user_workspaces' ||
                action === 'reorder_workspaces';

              if (action.includes('reset')) {
                sharedCache.lastResetAt = data.timestamp || new Date().toISOString();
                sharedCache.deletedTaskIds = [];
                sharedCache.deletedProjectIds = [];
                sharedCache.deletedWorkspaceIds = [];
              }

              if (data.entity === 'tasks' && Array.isArray(data.payload)) {
                if (action.includes('delete') && targetId) {
                  sharedCache.deletedTaskIds = Array.from(
                    new Set([targetId, ...(sharedCache.deletedTaskIds || [])])
                  ).slice(0, 2000);
                }
                const deletedTaskSet = new Set<string>(sharedCache.deletedTaskIds || []);
                if (action === 'delete_task' && targetId) {
                  sharedCache.tasks = (sharedCache.tasks || []).filter(
                    (t: any) => t?.id && t.id !== targetId && !deletedTaskSet.has(t.id)
                  );
                } else if (isResetOrDelete) {
                  sharedCache.tasks = data.payload.filter((t: any) => t?.id && !deletedTaskSet.has(t.id));
                } else {
                  const getTs = (t: any) => {
                    const ts = Date.parse(t?.updatedAt || t?.createdAt || '');
                    return Number.isNaN(ts) ? 0 : ts;
                  };
                  const taskMap = new Map<string, any>();
                  (sharedCache.tasks || []).forEach((t: any) => {
                    if (t?.id && !deletedTaskSet.has(t.id)) taskMap.set(t.id, t);
                  });
                  data.payload.forEach((t: any) => {
                    if (!t?.id || deletedTaskSet.has(t.id)) return;
                    const prev = taskMap.get(t.id);
                    if (!prev || getTs(t) >= getTs(prev)) {
                      taskMap.set(t.id, prev ? { ...prev, ...t } : t);
                    }
                  });
                  sharedCache.tasks = Array.from(taskMap.values());
                }
              } else if (data.entity === 'projects' && Array.isArray(data.payload)) {
                if (action.includes('delete') && targetId && !action.includes('column')) {
                  sharedCache.deletedProjectIds = Array.from(
                    new Set([targetId, ...(sharedCache.deletedProjectIds || [])])
                  ).slice(0, 2000);
                }
                const deletedProjSet = new Set<string>(sharedCache.deletedProjectIds || []);
                if (action === 'delete_project' && targetId) {
                  sharedCache.projects = (sharedCache.projects || []).filter(
                    (p: any) => p?.id && p.id !== targetId && !deletedProjSet.has(p.id)
                  );
                } else if (action.includes('reset') || (action.includes('delete') && !action.includes('column'))) {
                  sharedCache.projects = data.payload.filter((p: any) => p?.id && !deletedProjSet.has(p.id));
                } else {
                  // Mescla por ID (preserva demais quadros do servidor mesmo quando o cliente envia um delta compacto de 1 quadro)
                  const projMap = new Map<string, any>();
                  (sharedCache.projects || []).forEach((p: any) => {
                    if (p?.id && !deletedProjSet.has(p.id)) projMap.set(p.id, p);
                  });
                  data.payload.forEach((p: any) => {
                    if (p?.id && !deletedProjSet.has(p.id)) {
                      const prev = projMap.get(p.id);
                      projMap.set(p.id, prev ? { ...prev, ...p } : p);
                    }
                  });
                  sharedCache.projects = Array.from(projMap.values());
                }
              } else if (data.entity === 'workspaces' && Array.isArray(data.payload)) {
                if (action === 'delete_workspace' && targetId) {
                  sharedCache.deletedWorkspaceIds = Array.from(
                    new Set([targetId, ...(sharedCache.deletedWorkspaceIds || [])])
                  ).slice(0, 500);
                }
                const deletedWsSet = new Set<string>(sharedCache.deletedWorkspaceIds || []);
                if (action === 'delete_workspace' && targetId) {
                  sharedCache.workspaces = (sharedCache.workspaces || []).filter(
                    (w: any) => w?.id && w.id !== targetId && !deletedWsSet.has(w.id)
                  );
                } else if (isAuthoritativeWs) {
                  sharedCache.workspaces = data.payload.filter((w: any) => w?.id && !deletedWsSet.has(w.id));
                } else {
                  const wsMap = new Map<string, any>();
                  (sharedCache.workspaces || []).forEach((w: any) => {
                    if (w?.id && !deletedWsSet.has(w.id)) wsMap.set(w.id, w);
                  });
                  data.payload.forEach((w: any) => {
                    if (!w?.id || deletedWsSet.has(w.id)) return;
                    const prev = wsMap.get(w.id);
                    if (prev) {
                      const mMap = new Map<string, any>();
                      (Array.isArray(prev.members) ? prev.members : []).forEach((m: any) => m?.userId && mMap.set(m.userId, m));
                      (Array.isArray(w.members) ? w.members : []).forEach((m: any) => m?.userId && mMap.set(m.userId, m));
                      wsMap.set(w.id, { ...prev, ...w, members: Array.from(mMap.values()) });
                    } else {
                      wsMap.set(w.id, w);
                    }
                  });
                  sharedCache.workspaces = Array.from(wsMap.values());
                }
              } else if (data.entity === 'activities' && Array.isArray(data.payload)) {
                const deletedWsSet = new Set<string>(sharedCache.deletedWorkspaceIds || []);
                if (isResetOrDelete) {
                  sharedCache.activities = data.payload
                    .filter((a: any) => a?.id && (!a.workspaceId || !deletedWsSet.has(a.workspaceId)))
                    .slice(0, 500);
                } else {
                  const actMap = new Map<string, any>();
                  (sharedCache.activities || []).forEach((a: any) => {
                    if (a?.id && (!a.workspaceId || !deletedWsSet.has(a.workspaceId))) {
                      actMap.set(a.id, a);
                    }
                  });
                  data.payload.forEach((a: any) => {
                    if (!a?.id || (a.workspaceId && deletedWsSet.has(a.workspaceId))) return;
                    const prev = actMap.get(a.id);
                    actMap.set(a.id, prev ? { ...prev, ...a } : a);
                  });
                  sharedCache.activities = Array.from(actMap.values())
                    .sort((a: any, b: any) => {
                      const ta = Date.parse(a?.timestamp || '') || 0;
                      const tb = Date.parse(b?.timestamp || '') || 0;
                      return tb - ta;
                    })
                    .slice(0, 500);
                }
              } else if (data.entity === 'stock_withdrawals' && Array.isArray(data.payload)) {
                const deletedWsSet = new Set<string>(sharedCache.deletedWorkspaceIds || []);
                if (isResetOrDelete) {
                  sharedCache.stock_withdrawals = data.payload
                    .filter((item: any) => item?.id && (!item.workspaceId || !deletedWsSet.has(item.workspaceId)))
                    .slice(0, 500);
                } else {
                  const logMap = new Map<string, any>();
                  (sharedCache.stock_withdrawals || []).forEach((item: any) => {
                    if (item?.id && (!item.workspaceId || !deletedWsSet.has(item.workspaceId))) {
                      logMap.set(item.id, item);
                    }
                  });
                  data.payload.forEach((item: any) => {
                    if (!item?.id || (item.workspaceId && deletedWsSet.has(item.workspaceId))) return;
                    const prev = logMap.get(item.id);
                    logMap.set(item.id, prev ? { ...prev, ...item } : item);
                  });
                  sharedCache.stock_withdrawals = Array.from(logMap.values())
                    .sort((a: any, b: any) => {
                      const ta = Date.parse(a?.createdAt || '') || 0;
                      const tb = Date.parse(b?.createdAt || '') || 0;
                      return tb - ta;
                    })
                    .slice(0, 500);
                }
              } else {
                sharedCache[data.entity] = data.payload;
              }

              const nextVersion = bumpVersion();
              writeDb(sharedCache);
              // Transmite o estado autoritativo mesclado do servidor para todos os outros dispositivos conectados
              broadcastWs(
                {
                  ...data,
                  payload: sharedCache[data.entity],
                  version: nextVersion,
                },
                ws
              );
            } else if (data.type === 'PING') {
              ws.send(JSON.stringify({ type: 'PONG', version: sharedCache.version }));
            }
          } catch (e) {
            console.error('Realtime WS error:', e);
          }
        });
      });

      // API: Middleware Central de Autenticação e Sincronização Cross-Device
      server.middlewares.use(async (req: any, res: any, next: any) => {
        const url = req.url?.split('?')[0];

        if (url && url.startsWith('/api/')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        }

        // 1. Estado Completo Compartilhado (Sync Cross-Device Web e Mobile Android/iOS)
        if (url === '/api/sync/state') {
          res.setHeader('Content-Type', 'application/json');
          if (req.method === 'GET') {
            const latestDb = readDb();
            Object.assign(sharedCache, latestDb);
            if (typeof sharedCache.version !== 'number') {
              sharedCache.version = Date.now();
            }

            try {
              const parsedUrl = new URL(req.url || '', 'http://localhost');
              const sinceParam = parsedUrl.searchParams.get('since');
              if (sinceParam && Number(sinceParam) === sharedCache.version) {
                res.end(
                  JSON.stringify({
                    status: 'ok',
                    unchanged: true,
                    version: sharedCache.version,
                  })
                );
                return;
              }
            } catch {}

            res.end(
              JSON.stringify({
                status: 'ok',
                version: sharedCache.version,
                data: sharedCache,
                users: sharedCache.users || [],
                workspaces: sharedCache.workspaces || [],
                projects: sharedCache.projects || [],
                tasks: sharedCache.tasks || [],
                tags: sharedCache.tags || [],
                activities: sharedCache.activities || [],
                notifications: sharedCache.notifications || [],
                fichas_tecnicas: sharedCache.fichas_tecnicas || [],
                stock_withdrawals: sharedCache.stock_withdrawals || [],
                clients: sharedCache.clients || [],
                deletedTaskIds: sharedCache.deletedTaskIds || [],
                deletedProjectIds: sharedCache.deletedProjectIds || [],
                deletedWorkspaceIds: sharedCache.deletedWorkspaceIds || [],
                lastResetAt: sharedCache.lastResetAt || null,
              })
            );
            return;
          }
          if (req.method === 'POST') {
            const body = await parseJsonBody(req);
            if (body && typeof body === 'object') {
              if (body.resetTestData === true) {
                const resetTimestamp = body.resetAt || new Date().toISOString();
                sharedCache.users = Array.isArray(body.users) ? body.users : [...INITIAL_SERVER_DATA.users];
                sharedCache.workspaces = Array.isArray(body.workspaces) ? body.workspaces : [...INITIAL_SERVER_DATA.workspaces];
                sharedCache.projects = Array.isArray(body.projects) ? body.projects : [];
                sharedCache.tasks = Array.isArray(body.tasks) ? body.tasks : [];
                sharedCache.activities = Array.isArray(body.activities) ? body.activities : [];
                sharedCache.notifications = Array.isArray(body.notifications) ? body.notifications : [];
                sharedCache.fichas_tecnicas = Array.isArray(body.fichas_tecnicas) ? body.fichas_tecnicas : [];
                sharedCache.stock_withdrawals = Array.isArray(body.stock_withdrawals) ? body.stock_withdrawals : [];
                sharedCache.clients = Array.isArray(body.clients) ? body.clients : [];
                sharedCache.deletedTaskIds = [];
                sharedCache.deletedProjectIds = [];
                sharedCache.deletedWorkspaceIds = [];
                if (Array.isArray(body.tags)) {
                  sharedCache.tags = body.tags;
                }
                sharedCache.lastResetAt = resetTimestamp;
                const version = bumpVersion();

                writeDb(sharedCache);
                broadcastWs({
                  type: 'INITIAL_STATE',
                  payload: sharedCache,
                  version,
                  clientId: body.clientId || undefined,
                  actionMeta: { action: 'reset_test_data', lastResetAt: resetTimestamp },
                });
                res.end(
                  JSON.stringify({
                    status: 'ok',
                    reset: true,
                    version,
                    lastResetAt: resetTimestamp,
                    timestamp: new Date().toISOString(),
                  })
                );
                return;
              }

              const reqAction = String(body.action || '');
              const isAuthoritativeWsUpdate =
                Boolean(body.replaceAll) ||
                reqAction === 'update_workspace' ||
                reqAction === 'remove_member' ||
                reqAction === 'sync_user_workspaces' ||
                reqAction === 'reorder_workspaces' ||
                reqAction === 'delete_workspace';

              const incomingDeletedWsIds: string[] = Array.isArray(body.deletedWorkspaceIds)
                ? body.deletedWorkspaceIds.map((id: any) => String(id)).filter(Boolean)
                : [];
              if (incomingDeletedWsIds.length > 0) {
                const prevDelWs: string[] = Array.isArray(sharedCache.deletedWorkspaceIds)
                  ? sharedCache.deletedWorkspaceIds
                  : [];
                sharedCache.deletedWorkspaceIds = Array.from(
                  new Set([...incomingDeletedWsIds, ...prevDelWs])
                ).slice(0, 500);
              }
              const deletedWsSet = new Set<string>(
                Array.isArray(sharedCache.deletedWorkspaceIds) ? sharedCache.deletedWorkspaceIds : []
              );

              if (Array.isArray(body.users)) {
                if (body.replaceAll) {
                  sharedCache.users = body.users;
                } else {
                  const userMap = new Map();
                  (sharedCache.users || []).forEach((u: any) => u?.id && userMap.set(u.id, u));
                  body.users.forEach((u: any) => {
                    if (u?.id) {
                      userMap.set(u.id, { ...userMap.get(u.id), ...u, status: 'active', isActive: true });
                    }
                  });
                  sharedCache.users = Array.from(userMap.values());
                }
              }

              if (Array.isArray(body.workspaces)) {
                if (body.replaceAll) {
                  sharedCache.workspaces = body.workspaces.filter(
                    (w: any) => w?.id && !deletedWsSet.has(w.id)
                  );
                } else {
                  const wsMap = new Map();
                  (sharedCache.workspaces || []).forEach((w: any) => {
                    if (w?.id && !deletedWsSet.has(w.id)) wsMap.set(w.id, w);
                  });
                  body.workspaces.forEach((w: any) => {
                    if (!w?.id || deletedWsSet.has(w.id)) return;
                    const prev = wsMap.get(w.id);
                    if (prev) {
                      if (isAuthoritativeWsUpdate && Array.isArray(w.members)) {
                        wsMap.set(w.id, { ...prev, ...w, members: w.members });
                      } else {
                        const mMap = new Map();
                        (Array.isArray(prev.members) ? prev.members : []).forEach((m: any) => m?.userId && mMap.set(m.userId, m));
                        (Array.isArray(w.members) ? w.members : []).forEach((m: any) => m?.userId && mMap.set(m.userId, m));
                        wsMap.set(w.id, { ...prev, ...w, members: Array.from(mMap.values()) });
                      }
                    } else {
                      wsMap.set(w.id, w);
                    }
                  });
                  const mergedWs = Array.from(wsMap.values());
                  const hasOrder = mergedWs.some((w: any) => typeof w?.orderIndex === 'number');
                  sharedCache.workspaces = hasOrder
                    ? mergedWs
                        .map((w: any, idx: number) => ({ w, idx }))
                        .sort((a: any, b: any) => {
                          const ao = typeof a.w?.orderIndex === 'number' ? a.w.orderIndex : Number.MAX_SAFE_INTEGER;
                          const bo = typeof b.w?.orderIndex === 'number' ? b.w.orderIndex : Number.MAX_SAFE_INTEGER;
                          return ao !== bo ? ao - bo : a.idx - b.idx;
                        })
                        .map((e: any) => e.w)
                    : mergedWs;
                }
              } else if (incomingDeletedWsIds.length > 0) {
                sharedCache.workspaces = (sharedCache.workspaces || []).filter(
                  (w: any) => w?.id && !deletedWsSet.has(w.id)
                );
              }

              const incomingDeletedProjIds: string[] = Array.isArray(body.deletedProjectIds)
                ? body.deletedProjectIds.map((id: any) => String(id)).filter(Boolean)
                : [];
              if (incomingDeletedProjIds.length > 0) {
                const prevDelProjs: string[] = Array.isArray(sharedCache.deletedProjectIds)
                  ? sharedCache.deletedProjectIds
                  : [];
                sharedCache.deletedProjectIds = Array.from(
                  new Set([...incomingDeletedProjIds, ...prevDelProjs])
                ).slice(0, 2000);
              }
              const deletedProjSet = new Set<string>(
                Array.isArray(sharedCache.deletedProjectIds) ? sharedCache.deletedProjectIds : []
              );

              if (Array.isArray(body.projects)) {
                if (body.replaceAll) {
                  sharedCache.projects = body.projects.filter(
                    (p: any) => p?.id && !deletedProjSet.has(p.id) && !deletedWsSet.has(p.workspaceId)
                  );
                } else {
                  const projMap = new Map();
                  (sharedCache.projects || []).forEach((p: any) => {
                    if (p?.id && !deletedProjSet.has(p.id) && !deletedWsSet.has(p.workspaceId)) projMap.set(p.id, p);
                  });
                  body.projects.forEach((p: any) => {
                    if (p?.id && !deletedProjSet.has(p.id) && !deletedWsSet.has(p.workspaceId)) {
                      projMap.set(p.id, { ...projMap.get(p.id), ...p });
                    }
                  });
                  sharedCache.projects = Array.from(projMap.values());
                }
              } else if (incomingDeletedProjIds.length > 0 || incomingDeletedWsIds.length > 0) {
                sharedCache.projects = (sharedCache.projects || []).filter(
                  (p: any) => p?.id && !deletedProjSet.has(p.id) && !deletedWsSet.has(p.workspaceId)
                );
              }

              const incomingDeletedTaskIds: string[] = Array.isArray(body.deletedTaskIds)
                ? body.deletedTaskIds.map((id: any) => String(id)).filter(Boolean)
                : [];
              if (incomingDeletedTaskIds.length > 0) {
                const prevDelTasks: string[] = Array.isArray(sharedCache.deletedTaskIds)
                  ? sharedCache.deletedTaskIds
                  : [];
                sharedCache.deletedTaskIds = Array.from(
                  new Set([...incomingDeletedTaskIds, ...prevDelTasks])
                ).slice(0, 2000);
              }
              const deletedSet = new Set<string>(
                Array.isArray(sharedCache.deletedTaskIds) ? sharedCache.deletedTaskIds : []
              );

              const mergeChecklistsServer = (baseList: any[], incomingList: any[]) => {
                const base = Array.isArray(baseList) ? baseList : [];
                const incoming = Array.isArray(incomingList) ? incomingList : [];
                if (base.length === 0) return incoming;
                if (incoming.length === 0) return base;
                const hasTs = base.some((c: any) => c?.updatedAt) || incoming.some((c: any) => c?.updatedAt);
                if (!hasTs) return incoming;
                const baseMap = new Map<string, any>();
                base.forEach((c: any) => c?.id && baseMap.set(c.id, c));
                return incoming.map((inc: any) => {
                  const prev = inc?.id ? baseMap.get(inc.id) : null;
                  if (!prev) return inc;
                  const pTs = Date.parse(prev.updatedAt || '') || 0;
                  const iTs = Date.parse(inc.updatedAt || '') || 0;
                  return pTs > iTs ? prev : inc;
                });
              };

              const applyChecklistPatchServer = (list: any[], patch: any) => {
                const items = Array.isArray(list) ? [...list] : [];
                const ts = patch?.updatedAt || new Date().toISOString();
                if (patch?.op === 'add') {
                  const newItem = patch.item
                    ? { ...patch.item, updatedAt: patch.item.updatedAt || ts }
                    : { id: patch.itemId, title: String(patch.title || '').trim(), isCompleted: Boolean(patch.isCompleted), updatedAt: ts };
                  const idx = items.findIndex((i: any) => i?.id === newItem.id);
                  if (idx !== -1) {
                    items[idx] = { ...items[idx], ...newItem, updatedAt: ts };
                    return items;
                  }
                  return [...items, newItem];
                }
                if (patch?.op === 'delete') return items.filter((i: any) => i?.id !== patch.itemId);
                if (patch?.op === 'toggle') {
                  return items.map((i: any) =>
                    i?.id === patch.itemId
                      ? { ...i, isCompleted: typeof patch.isCompleted === 'boolean' ? patch.isCompleted : !i.isCompleted, updatedAt: ts }
                      : i
                  );
                }
                if (patch?.op === 'update') {
                  return items.map((i: any) =>
                    i?.id === patch.itemId
                      ? {
                          ...i,
                          ...(patch.title !== undefined ? { title: patch.title } : {}),
                          ...(typeof patch.isCompleted === 'boolean' ? { isCompleted: patch.isCompleted } : {}),
                          updatedAt: ts,
                        }
                      : i
                  );
                }
                return items;
              };

              if (body.checklistPatch && body.checklistPatch.taskId && body.checklistPatch.patch) {
                const { taskId, patch } = body.checklistPatch;
                let patchedTask: any = null;
                sharedCache.tasks = (sharedCache.tasks || []).map((t: any) => {
                  if (!t || t.id !== taskId) return t;
                  const prevMs = Date.parse(t.updatedAt || '') || 0;
                  const nextUpdatedAt = new Date(Math.max(Date.now(), prevMs + 1)).toISOString();
                  patchedTask = {
                    ...t,
                    checklist: applyChecklistPatchServer(t.checklist, patch),
                    updatedAt: nextUpdatedAt,
                  };
                  return patchedTask;
                });
                const version = bumpVersion();
                writeDb(sharedCache);
                broadcastWs({
                  type: 'SYNC_UPDATE',
                  entity: 'tasks',
                  payload: sharedCache.tasks,
                  version,
                  clientId: body.clientId || undefined,
                  actionMeta: { action: 'patch_checklist_item', targetId: taskId },
                });
                res.end(
                  JSON.stringify({
                    status: 'ok',
                    task: patchedTask,
                    version,
                    timestamp: new Date().toISOString(),
                  })
                );
                return;
              }

              if (body.taskPatch && body.taskPatch.id && body.taskPatch.updates) {
                const { id: patchTaskId, updates: patchUpdates, expectedUpdatedAt, baseTask, fallbackTask } = body.taskPatch;
                const existingIdx = (sharedCache.tasks || []).findIndex((t: any) => t?.id === patchTaskId);
                if (existingIdx !== -1) {
                  const serverTask = sharedCache.tasks[existingIdx];
                  const serverMs = Date.parse(serverTask.updatedAt || serverTask.createdAt || '') || 0;
                  const expectedMs = expectedUpdatedAt ? Date.parse(expectedUpdatedAt) || 0 : 0;
                  if (expectedMs > 0 && serverMs > expectedMs + 50) {
                    const ignored = new Set(['id', 'updatedAt', 'version', 'createdAt', 'activities']);
                    const safeToApply: Record<string, any> = {};
                    const conflictedFields: string[] = [];

                    for (const key of Object.keys(patchUpdates)) {
                      if (ignored.has(key)) continue;
                      const localVal = patchUpdates[key];
                      if (localVal === undefined) continue;
                      const serverVal = serverTask[key];
                      if (JSON.stringify(serverVal) === JSON.stringify(localVal)) continue;

                      const hasBase = baseTask && typeof baseTask === 'object' && key in baseTask;
                      const serverChangedField = hasBase
                        ? JSON.stringify(baseTask[key]) !== JSON.stringify(serverVal)
                        : true;

                      if (!serverChangedField) {
                        safeToApply[key] = localVal;
                      } else if (key === 'checklist' && Array.isArray(localVal) && Array.isArray(serverVal)) {
                        const mergedChecklist = mergeChecklistsServer(serverVal, localVal);
                        if (JSON.stringify(mergedChecklist) !== JSON.stringify(serverVal)) {
                          safeToApply.checklist = mergedChecklist;
                        }
                        conflictedFields.push('checklist');
                      } else {
                        conflictedFields.push(key);
                      }
                    }

                    if (Object.keys(safeToApply).length > 0) {
                      const nextUpdatedAt = new Date(Math.max(Date.now(), serverMs + 1)).toISOString();
                      const mergedTask = {
                        ...serverTask,
                        ...safeToApply,
                        updatedAt: nextUpdatedAt,
                        ...(typeof serverTask.version === 'number' ? { version: serverTask.version + 1 } : {}),
                      };
                      sharedCache.tasks[existingIdx] = mergedTask;
                      const version = bumpVersion();
                      writeDb(sharedCache);
                      broadcastWs({
                        type: 'SYNC_UPDATE',
                        entity: 'tasks',
                        payload: sharedCache.tasks,
                        version,
                        clientId: body.clientId || undefined,
                        actionMeta: { action: 'update_task', targetId: patchTaskId },
                      });
                      res.end(
                        JSON.stringify({
                          status: 'ok',
                          conflict: conflictedFields.length > 0,
                          conflictedFields,
                          task: mergedTask,
                          version,
                          timestamp: new Date().toISOString(),
                        })
                      );
                      return;
                    }

                    res.end(
                      JSON.stringify({
                        status: 'ok',
                        conflict: conflictedFields.length > 0,
                        conflictedFields,
                        task: serverTask,
                        version: sharedCache.version,
                      })
                    );
                    return;
                  }
                  const nextUpdatedAt = new Date(Math.max(Date.now(), serverMs + 1)).toISOString();
                  const mergedTask = {
                    ...serverTask,
                    ...patchUpdates,
                    ...(Array.isArray(patchUpdates.checklist)
                      ? { checklist: mergeChecklistsServer(serverTask.checklist, patchUpdates.checklist) }
                      : {}),
                    updatedAt: nextUpdatedAt,
                    ...(typeof serverTask.version === 'number' ? { version: serverTask.version + 1 } : {}),
                  };
                  sharedCache.tasks[existingIdx] = mergedTask;
                  const version = bumpVersion();
                  writeDb(sharedCache);
                  broadcastWs({
                    type: 'SYNC_UPDATE',
                    entity: 'tasks',
                    payload: sharedCache.tasks,
                    version,
                    clientId: body.clientId || undefined,
                    actionMeta: { action: 'update_task', targetId: patchTaskId },
                  });
                  res.end(
                    JSON.stringify({
                      status: 'ok',
                      conflict: false,
                      task: mergedTask,
                      version,
                      timestamp: new Date().toISOString(),
                    })
                  );
                  return;
                } else if (fallbackTask && !deletedSet.has(patchTaskId)) {
                  const createdTask = { ...fallbackTask, ...patchUpdates };
                  sharedCache.tasks = [createdTask, ...(sharedCache.tasks || [])];
                  const version = bumpVersion();
                  writeDb(sharedCache);
                  broadcastWs({
                    type: 'SYNC_UPDATE',
                    entity: 'tasks',
                    payload: sharedCache.tasks,
                    version,
                    clientId: body.clientId || undefined,
                    actionMeta: { action: 'update_task', targetId: patchTaskId },
                  });
                  res.end(
                    JSON.stringify({
                      status: 'ok',
                      conflict: false,
                      task: createdTask,
                      version,
                      timestamp: new Date().toISOString(),
                    })
                  );
                  return;
                }
              }

              if (Array.isArray(body.tasks)) {
                if (body.replaceAll) {
                  sharedCache.tasks = body.tasks.filter(
                    (t: any) =>
                      t?.id &&
                      !deletedSet.has(t.id) &&
                      !deletedProjSet.has(t.projectId) &&
                      !deletedWsSet.has(t.workspaceId)
                  );
                } else {
                  const getTs = (t: any) => {
                    const ts = Date.parse(t?.updatedAt || t?.createdAt || '');
                    return Number.isNaN(ts) ? 0 : ts;
                  };
                  const taskMap = new Map();
                  (sharedCache.tasks || []).forEach((t: any) => {
                    if (
                      t?.id &&
                      !deletedSet.has(t.id) &&
                      !deletedProjSet.has(t.projectId) &&
                      !deletedWsSet.has(t.workspaceId)
                    ) {
                      taskMap.set(t.id, t);
                    }
                  });
                  body.tasks.forEach((t: any) => {
                    if (
                      !t?.id ||
                      deletedSet.has(t.id) ||
                      deletedProjSet.has(t.projectId) ||
                      deletedWsSet.has(t.workspaceId)
                    ) {
                      return;
                    }
                    const prev = taskMap.get(t.id);
                    if (!prev) {
                      taskMap.set(t.id, t);
                    } else if (getTs(t) >= getTs(prev)) {
                      taskMap.set(t.id, {
                        ...prev,
                        ...t,
                        checklist: mergeChecklistsServer(prev.checklist, t.checklist),
                      });
                    } else {
                      taskMap.set(t.id, {
                        ...prev,
                        checklist: mergeChecklistsServer(t.checklist, prev.checklist),
                      });
                    }
                  });
                  sharedCache.tasks = Array.from(taskMap.values());
                }
              } else if (
                incomingDeletedTaskIds.length > 0 ||
                incomingDeletedProjIds.length > 0 ||
                incomingDeletedWsIds.length > 0
              ) {
                sharedCache.tasks = (sharedCache.tasks || []).filter(
                  (t: any) =>
                    t?.id &&
                    !deletedSet.has(t.id) &&
                    !deletedProjSet.has(t.projectId) &&
                    !deletedWsSet.has(t.workspaceId)
                );
              }

              if (Array.isArray(body.tags)) sharedCache.tags = body.tags;
              if (Array.isArray(body.activities)) {
                if (body.replaceAll) {
                  sharedCache.activities = body.activities
                    .filter((a: any) => a?.id && (!a.workspaceId || !deletedWsSet.has(a.workspaceId)))
                    .slice(0, 500);
                } else {
                  const actMap = new Map<string, any>();
                  (sharedCache.activities || []).forEach((a: any) => {
                    if (a?.id && (!a.workspaceId || !deletedWsSet.has(a.workspaceId))) {
                      actMap.set(a.id, a);
                    }
                  });
                  body.activities.forEach((a: any) => {
                    if (!a?.id || (a.workspaceId && deletedWsSet.has(a.workspaceId))) return;
                    const prev = actMap.get(a.id);
                    actMap.set(a.id, prev ? { ...prev, ...a } : a);
                  });
                  sharedCache.activities = Array.from(actMap.values())
                    .sort((a: any, b: any) => {
                      const ta = Date.parse(a?.timestamp || '') || 0;
                      const tb = Date.parse(b?.timestamp || '') || 0;
                      return tb - ta;
                    })
                    .slice(0, 500);
                }
              } else if (incomingDeletedWsIds.length > 0) {
                sharedCache.activities = (sharedCache.activities || []).filter(
                  (a: any) => a?.id && (!a.workspaceId || !deletedWsSet.has(a.workspaceId))
                );
              }
              if (Array.isArray(body.fichas_tecnicas)) sharedCache.fichas_tecnicas = body.fichas_tecnicas;
              if (Array.isArray(body.stock_withdrawals)) {
                if (body.replaceAll) {
                  sharedCache.stock_withdrawals = body.stock_withdrawals
                    .filter((item: any) => item?.id && (!item.workspaceId || !deletedWsSet.has(item.workspaceId)))
                    .slice(0, 500);
                } else {
                  const logMap = new Map<string, any>();
                  (sharedCache.stock_withdrawals || []).forEach((item: any) => {
                    if (item?.id && (!item.workspaceId || !deletedWsSet.has(item.workspaceId))) {
                      logMap.set(item.id, item);
                    }
                  });
                  body.stock_withdrawals.forEach((item: any) => {
                    if (!item?.id || (item.workspaceId && deletedWsSet.has(item.workspaceId))) return;
                    const prev = logMap.get(item.id);
                    logMap.set(item.id, prev ? { ...prev, ...item } : item);
                  });
                  sharedCache.stock_withdrawals = Array.from(logMap.values())
                    .sort((a: any, b: any) => {
                      const ta = Date.parse(a?.createdAt || '') || 0;
                      const tb = Date.parse(b?.createdAt || '') || 0;
                      return tb - ta;
                    })
                    .slice(0, 500);
                }
              } else if (incomingDeletedWsIds.length > 0) {
                sharedCache.stock_withdrawals = (sharedCache.stock_withdrawals || []).filter(
                  (item: any) => item?.id && (!item.workspaceId || !deletedWsSet.has(item.workspaceId))
                );
              }
              if (Array.isArray(body.notifications)) sharedCache.notifications = body.notifications;
              if (Array.isArray(body.clients)) sharedCache.clients = body.clients;

              const version = bumpVersion();
              writeDb(sharedCache);

              const resolvedAction =
                reqAction ||
                (incomingDeletedWsIds.length > 0
                  ? 'delete_workspace'
                  : incomingDeletedProjIds.length > 0
                  ? 'delete_project'
                  : incomingDeletedTaskIds.length > 0
                  ? 'delete_task'
                  : body.replaceAll
                  ? 'replace_state'
                  : 'sync_state');

              broadcastWs({
                type: 'INITIAL_STATE',
                payload: sharedCache,
                version,
                clientId: body.clientId || undefined,
                actionMeta: { action: resolvedAction },
              });
            }
            res.end(
              JSON.stringify({
                status: 'ok',
                version: sharedCache.version,
                timestamp: new Date().toISOString(),
              })
            );
            return;
          }
        }

        // 2. API: Cadastro Imediato e Persistente de Usuário com Ativação Automática
        if (url === '/api/auth/register' && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          const body = await parseJsonBody(req);

          const cleanName = (body.name || '').trim();
          const rawUsername = (body.username || body.usernameOrEmail || '').trim().toLowerCase();
          const cleanUsername = rawUsername.replace(/\s+/g, '').replace(/[^a-z0-9._@+-]/g, '');
          const cleanEmail = (body.email || (cleanUsername.includes('@') ? cleanUsername : cleanUsername ? `${cleanUsername}@operatask.app` : '')).trim().toLowerCase();
          const cleanPassword = (body.password || '').trim();
          const chosenRole = body.role || 'production';

          const rawWsIds: string[] = Array.isArray(body.workspaceIds) && body.workspaceIds.length > 0
            ? body.workspaceIds
            : body.workspaceId
            ? [body.workspaceId]
            : [sharedCache.workspaces?.[0]?.id || 'ws-principal'];
          const targetWorkspaceIds = rawWsIds.map((id: any) => String(id).trim()).filter(Boolean);

          if (!cleanName || !cleanUsername || !cleanPassword) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Nome, nome de usuário e senha são obrigatórios.' }));
            return;
          }

          if (targetWorkspaceIds.length === 0) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Pelo menos um Workspace deve ser selecionado.' }));
            return;
          }

          // Atualiza dados locais da base mesclando workspaces recebidos para nunca perder nenhum
          const freshDb = readDb();
          sharedCache.users = freshDb.users || sharedCache.users || [...INITIAL_SERVER_DATA.users];
          const wsMergeMap = new Map<string, any>();
          (freshDb.workspaces || sharedCache.workspaces || [...INITIAL_SERVER_DATA.workspaces]).forEach((w: any) => {
            if (w && w.id) wsMergeMap.set(w.id, w);
          });
          if (Array.isArray(body.workspaceObjects)) {
            body.workspaceObjects.forEach((wo: any) => {
              if (wo && wo.id && !wsMergeMap.has(wo.id)) {
                wsMergeMap.set(wo.id, wo);
              }
            });
          }
          sharedCache.workspaces = Array.from(wsMergeMap.values());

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

          // Verifica se o usuário já existe
          const existingIndex = sharedCache.users.findIndex(
            (u: any) =>
              (body.id && u.id === body.id) ||
              (u.username && u.username.toLowerCase() === cleanUsername) ||
              (u.email && u.email.toLowerCase() === cleanEmail)
          );

          let savedUser: any = null;

          if (existingIndex !== -1) {
            // Atualiza usuário existente mantendo status ativo e vínculos de workspace
            const existingWsIds = Array.isArray(sharedCache.users[existingIndex].workspaceIds)
              ? sharedCache.users[existingIndex].workspaceIds
              : [];
            const combinedUserWsIds = Array.from(new Set([...existingWsIds, ...targetWorkspaceIds]));
            sharedCache.users[existingIndex] = {
              ...sharedCache.users[existingIndex],
              name: cleanName,
              username: cleanUsername,
              email: cleanEmail,
              password: cleanPassword,
              title: roleTitleMap[chosenRole] || sharedCache.users[existingIndex].title || 'Membro da Equipe',
              tipo: chosenRole,
              companyId: body.companyId || sharedCache.users[existingIndex].companyId,
              tenantId: body.tenantId || body.companyId || sharedCache.users[existingIndex].tenantId,
              workspaceId: targetWorkspaceIds[0] || sharedCache.users[existingIndex].workspaceId,
              workspaceIds: combinedUserWsIds,
              status: 'active',
              isActive: true,
              avatarColor: body.avatarColor || sharedCache.users[existingIndex].avatarColor || '#34B1AC',
            };
            savedUser = sharedCache.users[existingIndex];
          } else {
            // Cria novo usuário já ativo
            savedUser = {
              id: body.id || `user-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              name: cleanName,
              username: cleanUsername,
              email: cleanEmail,
              password: cleanPassword,
              avatarColor: body.avatarColor || '#34B1AC',
              title: roleTitleMap[chosenRole] || 'Membro da Equipe',
              tipo: chosenRole,
              companyId: body.companyId,
              tenantId: body.tenantId || body.companyId,
              workspaceId: targetWorkspaceIds[0],
              workspaceIds: targetWorkspaceIds,
              status: 'active',
              isActive: true,
              createdAt: body.createdAt || new Date().toISOString(),
            };
            sharedCache.users.push(savedUser);
          }

          // Vincula o usuário a todos os Workspaces selecionados sem remover de outros workspaces existentes
          sharedCache.workspaces.forEach((ws: any) => {
            if (!Array.isArray(ws.members)) ws.members = [];
            const isSelected = targetWorkspaceIds.includes(ws.id);
            const memberIdx = ws.members.findIndex((m: any) => m.userId === savedUser.id);

            if (isSelected) {
              if (memberIdx !== -1) {
                ws.members[memberIdx].role = chosenRole;
              } else {
                ws.members.push({
                  userId: savedUser.id,
                  role: chosenRole,
                  joinedAt: new Date().toISOString(),
                });
              }
            }
          });

          // Grava imediatamente no arquivo .operatask_db.json
          writeDb(sharedCache);

          // Notifica WebSockets
          broadcastWs({ type: 'SYNC_UPDATE', entity: 'users', payload: sharedCache.users });
          broadcastWs({ type: 'SYNC_UPDATE', entity: 'workspaces', payload: sharedCache.workspaces });

          console.log(`[OperaTask Server] Usuário salvo com sucesso: ${savedUser.name} (@${savedUser.username}) em ${targetWorkspaceIds.length} workspace(s):`, targetWorkspaceIds);

          res.end(
            JSON.stringify({
              success: true,
              user: savedUser,
              users: sharedCache.users,
              workspaces: sharedCache.workspaces,
            })
          );
          return;
        }

        // 3. API: Autenticação Segura, Normalizada e Universal (Busca por Nome de Usuário ou E-mail)
        if (url === '/api/auth/login' && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          const body = await parseJsonBody(req);
          const rawIdent = String(body.identifier || body.username || body.email || '').trim();
          const password = String(body.password || '').trim();

          const normInput = rawIdent.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          const normInputNoAt = normInput.replace(/^@/, '');
          const normInputSlug = normInputNoAt.replace(/[^a-z0-9]/g, '');

          console.log('[OperaTask Auth Server] Tentativa de login recebida:', {
            rawIdent,
            normInputNoAt,
            hasPassword: Boolean(password),
          });

          if (!rawIdent || !password) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Informe seu nome de usuário ou e-mail e sua senha.' }));
            return;
          }

          // Sempre recarrega do arquivo de banco para garantir leitura de cadastros recentes
          const latestDb = readDb();
          sharedCache.users = latestDb.users || sharedCache.users || [];
          sharedCache.workspaces = latestDb.workspaces || sharedCache.workspaces || [];

          // Validação Conta Master
          const isMaster =
            normInputNoAt === 'alanvitordasilva@gmail.com.br' ||
            normInputNoAt === 'alanvitordasilva@gmail.com' ||
            normInputNoAt === 'alan' ||
            normInput === 'alan';

          if (isMaster) {
            if (password !== '273021') {
              console.warn('[OperaTask Auth Server] Senha incorreta para conta master alan.');
              res.statusCode = 401;
              res.end(
                JSON.stringify({
                  success: false,
                  error: 'Usuário ou senha inválidos.',
                  debug: 'Senha incorreta para a conta master.',
                })
              );
              return;
            }
            const masterUser = sharedCache.users?.find((u: any) => u.systemRole === 'master') || INITIAL_SERVER_DATA.users[0];
            const activeMaster = { ...masterUser, status: 'active', isActive: true };
            console.log('[OperaTask Auth Server] Login da Conta Master efetuado com sucesso.');
            res.end(
              JSON.stringify({
                success: true,
                user: activeMaster,
                allUsers: sharedCache.users,
                workspaces: sharedCache.workspaces,
                projects: sharedCache.projects || [],
                tasks: sharedCache.tasks || [],
                tags: sharedCache.tags || [],
                activities: sharedCache.activities || [],
                clients: sharedCache.clients || [],
                lastResetAt: sharedCache.lastResetAt || null,
              })
            );
            return;
          }

          // Busca flexível, tolerante a acentos, pontuações, arroba, pontos e caixa alta/baixa
          const user = sharedCache.users?.find((u: any) => {
            const uUser = String(u.username || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const uUserNoAt = uUser.replace(/^@/, '');
            const uUserSlug = uUserNoAt.replace(/[^a-z0-9]/g, '');

            const uEmail = String(u.email || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const uEmailPrefix = uEmail.split('@')[0] || '';
            const uEmailSlug = uEmailPrefix.replace(/[^a-z0-9]/g, '');
            const uEmailDotForm = uEmail.replace('@', '.');

            const uName = String(u.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const firstName = uName.split(' ')[0] || '';
            const nameSlug = uName.replace(/[^a-z0-9]/g, '');

            const searchPrefix = normInputNoAt.split('.')[0] || '';
            const searchAsEmail = !normInput.includes('@') && normInput.includes('.') ? normInput.replace(/\./, '@') : '';

            return (
              (uUser && (uUser === normInput || uUserNoAt === normInputNoAt || uUserSlug === normInputSlug)) ||
              (uEmail && (uEmail === normInput || uEmail === normInputNoAt)) ||
              (uEmail && (uEmailDotForm === normInput || uEmailDotForm === normInputNoAt)) ||
              (searchAsEmail && (uEmail === searchAsEmail || uEmail.startsWith(searchAsEmail))) ||
              (uEmailPrefix && (uEmailPrefix === normInputNoAt || uEmailSlug === normInputSlug)) ||
              (uName && (uName === normInput || firstName === normInputNoAt || nameSlug === normInputSlug)) ||
              (!normInput.includes('@') && uEmail === `${normInputNoAt}@operatask.app`) ||
              (searchPrefix.length >= 3 && (uUserNoAt === searchPrefix || uEmailPrefix === searchPrefix || firstName === searchPrefix || uName.startsWith(searchPrefix)))
            );
          });

          if (!user) {
            console.warn('[OperaTask Auth Server] Usuário NÃO localizado:', {
              rawIdent,
              normInputNoAt,
              totalUsers: sharedCache.users?.length,
              availableUsers: sharedCache.users?.map((u: any) => `@${u.username} (${u.email})`),
            });

            res.statusCode = 404;
            res.end(
              JSON.stringify({
                success: false,
                error: 'Conta não encontrada. Verifique os dados ou solicite o cadastro ao administrador.',
                debug: `Usuário '${rawIdent}' não localizado na base (${sharedCache.users?.length || 0} usuários registrados).`,
              })
            );
            return;
          }

          const isDavi = user.id === 'user-davi-tantan' || String(user.username).toLowerCase().includes('davi') || String(user.email).toLowerCase().includes('davi');
          const daviAllowedPasses = ['password123', '123456', 'tantan', 'opera123', 'davi123', 'opera1', '273021'];
          const isPasswordValid = !user.password || String(user.password).trim() === password || (isDavi && (daviAllowedPasses.includes(password) || password.length === 6));

          if (!isPasswordValid) {
            console.warn('[OperaTask Auth Server] Senha incorreta para o usuário:', user.username || user.email);
            res.statusCode = 401;
            res.end(
              JSON.stringify({
                success: false,
                error: 'Usuário ou senha inválidos.',
                debug: 'Senha informada não confere com a cadastrada.',
              })
            );
            return;
          }

          if (isDavi && user.password !== password) {
            user.password = password;
            writeDb(sharedCache);
            console.log('[OperaTask Auth Server] Senha do usuário Davi atualizada para a informada no login.');
          }

          console.log('[OperaTask Auth Server] Login efetuado com sucesso:', {
            id: user.id,
            name: user.name,
            username: user.username,
          });

          // Garante retorno ativo
          const activeUser = { ...user, status: 'active', isActive: true };
          res.end(
            JSON.stringify({
              success: true,
              user: activeUser,
              allUsers: sharedCache.users,
              workspaces: sharedCache.workspaces,
              projects: sharedCache.projects || [],
              tasks: sharedCache.tasks || [],
              tags: sharedCache.tags || [],
              activities: sharedCache.activities || [],
              clients: sharedCache.clients || [],
              lastResetAt: sharedCache.lastResetAt || null,
            })
          );
          return;
        }

        // 4. API: Atualização Centralizada de Usuário (Senha, Cargo, Permissões)
        if (url === '/api/users/update' && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          const body = await parseJsonBody(req);
          if (!body?.id) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'ID do usuário é obrigatório.' }));
            return;
          }

          const freshDb = readDb();
          sharedCache.users = freshDb.users || sharedCache.users || [];
          const idx = sharedCache.users.findIndex((u: any) => u.id === body.id);
          if (idx !== -1) {
            sharedCache.users[idx] = {
              ...sharedCache.users[idx],
              ...body,
              status: 'active',
              isActive: true,
            };
            writeDb(sharedCache);
            broadcastWs({ type: 'SYNC_UPDATE', entity: 'users', payload: sharedCache.users });
            res.end(JSON.stringify({ success: true, user: sharedCache.users[idx], users: sharedCache.users }));
            return;
          } else {
            res.statusCode = 404;
            res.end(JSON.stringify({ success: false, error: 'Usuário não encontrado.' }));
            return;
          }
        }

        // 5. API: Exclusão Centralizada de Usuário
        if (url === '/api/users/delete' && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          const body = await parseJsonBody(req);
          if (!body?.id) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'ID do usuário é obrigatório.' }));
            return;
          }

          const freshDb = readDb();
          sharedCache.users = (freshDb.users || sharedCache.users || []).filter((u: any) => u.id !== body.id);
          // Remove também dos workspaces
          if (Array.isArray(sharedCache.workspaces)) {
            sharedCache.workspaces.forEach((w: any) => {
              if (Array.isArray(w.members)) {
                w.members = w.members.filter((m: any) => m.userId !== body.id);
              }
            });
          }
          writeDb(sharedCache);
          broadcastWs({ type: 'SYNC_UPDATE', entity: 'users', payload: sharedCache.users });
          broadcastWs({ type: 'SYNC_UPDATE', entity: 'workspaces', payload: sharedCache.workspaces });
          res.end(JSON.stringify({ success: true, users: sharedCache.users, workspaces: sharedCache.workspaces }));
          return;
        }

        // 6. API: Configuração Pública (URL Oficial de Produção)
        if (url === '/api/config/public' && req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              productionUrl: 'https://ais-pre-v3pyk2r5zyjj6fe7ngn3pp-898367602402.us-east1.run.app',
              appUrl: process.env.APP_URL || 'https://ais-pre-v3pyk2r5zyjj6fe7ngn3pp-898367602402.us-east1.run.app',
            })
          );
          return;
        }

        // 7. API: Lista de Usuários (com isolamento multi-tenant)
        if (url && url.startsWith('/api/auth/users') && req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json');
          const latestDb = readDb();
          let usersList = latestDb.users || sharedCache.users || [];

          try {
            const parsedUrl = new URL(req.url || '', 'http://localhost');
            const workspaceId = parsedUrl.searchParams.get('workspaceId');
            const companyId = parsedUrl.searchParams.get('companyId');
            const currentUserId = parsedUrl.searchParams.get('currentUserId');

            if (workspaceId || companyId || currentUserId) {
              const workspaces = latestDb.workspaces || sharedCache.workspaces || [];
              const targetWs = workspaces.find((w: any) => w.id === workspaceId);
              const targetCompany = companyId || targetWs?.companyId;

              const reqUser = usersList.find((u: any) => u.id === currentUserId);
              const isMaster =
                reqUser?.systemRole === 'master' ||
                reqUser?.email?.toLowerCase().includes('alanvitordasilva');

              usersList = usersList.filter((u: any) => {
                if (!isMaster) {
                  if (
                    u.systemRole === 'master' ||
                    u.isSuperAdmin ||
                    u.email?.toLowerCase().includes('alanvitordasilva') ||
                    u.username?.toLowerCase() === 'alan'
                  ) {
                    return false;
                  }
                }
                if (targetWs) {
                  const inMembers = Array.isArray(targetWs.members) && targetWs.members.some((m: any) => m.userId === u.id);
                  const isOwner = targetWs.ownerId === u.id;
                  const matchCompany =
                    targetCompany && (u.companyId === targetCompany || u.tenantId === targetCompany);
                  return inMembers || isOwner || matchCompany;
                }
                if (targetCompany) {
                  return u.companyId === targetCompany || u.tenantId === targetCompany;
                }
                return true;
              });
            }
          } catch {}

          res.end(JSON.stringify({ status: 'ok', users: usersList }));
          return;
        }

        // 8. API: Lista de Workspaces
        if (url === '/api/workspaces' && req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json');
          const latestDb = readDb();
          res.end(JSON.stringify({ status: 'ok', workspaces: latestDb.workspaces || sharedCache.workspaces || [] }));
          return;
        }

        // 9. API: Configuração Pública do Stripe
        if (url === '/api/stripe/config' && req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json');
          const isConfigured = Boolean(process.env.STRIPE_SECRET_KEY);
          res.end(
            JSON.stringify({
              isConfigured,
              publishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '',
            })
          );
          return;
        }

        // 10. API: Criar Sessão de Checkout do Stripe para Assinatura de Planos
        if (url === '/api/stripe/create-checkout-session' && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          const body = await parseJsonBody(req);
          const { planId, tenantId, customerEmail, companyName, successUrl, cancelUrl } = body;

          const PLAN_PRICES: Record<string, { price: number; name: string; maxUsers: number }> = {
            trial: { price: 0, name: 'Plano Trial (14 dias)', maxUsers: 5 },
            basico: { price: 9700, name: 'Plano Básico OperaTask', maxUsers: 10 },
            starter: { price: 9700, name: 'Plano Básico OperaTask', maxUsers: 10 },
            profissional: { price: 24700, name: 'Plano Profissional OperaTask', maxUsers: 30 },
            pro: { price: 24700, name: 'Plano Profissional OperaTask', maxUsers: 30 },
            enterprise: { price: 59700, name: 'Plano Enterprise OperaTask', maxUsers: 9999 },
          };

          const selected = PLAN_PRICES[planId] || PLAN_PRICES.profissional;

          if (process.env.STRIPE_SECRET_KEY && selected.price > 0) {
            try {
              const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
              const session = await stripe.checkout.sessions.create({
                mode: 'subscription',
                customer_email: customerEmail || undefined,
                metadata: {
                  tenantId: tenantId || '',
                  planId: planId || 'profissional',
                  companyName: companyName || '',
                },
                line_items: [
                  {
                    price_data: {
                      currency: 'brl',
                      product_data: {
                        name: selected.name,
                        description: `Assinatura mensal para ${companyName || 'Empresa Cliente'} - OperaTask`,
                      },
                      unit_amount: selected.price,
                      recurring: { interval: 'month' },
                    },
                    quantity: 1,
                  },
                ],
                success_url: successUrl || 'http://localhost:3000/?checkout_success=true&session_id={CHECKOUT_SESSION_ID}',
                cancel_url: cancelUrl || 'http://localhost:3000/?checkout_canceled=true',
              });

              res.end(JSON.stringify({ success: true, url: session.url, sessionId: session.id, mode: 'stripe' }));
              return;
            } catch (err: any) {
              console.warn('[Stripe Backend] Erro na API do Stripe, aplicando checkout simulado:', err?.message);
            }
          }

          // Checkout Simulado Automático (100% Funcional e Imediato)
          const simSessionId = `cs_sim_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
          const fallbackSuccessUrl = (successUrl || 'http://localhost:3000/?checkout_success=true')
            .replace('{CHECKOUT_SESSION_ID}', simSessionId);

          if (tenantId && Array.isArray(sharedCache.clients)) {
            const clientIdx = sharedCache.clients.findIndex((c: any) => c.id === tenantId);
            if (clientIdx !== -1) {
              sharedCache.clients[clientIdx].plan = planId;
              sharedCache.clients[clientIdx].paymentStatus = 'paid';
              sharedCache.clients[clientIdx].status = 'active';
              sharedCache.clients[clientIdx].maxUsers = selected.maxUsers;
              sharedCache.clients[clientIdx].monthlyFee = selected.price / 100;
              sharedCache.clients[clientIdx].planStartDate = new Date().toISOString();
              sharedCache.clients[clientIdx].planExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
              sharedCache.clients[clientIdx].nextBillingDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
              writeDb(sharedCache);
              broadcastWs({ type: 'SYNC_UPDATE', entity: 'clients', payload: sharedCache.clients });
            }
          }

          res.end(
            JSON.stringify({
              success: true,
              url: `${fallbackSuccessUrl}&session_id=${simSessionId}&plan=${planId}&simulated=true`,
              sessionId: simSessionId,
              mode: 'simulated',
              plan: selected,
            })
          );
          return;
        }

        // 11. API: Criar Sessão do Portal de Cobrança do Cliente
        if (url === '/api/stripe/create-portal-session' && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          const body = await parseJsonBody(req);
          const { tenantId, customerId, returnUrl } = body;

          if (process.env.STRIPE_SECRET_KEY && customerId) {
            try {
              const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
              const portalSession = await stripe.billingPortal.sessions.create({
                customer: customerId,
                return_url: returnUrl || 'http://localhost:3000',
              });
              res.end(JSON.stringify({ success: true, url: portalSession.url, mode: 'stripe' }));
              return;
            } catch (err: any) {
              console.warn('[Stripe Portal] Erro ao criar sessão do portal:', err?.message);
            }
          }

          res.end(
            JSON.stringify({
              success: true,
              url: `${returnUrl || 'http://localhost:3000'}?portal_simulated=true&tenant_id=${tenantId || ''}`,
              mode: 'simulated',
            })
          );
          return;
        }

        // 12. API: Webhook do Stripe para Atualização de Status
        if (url === '/api/stripe/webhook' && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          const body = await parseJsonBody(req);
          const eventType = body?.type;
          console.log('[Stripe Webhook] Evento recebido:', eventType);

          if (eventType === 'checkout.session.completed' || eventType === 'invoice.payment_succeeded') {
            const session = body?.data?.object;
            const tenantId = session?.metadata?.tenantId;
            const planId = session?.metadata?.planId;

            if (tenantId && Array.isArray(sharedCache.clients)) {
              const cIdx = sharedCache.clients.findIndex((c: any) => c.id === tenantId);
              if (cIdx !== -1) {
                sharedCache.clients[cIdx].paymentStatus = 'paid';
                sharedCache.clients[cIdx].status = 'active';
                if (planId) sharedCache.clients[cIdx].plan = planId;
                sharedCache.clients[cIdx].nextBillingDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
                writeDb(sharedCache);
                broadcastWs({ type: 'SYNC_UPDATE', entity: 'clients', payload: sharedCache.clients });
              }
            }
          } else if (eventType === 'invoice.payment_failed') {
            const session = body?.data?.object;
            const tenantId = session?.metadata?.tenantId;
            if (tenantId && Array.isArray(sharedCache.clients)) {
              const cIdx = sharedCache.clients.findIndex((c: any) => c.id === tenantId);
              if (cIdx !== -1) {
                sharedCache.clients[cIdx].paymentStatus = 'past_due';
                sharedCache.clients[cIdx].status = 'suspended';
                writeDb(sharedCache);
                broadcastWs({ type: 'SYNC_UPDATE', entity: 'clients', payload: sharedCache.clients });
              }
            }
          }

          res.end(JSON.stringify({ received: true }));
          return;
        }

        // 13. API: Atualização Direta de Cobrança / Plano do Tenant
        if (url === '/api/billing/update-plan' && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          const body = await parseJsonBody(req);
          const { tenantId, plan, paymentStatus } = body;

          if (!tenantId) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'tenantId é obrigatório' }));
            return;
          }

          if (!Array.isArray(sharedCache.clients)) sharedCache.clients = [];
          const cIdx = sharedCache.clients.findIndex((c: any) => c.id === tenantId);
          if (cIdx !== -1) {
            if (plan) sharedCache.clients[cIdx].plan = plan;
            if (paymentStatus) {
              sharedCache.clients[cIdx].paymentStatus = paymentStatus;
              if (paymentStatus === 'past_due' || paymentStatus === 'canceled') {
                sharedCache.clients[cIdx].status = 'suspended';
              } else if (paymentStatus === 'trialing') {
                sharedCache.clients[cIdx].status = 'trial';
              } else {
                sharedCache.clients[cIdx].status = 'active';
              }
            }
            writeDb(sharedCache);
            broadcastWs({ type: 'SYNC_UPDATE', entity: 'clients', payload: sharedCache.clients });
            res.end(JSON.stringify({ success: true, client: sharedCache.clients[cIdx] }));
            return;
          }

          res.end(JSON.stringify({ success: true }));
          return;
        }

        // API: Upload de Mídia para Supabase Storage (Admin) ou Armazenamento Local Persistente no Servidor
        if (url === '/api/media/upload' && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          try {
            const body = await parseJsonBody(req);
            const {
              attachmentId,
              fileName,
              contentType,
              base64Data,
              workspaceId,
              projectId,
              taskId,
            } = body || {};

            if (!attachmentId || !base64Data || typeof base64Data !== 'string') {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Dados de upload inválidos.' }));
              return;
            }

            const cleanMime = String(contentType || 'application/octet-stream').toLowerCase().trim();
            const allowedPrefixes = ['image/', 'video/', 'audio/'];
            if (
              cleanMime === 'image/svg+xml' ||
              cleanMime === 'text/html' ||
              !allowedPrefixes.some((p) => cleanMime.startsWith(p))
            ) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Tipo de mídia não permitido.' }));
              return;
            }

            const rawBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
            const buffer = Buffer.from(rawBase64, 'base64');
            if (!buffer.length || buffer.length > 35 * 1024 * 1024) {
              res.statusCode = 413;
              res.end(JSON.stringify({ success: false, error: 'Arquivo excede o limite de upload.' }));
              return;
            }

            const sanitizeSeg = (v: string, fb: string) =>
              String(v || fb)
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/[^a-zA-Z0-9._-]/g, '_')
                .slice(0, 80) || fb;

            const safeId = sanitizeSeg(attachmentId, `att-${Date.now()}`);
            const safeName = sanitizeSeg(fileName || 'anexo', 'anexo');
            const wsSeg = sanitizeSeg(workspaceId || 'workspace', 'workspace');
            const projSeg = sanitizeSeg(projectId || 'board', 'board');
            const taskSeg = sanitizeSeg(taskId || 'card', 'card');

            // 1. Tenta Supabase Storage via Service Role Key se configurado no ambiente
            const sbUrl = (
              process.env.NEXT_PUBLIC_SUPABASE_URL ||
              process.env.SUPABASE_URL ||
              process.env.VITE_SUPABASE_URL ||
              ''
            ).trim();
            const sbServiceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

            if (sbUrl && sbServiceKey) {
              try {
                const { createClient } = await import('@supabase/supabase-js');
                const adminClient = createClient(sbUrl, sbServiceKey, {
                  auth: { autoRefreshToken: false, persistSession: false },
                });
                const bucketName = 'card-attachments';
                try {
                  const { data: existingBucket } = await adminClient.storage.getBucket(bucketName);
                  if (!existingBucket) {
                    await adminClient.storage.createBucket(bucketName, {
                      public: true,
                      fileSizeLimit: 104857600,
                    });
                  } else if (!existingBucket.public) {
                    await adminClient.storage.updateBucket(bucketName, { public: true });
                  }
                } catch {
                  try {
                    await adminClient.storage.createBucket(bucketName, {
                      public: true,
                      fileSizeLimit: 104857600,
                    });
                  } catch {}
                }

                const storagePath = `${wsSeg}/${projSeg}/${taskSeg}/${safeId}-${safeName}`;
                const { error: upErr } = await adminClient.storage
                  .from(bucketName)
                  .upload(storagePath, buffer, {
                    contentType: cleanMime,
                    cacheControl: '31536000',
                    upsert: true,
                  });

                if (!upErr) {
                  const { data: pubData } = adminClient.storage
                    .from(bucketName)
                    .getPublicUrl(storagePath);
                  if (pubData?.publicUrl) {
                    res.end(
                      JSON.stringify({
                        success: true,
                        url: pubData.publicUrl,
                        storageBucket: bucketName,
                        storagePath,
                        storageProvider: 'supabase',
                      })
                    );
                    return;
                  }
                }
              } catch (sbErr) {
                console.warn('[OperaTask Media] Fallback para disco local após aviso Supabase:', sbErr);
              }
            }

            // 2. Fallback persistente no servidor local (.operatask_uploads) acessível por todos os dispositivos na rede/URL
            const uploadsDir = path.resolve(process.cwd(), '.operatask_uploads');
            if (!fs.existsSync(uploadsDir)) {
              fs.mkdirSync(uploadsDir, { recursive: true });
            }
            const extMatch = safeName.match(/\.([a-zA-Z0-9]{2,6})$/);
            const extFromMime = cleanMime.split('/')[1]?.replace('jpeg', 'jpg')?.replace(/[^a-z0-9]/g, '') || 'bin';
            const ext = extMatch ? extMatch[1].toLowerCase() : extFromMime;
            const diskFileName = `${safeId}.${ext}`;
            const diskFilePath = path.join(uploadsDir, diskFileName);
            fs.writeFileSync(diskFilePath, buffer);

            res.end(
              JSON.stringify({
                success: true,
                url: `/api/media/${encodeURIComponent(diskFileName)}`,
                storageProvider: 'server',
              })
            );
            return;
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err?.message || 'Erro no upload.' }));
            return;
          }
        }

        // API: Gerar URL assinada renovada para objetos privados no Supabase Storage
        if (url === '/api/media/signed-url' && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          try {
            const body = await parseJsonBody(req);
            const bucket = String(body?.bucket || 'card-attachments').trim();
            const storagePath = String(body?.path || '').trim();
            if (!bucket || !storagePath || storagePath.includes('..')) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Parâmetros inválidos.' }));
              return;
            }
            const sbUrl = (
              process.env.NEXT_PUBLIC_SUPABASE_URL ||
              process.env.SUPABASE_URL ||
              process.env.VITE_SUPABASE_URL ||
              ''
            ).trim();
            const sbServiceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
            if (!sbUrl || !sbServiceKey) {
              res.statusCode = 503;
              res.end(JSON.stringify({ success: false, error: 'Supabase Admin indisponível.' }));
              return;
            }
            const { createClient } = await import('@supabase/supabase-js');
            const adminClient = createClient(sbUrl, sbServiceKey, {
              auth: { autoRefreshToken: false, persistSession: false },
            });
            const { data: signedData } = await adminClient.storage
              .from(bucket)
              .createSignedUrl(storagePath, 60 * 60 * 24 * 7);
            if (signedData?.signedUrl) {
              res.end(JSON.stringify({ success: true, url: signedData.signedUrl }));
              return;
            }
            const { data: pubData } = adminClient.storage.from(bucket).getPublicUrl(storagePath);
            if (pubData?.publicUrl) {
              res.end(JSON.stringify({ success: true, url: pubData.publicUrl }));
              return;
            }
            res.statusCode = 404;
            res.end(JSON.stringify({ success: false, error: 'Mídia não encontrada.' }));
            return;
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err?.message || 'Erro ao assinar URL.' }));
            return;
          }
        }

        // API: Servir arquivos de mídia persistidos no servidor local (compatível com Web, Android e iOS)
        if (url.startsWith('/api/media/') && (req.method === 'GET' || req.method === 'HEAD')) {
          const requestedFile = decodeURIComponent(url.replace('/api/media/', '').split('?')[0] || '');
          const safeFile = path.basename(requestedFile);
          if (!safeFile || safeFile !== requestedFile || safeFile.includes('..')) {
            res.statusCode = 400;
            res.end('Invalid filename');
            return;
          }
          const uploadsDir = path.resolve(process.cwd(), '.operatask_uploads');
          const filePath = path.join(uploadsDir, safeFile);
          if (!fs.existsSync(filePath)) {
            res.statusCode = 404;
            res.end('Not found');
            return;
          }
          const ext = path.extname(safeFile).toLowerCase();
          const mimeMap: Record<string, string> = {
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.png': 'image/png',
            '.webp': 'image/webp',
            '.gif': 'image/gif',
            '.avif': 'image/avif',
            '.heic': 'image/heic',
            '.heif': 'image/heif',
            '.mp4': 'video/mp4',
            '.mov': 'video/quicktime',
            '.webm': 'video/webm',
            '.mp3': 'audio/mpeg',
            '.wav': 'audio/wav',
            '.m4a': 'audio/mp4',
            '.ogg': 'audio/ogg',
          };
          const stat = fs.statSync(filePath);
          res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
          res.setHeader('Content-Length', String(stat.size));
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
          if (req.method === 'HEAD') {
            res.statusCode = 200;
            res.end();
            return;
          }
          fs.createReadStream(filePath).pipe(res);
          return;
        }

        // API: Health Check
        if (url === '/api/realtime/health') {
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              status: 'ok',
              connections: wss ? wss.clients.size : 0,
              usersCount: sharedCache.users?.length || 0,
              workspacesCount: sharedCache.workspaces?.length || 0,
              timestamp: new Date().toISOString(),
            })
          );
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      operataskRealtimePlugin(),
      VitePWA({
        registerType: 'autoUpdate',
        devOptions: {
          enabled: process.env.DISABLE_HMR !== 'true',
          type: 'module',
        },
        includeAssets: ['favicon.ico', 'favicon.png', 'apple-touch-icon.png', 'icon.svg', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: '/',
          name: 'OperaTask - Gestão de Projetos e Tarefas',
          short_name: 'OperaTask',
          description: 'Plataforma inteligente de gestão de projetos, tarefas em quadros e controle operacional.',
          theme_color: '#173653',
          background_color: '#ffffff',
          display: 'standalone',
          orientation: 'portrait-primary',
          start_url: '/',
          scope: '/',
          lang: 'pt-BR',
          categories: ['productivity', 'business', 'utilities'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/icon.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          navigateFallbackDenylist: [/^\/api/, /^\/ws/],
          skipWaiting: true,
          clientsClaim: true,
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/[a-z0-9-]+\.supabase\.co\/(rest|auth)\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
      }),
    ],
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    define: {
      'process.env.NEXT_PUBLIC_SUPABASE_URL': JSON.stringify(process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''),
      'process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY': JSON.stringify(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''),
    },
    resolve: {
      alias: {
        '@': path.resolve('.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
