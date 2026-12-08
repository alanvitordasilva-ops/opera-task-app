import { getServerStore, INITIAL_USERS, INITIAL_WORKSPACES } from '../_store.js';

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const store = getServerStore();

  if (req.method === 'POST') {
    const body = req.body || {};

    if (body.resetTestData === true) {
      const resetAt = body.resetAt || new Date().toISOString();
      store.users = Array.isArray(body.users) ? body.users : [...INITIAL_USERS];
      store.workspaces = Array.isArray(body.workspaces) ? body.workspaces : [...INITIAL_WORKSPACES];
      store.projects = Array.isArray(body.projects) ? body.projects : [];
      store.tasks = Array.isArray(body.tasks) ? body.tasks : [];
      if (Array.isArray(body.tags)) store.tags = body.tags;
      store.activities = Array.isArray(body.activities) ? body.activities : [];
      store.notifications = Array.isArray(body.notifications) ? body.notifications : [];
      store.fichas_tecnicas = Array.isArray(body.fichas_tecnicas) ? body.fichas_tecnicas : [];
      store.stock_withdrawals = Array.isArray(body.stock_withdrawals) ? body.stock_withdrawals : [];
      store.clients = Array.isArray(body.clients) ? body.clients : [];
      store.deletedTaskIds = [];
      store.deletedProjectIds = [];
      store.deletedWorkspaceIds = [];
      store.lastResetAt = resetAt;
      const version = store.bumpVersion();
      return res.status(200).json({ success: true, reset: true, lastResetAt: resetAt, version });
    }

    const action = String(body.action || '');
    const isAuthoritativeWsUpdate =
      Boolean(body.replaceAll) ||
      action === 'update_workspace' ||
      action === 'remove_member' ||
      action === 'sync_user_workspaces' ||
      action === 'reorder_workspaces' ||
      action === 'delete_workspace';

    if (Array.isArray(body.deletedWorkspaceIds) && body.deletedWorkspaceIds.length > 0) {
      const incomingDelWs = body.deletedWorkspaceIds.map((id: any) => String(id)).filter(Boolean);
      store.deletedWorkspaceIds = Array.from(new Set([...incomingDelWs, ...store.deletedWorkspaceIds])).slice(0, 500);
    }
    const deletedWsSet = new Set<string>(store.deletedWorkspaceIds);

    if (Array.isArray(body.users)) {
      if (body.replaceAll) {
        store.users = body.users;
      } else {
        const userMap = new Map<string, any>();
        (store.users || []).forEach((u: any) => u?.id && userMap.set(u.id, u));
        body.users.forEach((u: any) => {
          if (u?.id) userMap.set(u.id, { ...userMap.get(u.id), ...u, status: 'active', isActive: true });
        });
        store.users = Array.from(userMap.values());
      }
    }

    if (Array.isArray(body.workspaces)) {
      if (body.replaceAll) {
        store.workspaces = body.workspaces.filter((w: any) => w?.id && !deletedWsSet.has(w.id));
      } else {
        const wsMap = new Map<string, any>();
        (store.workspaces || []).forEach((w: any) => {
          if (w?.id && !deletedWsSet.has(w.id)) wsMap.set(w.id, w);
        });
        body.workspaces.forEach((w: any) => {
          if (!w?.id || deletedWsSet.has(w.id)) return;
          const prev = wsMap.get(w.id);
          if (prev) {
            if (isAuthoritativeWsUpdate && Array.isArray(w.members)) {
              wsMap.set(w.id, { ...prev, ...w, members: w.members });
            } else {
              const mMap = new Map<string, any>();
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
        store.workspaces = hasOrder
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
    } else if (deletedWsSet.size > 0) {
      store.workspaces = (store.workspaces || []).filter((w: any) => w?.id && !deletedWsSet.has(w.id));
    }

    if (Array.isArray(body.deletedProjectIds) && body.deletedProjectIds.length > 0) {
      const incomingDelProj = body.deletedProjectIds.map((id: any) => String(id)).filter(Boolean);
      store.deletedProjectIds = Array.from(new Set([...incomingDelProj, ...store.deletedProjectIds])).slice(0, 2000);
    }
    const deletedProjSet = new Set<string>(store.deletedProjectIds);

    if (Array.isArray(body.projects)) {
      if (body.replaceAll) {
        store.projects = body.projects.filter(
          (p: any) => p?.id && !deletedProjSet.has(p.id) && !deletedWsSet.has(p.workspaceId)
        );
      } else {
        const projMap = new Map<string, any>();
        (store.projects || []).forEach((p: any) => {
          if (p?.id && !deletedProjSet.has(p.id) && !deletedWsSet.has(p.workspaceId)) projMap.set(p.id, p);
        });
        body.projects.forEach((p: any) => {
          if (p?.id && !deletedProjSet.has(p.id) && !deletedWsSet.has(p.workspaceId)) {
            projMap.set(p.id, { ...projMap.get(p.id), ...p });
          }
        });
        store.projects = Array.from(projMap.values());
      }
    } else if (deletedProjSet.size > 0 || deletedWsSet.size > 0) {
      store.projects = (store.projects || []).filter(
        (p: any) => p?.id && !deletedProjSet.has(p.id) && !deletedWsSet.has(p.workspaceId)
      );
    }

    if (Array.isArray(body.deletedTaskIds) && body.deletedTaskIds.length > 0) {
      const incomingDelTasks = body.deletedTaskIds.map((id: any) => String(id)).filter(Boolean);
      store.deletedTaskIds = Array.from(new Set([...incomingDelTasks, ...store.deletedTaskIds])).slice(0, 2000);
    }
    const deletedTaskSet = new Set<string>(store.deletedTaskIds);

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

    // Mutação atômica isolada por item da checklist
    if (body.checklistPatch && body.checklistPatch.taskId && body.checklistPatch.patch) {
      const { taskId, patch } = body.checklistPatch;
      let patchedTask: any = null;
      store.tasks = (store.tasks || []).map((t: any) => {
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
      const version = store.bumpVersion();
      return res.status(200).json({ success: true, task: patchedTask, version });
    }

    // Mutação parcial (campo a campo) com detecção de conflito por updatedAt/version
    if (body.taskPatch && body.taskPatch.id && body.taskPatch.updates) {
      const { id: patchTaskId, updates: patchUpdates, expectedUpdatedAt, baseTask, fallbackTask } = body.taskPatch;
      const existingIdx = (store.tasks || []).findIndex((t: any) => t?.id === patchTaskId);
      if (existingIdx !== -1) {
        const serverTask = store.tasks[existingIdx];
        const serverMs = Date.parse(serverTask.updatedAt || serverTask.createdAt || '') || 0;
        const expectedMs = expectedUpdatedAt ? Date.parse(expectedUpdatedAt) || 0 : 0;
        if (expectedMs > 0 && serverMs > expectedMs + 50) {
          // Reconciliação 3-way campo a campo:
          // - Campos que NÃO mudaram no servidor desde `baseTask` são aplicados normalmente.
          // - Conflitos no MESMO campo priorizam o valor mais recente do servidor.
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
              version: (typeof serverTask.version === 'number' ? serverTask.version : 1) + 1,
            };
            store.tasks[existingIdx] = mergedTask;
            const version = store.bumpVersion();
            return res.status(200).json({
              success: true,
              conflict: conflictedFields.length > 0,
              conflictedFields,
              task: mergedTask,
              version,
            });
          }

          return res.status(200).json({
            success: true,
            conflict: conflictedFields.length > 0,
            conflictedFields,
            task: serverTask,
            version: store.version,
          });
        }
        const nextUpdatedAt = new Date(Math.max(Date.now(), serverMs + 1)).toISOString();
        const mergedTask = {
          ...serverTask,
          ...patchUpdates,
          ...(Array.isArray(patchUpdates.checklist)
            ? { checklist: mergeChecklistsServer(serverTask.checklist, patchUpdates.checklist) }
            : {}),
          updatedAt: nextUpdatedAt,
          version: (typeof serverTask.version === 'number' ? serverTask.version : 1) + 1,
        };
        store.tasks[existingIdx] = mergedTask;
        const version = store.bumpVersion();
        return res.status(200).json({ success: true, conflict: false, task: mergedTask, version });
      } else if (fallbackTask && !deletedTaskSet.has(patchTaskId)) {
        const createdTask = { ...fallbackTask, ...patchUpdates };
        store.tasks = [createdTask, ...(store.tasks || [])];
        const version = store.bumpVersion();
        return res.status(200).json({ success: true, conflict: false, task: createdTask, version });
      }
    }

    if (Array.isArray(body.tasks)) {
      if (body.replaceAll) {
        store.tasks = body.tasks.filter(
          (t: any) =>
            t?.id &&
            !deletedTaskSet.has(t.id) &&
            !deletedProjSet.has(t.projectId) &&
            !deletedWsSet.has(t.workspaceId)
        );
      } else {
        const getTs = (t: any) => {
          const ts = Date.parse(t?.updatedAt || t?.createdAt || '');
          return Number.isNaN(ts) ? 0 : ts;
        };
        const taskMap = new Map<string, any>();
        (store.tasks || []).forEach((t: any) => {
          if (
            t?.id &&
            !deletedTaskSet.has(t.id) &&
            !deletedProjSet.has(t.projectId) &&
            !deletedWsSet.has(t.workspaceId)
          ) {
            taskMap.set(t.id, t);
          }
        });
        body.tasks.forEach((t: any) => {
          if (
            !t?.id ||
            deletedTaskSet.has(t.id) ||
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
        store.tasks = Array.from(taskMap.values());
      }
    } else if (deletedTaskSet.size > 0 || deletedProjSet.size > 0 || deletedWsSet.size > 0) {
      store.tasks = (store.tasks || []).filter(
        (t: any) =>
          t?.id &&
          !deletedTaskSet.has(t.id) &&
          !deletedProjSet.has(t.projectId) &&
          !deletedWsSet.has(t.workspaceId)
      );
    }

    if (Array.isArray(body.tags)) store.tags = body.tags;
    if (Array.isArray(body.activities)) {
      if (body.replaceAll) {
        store.activities = body.activities
          .filter((a: any) => a?.id && (!a.workspaceId || !deletedWsSet.has(a.workspaceId)))
          .slice(0, 500);
      } else {
        const actMap = new Map<string, any>();
        (store.activities || []).forEach((a: any) => {
          if (a?.id && (!a.workspaceId || !deletedWsSet.has(a.workspaceId))) actMap.set(a.id, a);
        });
        body.activities.forEach((a: any) => {
          if (!a?.id || (a.workspaceId && deletedWsSet.has(a.workspaceId))) return;
          const prev = actMap.get(a.id);
          actMap.set(a.id, prev ? { ...prev, ...a } : a);
        });
        store.activities = Array.from(actMap.values())
          .sort((a: any, b: any) => {
            const ta = Date.parse(a?.timestamp || '') || 0;
            const tb = Date.parse(b?.timestamp || '') || 0;
            return tb - ta;
          })
          .slice(0, 500);
      }
    } else if (deletedWsSet.size > 0) {
      store.activities = (store.activities || []).filter(
        (a: any) => a?.id && (!a.workspaceId || !deletedWsSet.has(a.workspaceId))
      );
    }
    if (Array.isArray(body.notifications)) store.notifications = body.notifications;
    if (Array.isArray(body.fichas_tecnicas)) store.fichas_tecnicas = body.fichas_tecnicas;
    if (Array.isArray(body.stock_withdrawals)) {
      if (body.replaceAll) {
        store.stock_withdrawals = body.stock_withdrawals
          .filter((item: any) => item?.id && (!item.workspaceId || !deletedWsSet.has(item.workspaceId)))
          .slice(0, 500);
      } else {
        const logMap = new Map<string, any>();
        (store.stock_withdrawals || []).forEach((item: any) => {
          if (item?.id && (!item.workspaceId || !deletedWsSet.has(item.workspaceId))) {
            logMap.set(item.id, item);
          }
        });
        body.stock_withdrawals.forEach((item: any) => {
          if (!item?.id || (item.workspaceId && deletedWsSet.has(item.workspaceId))) return;
          const prev = logMap.get(item.id);
          logMap.set(item.id, prev ? { ...prev, ...item } : item);
        });
        store.stock_withdrawals = Array.from(logMap.values())
          .sort((a: any, b: any) => {
            const ta = Date.parse(a?.createdAt || '') || 0;
            const tb = Date.parse(b?.createdAt || '') || 0;
            return tb - ta;
          })
          .slice(0, 500);
      }
    } else if (deletedWsSet.size > 0) {
      store.stock_withdrawals = (store.stock_withdrawals || []).filter(
        (item: any) => item?.id && (!item.workspaceId || !deletedWsSet.has(item.workspaceId))
      );
    }
    if (Array.isArray(body.clients)) store.clients = body.clients;

    const version = store.bumpVersion();
    return res.status(200).json({ success: true, message: 'Estado sincronizado', version });
  }

  // GET /api/sync/state?since=<version>
  const sinceParam = req.query?.since ? Number(req.query.since) : 0;
  if (sinceParam && sinceParam === store.version) {
    return res.status(200).json({
      success: true,
      status: 'ok',
      unchanged: true,
      version: store.version,
    });
  }

  return res.status(200).json({
    success: true,
    status: 'ok',
    version: store.version,
    data: {
      users: store.users,
      workspaces: store.workspaces,
      projects: store.projects,
      tasks: store.tasks,
      tags: store.tags,
      activities: store.activities,
      notifications: store.notifications,
      fichas_tecnicas: store.fichas_tecnicas,
      stock_withdrawals: store.stock_withdrawals,
      clients: store.clients,
      deletedTaskIds: store.deletedTaskIds,
      deletedProjectIds: store.deletedProjectIds,
      deletedWorkspaceIds: store.deletedWorkspaceIds,
      lastResetAt: store.lastResetAt,
      version: store.version,
    },
    users: store.users,
    workspaces: store.workspaces,
    projects: store.projects,
    tasks: store.tasks,
    tags: store.tags,
    activities: store.activities,
    notifications: store.notifications,
    fichas_tecnicas: store.fichas_tecnicas,
    stock_withdrawals: store.stock_withdrawals,
    clients: store.clients,
    deletedTaskIds: store.deletedTaskIds,
    deletedProjectIds: store.deletedProjectIds,
    deletedWorkspaceIds: store.deletedWorkspaceIds,
    lastResetAt: store.lastResetAt,
  });
}
