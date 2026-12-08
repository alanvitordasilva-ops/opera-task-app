import React, { useState, useEffect, useRef } from 'react';
import {
  Task,
  Project,
  Tag,
  Priority,
  User,
  ChecklistItem,
  Comment,
  TaskAttachment,
  WorkspaceRole,
  FichaTecnica,
  ProductionRecord,
  ChecklistPatch,
  CardSpreadsheet,
} from '../types/index.ts';
import {
  X,
  Calendar,
  Flag,
  Folder,
  Tag as TagIcon,
  Trash2,
  Plus,
  Users,
  CheckSquare,
  MessageSquare,
  History,
  Paperclip,
  Send,
  AtSign,
  AlertCircle,
  AlertTriangle,
  Clock,
  FileText,
  Copy,
  Archive,
  FileSpreadsheet,
  Scale,
  ChefHat,
  Sparkles,
  Factory,
  Lock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Package,
  RotateCcw,
  RefreshCw,
} from 'lucide-react';
import {
  PRIORITY_CONFIG,
  COLOR_PALETTE,
  getInitials,
  formatDueDatePTBR,
  parseTaskDueDate,
  calculateChecklistProgress,
  formatTimeAgoPTBR,
  canDeleteTask,
  canDeleteChecklist,
  canDeleteComment,
  canDeleteAttachment,
  canManageFichaTecnica,
  canAccessProduction,
  canAccessStock,
  isUserMaster,
  canModifyCompletedTask,
  isTaskInDoneColumn,
  isColumnCompleted,
  diffObjectFields,
  applyChecklistPatch,
  mergeChecklistsById,
  getTaskFieldLabel,
  applyStockWithdrawal,
  formatStockQty,
} from '../utils/helpers.ts';
import { MediaUploader } from './MediaUploader.tsx';
import { MediaItemCard } from './MediaItemCard.tsx';
import { MediaLightbox } from './MediaLightbox.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import { MediaStorageService } from '../services/mediaStorage.ts';
import { ConfirmDeleteModal } from './ConfirmDeleteModal.tsx';
import { ColorPicker } from './ColorPicker.tsx';
import { FichaTecnicaModal } from './FichaTecnicaModal.tsx';
import { ProductionModal } from './ProductionModal.tsx';
import { StockWithdrawModal } from './StockWithdrawModal.tsx';
import { CardSpreadsheetSection } from './CardSpreadsheetSection.tsx';
import { hasSpreadsheetContent } from '../utils/spreadsheetPdf.ts';

interface TaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  taskToEdit?: Task | null;
  workspaceName?: string;
  defaultColumnId?: string;
  defaultProjectId?: string;
  projects: Project[];
  tags: Tag[];
  workspaceMembers: User[];
  currentUser: User;
  currentUserRole?: WorkspaceRole;
  onSaveTask: (taskData: Partial<Task> & { id?: string }) => void;
  onPatchChecklistItem?: (taskId: string, patch: ChecklistPatch) => void;
  onToggleTaskComplete?: (taskId: string) => void;
  onDeleteTask?: (taskId: string) => void;
  onDuplicateTask?: (task: Task) => void;
  onArchiveTask?: (taskId: string) => void;
  onCreateTag: (newTag: Tag) => void;
  onAddComment?: (taskId: string, commentText: string, mentionedUserIds: string[]) => void;
  onCardSentToStock?: (taskTitle: string, projectId: string) => void;
  onRemoveFromStock?: (taskId: string, withdrawQuantity?: number) => void;
}

export const TaskModal: React.FC<TaskModalProps> = ({
  isOpen,
  onClose,
  taskToEdit,
  workspaceName = 'OperaTask',
  defaultColumnId,
  defaultProjectId,
  projects,
  tags,
  workspaceMembers,
  currentUser,
  currentUserRole = 'member',
  onSaveTask,
  onPatchChecklistItem,
  onToggleTaskComplete,
  onDeleteTask,
  onDuplicateTask,
  onArchiveTask,
  onCreateTag,
  onAddComment,
  onCardSentToStock,
  onRemoveFromStock,
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('none');
  const [projectId, setProjectId] = useState<string>('');
  const [columnId, setColumnId] = useState<string>('');
  const [dueDateDate, setDueDateDate] = useState<string>('');
  const [dueDateTime, setDueDateTime] = useState<string>('');
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [deleteConfirmState, setDeleteConfirmState] = useState<{
    isOpen: boolean;
    type: 'task' | 'checklist' | 'comment';
    id: string;
    name?: string;
  } | null>(null);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [frameColor, setFrameColor] = useState<string | undefined>(undefined);

  // Helper para computar data e hora sem forçar padrões
  const computeFinalDueDate = (dateStr: string, timeStr: string): string => {
    const d = dateStr ? dateStr.trim() : '';
    const t = timeStr ? timeStr.trim() : '';
    if (d && t) return `${d}T${t}`;
    if (d) return d;
    if (t) return `T${t}`;
    return '';
  };

  // Checklist
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [newChecklistText, setNewChecklistText] = useState('');
  const [editingChecklistItemId, setEditingChecklistItemId] = useState<string | null>(null);
  const [editingChecklistText, setEditingChecklistText] = useState('');

  // Comentários & Menções
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [showMentionMenu, setShowMentionMenu] = useState(false);
  const commentInputRef = useRef<HTMLTextAreaElement>(null);

  // Anexos & Lightbox
  const [attachments, setAttachments] = useState<TaskAttachment[]>([]);
  const [activeLightboxAttachment, setActiveLightboxAttachment] = useState<TaskAttachment | null>(null);
  const [newAttachmentName, setNewAttachmentName] = useState('');

  // Criação rápida de tag
  const [isCreatingTag, setIsCreatingTag] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(COLOR_PALETTE[0]);

  // Ficha Técnica
  const [fichaTecnica, setFichaTecnica] = useState<FichaTecnica | null | undefined>(
    taskToEdit?.fichaTecnica
  );
  const [isFichaModalOpen, setIsFichaModalOpen] = useState(false);

  // Produção & Cálculo Automático
  const [productionRecords, setProductionRecords] = useState<ProductionRecord[]>(
    taskToEdit?.productionRecords || []
  );
  const [spreadsheet, setSpreadsheet] = useState<CardSpreadsheet | null>(
    taskToEdit?.spreadsheet || null
  );
  const [isProductionModalOpen, setIsProductionModalOpen] = useState(false);
  const [noFichaAlert, setNoFichaAlert] = useState<string | null>(null);
  const [productionSuccessAlert, setProductionSuccessAlert] = useState<string | null>(null);
  const [showAllProductionRecords, setShowAllProductionRecords] = useState(false);

  // Estoque
  const [isInStock, setIsInStock] = useState<boolean>(Boolean(taskToEdit?.isInStock));
  const [stockedAt, setStockedAt] = useState<string | null | undefined>(taskToEdit?.stockedAt);
  const [stockedByUserId, setStockedByUserId] = useState<string | undefined>(taskToEdit?.stockedByUserId);
  const [stockedByUserName, setStockedByUserName] = useState<string | undefined>(taskToEdit?.stockedByUserName);
  const [isStockWithdrawModalOpen, setIsStockWithdrawModalOpen] = useState<boolean>(false);

  // Permissões de Ficha Técnica, Produção e Estoque
  const isMaster = isUserMaster(currentUser);
  const canManageFicha = canManageFichaTecnica(currentUserRole, isMaster);
  const canProduce = canAccessProduction(currentUserRole, isMaster);
  const canStock = canAccessStock(currentUserRole, isMaster);

  // Projeto selecionado atual
  const currentProject = projects.find((p) => p.id === projectId) || projects[0];

  // Regras de bloqueio de card concluído
  const canModifyCompleted = canModifyCompletedTask(currentUserRole, isMaster);
  const currentSelectedCol = currentProject?.columns.find((c) => c.id === columnId);
  const isCardCompleted =
    Boolean(taskToEdit?.isCompleted) || isColumnCompleted(currentSelectedCol);
  const isTaskCompleted = taskToEdit
    ? isTaskInDoneColumn(taskToEdit, currentProject?.columns)
    : false;
  const isCompletedBlocked = isTaskCompleted && !canModifyCompleted;

  const autoSaveTimerRef = useRef<any>(null);
  const hydratedKeyRef = useRef<string | null>(null);
  const isHydratingRef = useRef(false);
  const hasDirtyChangesRef = useRef(false);
  const baseTaskRef = useRef<Task | null>(null);
  const remoteSyncTimerRef = useRef<any>(null);
  const [remoteSyncNotice, setRemoteSyncNotice] = useState<string | null>(null);

  const showRemoteSyncNotice = (msg: string) => {
    setRemoteSyncNotice(msg);
    if (remoteSyncTimerRef.current) clearTimeout(remoteSyncTimerRef.current);
    remoteSyncTimerRef.current = setTimeout(() => {
      setRemoteSyncNotice(null);
      remoteSyncTimerRef.current = null;
    }, 4500);
  };

  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const defaultColRef = useRef(defaultColumnId);
  defaultColRef.current = defaultColumnId;
  const defaultProjRef = useRef(defaultProjectId);
  defaultProjRef.current = defaultProjectId;

  useEffect(() => {
    if (!isOpen) {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      if (remoteSyncTimerRef.current) {
        clearTimeout(remoteSyncTimerRef.current);
        remoteSyncTimerRef.current = null;
      }
      hydratedKeyRef.current = null;
      baseTaskRef.current = null;
      hasDirtyChangesRef.current = false;
      isHydratingRef.current = false;
      setRemoteSyncNotice(null);
      return;
    }

    const nextKey = taskToEdit
      ? `edit:${taskToEdit.id}`
      : `new:${defaultProjRef.current || ''}:${defaultColRef.current || ''}`;

    // Só hidrata ao abrir o modal ou trocar de card; atualizações remotas concorrentes são reconciliadas no effect abaixo
    if (hydratedKeyRef.current === nextKey) return;
    hydratedKeyRef.current = nextKey;
    baseTaskRef.current = taskToEdit ? { ...taskToEdit } : null;
    hasDirtyChangesRef.current = false;
    isHydratingRef.current = true;

    if (taskToEdit) {
      setTitle(taskToEdit.title);
      setDescription(taskToEdit.description || '');
      setPriority(taskToEdit.priority || 'none');
      setProjectId(taskToEdit.projectId);
      setColumnId(taskToEdit.columnId);

      const parsed = parseTaskDueDate(taskToEdit.dueDate);
      if (parsed) {
        setDueDateDate(parsed.datePart || '');
        setDueDateTime(parsed.hasSpecificTime ? parsed.timePart : '');
      } else if (taskToEdit.dueDate) {
        setDueDateDate(taskToEdit.dueDate.split('T')[0] || '');
        setDueDateTime('');
      } else {
        setDueDateDate('');
        setDueDateTime('');
      }

      setAssigneeIds(taskToEdit.assigneeIds || []);
      setSelectedTagIds(taskToEdit.tags?.map((t) => t.id) || []);
      setChecklist(taskToEdit.checklist || []);
      setEditingChecklistItemId(null);
      setEditingChecklistText('');
      setComments(taskToEdit.comments || []);
      setAttachments(taskToEdit.attachments || []);
      setFrameColor(taskToEdit.frameColor);
      setFichaTecnica(taskToEdit.fichaTecnica || null);
      setProductionRecords(taskToEdit.productionRecords || []);
      setSpreadsheet(taskToEdit.spreadsheet || null);
      setShowAllProductionRecords(false);
      setIsInStock(Boolean(taskToEdit.isInStock));
      setStockedAt(taskToEdit.stockedAt || null);
      setStockedByUserId(taskToEdit.stockedByUserId);
      setStockedByUserName(taskToEdit.stockedByUserName);
    } else {
      const latestProjects = projectsRef.current;
      const defProj = defaultProjRef.current;
      const defCol = defaultColRef.current;
      const activeProj = defProj && defProj !== 'all'
        ? latestProjects.find((p) => p.id === defProj) || latestProjects[0]
        : latestProjects[0];

      setTitle('');
      setDescription('');
      setPriority('none');
      setProjectId(activeProj?.id || '');
      setColumnId(defCol || activeProj?.columns.find((c) => !c.isArchived)?.id || activeProj?.columns[0]?.id || '');
      setDueDateDate('');
      setDueDateTime('');
      setAssigneeIds([currentUserRef.current.id]);
      setSelectedTagIds([]);
      setChecklist([]);
      setEditingChecklistItemId(null);
      setEditingChecklistText('');
      setComments([]);
      setAttachments([]);
      setFrameColor(undefined);
      setFichaTecnica(null);
      setProductionRecords([]);
      setSpreadsheet(null);
      setShowAllProductionRecords(false);
      setIsInStock(false);
      setStockedAt(null);
      setStockedByUserId(undefined);
      setStockedByUserName(undefined);
    }
    setIsCreatingTag(false);
    setShowMentionMenu(false);
    setNoFichaAlert(null);

    const releaseTimer = setTimeout(() => {
      isHydratingRef.current = false;
    }, 0);
    return () => clearTimeout(releaseTimer);
  }, [isOpen, taskToEdit?.id]);

  // Reconciliação em tempo real quando outro usuário edita o mesmo card enquanto o modal está aberto:
  // - Campos que o usuário atual NÃO alterou são atualizados imediatamente na tela.
  // - Checklist é mesclado item a item pelo ID para preservar marcações concorrentes.
  // - Se houver conflito no mesmo campo com versão mais recente do servidor, adota a versão mais nova com aviso discreto.
  useEffect(() => {
    if (!isOpen || !taskToEdit) return;
    if (hydratedKeyRef.current !== `edit:${taskToEdit.id}`) return;

    const prevBase = baseTaskRef.current;
    if (!prevBase) {
      baseTaskRef.current = { ...taskToEdit };
      return;
    }

    const prevTs = Date.parse(prevBase.updatedAt || '') || 0;
    const nextTs = Date.parse(taskToEdit.updatedAt || '') || 0;
    if (nextTs <= prevTs && JSON.stringify(prevBase) === JSON.stringify(taskToEdit)) {
      return;
    }

    const remoteChangedFields = diffObjectFields<Task>(prevBase, taskToEdit, [
      'title',
      'description',
      'priority',
      'projectId',
      'columnId',
      'dueDate',
      'assigneeIds',
      'tags',
      'checklist',
      'attachments',
      'comments',
      'frameColor',
      'fichaTecnica',
      'productionRecords',
      'spreadsheet',
      'isInStock',
      'stockedAt',
      'stockedByUserId',
      'stockedByUserName',
    ]);

    const changedKeys = Object.keys(remoteChangedFields);
    if (changedKeys.length === 0) {
      baseTaskRef.current = { ...taskToEdit };
      return;
    }

    const conflictedLabels: string[] = [];
    isHydratingRef.current = true;

    if ('title' in remoteChangedFields) {
      const localEdited = title.trim() !== (prevBase.title || '').trim();
      if (localEdited && title.trim() !== (taskToEdit.title || '').trim()) {
        conflictedLabels.push(getTaskFieldLabel('title'));
      }
      setTitle(taskToEdit.title);
    }

    if ('description' in remoteChangedFields) {
      const localEdited = description.trim() !== (prevBase.description || '').trim();
      if (localEdited && description.trim() !== (taskToEdit.description || '').trim()) {
        conflictedLabels.push(getTaskFieldLabel('description'));
      }
      setDescription(taskToEdit.description || '');
    }

    if ('priority' in remoteChangedFields) {
      if (priority !== (prevBase.priority || 'none') && priority !== (taskToEdit.priority || 'none')) {
        conflictedLabels.push(getTaskFieldLabel('priority'));
      }
      setPriority(taskToEdit.priority || 'none');
    }

    if ('projectId' in remoteChangedFields) {
      if (projectId !== prevBase.projectId && projectId !== taskToEdit.projectId) {
        conflictedLabels.push(getTaskFieldLabel('projectId'));
      }
      setProjectId(taskToEdit.projectId);
    }

    if ('columnId' in remoteChangedFields) {
      if (columnId !== prevBase.columnId && columnId !== taskToEdit.columnId) {
        conflictedLabels.push(getTaskFieldLabel('columnId'));
      }
      setColumnId(taskToEdit.columnId);
    }

    if ('dueDate' in remoteChangedFields) {
      const localDue = computeFinalDueDate(dueDateDate, dueDateTime);
      if (localDue !== (prevBase.dueDate || '') && localDue !== (taskToEdit.dueDate || '')) {
        conflictedLabels.push(getTaskFieldLabel('dueDate'));
      }
      const parsed = parseTaskDueDate(taskToEdit.dueDate);
      if (parsed) {
        setDueDateDate(parsed.datePart || '');
        setDueDateTime(parsed.hasSpecificTime ? parsed.timePart : '');
      } else if (taskToEdit.dueDate) {
        setDueDateDate(taskToEdit.dueDate.split('T')[0] || '');
        setDueDateTime('');
      } else {
        setDueDateDate('');
        setDueDateTime('');
      }
    }

    if ('assigneeIds' in remoteChangedFields) {
      const prevStr = JSON.stringify(prevBase.assigneeIds || []);
      const localStr = JSON.stringify(assigneeIds || []);
      const nextStr = JSON.stringify(taskToEdit.assigneeIds || []);
      if (localStr !== prevStr && localStr !== nextStr) {
        conflictedLabels.push(getTaskFieldLabel('assigneeIds'));
      }
      setAssigneeIds(taskToEdit.assigneeIds || []);
    }

    if ('tags' in remoteChangedFields) {
      const prevTagIds = JSON.stringify((prevBase.tags || []).map((t) => t.id));
      const localTagIds = JSON.stringify(selectedTagIds || []);
      const nextTagIds = JSON.stringify((taskToEdit.tags || []).map((t) => t.id));
      if (localTagIds !== prevTagIds && localTagIds !== nextTagIds) {
        conflictedLabels.push(getTaskFieldLabel('tags'));
      }
      setSelectedTagIds(taskToEdit.tags?.map((t) => t.id) || []);
    }

    if ('checklist' in remoteChangedFields) {
      setChecklist((prev) => mergeChecklistsById(prev, taskToEdit.checklist || [], true));
    }

    if ('comments' in remoteChangedFields) {
      setComments(taskToEdit.comments || []);
    }

    if ('attachments' in remoteChangedFields) {
      const prevAttStr = JSON.stringify(prevBase.attachments || []);
      const localAttStr = JSON.stringify(attachments || []);
      const nextAttStr = JSON.stringify(taskToEdit.attachments || []);
      if (localAttStr !== prevAttStr && localAttStr !== nextAttStr) {
        conflictedLabels.push(getTaskFieldLabel('attachments'));
      }
      setAttachments(taskToEdit.attachments || []);
    }

    if ('frameColor' in remoteChangedFields) {
      if (frameColor !== prevBase.frameColor && frameColor !== taskToEdit.frameColor) {
        conflictedLabels.push(getTaskFieldLabel('frameColor'));
      }
      setFrameColor(taskToEdit.frameColor);
    }

    if ('fichaTecnica' in remoteChangedFields) {
      const prevFtStr = JSON.stringify(prevBase.fichaTecnica || null);
      const localFtStr = JSON.stringify(fichaTecnica || null);
      const nextFtStr = JSON.stringify(taskToEdit.fichaTecnica || null);
      if (localFtStr !== prevFtStr && localFtStr !== nextFtStr) {
        conflictedLabels.push(getTaskFieldLabel('fichaTecnica'));
      }
      setFichaTecnica(taskToEdit.fichaTecnica || null);
    }

    if ('productionRecords' in remoteChangedFields) {
      setProductionRecords(taskToEdit.productionRecords || []);
    }

    if ('spreadsheet' in remoteChangedFields) {
      const prevSheetStr = JSON.stringify(prevBase.spreadsheet || null);
      const localSheetStr = JSON.stringify(spreadsheet || null);
      const nextSheetStr = JSON.stringify(taskToEdit.spreadsheet || null);
      if (localSheetStr !== prevSheetStr && localSheetStr !== nextSheetStr) {
        conflictedLabels.push(getTaskFieldLabel('spreadsheet'));
      }
      setSpreadsheet(taskToEdit.spreadsheet || null);
    }

    if ('isInStock' in remoteChangedFields) {
      setIsInStock(Boolean(taskToEdit.isInStock));
      setStockedAt(taskToEdit.stockedAt || null);
      setStockedByUserId(taskToEdit.stockedByUserId);
      setStockedByUserName(taskToEdit.stockedByUserName);
    }

    baseTaskRef.current = { ...taskToEdit };

    if (conflictedLabels.length > 0) {
      showRemoteSyncNotice(
        `Atualizado com edição mais recente de outro usuário (${conflictedLabels.join(', ')}).`
      );
    }

    const releaseTimer = setTimeout(() => {
      isHydratingRef.current = false;
    }, 0);
    return () => clearTimeout(releaseTimer);
  }, [isOpen, taskToEdit]);

  const buildFullCreatePayload = (): Partial<Task> => {
    const selectedTags = tags.filter((t) => selectedTagIds.includes(t.id));
    const effectiveProjectId = projectId || projects[0]?.id || '';
    const effectiveProject =
      projects.find((p) => p.id === effectiveProjectId) || currentProject;
    const effectiveColumnId = columnId || effectiveProject?.columns[0]?.id || '';
    const targetCol = effectiveProject?.columns.find((c) => c.id === effectiveColumnId);
    const isCompleted = isColumnCompleted(targetCol);
    const finalDueDate = computeFinalDueDate(dueDateDate, dueDateTime);

    const effectiveChecklist =
      editingChecklistItemId && editingChecklistText.trim()
        ? checklist.map((item) =>
            item.id === editingChecklistItemId
              ? { ...item, title: editingChecklistText.trim(), updatedAt: new Date().toISOString() }
              : item
          )
        : checklist;

    return {
      title: title.trim(),
      description: description.trim(),
      priority,
      projectId: effectiveProjectId,
      columnId: effectiveColumnId,
      dueDate: finalDueDate,
      assigneeIds,
      tags: selectedTags,
      checklist: effectiveChecklist,
      attachments,
      comments,
      isCompleted,
      isInStock,
      stockedAt: isInStock ? stockedAt || null : null,
      stockedByUserId: isInStock ? stockedByUserId : undefined,
      stockedByUserName: isInStock ? stockedByUserName : undefined,
      frameColor: frameColor || undefined,
      fichaTecnica: fichaTecnica || undefined,
      productionRecords: productionRecords || undefined,
      spreadsheet: spreadsheet && hasSpreadsheetContent(spreadsheet) ? spreadsheet : undefined,
    };
  };

  /**
   * Constrói um payload ESTRITAMENTE PARCIAL (apenas campos alterados pelo usuário)
   * em relação ao último snapshot conhecido (`baseTaskRef.current`).
   */
  const buildPartialUpdatePayload = (): (Partial<Task> & { id: string }) | null => {
    if (!taskToEdit) return null;
    const base = baseTaskRef.current || taskToEdit;
    const selectedTags = tags.filter((t) => selectedTagIds.includes(t.id));
    const effectiveProjectId = isCompletedBlocked
      ? taskToEdit.projectId
      : projectId || projects[0]?.id || '';
    const effectiveProject =
      projects.find((p) => p.id === effectiveProjectId) || currentProject;
    const effectiveColumnId = isCompletedBlocked
      ? taskToEdit.columnId
      : columnId || effectiveProject?.columns[0]?.id || '';
    const finalDueDate = computeFinalDueDate(dueDateDate, dueDateTime);

    const candidate: Partial<Task> = {
      title: title.trim(),
      description: description.trim(),
      priority,
      projectId: effectiveProjectId,
      columnId: effectiveColumnId,
      dueDate: finalDueDate,
      assigneeIds,
      tags: selectedTags,
      attachments,
      comments,
      frameColor: frameColor || undefined,
      fichaTecnica: fichaTecnica || null,
      productionRecords: productionRecords || [],
      spreadsheet: spreadsheet || null,
      isInStock,
      stockedAt: isInStock ? stockedAt || null : null,
      stockedByUserId: isInStock ? stockedByUserId : undefined,
      stockedByUserName: isInStock ? stockedByUserName : undefined,
    };

    // Quando onPatchChecklistItem está ativo, o checklist é gravado de forma isolada por item ID
    if (!onPatchChecklistItem) {
      candidate.checklist =
        editingChecklistItemId && editingChecklistText.trim()
          ? checklist.map((item) =>
              item.id === editingChecklistItemId
                ? { ...item, title: editingChecklistText.trim(), updatedAt: new Date().toISOString() }
                : item
            )
          : checklist;
    }

    const diff = diffObjectFields<Task>(base, candidate);
    if (Object.keys(diff).length === 0) return null;

    if (diff.columnId !== undefined) {
      const targetCol = effectiveProject?.columns.find((c) => c.id === diff.columnId);
      diff.isCompleted = isColumnCompleted(targetCol);
    }

    baseTaskRef.current = {
      ...base,
      ...diff,
      updatedAt: new Date().toISOString(),
    };

    return {
      id: taskToEdit.id,
      ...diff,
    };
  };

  const flushPendingAutoSaveRef = useRef<() => void>(() => {});
  flushPendingAutoSaveRef.current = () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    if (taskToEdit && hasDirtyChangesRef.current && title.trim()) {
      hasDirtyChangesRef.current = false;
      const partial = buildPartialUpdatePayload();
      if (partial) {
        onSaveTask(partial);
      }
    }
  };

  // Garante flush imediato ao trocar de app ou bloquear a tela no iOS / Android
  useEffect(() => {
    if (!isOpen || !taskToEdit) return;
    const onHidden = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingAutoSaveRef.current();
      }
    };
    const onPageHide = () => {
      flushPendingAutoSaveRef.current();
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [isOpen, taskToEdit?.id]);

  useEffect(() => {
    if (!isOpen || !taskToEdit || !title.trim()) return;
    // Se uma atualização remota chegou enquanto o usuário digitava outro campo,
    // NÃO cancela o timer de auto-save já agendado pelo usuário
    if (isHydratingRef.current) return;

    hasDirtyChangesRef.current = true;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);

    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      hasDirtyChangesRef.current = false;
      const partial = buildPartialUpdatePayload();
      if (partial) {
        onSaveTask(partial);
      }
    }, 300);

    return () => {
      // Só limpa o timer no cleanup se não houver edição local suja ou se o modal estiver fechando
      if (autoSaveTimerRef.current && !hasDirtyChangesRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, [
    title,
    description,
    priority,
    projectId,
    columnId,
    dueDateDate,
    dueDateTime,
    assigneeIds,
    selectedTagIds,
    attachments,
    comments,
    frameColor,
    fichaTecnica,
    productionRecords,
    spreadsheet,
    onPatchChecklistItem ? null : checklist,
  ]);

  const handleCloseWithFlush = () => {
    flushPendingAutoSaveRef.current();
    onClose();
  };

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    hasDirtyChangesRef.current = false;

    if (taskToEdit) {
      const partial = buildPartialUpdatePayload();
      if (partial) {
        onSaveTask(partial);
      }
    } else {
      onSaveTask(buildFullCreatePayload());
    }
    onClose();
  };

  // Handlers para Ficha de Requisição (envio estritamente parcial)
  const handleSaveFichaTecnica = (savedFicha: FichaTecnica) => {
    setFichaTecnica(savedFicha);
    setNoFichaAlert(null);
    if (taskToEdit) {
      if (baseTaskRef.current) {
        baseTaskRef.current = { ...baseTaskRef.current, fichaTecnica: savedFicha, updatedAt: new Date().toISOString() };
      }
      onSaveTask({
        id: taskToEdit.id,
        fichaTecnica: savedFicha,
      });
    }
  };

  const handleDeleteFichaTecnica = () => {
    setFichaTecnica(null);
    if (taskToEdit) {
      if (baseTaskRef.current) {
        baseTaskRef.current = { ...baseTaskRef.current, fichaTecnica: null, updatedAt: new Date().toISOString() };
      }
      onSaveTask({
        id: taskToEdit.id,
        fichaTecnica: null,
      });
    }
  };

  // Handlers para Produção
  const handleOpenProduction = () => {
    if (!fichaTecnica || !fichaTecnica.ingredientes || fichaTecnica.ingredientes.length === 0) {
      setNoFichaAlert('Preencha a Ficha de Requisição antes de produzir.');
      setTimeout(() => {
        setNoFichaAlert(null);
      }, 4000);
      return;
    }
    setNoFichaAlert(null);
    setIsProductionModalOpen(true);
  };

  const handleConfirmProduction = (record: ProductionRecord) => {
    const updatedRecords = [record, ...productionRecords];
    setProductionRecords(updatedRecords);

    // Feedback visual de sucesso
    setNoFichaAlert(null);
    setProductionSuccessAlert('Produção confirmada e salva na Ficha de Requisição!');
    setTimeout(() => {
      setProductionSuccessAlert(null);
    }, 5000);

    // Registro visual no histórico de comentários
    const newCommentContent = `🏭 Ordem de Produção Confirmada: ${record.quantidadeDesejada} ${record.unidadeProducao} de "${record.nomeItem}" (Fator ${record.fator.toFixed(2)}x) por ${record.producedByUserName || currentUser.name}. Salva na Ficha de Requisição.`;
    const newCom: Comment = {
      id: `com-prod-${Date.now()}`,
      authorId: currentUser.id,
      content: newCommentContent,
      createdAt: new Date().toISOString(),
    };
    const updatedComments = [...comments, newCom];
    setComments(updatedComments);

    if (taskToEdit) {
      if (baseTaskRef.current) {
        baseTaskRef.current = {
          ...baseTaskRef.current,
          productionRecords: updatedRecords,
          comments: updatedComments,
          updatedAt: new Date().toISOString(),
        };
      }
      onSaveTask({
        id: taskToEdit.id,
        productionRecords: updatedRecords,
        comments: updatedComments,
      });

      if (onAddComment) {
        onAddComment(taskToEdit.id, newCommentContent, []);
      }
    }
  };

  const handleSendToStock = (closeModalImmediately = false) => {
    if (!canStock || !isCardCompleted || isInStock) return;
    const nowIso = new Date().toISOString();
    setIsInStock(true);
    setStockedAt(nowIso);
    setStockedByUserId(currentUser.id);
    setStockedByUserName(currentUser.name);

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    hasDirtyChangesRef.current = false;

    setNoFichaAlert(null);
    setProductionSuccessAlert('Card enviado para a aba Estoque!');
    setTimeout(() => {
      setProductionSuccessAlert(null);
    }, 5000);

    const newCommentContent = `📦 Card concluído enviado para o Estoque por ${currentUser.name}.`;
    const newCom: Comment = {
      id: `com-stock-${Date.now()}`,
      authorId: currentUser.id,
      content: newCommentContent,
      createdAt: nowIso,
    };
    const updatedComments = [...comments, newCom];
    setComments(updatedComments);

    const targetProjId = projectId || projects[0]?.id || '';
    const resolvedTitle = title.trim() || taskToEdit?.title || 'Card';

    if (taskToEdit) {
      const stockPatch: Partial<Task> & { id: string } = {
        id: taskToEdit.id,
        comments: updatedComments,
        isCompleted: true,
        completedAt: taskToEdit.completedAt || nowIso,
        isInStock: true,
        stockedAt: nowIso,
        stockedByUserId: currentUser.id,
        stockedByUserName: currentUser.name,
      };
      if (baseTaskRef.current) {
        baseTaskRef.current = { ...baseTaskRef.current, ...stockPatch, updatedAt: nowIso };
      }
      onSaveTask(stockPatch);

      if (onAddComment) {
        onAddComment(taskToEdit.id, newCommentContent, []);
      }

      onCardSentToStock?.(resolvedTitle, targetProjId);

      if (closeModalImmediately) {
        onClose();
      }
    }
  };

  const handleRemoveFromStockInModal = () => {
    if (!canStock || !isInStock) return;
    setIsStockWithdrawModalOpen(true);
  };

  const handleConfirmStockWithdrawInModal = (taskId: string, withdrawQuantity?: number) => {
    if (!canStock || !isInStock || !taskToEdit) return;
    const nowIso = new Date().toISOString();
    const liveTaskSnapshot: Task = {
      ...taskToEdit,
      title: title || taskToEdit.title,
      fichaTecnica,
      productionRecords,
      isInStock,
      stockedAt,
      stockedByUserId,
      stockedByUserName,
    };
    const result = applyStockWithdrawal(liveTaskSnapshot, withdrawQuantity, currentUser, nowIso);
    if (!result.valid) return;

    if (result.depleted) {
      if (onRemoveFromStock) {
        onRemoveFromStock(taskId, withdrawQuantity);
      } else {
        onDeleteTask?.(taskId);
      }
      onClose();
      return;
    }

    if (result.updatedRecords) {
      setProductionRecords(result.updatedRecords);
    }

    setProductionSuccessAlert(
      `Retirada parcial de ${formatStockQty(result.withdrawn)} ${result.unit} registrada! Restam ${formatStockQty(result.remaining)} em estoque.`
    );

    setTimeout(() => {
      setProductionSuccessAlert(null);
    }, 4500);

    if (baseTaskRef.current) {
      baseTaskRef.current = {
        ...baseTaskRef.current,
        ...result.partialUpdates,
        updatedAt: nowIso,
      };
    }

    if (onRemoveFromStock) {
      onRemoveFromStock(taskId, withdrawQuantity);
    } else {
      onSaveTask({
        id: taskToEdit.id,
        ...result.partialUpdates,
      });
    }
  };

  // Checklist handlers — mutações isoladas por ID do item para edição simultânea sem sobrescritas
  const handleAddChecklistItem = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newChecklistText.trim();
    if (!trimmed) return;
    const nowIso = new Date().toISOString();
    const newItem: ChecklistItem = {
      id: `check-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: trimmed,
      isCompleted: false,
      updatedAt: nowIso,
    };
    const patch: ChecklistPatch = {
      op: 'add',
      itemId: newItem.id,
      title: trimmed,
      isCompleted: false,
      item: newItem,
      updatedAt: nowIso,
    };
    setChecklist((prev) => applyChecklistPatch(prev, patch));
    setNewChecklistText('');
    if (taskToEdit && onPatchChecklistItem) {
      if (baseTaskRef.current) {
        baseTaskRef.current = {
          ...baseTaskRef.current,
          checklist: applyChecklistPatch(baseTaskRef.current.checklist, patch),
          updatedAt: nowIso,
        };
      }
      onPatchChecklistItem(taskToEdit.id, patch);
    }
  };

  const handleToggleChecklistItem = (itemId: string) => {
    const nowIso = new Date().toISOString();
    const target = checklist.find((i) => i.id === itemId);
    const nextCompleted = target ? !target.isCompleted : true;
    const patch: ChecklistPatch = {
      op: 'toggle',
      itemId,
      isCompleted: nextCompleted,
      updatedAt: nowIso,
    };
    setChecklist((prev) => applyChecklistPatch(prev, patch));
    if (taskToEdit && onPatchChecklistItem) {
      if (baseTaskRef.current) {
        baseTaskRef.current = {
          ...baseTaskRef.current,
          checklist: applyChecklistPatch(baseTaskRef.current.checklist, patch),
          updatedAt: nowIso,
        };
      }
      onPatchChecklistItem(taskToEdit.id, patch);
    }
  };

  const handleStartEditChecklistItem = (item: ChecklistItem) => {
    if (!canDeleteChecklist(currentUserRole, isMaster) || isCompletedBlocked) return;
    setEditingChecklistItemId(item.id);
    setEditingChecklistText(item.title);
  };

  const handleCommitEditChecklistItem = (itemId: string) => {
    const trimmed = editingChecklistText.trim();
    if (trimmed) {
      const nowIso = new Date().toISOString();
      const patch: ChecklistPatch = {
        op: 'update',
        itemId,
        title: trimmed,
        updatedAt: nowIso,
      };
      setChecklist((prev) => applyChecklistPatch(prev, patch));
      if (taskToEdit && onPatchChecklistItem) {
        if (baseTaskRef.current) {
          baseTaskRef.current = {
            ...baseTaskRef.current,
            checklist: applyChecklistPatch(baseTaskRef.current.checklist, patch),
            updatedAt: nowIso,
          };
        }
        onPatchChecklistItem(taskToEdit.id, patch);
      }
    }
    setEditingChecklistItemId(null);
    setEditingChecklistText('');
  };

  const handleCancelEditChecklistItem = () => {
    setEditingChecklistItemId(null);
    setEditingChecklistText('');
  };

  const handleDeleteChecklistItem = (itemId: string) => {
    const nowIso = new Date().toISOString();
    const patch: ChecklistPatch = {
      op: 'delete',
      itemId,
      updatedAt: nowIso,
    };
    setChecklist((prev) => applyChecklistPatch(prev, patch));
    if (editingChecklistItemId === itemId) {
      setEditingChecklistItemId(null);
      setEditingChecklistText('');
    }
    if (taskToEdit && onPatchChecklistItem) {
      if (baseTaskRef.current) {
        baseTaskRef.current = {
          ...baseTaskRef.current,
          checklist: applyChecklistPatch(baseTaskRef.current.checklist, patch),
          updatedAt: nowIso,
        };
      }
      onPatchChecklistItem(taskToEdit.id, patch);
    }
  };

  // Comentários & Menções
  const handleSendComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim()) return;

    // Detectar menções
    const mentionedUserIds: string[] = [];
    workspaceMembers.forEach((m) => {
      if (newComment.includes(`@${m.name}`)) {
        mentionedUserIds.push(m.id);
      }
    });

    const newCom: Comment = {
      id: `com-${Date.now()}`,
      authorId: currentUser.id,
      content: newComment.trim(),
      createdAt: new Date().toISOString(),
      mentions: mentionedUserIds,
    };

    const nextComments = [...comments, newCom];
    setComments(nextComments);

    if (taskToEdit) {
      // Atualiza a referência base imediatamente para evitar corrida entre onAddComment e o auto-save parcial
      if (baseTaskRef.current) {
        baseTaskRef.current = {
          ...baseTaskRef.current,
          comments: nextComments,
          updatedAt: new Date().toISOString(),
        };
      }
      if (onAddComment) {
        onAddComment(taskToEdit.id, newComment.trim(), mentionedUserIds);
      }
    }

    setNewComment('');
  };

  const handleInsertMention = (member: User) => {
    setNewComment((prev) => `${prev}@${member.name} `);
    setShowMentionMenu(false);
    commentInputRef.current?.focus();
  };

  // Gestão de Anexos (persiste imediatamente como atualização parcial ao adicionar/remover/reordenar)
  const persistAttachmentsImmediately = (nextAttachments: TaskAttachment[]) => {
    if (!taskToEdit) return;
    if (baseTaskRef.current) {
      baseTaskRef.current = {
        ...baseTaskRef.current,
        attachments: nextAttachments,
        updatedAt: new Date().toISOString(),
      };
    }
    onSaveTask({
      id: taskToEdit.id,
      attachments: nextAttachments,
    });
  };

  const handleAttachmentAdded = (newAtt: TaskAttachment) => {
    setAttachments((prev) => {
      const next = [...prev.filter((a) => a.id !== newAtt.id), newAtt];
      queueMicrotask(() => persistAttachmentsImmediately(next));
      return next;
    });
  };

  const handleDeleteAttachment = async (id: string) => {
    const target = attachments.find((a) => a.id === id);
    await MediaStorageService.deleteMedia(id, target);
    setAttachments((prev) => {
      const next = prev.filter((a) => a.id !== id);
      queueMicrotask(() => persistAttachmentsImmediately(next));
      return next;
    });
  };

  const handleMoveAttachmentUp = (index: number) => {
    if (index === 0) return;
    setAttachments((prev) => {
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[index - 1];
      copy[index - 1] = temp;
      queueMicrotask(() => persistAttachmentsImmediately(copy));
      return copy;
    });
  };

  const handleMoveAttachmentDown = (index: number) => {
    setAttachments((prev) => {
      if (index >= prev.length - 1) return prev;
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[index + 1];
      copy[index + 1] = temp;
      queueMicrotask(() => persistAttachmentsImmediately(copy));
      return copy;
    });
  };

  const handleToggleAssignee = (userId: string) => {
    setAssigneeIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const handleToggleTag = (tagId: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]
    );
  };

  const handleCreateNewTag = () => {
    if (!newTagName.trim()) return;
    const newTag: Tag = {
      id: `tag-${Date.now()}`,
      name: newTagName.trim(),
      color: newTagColor,
    };
    onCreateTag(newTag);
    setSelectedTagIds((prev) => [...prev, newTag.id]);
    setNewTagName('');
    setIsCreatingTag(false);
  };

  const checklistProgress = calculateChecklistProgress(checklist);
  const getMemberUser = (id: string) => workspaceMembers.find((m) => m.id === id);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-200">
      <div
        className="w-full max-w-4xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="flex items-center justify-between px-6 py-3.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-850">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
            <span
              className="w-2.5 h-2.5 rounded-full"
              style={{ backgroundColor: currentProject?.color }}
            />
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {currentProject?.name}
            </span>
            <span aria-hidden="true">/</span>
            <span>{currentProject?.columns.find((c) => c.id === columnId)?.title || 'Quadro'}</span>
            {isInStock && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-950/70 text-teal-800 dark:text-teal-200 border border-teal-200 dark:border-teal-800 text-[10px] font-bold">
                <Package className="w-3 h-3" />
                <span>Em Estoque</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {taskToEdit && onToggleTaskComplete && currentUserRole !== 'viewer' && currentUserRole !== 'visualizador' && (
              <button
                type="button"
                disabled={isCompletedBlocked}
                onClick={() => {
                  if (isCompletedBlocked) return;
                  onToggleTaskComplete(taskToEdit.id);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold rounded-lg border transition-all ${
                  isCardCompleted
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300'
                } ${isCompletedBlocked ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer active:scale-[0.98]'}`}
                title={
                  isCompletedBlocked
                    ? 'Card concluído protegido: apenas Dono e Administrador podem alterar'
                    : isCardCompleted
                    ? 'Card concluído (clique para reabrir)'
                    : 'Marcar card como concluído'
                }
              >
                <CheckCircle2
                  className={`w-3.5 h-3.5 ${
                    isCardCompleted ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                  }`}
                />
                <span>{isCardCompleted ? 'Concluído' : 'Concluir'}</span>
              </button>
            )}

            {isInStock && canStock && (
              <button
                type="button"
                onClick={handleRemoveFromStockInModal}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-800 rounded-lg transition-colors cursor-pointer"
                title="Retirar este card do estoque e devolver ao quadro do projeto"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retirar do Estoque</span>
              </button>
            )}
            {/* Botão de Ficha de Requisição: exclusivo para Master, Dono e Administrador */}
            {canManageFicha && (
              <button
                type="button"
                onClick={() => setIsFichaModalOpen(true)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border transition-all cursor-pointer ${
                  fichaTecnica
                    ? 'bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border-teal-300 dark:border-teal-800 hover:bg-teal-100 dark:hover:bg-teal-900/50 shadow-xs'
                    : 'text-slate-700 dark:text-slate-200 hover:text-teal-600 dark:hover:text-teal-400 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-750 border-slate-200 dark:border-slate-700'
                }`}
                title={fichaTecnica ? `Ficha de Requisição: ${fichaTecnica.nomeItem}` : 'Adicionar ou visualizar Ficha de Requisição'}
              >
                <FileSpreadsheet className={`w-3.5 h-3.5 ${fichaTecnica ? 'text-teal-600 dark:text-teal-400' : 'text-teal-500'}`} />
                <span>Ficha de Requisição</span>
                {fichaTecnica && (
                  <span className="ml-0.5 px-1.5 py-0.2 bg-teal-600 text-white rounded-full text-[10px] font-bold">
                    {fichaTecnica.ingredientes?.length || 0}
                  </span>
                )}
              </button>
            )}

            {/* Botão Produzir integrado com Ficha de Requisição: Master, Dono, Administrador e Produção */}
            {canProduce && (
              <button
                type="button"
                onClick={handleOpenProduction}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-lg border transition-all cursor-pointer ${
                  fichaTecnica && fichaTecnica.ingredientes && fichaTecnica.ingredientes.length > 0
                    ? 'bg-linear-to-r from-teal-600 to-emerald-600 text-white border-teal-500 hover:from-teal-700 hover:to-emerald-700 shadow-xs active:scale-98'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700 hover:border-amber-400 hover:text-amber-600 dark:hover:text-amber-400'
                }`}
                title={
                  fichaTecnica && fichaTecnica.ingredientes && fichaTecnica.ingredientes.length > 0
                    ? 'Abrir ordem de produção com cálculo automático de ingredientes'
                    : 'Preencha a Ficha de Requisição antes de produzir'
                }
              >
                <Factory className={`w-3.5 h-3.5 ${fichaTecnica ? 'text-white' : 'text-slate-400'}`} />
                <span>Produzir</span>
                {productionRecords.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-white/20 text-white font-mono">
                    {productionRecords.length}
                  </span>
                )}
              </button>
            )}

            {/* Botão Estoque ao lado de Produzir (visível somente quando o card estiver no quadro Concluído) */}
            {canStock && isCardCompleted && !isInStock && (
              <button
                type="button"
                onClick={() => handleSendToStock(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 active:scale-98 rounded-lg border border-indigo-500 shadow-xs transition-all cursor-pointer"
                title="Direcionar este card concluído para a aba Estoque"
              >
                <Package className="w-3.5 h-3.5" />
                <span>Estoque</span>
              </button>
            )}

            {taskToEdit && onDuplicateTask && (
              <button
                type="button"
                onClick={() => {
                  onDuplicateTask(taskToEdit);
                  onClose();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-750 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors"
                title="Criar cópia desta tarefa na mesma coluna"
              >
                <Copy className="w-3.5 h-3.5 text-blue-500" />
                <span className="hidden sm:inline">Copiar card</span>
              </button>
            )}

            {taskToEdit && onArchiveTask && !isCompletedBlocked && (
              <button
                type="button"
                onClick={() => {
                  onArchiveTask(taskToEdit.id);
                  onClose();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-amber-600 dark:hover:text-amber-400 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-750 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors"
                title="Arquivar card (some do quadro e vai para Arquivados)"
              >
                <Archive className="w-3.5 h-3.5 text-amber-500" />
                <span className="hidden sm:inline">Arquivar</span>
              </button>
            )}

            {taskToEdit && onDeleteTask && !isCompletedBlocked && canDeleteTask(currentUserRole, isMaster) && (
              <button
                type="button"
                onClick={() =>
                  setDeleteConfirmState({
                    isOpen: true,
                    type: 'task',
                    id: taskToEdit.id,
                    name: title || taskToEdit.title,
                  })
                }
                className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-colors"
                title="Excluir tarefa"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleCloseWithFlush}
              className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Faixa de Proteção para Cards Concluídos */}
        {isCompletedBlocked && (
          <div className="px-6 py-2.5 bg-amber-50 dark:bg-amber-950/70 border-b border-amber-200 dark:border-amber-800 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200 font-medium animate-in fade-in duration-200">
            <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              <strong>Card Concluído:</strong> Apenas Master, Dono e Administrador possuem permissão para mover, arquivar ou excluir este card.
            </span>
          </div>
        )}

        {/* Aviso discreto de reconciliação de conflito em tempo real */}
        {remoteSyncNotice && (
          <div className="px-6 py-2 bg-blue-50 dark:bg-blue-950/60 border-b border-blue-200 dark:border-blue-800 flex items-center justify-between gap-2 text-xs text-blue-800 dark:text-blue-200 font-medium animate-in fade-in duration-200">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>{remoteSyncNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setRemoteSyncNotice(null)}
              className="p-0.5 rounded hover:bg-blue-100 dark:hover:bg-blue-900/50 text-blue-600 dark:text-blue-300 cursor-pointer"
              aria-label="Fechar aviso de sincronização"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Alerta de Ficha de Requisição ausente ao tentar produzir */}
        {noFichaAlert && (
          <div className="px-6 py-2.5 bg-amber-50 dark:bg-amber-950/70 border-b border-amber-200 dark:border-amber-800 flex items-center justify-between text-xs text-amber-800 dark:text-amber-200 font-semibold animate-in fade-in slide-in-from-top-1 duration-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>{noFichaAlert}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setNoFichaAlert(null);
                setIsFichaModalOpen(true);
              }}
              className="text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer bg-white dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 shadow-2xs"
            >
              + Preencher Ficha de Requisição
            </button>
          </div>
        )}

        {/* Alerta de confirmação de produção salva na Ficha Técnica */}
        {productionSuccessAlert && (
          <div className="px-6 py-2.5 bg-emerald-50 dark:bg-emerald-950/70 border-b border-emerald-200 dark:border-emerald-800 flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-200 font-semibold animate-in fade-in slide-in-from-top-1 duration-200">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{productionSuccessAlert}</span>
            </div>
            <button
              type="button"
              onClick={() => setProductionSuccessAlert(null)}
              className="p-1 rounded-md hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-600 dark:text-emerald-300 cursor-pointer"
              aria-label="Fechar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Corpo Principal: Grid de 2 colunas estilo Trello / Notion */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Coluna Esquerda: Título, Descrição, Checklist, Comentários, Histórico (8 colunas) */}
            <div className="lg:col-span-8 space-y-6">
              {/* Título Principal */}
              <div>
                <input
                  type="text"
                  required
                  autoFocus={!taskToEdit}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Título da tarefa..."
                  className="w-full text-lg sm:text-xl font-bold px-3 py-2 rounded-xl border border-transparent hover:border-slate-200 focus:border-blue-500 bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden transition-all"
                />
              </div>

              {/* Descrição Rica */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1.5 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5" />
                  Descrição & Detalhes
                </label>
                <textarea
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Escreva detalhes técnicos, requisitos de aceitação ou anotações para a equipe..."
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-slate-900 dark:text-slate-100 text-xs sm:text-sm focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-slate-800 transition-all resize-none"
                />
              </div>

              {/* Checklist com Barra de Progresso (%) - mesmo estilo e fundo de Descrição & Detalhes */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <CheckSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                      Checklist de Entregas
                    </h3>
                  </div>
                  {checklist.length > 0 && (
                    <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                      {checklistProgress.percentage}% ({checklistProgress.completed}/{checklistProgress.total})
                    </span>
                  )}
                </div>

                {/* Barra de Progresso */}
                {checklist.length > 0 && (
                  <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden mb-3">
                    <div
                      className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
                      style={{ width: `${checklistProgress.percentage}%` }}
                    />
                  </div>
                )}

                {/* Itens do Checklist */}
                <div className="space-y-1.5 mb-3">
                  {checklist.map((item) => {
                    const isEditingItem = editingChecklistItemId === item.id;
                    const canManageChecklistItem =
                      canDeleteChecklist(currentUserRole, isMaster) && !isCompletedBlocked;

                    return (
                      <div
                        key={item.id}
                        className="group flex items-center justify-between gap-2 p-2 rounded-lg hover:bg-white dark:hover:bg-slate-800 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 flex-1 min-w-0">
                          <input
                            type="checkbox"
                            checked={item.isCompleted}
                            onChange={() => handleToggleChecklistItem(item.id)}
                            className="w-4 h-4 rounded-sm text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-600 shrink-0 cursor-pointer"
                            aria-label={`Marcar "${item.title}" como concluído`}
                          />

                          {isEditingItem ? (
                            <div className="flex items-center gap-1.5 flex-1 min-w-0">
                              <input
                                type="text"
                                autoFocus
                                value={editingChecklistText}
                                onChange={(e) => setEditingChecklistText(e.target.value)}
                                onBlur={() => handleCommitEditChecklistItem(item.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleCommitEditChecklistItem(item.id);
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    handleCancelEditChecklistItem();
                                  }
                                }}
                                className="flex-1 min-w-0 px-2.5 py-1 text-xs rounded-lg border border-blue-500 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                                placeholder="Nome do item do checklist"
                              />
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => handleCommitEditChecklistItem(item.id)}
                                className="p-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white shrink-0 transition-colors cursor-pointer"
                                title="Salvar edição do item"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : canManageChecklistItem ? (
                            <button
                              type="button"
                              onClick={() => handleStartEditChecklistItem(item)}
                              title="Toque para editar a nomenclatura"
                              className={`flex-1 min-w-0 text-left text-xs break-words rounded-md px-1.5 py-0.5 -mx-1.5 hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors cursor-text ${
                                item.isCompleted
                                  ? 'line-through text-slate-400 dark:text-slate-500'
                                  : 'text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              {item.title}
                            </button>
                          ) : (
                            <span
                              className={`flex-1 min-w-0 text-xs break-words ${
                                item.isCompleted
                                  ? 'line-through text-slate-400 dark:text-slate-500'
                                  : 'text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              {item.title}
                            </span>
                          )}
                        </div>

                        {canManageChecklistItem && (
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              if (isEditingItem) e.preventDefault();
                            }}
                            onClick={() =>
                              setDeleteConfirmState({
                                isOpen: true,
                                type: 'checklist',
                                id: item.id,
                                name: item.title,
                              })
                            }
                            className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors shrink-0 cursor-pointer"
                            title="Excluir item do checklist"
                            aria-label={`Excluir "${item.title}"`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Adicionar Item ao Checklist */}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newChecklistText}
                    onChange={(e) => setNewChecklistText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddChecklistItem(e);
                      }
                    }}
                    placeholder="Adicionar subtarefa ou item de verificação..."
                    className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={handleAddChecklistItem}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl"
                  >
                    Adicionar
                  </button>
                </div>
              </div>

              {/* Seção de Ficha Técnica de Produção (Visível para Master, Admin, Dono e Produção com ficha) */}
              {(canManageFicha || (canProduce && fichaTecnica)) && (
                <div className="p-4 rounded-xl border border-teal-200/80 dark:border-teal-900/60 bg-teal-50/30 dark:bg-teal-950/20 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-lg bg-teal-100 dark:bg-teal-900/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-1.5 flex-wrap">
                        <span>Ficha de Requisição</span>
                        {fichaTecnica && (
                          <span className="text-[10px] normal-case font-bold px-2 py-0.5 rounded-full bg-teal-600 text-white shadow-2xs">
                            {fichaTecnica.nomeItem}
                          </span>
                        )}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {fichaTecnica
                          ? `${fichaTecnica.ingredientes.length} ingrediente(s) cadastrado(s) com medidas em Kg, g, Litros e ml`
                          : 'Lista de ingredientes e quantidades (Kg, g, Litros ou ml)'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {fichaTecnica && (
                      <>
                        {canProduce && (
                          <button
                            type="button"
                            onClick={handleOpenProduction}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-linear-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 active:scale-98 rounded-xl shadow-xs transition-all cursor-pointer"
                            title="Abrir ordem de produção e cálculo automático de ingredientes"
                          >
                            <Factory className="w-3.5 h-3.5" />
                            <span>Produzir</span>
                          </button>
                        )}

                        {/* Botão Estoque ao lado do Produzir dentro da Ficha de Requisição (somente quando card está em Concluído) */}
                        {canStock && isCardCompleted && (
                          isInStock ? (
                            <span
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl"
                              title="Este card já está na aba Estoque"
                            >
                              <Package className="w-3.5 h-3.5" />
                              <span>No Estoque</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSendToStock(true)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 active:scale-98 rounded-xl shadow-xs transition-all cursor-pointer"
                              title="Direcionar este card concluído para a aba Estoque"
                            >
                              <Package className="w-3.5 h-3.5" />
                              <span>Estoque</span>
                            </button>
                          )
                        )}

                        {canManageFicha && (
                          <>
                            <button
                              type="button"
                              onClick={() => setIsFichaModalOpen(true)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-750 border border-slate-200 dark:border-slate-700 rounded-xl transition-all cursor-pointer"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                              <span>Editar Ficha</span>
                            </button>

                            <button
                              type="button"
                              onClick={handleDeleteFichaTecnica}
                              className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-colors cursor-pointer"
                              title="Remover Ficha de Requisição deste card"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </>
                    )}

                    {!fichaTecnica && canManageFicha && (
                      <button
                        type="button"
                        onClick={() => setIsFichaModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-teal-600 hover:bg-teal-700 active:scale-98 rounded-xl shadow-xs transition-all cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>+ Preencher Ficha de Requisição</span>
                      </button>
                    )}
                  </div>
                </div>

                {fichaTecnica ? (
                  <div className="space-y-2.5 pt-1">
                    {/* Grade de ingredientes com medidas em Kg ou Litros */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {fichaTecnica.ingredientes.map((ing) => (
                        <div
                          key={ing.id}
                          className="flex items-center justify-between p-2 rounded-lg bg-white dark:bg-slate-900 border border-teal-200/60 dark:border-teal-800/40 text-xs shadow-2xs"
                        >
                          <span className="font-medium text-slate-800 dark:text-slate-200 truncate pr-2">
                            {ing.nome}
                          </span>
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-bold bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 shrink-0">
                            {ing.quantidade} {ing.unidade}
                          </span>
                        </div>
                      ))}
                    </div>

                    {(fichaTecnica.rendimento || fichaTecnica.observacoes) && (
                      <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-400 pt-1 border-t border-teal-200/40 dark:border-teal-900/30">
                        {fichaTecnica.rendimento && (
                          <span>
                            <strong className="text-slate-800 dark:text-slate-200">Rendimento:</strong> {fichaTecnica.rendimento}
                          </span>
                        )}
                        {fichaTecnica.observacoes && (
                          <span className="truncate">
                            <strong className="text-slate-800 dark:text-slate-200">Obs:</strong> {fichaTecnica.observacoes}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Produções Salvas visíveis diretamente na Ficha Técnica do Card */}
                    {productionRecords.length > 0 && (
                      <div className="pt-2 border-t border-teal-200/60 dark:border-teal-800/60 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-teal-800 dark:text-teal-200">
                            <Factory className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                            <span>Produção Registrada</span>
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-teal-600 text-white">
                              {productionRecords.length}
                            </span>
                          </div>
                          {canProduce && (
                            <button
                              type="button"
                              onClick={handleOpenProduction}
                              className="text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:underline shrink-0 cursor-pointer"
                            >
                              Histórico completo ({productionRecords.length}) →
                            </button>
                          )}
                        </div>

                        <div className="space-y-2">
                          {(showAllProductionRecords
                            ? productionRecords
                            : productionRecords.slice(0, 1)
                          ).map((rec, recIdx) => {
                            const recDate = new Date(rec.createdAt);
                            const formattedDate = `${String(recDate.getDate()).padStart(2, '0')}/${String(recDate.getMonth() + 1).padStart(2, '0')}/${recDate.getFullYear()} às ${String(recDate.getHours()).padStart(2, '0')}:${String(recDate.getMinutes()).padStart(2, '0')}`;
                            const formattedQty = String(rec.quantidadeDesejada).replace('.', ',');
                            const formattedFactor = rec.fator.toFixed(2).replace(/\.00$/, '').replace('.', ',');

                            return (
                              <div
                                key={rec.id}
                                className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-teal-200/80 dark:border-teal-800/70 shadow-2xs space-y-2"
                              >
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold">
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                      <span>
                                        {formattedQty} {rec.unidadeProducao}
                                      </span>
                                    </span>
                                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200/70 dark:border-teal-800/70">
                                      {formattedFactor}x
                                    </span>
                                    {recIdx === 0 && (
                                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                        Última produção
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1">
                                    <Calendar className="w-3 h-3 text-teal-600 dark:text-teal-400 shrink-0" />
                                    {formattedDate}
                                  </span>
                                </div>

                                {rec.ingredientes && rec.ingredientes.length > 0 && (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                                    {rec.ingredientes.map((ing) => (
                                      <div
                                        key={ing.ingredienteId}
                                        className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-[11px]"
                                      >
                                        <span className="text-slate-700 dark:text-slate-300 font-medium truncate">
                                          {ing.nome}
                                        </span>
                                        <span className="font-bold font-mono text-teal-700 dark:text-teal-300 shrink-0">
                                          {ing.quantidadeFormatada} {ing.unidade}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}

                                <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
                                  <span>
                                    Responsável:{' '}
                                    <strong className="text-slate-700 dark:text-slate-200">
                                      {rec.producedByUserName || 'Usuário OperaTask'}
                                    </strong>
                                  </span>
                                  {rec.observacoes && (
                                    <span
                                      className="italic text-slate-600 dark:text-slate-300"
                                      title={rec.observacoes}
                                    >
                                      Obs: {rec.observacoes}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {productionRecords.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setShowAllProductionRecords((prev) => !prev)}
                            className="w-full py-1.5 px-3 rounded-lg bg-white/80 dark:bg-slate-900/70 hover:bg-white dark:hover:bg-slate-900 border border-teal-200/70 dark:border-teal-800/60 text-[11px] font-bold text-teal-700 dark:text-teal-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            {showAllProductionRecords ? (
                              <>
                                <ChevronUp className="w-3.5 h-3.5" />
                                <span>Ocultar produções anteriores</span>
                              </>
                            ) : (
                              <>
                                <ChevronDown className="w-3.5 h-3.5" />
                                <span>
                                  Ver mais {productionRecords.length - 1}{' '}
                                  {productionRecords.length - 1 === 1
                                    ? 'produção anterior'
                                    : 'produções anteriores'}
                                </span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    onClick={() => setIsFichaModalOpen(true)}
                    className="p-3.5 rounded-lg border border-dashed border-teal-300 dark:border-teal-800/70 bg-white/60 dark:bg-slate-900/40 flex items-center justify-between gap-3 flex-wrap cursor-pointer hover:bg-white dark:hover:bg-slate-900 transition-colors"
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Nenhuma ficha de requisição vinculada a este card.
                      </p>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Preencha os ingredientes para liberar o botão de cálculo de produção.
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenProduction();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 hover:border-amber-400 hover:text-amber-600 transition-all cursor-pointer"
                        title="Preencha a Ficha de Requisição antes de produzir"
                      >
                        <Factory className="w-3.5 h-3.5" />
                        <span>Produzir</span>
                      </button>

                      {canStock && isCardCompleted && (
                        isInStock ? (
                          <span
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg"
                          >
                            <Package className="w-3.5 h-3.5" />
                            <span>No Estoque</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSendToStock(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 active:scale-98 rounded-lg shadow-xs transition-all cursor-pointer"
                            title="Direcionar este card concluído para a aba Estoque"
                          >
                            <Package className="w-3.5 h-3.5" />
                            <span>Estoque</span>
                          </button>
                        )
                      )}

                      <span className="text-[11px] font-bold text-teal-600 dark:text-teal-400">
                        + Preencher Ficha
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

              {/* Planilha / Tabela Editável Estilo Excel com Exportação Condicional em PDF */}
              <CardSpreadsheetSection
                spreadsheet={spreadsheet}
                onChange={(nextSheet) => setSpreadsheet(nextSheet)}
                workspaceName={workspaceName}
                projectName={currentProject?.name}
                taskTitle={title.trim() || taskToEdit?.title || 'Card sem título'}
                dueDateText={(() => {
                  const finalDue = computeFinalDueDate(dueDateDate, dueDateTime);
                  const info = finalDue ? formatDueDatePTBR(finalDue) : null;
                  return info && (info.hasDate || info.hasTime) ? info.fullText : undefined;
                })()}
                assigneesText={
                  assigneeIds.length > 0
                    ? assigneeIds
                        .map((uid) => workspaceMembers.find((m) => m.id === uid)?.name)
                        .filter(Boolean)
                        .join(', ') || 'Não atribuído'
                    : 'Não atribuído'
                }
                isReadOnly={
                  isCompletedBlocked ||
                  currentUserRole === 'viewer' ||
                  currentUserRole === 'visualizador'
                }
              />

              {/* Galeria de Anexos e Mídia - mesmo estilo e fundo de Descrição & Detalhes */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Paperclip className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                      Arquivos de Mídia & Anexos ({attachments.length})
                    </h3>
                  </div>
                </div>

                {/* Uploader com Drag & Drop e Upload Persistente na Nuvem */}
                <MediaUploader
                  onAttachmentAdded={handleAttachmentAdded}
                  workspaceId={taskToEdit?.workspaceId || currentProject?.workspaceId}
                  projectId={projectId || currentProject?.id}
                  taskId={taskToEdit?.id}
                />

                {/* Lista de Itens de Mídia com Reordenação e Miniaturas */}
                {attachments.length > 0 && (
                  <div className="space-y-2 pt-1">
                    {attachments.map((att, idx) => (
                      <MediaItemCard
                        key={att.id}
                        attachment={att}
                        index={idx}
                        totalCount={attachments.length}
                        onOpenLightbox={(item) => setActiveLightboxAttachment(item)}
                        onDelete={handleDeleteAttachment}
                        onMoveUp={handleMoveAttachmentUp}
                        onMoveDown={handleMoveAttachmentDown}
                        canDelete={canDeleteAttachment(currentUserRole)}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Seção de Comentários com Menções (@nome) */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                    Comentários & Colaboração ({comments.length})
                  </h3>
                </div>

                {/* Lista de Comentários */}
                <div className="space-y-3">
                  {comments.map((com) => {
                    const author = getMemberUser(com.authorId);
                    const isAuthor = com.authorId === currentUser.id;
                    const canRemoveComment = canDeleteComment(currentUserRole, isAuthor);

                    return (
                      <div
                        key={com.id}
                        className="group flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 transition-all"
                      >
                        <UserAvatar user={author} size="md" className="mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {author?.name || 'Membro'}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] text-slate-400">
                                {formatTimeAgoPTBR(com.createdAt)}
                              </span>
                              {canRemoveComment && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteConfirmState({
                                      isOpen: true,
                                      type: 'comment',
                                      id: com.id,
                                      name: 'este comentário',
                                    })
                                  }
                                  className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded hover:bg-red-50 dark:hover:bg-red-950/30 transition-all"
                                  title="Excluir comentário"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                            {com.content}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Caixa para novo comentário - mesmo formato e fundo de Descrição & Detalhes */}
                <div className="relative border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 bg-slate-50 dark:bg-slate-800/50 focus-within:ring-2 focus-within:ring-blue-500 focus-within:bg-white dark:focus-within:bg-slate-800 transition-all">
                  <textarea
                    ref={commentInputRef}
                    rows={2}
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    placeholder="Escreva um comentário... Use @ para mencionar um colega de equipe"
                    className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden resize-none"
                  />

                  {/* Menu popup de menção */}
                  {showMentionMenu && (
                    <div className="absolute bottom-12 left-2 z-20 w-56 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 p-1.5 space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-2 py-1">
                        Mencionar Colega:
                      </div>
                      {workspaceMembers.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleInsertMention(m)}
                          className="w-full flex items-center gap-2 p-1.5 rounded-lg text-xs hover:bg-slate-100 dark:hover:bg-slate-700 text-left"
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: m.avatarColor }}
                          />
                          <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {m.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                    <button
                      type="button"
                      onClick={() => setShowMentionMenu(!showMentionMenu)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg transition-colors font-medium"
                    >
                      <AtSign className="w-3.5 h-3.5" />
                      Mencionar
                    </button>

                    <button
                      type="button"
                      onClick={handleSendComment}
                      disabled={!newComment.trim()}
                      className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg shadow-xs transition-all"
                    >
                      <Send className="w-3 h-3" />
                      Comentar
                    </button>
                  </div>
                </div>
              </div>

              {/* Histórico de Atividades da Tarefa */}
              {taskToEdit?.activities && taskToEdit.activities.length > 0 && (
                <div className="pt-2">
                  <div className="flex items-center gap-2 mb-2">
                    <History className="w-4 h-4 text-slate-400" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Histórico de Auditoria
                    </h3>
                  </div>
                  <div className="space-y-1.5 pl-6 border-l-2 border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                    {taskToEdit.activities.map((act) => {
                      const u = getMemberUser(act.userId);
                      return (
                        <div key={act.id} className="relative py-0.5">
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            {u?.name || 'Membro'}
                          </span>{' '}
                          {act.action} ·{' '}
                          <span className="text-slate-400">
                            {formatTimeAgoPTBR(act.timestamp)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Coluna Direita: Metadados, Responsáveis, Status, Prioridade, Tags (4 colunas) */}
            <div className="lg:col-span-4 space-y-5 bg-slate-50 dark:bg-slate-800/50 p-4 rounded-xl border border-slate-200 dark:border-slate-700">
              {/* Projeto e Coluna */}
              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Folder className="w-3 h-3" />
                      Projeto
                    </label>
                    {isCompletedBlocked && (
                      <span className="inline-flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400 font-bold">
                        <Lock className="w-2.5 h-2.5" /> Fixo
                      </span>
                    )}
                  </div>
                  <select
                    value={projectId}
                    disabled={isCompletedBlocked}
                    onChange={(e) => {
                      if (isCompletedBlocked) return;
                      const nextProjId = e.target.value;
                      setProjectId(nextProjId);
                      const p = projects.find((proj) => proj.id === nextProjId);
                      if (p && p.columns.length > 0) {
                        const firstActive = p.columns.find((c) => !c.isArchived) || p.columns[0];
                        setColumnId(firstActive.id);
                      }
                    }}
                    className={`w-full px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 ${
                      isCompletedBlocked ? 'opacity-80 cursor-not-allowed bg-slate-100 dark:bg-slate-800/80' : ''
                    }`}
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Coluna do Fluxo
                    </label>
                    {isCompletedBlocked && (
                      <span className="inline-flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400 font-bold">
                        <Lock className="w-2.5 h-2.5" /> Bloqueado
                      </span>
                    )}
                  </div>
                  <select
                    value={columnId}
                    disabled={isCompletedBlocked}
                    onChange={(e) => {
                      if (isCompletedBlocked) return;
                      setColumnId(e.target.value);
                    }}
                    className={`w-full px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 ${
                      isCompletedBlocked ? 'opacity-80 cursor-not-allowed bg-slate-100 dark:bg-slate-800/80' : ''
                    }`}
                    title={isCompletedBlocked ? 'Card concluído: apenas Dono e Administrador podem alterar a coluna' : undefined}
                  >
                    {currentProject?.columns
                      .filter((c) => !c.isArchived || c.id === columnId)
                      .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title} {c.isCompletedColumn ? '(Conclusão)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Responsáveis da Tarefa (Multi-Assignee) */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1">
                  <Users className="w-3 h-3" />
                  Responsáveis ({assigneeIds.length})
                </label>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {workspaceMembers.map((member) => {
                    const isAssigned = assigneeIds.includes(member.id);
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => handleToggleAssignee(member.id)}
                        className={`w-full flex items-center justify-between p-2 rounded-xl text-xs transition-colors ${
                          isAssigned
                            ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-2 truncate">
                          <UserAvatar user={member} size="sm" />
                          <span className="truncate">{member.name}</span>
                        </div>
                        {isAssigned && <span className="text-blue-600 dark:text-blue-400 font-bold">✓</span>}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Prioridade (Sem prioridade, Baixa, Média, Alta, Urgente) */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                    <Flag className="w-3 h-3" />
                    <span>Nível de Prioridade</span>
                  </label>
                  {priority && priority !== 'none' ? (
                    <button
                      type="button"
                      onClick={() => setPriority('none')}
                      className="text-[11px] text-slate-400 hover:text-red-500 transition-colors flex items-center gap-1 cursor-pointer"
                      title="Limpar prioridade (deixar sem prioridade)"
                    >
                      <X className="w-3 h-3" />
                      <span>Limpar prioridade</span>
                    </button>
                  ) : (
                    <span className="text-[10px] text-slate-400 italic font-normal">
                      Sem prioridade
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPriority('none')}
                    className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                      priority === 'none' || !priority
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900 font-bold shadow-xs'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full bg-slate-400" />
                    <span>Sem prioridade</span>
                  </button>
                  {(['low', 'medium', 'high', 'urgent'] as Priority[]).map((p) => {
                    const cfg = PRIORITY_CONFIG[p];
                    const isSelected = priority === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPriority(isSelected ? 'none' : p)}
                        className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                          isSelected
                            ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900 font-bold shadow-xs'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${cfg.dotColor}`} />
                        <span>{cfg.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Moldura do Card / Cor de Destaque com Pincel */}
              <div>
                <ColorPicker
                  label="Cor da Moldura do Card"
                  description="Borda de destaque no quadro"
                  value={frameColor || currentProject?.color || '#2563eb'}
                  onChange={(newColor) => setFrameColor(newColor)}
                  allowClear={true}
                  defaultColor={currentProject?.color || '#2563eb'}
                  clearLabel="Herdar do Projeto"
                  size="md"
                  showPaletteStrip={true}
                  quickPaletteCount={5}
                />
              </div>

              {/* Data e Horário de Execução / Vencimento */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-blue-500" />
                    <span>Data e Horário</span>
                  </label>
                  {(dueDateDate || dueDateTime) ? (
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono font-medium">
                        {formatDueDatePTBR(computeFinalDueDate(dueDateDate, dueDateTime)).fullText}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setDueDateDate('');
                          setDueDateTime('');
                        }}
                        className="text-[11px] text-slate-400 hover:text-red-500 transition-colors flex items-center gap-1 cursor-pointer"
                        title="Limpar data e horário (voltar a ficar vazio)"
                      >
                        <X className="w-3 h-3" />
                        <span>Limpar prazo</span>
                      </button>
                    </div>
                  ) : (
                    <span className="text-[10px] text-slate-400 italic font-normal">
                      Definir data e hora (opcional)
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  {/* Seletor de Data */}
                  <div className="sm:col-span-7 relative">
                    <input
                      type="date"
                      value={dueDateDate}
                      onChange={(e) => setDueDateDate(e.target.value)}
                      placeholder="Definir data"
                      className="w-full px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-blue-500"
                    />
                    {dueDateDate && (
                      <button
                        type="button"
                        onClick={() => setDueDateDate('')}
                        title="Limpar data"
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-red-500 rounded transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Seletor de Horário */}
                  <div className="sm:col-span-5 relative">
                    <input
                      type="time"
                      value={dueDateTime}
                      onChange={(e) => setDueDateTime(e.target.value)}
                      placeholder="Definir hora"
                      className="w-full px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono focus:ring-2 focus:ring-blue-500"
                    />
                    {dueDateTime && (
                      <button
                        type="button"
                        onClick={() => setDueDateTime('')}
                        title="Limpar hora"
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-red-500 rounded transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Atalhos Rápidos de Horário */}
                <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                  <span className="text-[10px] text-slate-400 font-medium mr-0.5">Atalhos:</span>
                  {[
                    { label: '09:00', value: '09:00' },
                    { label: '12:00', value: '12:00' },
                    { label: '15:00', value: '15:00' },
                    { label: '18:00', value: '18:00' },
                    { label: '23:59', value: '23:59' },
                  ].map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setDueDateTime(dueDateTime === preset.value ? '' : preset.value)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition-all cursor-pointer ${
                        dueDateTime === preset.value
                          ? 'bg-blue-600 text-white font-semibold shadow-2xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                  {dueDateTime && (
                    <button
                      type="button"
                      onClick={() => setDueDateTime('')}
                      className="px-2 py-0.5 rounded-md text-[10px] font-medium text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                    >
                      Limpar hora
                    </button>
                  )}
                </div>

                {/* Feedback dinâmico de status da data/hora */}
                {(dueDateDate || dueDateTime) && (
                  <div className="mt-2 text-[11px]">
                    {(() => {
                      const finalStr = computeFinalDueDate(dueDateDate, dueDateTime);
                      const info = formatDueDatePTBR(finalStr);
                      if (info.isOverdue) {
                        return (
                          <div className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400 font-semibold bg-red-50 dark:bg-red-950/40 px-2 py-1 rounded-lg border border-red-200/60 dark:border-red-900/60">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>Horário já expirado! Esta tarefa será marcada como atrasada.</span>
                          </div>
                        );
                      }
                      if (info.isToday) {
                        return (
                          <div className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-medium bg-amber-50 dark:bg-amber-950/40 px-2 py-1 rounded-lg border border-amber-200/60 dark:border-amber-900/60">
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            <span>Execução para hoje {dueDateTime ? `às ${dueDateTime}` : '(dia inteiro)'}</span>
                          </div>
                        );
                      }
                      return (
                        <div className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-400" />
                          <span>Agendada para <strong>{info.fullText}</strong></span>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>

              {/* Tags / Etiquetas */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                    <TagIcon className="w-3 h-3" />
                    Etiquetas
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsCreatingTag(!isCreatingTag)}
                    className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    + Criar
                  </button>
                </div>

                {isCreatingTag && (
                  <div className="p-3 mb-2 rounded-xl border border-blue-200/80 bg-blue-50/50 dark:bg-blue-950/20 space-y-2.5">
                    <input
                      type="text"
                      value={newTagName}
                      onChange={(e) => setNewTagName(e.target.value)}
                      placeholder="Nome da etiqueta..."
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <ColorPicker
                        value={newTagColor}
                        onChange={(newColor) => setNewTagColor(newColor)}
                        size="sm"
                        showPaletteStrip={true}
                        quickPaletteCount={4}
                      />
                      <button
                        type="button"
                        onClick={handleCreateNewTag}
                        className="px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-2xs transition-colors cursor-pointer"
                      >
                        Salvar Etiqueta
                      </button>
                    </div>
                  </div>
                )}


                <div className="flex flex-wrap gap-1.5">
                  {tags.map((tag) => {
                    const isSelected = selectedTagIds.includes(tag.id);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => handleToggleTag(tag.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-all ${
                          isSelected
                            ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 border-zinc-900 dark:border-white shadow-2xs font-bold'
                            : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200/90 dark:border-zinc-700/80 hover:border-zinc-300 dark:hover:border-zinc-600'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: tag.color }}
                        />
                        <span>{tag.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Rodapé fixo de Salvar e Ações */}
          <div className="pt-5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between flex-wrap gap-3 mt-6">
            <div className="flex items-center gap-2">
              {taskToEdit && onDuplicateTask && (
                <button
                  type="button"
                  onClick={() => {
                    onDuplicateTask(taskToEdit);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-750 rounded-xl transition-colors"
                >
                  <Copy className="w-3.5 h-3.5 text-blue-500" />
                  <span>Duplicar card</span>
                </button>
              )}

              {taskToEdit && onArchiveTask && (
                <button
                  type="button"
                  onClick={() => {
                    onArchiveTask(taskToEdit.id);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-750 rounded-xl transition-colors"
                >
                  <Archive className="w-3.5 h-3.5 text-amber-500" />
                  <span>Arquivar</span>
                </button>
              )}
              {canProduce && (
                <button
                  type="button"
                  onClick={handleOpenProduction}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                    fichaTecnica && fichaTecnica.ingredientes && fichaTecnica.ingredientes.length > 0
                      ? 'text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/50 border border-teal-200 dark:border-teal-800 shadow-2xs'
                      : 'text-slate-400 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700'
                  }`}
                  title={
                    fichaTecnica && fichaTecnica.ingredientes && fichaTecnica.ingredientes.length > 0
                      ? 'Produzir este item'
                      : 'Preencha a Ficha de Requisição antes de produzir'
                  }
                >
                  <Factory className="w-3.5 h-3.5" />
                  <span>Produzir</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              {taskToEdit && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:inline mr-2">
                  ✓ Alterações salvas automaticamente
                </span>
              )}
              <button
                type="button"
                onClick={handleCloseWithFlush}
                className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl"
              >
                {taskToEdit ? 'Fechar' : 'Cancelar'}
              </button>
              <button
                type="submit"
                className="px-6 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 active:scale-98 rounded-xl shadow-xs transition-all"
              >
                {taskToEdit ? 'Concluir & Salvar' : 'Criar Card'}
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Lightbox para Visualização Ampliada de Mídias */}
      {activeLightboxAttachment && (
        <MediaLightbox
          attachment={activeLightboxAttachment}
          onClose={() => setActiveLightboxAttachment(null)}
        />
      )}

      {/* Modal de Ficha Técnica */}
      <FichaTecnicaModal
        isOpen={isFichaModalOpen}
        onClose={() => setIsFichaModalOpen(false)}
        fichaTecnica={fichaTecnica}
        taskTitle={title || taskToEdit?.title || 'Tarefa'}
        onSave={handleSaveFichaTecnica}
        onDelete={handleDeleteFichaTecnica}
      />

      {/* Modal de Ordem de Produção com Cálculo Automático */}
      <ProductionModal
        isOpen={isProductionModalOpen}
        onClose={() => setIsProductionModalOpen(false)}
        fichaTecnica={fichaTecnica}
        taskId={taskToEdit?.id || 'new-task'}
        taskTitle={title || taskToEdit?.title || 'Tarefa'}
        currentUser={currentUser}
        productionRecords={productionRecords}
        onConfirmProduction={handleConfirmProduction}
        isTaskCompleted={isCardCompleted}
        canAccessStock={canStock}
        isInStock={isInStock}
        onSendToStock={() => handleSendToStock(false)}
      />

      {/* Modal de Retirada Parcial / Total de Estoque */}
      <StockWithdrawModal
        isOpen={isStockWithdrawModalOpen && Boolean(taskToEdit)}
        task={
          taskToEdit
            ? {
                ...taskToEdit,
                title: title || taskToEdit.title,
                fichaTecnica,
                productionRecords,
                isInStock,
              }
            : null
        }
        onClose={() => setIsStockWithdrawModalOpen(false)}
        onConfirmWithdraw={handleConfirmStockWithdrawInModal}
      />

      {/* Modal de Confirmação Padronizado */}
      {deleteConfirmState?.isOpen && (
        <ConfirmDeleteModal
          isOpen={deleteConfirmState.isOpen}
          onClose={() => setDeleteConfirmState(null)}
          onConfirm={() => {
            if (!deleteConfirmState) return;
            if (deleteConfirmState.type === 'task') {
              onDeleteTask?.(deleteConfirmState.id);
              onClose();
            } else if (deleteConfirmState.type === 'checklist') {
              handleDeleteChecklistItem(deleteConfirmState.id);
            } else if (deleteConfirmState.type === 'comment') {
              setComments((prev) => prev.filter((c) => c.id !== deleteConfirmState.id));
            }
            setDeleteConfirmState(null);
          }}
          title={
            deleteConfirmState.type === 'task'
              ? 'Excluir card de tarefa?'
              : deleteConfirmState.type === 'checklist'
              ? 'Excluir item do checklist?'
              : 'Excluir comentário?'
          }
          itemName={deleteConfirmState.name}
          itemType={
            deleteConfirmState.type === 'task'
              ? 'este card'
              : deleteConfirmState.type === 'checklist'
              ? 'este item'
              : 'este comentário'
          }
          message={
            deleteConfirmState.type === 'task'
              ? `Tem certeza que deseja excluir permanentemente o card "${deleteConfirmState.name}"? Esta ação não pode ser desfeita.`
              : deleteConfirmState.type === 'checklist'
              ? `Tem certeza que deseja remover o item "${deleteConfirmState.name}" do checklist?`
              : 'Tem certeza que deseja excluir este comentário? Esta ação não pode ser desfeita.'
          }
          onArchiveInstead={
            deleteConfirmState.type === 'task' && onArchiveTask && taskToEdit
              ? () => {
                  onArchiveTask(taskToEdit.id);
                  onClose();
                }
              : undefined
          }
          archiveButtonText="Arquivar card"
        />
      )}
    </div>
  );
};
