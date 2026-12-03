import React, { useState, useRef } from 'react';
import { Task, Project, User, WorkspaceRole, StockWithdrawalLog } from '../types/index.ts';
import {
  Package,
  ArrowLeft,
  RotateCcw,
  Archive,
  FileSpreadsheet,
  Factory,
  CheckCircle2,
  Calendar,
  CheckSquare,
  User as UserIcon,
  ClipboardList,
  ArrowDownCircle,
  Clock,
  Tag,
} from 'lucide-react';
import {
  PRIORITY_CONFIG,
  calculateChecklistProgress,
  canModifyCompletedTask,
  formatStockQty,
  getTaskStockBalance,
} from '../utils/helpers.ts';
import { UserAvatar } from './UserAvatar.tsx';
import { StockWithdrawModal } from './StockWithdrawModal.tsx';
import { StockLabelModal } from './StockLabelModal.tsx';

interface StockViewProps {
  project: Project;
  tasks: Task[];
  stockWithdrawals?: StockWithdrawalLog[];
  workspaceMembers: User[];
  currentUser?: User | null;
  currentUserRole: WorkspaceRole;
  isMaster?: boolean;
  onEditTask: (task: Task) => void;
  onRemoveFromStock: (taskId: string, withdrawQuantity?: number) => void;
  onArchiveTask?: (taskId: string) => void;
  onBackToBoard: () => void;
}

export const StockView: React.FC<StockViewProps> = ({
  project,
  tasks,
  stockWithdrawals = [],
  workspaceMembers,
  currentUser = null,
  currentUserRole,
  isMaster = false,
  onEditTask,
  onRemoveFromStock,
  onArchiveTask,
  onBackToBoard,
}) => {
  const canArchive = canModifyCompletedTask(currentUserRole, isMaster);
  const [withdrawTaskId, setWithdrawTaskId] = useState<string | null>(null);
  const [labelTaskId, setLabelTaskId] = useState<string | null>(null);
  const registrosBoardRef = useRef<HTMLDivElement | null>(null);
  const withdrawTask = withdrawTaskId ? tasks.find((t) => t.id === withdrawTaskId) || null : null;
  const labelTask = labelTaskId ? tasks.find((t) => t.id === labelTaskId) || null : null;

  const sortedTasks = [...tasks].sort((a, b) => {
    const timeA = new Date(a.stockedAt || a.updatedAt || a.createdAt).getTime();
    const timeB = new Date(b.stockedAt || b.updatedAt || b.createdAt).getTime();
    return timeB - timeA;
  });

  const sortedWithdrawals = [...stockWithdrawals].sort((a, b) => {
    const timeA = new Date(a.createdAt || '').getTime() || 0;
    const timeB = new Date(b.createdAt || '').getTime() || 0;
    return timeB - timeA;
  });

  const formatDateTime = (iso?: string | null, includeSeconds = false) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    const hours = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    if (includeSeconds) {
      const secs = String(d.getSeconds()).padStart(2, '0');
      return `${day}/${month}/${year} às ${hours}:${mins}:${secs}`;
    }
    return `${day}/${month}/${year} às ${hours}:${mins}`;
  };

  const scrollToRegistros = () => {
    registrosBoardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="h-full flex flex-col gap-4">
      {/* Barra superior da aba Estoque */}
      <div className="flex items-center justify-between gap-3 flex-wrap shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToBoard}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-750 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Voltar para Quadros</span>
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: project.color }}
            />
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
              {project.name}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/70 text-xs font-bold text-teal-800 dark:text-teal-200">
            <Package className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            <span>
              {sortedTasks.length}{' '}
              {sortedTasks.length === 1 ? 'card em estoque' : 'cards em estoque'}
            </span>
          </div>

          <button
            type="button"
            onClick={scrollToRegistros}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 text-xs font-bold text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/50 transition-colors cursor-pointer touch-manipulation"
            title="Ir para o quadro Registros"
          >
            <ClipboardList className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>
              {sortedWithdrawals.length}{' '}
              {sortedWithdrawals.length === 1 ? 'registro' : 'registros'}
            </span>
          </button>
        </div>
      </div>

      {/* Dois Quadros da aba Estoque: Estoque + Registros */}
      <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden pb-6 lg:pb-0">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:h-full items-start lg:items-stretch">
          {/* QUADRO 1: ESTOQUE */}
          <div className="w-full flex flex-col rounded-2xl bg-slate-100/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden lg:max-h-full">
            <div className="h-1.5 w-full bg-linear-to-r from-teal-500 to-emerald-500 shrink-0" />
            <div className="px-4 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-teal-100 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                  <Package className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white leading-tight truncate">
                    Estoque
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Cards concluídos disponíveis no estoque de {project.name}
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-teal-600 text-white shrink-0">
                {sortedTasks.length}
              </span>
            </div>

            <div className="flex-1 lg:overflow-y-auto p-3.5 space-y-3">
              {sortedTasks.length === 0 ? (
                <div className="p-8 sm:p-10 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 text-center space-y-2.5">
                  <div className="w-12 h-12 rounded-2xl bg-teal-50 dark:bg-teal-950/50 text-teal-500 dark:text-teal-400 flex items-center justify-center mx-auto">
                    <Package className="w-6 h-6" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Nenhum card no estoque
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
                    Quando um card estiver no quadro <strong>Concluído</strong>, clique no botão{' '}
                    <strong>Estoque</strong> ao lado de <strong>Produzir</strong> na{' '}
                    <strong>Ficha de Requisição</strong> (ou dentro de <strong>Produzir</strong>)
                    para direcioná-lo para cá.
                  </p>
                </div>
              ) : (
                sortedTasks.map((task) => {
                  const priorityInfo = PRIORITY_CONFIG[task.priority || 'none'];
                  const checklistInfo = calculateChecklistProgress(task.checklist || []);
                  const stockBalance = getTaskStockBalance(task);
                  const latestProd = stockBalance.latestRecord;
                  const assignees = workspaceMembers.filter((m) =>
                    (task.assigneeIds || []).includes(m.id)
                  );

                  return (
                    <div
                      key={task.id}
                      onClick={() => onEditTask(task)}
                      className="group relative bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-600 shadow-2xs hover:shadow-md transition-all cursor-pointer overflow-hidden"
                      style={
                        task.frameColor
                          ? { borderLeftWidth: '4px', borderLeftColor: task.frameColor }
                          : undefined
                      }
                    >
                      <div className="p-3.5 space-y-2.5">
                        {/* Linha Superior: Status + Prioridade */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 group-hover:text-teal-700 dark:group-hover:text-teal-300 transition-colors truncate">
                              {task.title}
                            </h3>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {task.priority && task.priority !== 'none' && priorityInfo && (
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${priorityInfo.bgLight} ${priorityInfo.textLight} ${priorityInfo.darkBg} ${priorityInfo.darkText}`}
                              >
                                {priorityInfo.label}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                              <Package className="w-3 h-3" />
                              <span>Em Estoque</span>
                            </span>
                          </div>
                        </div>

                        {/* Bloco Ficha Técnica + Produção / Saldo em Estoque */}
                        {(task.fichaTecnica || latestProd) && (
                          <div className="p-2.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/35 border border-teal-200/80 dark:border-teal-800/60 space-y-1.5">
                            {task.fichaTecnica && (
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="flex items-center gap-1.5 font-bold text-teal-900 dark:text-teal-200 truncate">
                                  <FileSpreadsheet className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                                  <span className="truncate">{task.fichaTecnica.nomeItem}</span>
                                </span>
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-600 text-white shrink-0">
                                  {task.fichaTecnica.ingredientes?.length || 0} ing.
                                </span>
                              </div>
                            )}

                            {latestProd && (
                              <div
                                className={`flex items-center justify-between gap-2 text-[11px] flex-wrap ${
                                  task.fichaTecnica
                                    ? 'pt-1.5 border-t border-teal-200/60 dark:border-teal-800/50'
                                    : ''
                                }`}
                              >
                                <span className="inline-flex items-center gap-1 font-extrabold text-emerald-800 dark:text-emerald-300">
                                  <Factory className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                  <span>
                                    {stockBalance.hasWithdrawals ? 'Em estoque:' : 'Produzido:'}{' '}
                                    {formatStockQty(stockBalance.available)} {stockBalance.unit}
                                    {stockBalance.hasWithdrawals &&
                                      stockBalance.originalQty > stockBalance.available && (
                                        <span className="font-semibold text-teal-700/80 dark:text-teal-300/80">
                                          {' '}
                                          (de {formatStockQty(stockBalance.originalQty)})
                                        </span>
                                      )}
                                    {task.productionRecords && task.productionRecords.length > 1
                                      ? ` (+${task.productionRecords.length - 1})`
                                      : ''}
                                  </span>
                                </span>
                                <span className="text-[10px] font-mono font-bold text-teal-700 dark:text-teal-300">
                                  {formatStockQty(stockBalance.fator)}x
                                </span>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Tags e Checklist */}
                        {((task.tags && task.tags.length > 0) ||
                          (task.checklist && task.checklist.length > 0)) && (
                          <div className="flex items-center gap-2 flex-wrap">
                            {task.tags?.map((tag) => (
                              <span
                                key={tag.id}
                                className="px-2 py-0.5 rounded-md text-[10px] font-bold text-white"
                                style={{ backgroundColor: tag.color }}
                              >
                                {tag.name}
                              </span>
                            ))}
                            {task.checklist && task.checklist.length > 0 && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                                <CheckSquare className="w-3 h-3 text-slate-500" />
                                {checklistInfo.completed}/{checklistInfo.total}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Metadados de Estoque e Ações */}
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex-wrap">
                          <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 flex-wrap">
                            {task.stockedAt && (
                              <span className="inline-flex items-center gap-1">
                                <Calendar className="w-3 h-3 text-teal-600 dark:text-teal-400 shrink-0" />
                                <span>{formatDateTime(task.stockedAt)}</span>
                              </span>
                            )}
                            {task.stockedByUserName && (
                              <span className="inline-flex items-center gap-1">
                                <UserIcon className="w-3 h-3 text-slate-400 shrink-0" />
                                <strong className="text-slate-700 dark:text-slate-300 font-semibold">
                                  {task.stockedByUserName}
                                </strong>
                              </span>
                            )}
                            {assignees.length > 0 && (
                              <div className="flex -space-x-1.5">
                                {assignees.slice(0, 3).map((member) => (
                                  <UserAvatar
                                    key={member.id}
                                    user={member}
                                    size="xs"
                                    className="ring-2 ring-white dark:ring-slate-900"
                                  />
                                ))}
                              </div>
                            )}
                          </div>

                          <div
                            className="flex items-center gap-1.5 flex-wrap shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => setWithdrawTaskId(task.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 hover:text-teal-700 dark:hover:bg-teal-950/50 dark:hover:text-teal-300 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer touch-manipulation"
                              title="Informar quantidade para retirar do estoque"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Retirar do Estoque</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setLabelTaskId(task.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/50 hover:bg-teal-100 dark:hover:bg-teal-900/60 border border-teal-200 dark:border-teal-800 transition-colors cursor-pointer touch-manipulation"
                              title="Gerar e imprimir etiqueta térmica 60x60mm"
                            >
                              <Tag className="w-3 h-3" />
                              <span>Etiqueta</span>
                            </button>

                            {canArchive && onArchiveTask && (
                              <button
                                type="button"
                                onClick={() => onArchiveTask(task.id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors cursor-pointer"
                                title="Arquivar card"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* QUADRO 2: REGISTROS DE RETIRADAS DE ESTOQUE */}
          <div
            ref={registrosBoardRef}
            className="w-full flex flex-col rounded-2xl bg-slate-100/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden lg:max-h-full"
          >
            <div className="h-1.5 w-full bg-linear-to-r from-indigo-500 to-blue-500 shrink-0" />
            <div className="px-4 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
                  <ClipboardList className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white leading-tight truncate">
                    Registros
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Histórico automático de retiradas parciais e completas
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-indigo-600 text-white shrink-0">
                {sortedWithdrawals.length}
              </span>
            </div>

            <div className="flex-1 lg:overflow-y-auto p-3.5 space-y-3">
              {sortedWithdrawals.length === 0 ? (
                <div className="p-8 sm:p-10 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 text-center space-y-2.5">
                  <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-500 dark:text-indigo-400 flex items-center justify-center mx-auto">
                    <ClipboardList className="w-6 h-6" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Nenhum registro de retirada
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
                    Toda retirada <strong>parcial</strong> ou <strong>completa</strong> feita no
                    quadro <strong>Estoque</strong> aparecerá automaticamente aqui com quantidades,
                    responsável e horário exato.
                  </p>
                </div>
              ) : (
                sortedWithdrawals.map((log) => {
                  const isFull = log.withdrawalType === 'full';
                  const matchedMember = log.userId
                    ? workspaceMembers.find((m) => m.id === log.userId)
                    : undefined;
                  const showTaskSubtitle =
                    log.taskTitle &&
                    log.itemName &&
                    log.taskTitle.trim().toLowerCase() !== log.itemName.trim().toLowerCase();
                  const hasNumericQty = log.quantityPrevious > 0 || log.quantityWithdrawn > 0;

                  return (
                    <div
                      key={log.id}
                      className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden"
                    >
                      <div className="p-3.5 space-y-2.5">
                        {/* Cabeçalho do Registro: Nome do Item/Card + Badge Tipo */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <div
                              className={`mt-0.5 w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                                isFull
                                  ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                                  : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                              }`}
                            >
                              <ArrowDownCircle className="w-3.5 h-3.5" />
                            </div>
                            <div className="min-w-0">
                              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug break-words">
                                {log.itemName || log.taskTitle}
                              </h3>
                              {showTaskSubtitle && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  Card: {log.taskTitle}
                                </p>
                              )}
                            </div>
                          </div>

                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold border shrink-0 ${
                              isFull
                                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/80'
                                : 'bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800/80'
                            }`}
                          >
                            {isFull ? 'Completa' : 'Parcial'}
                          </span>
                        </div>

                        {/* Quantidade Retirada vs. Quantidade Restante */}
                        <div className="grid grid-cols-2 gap-2">
                          <div className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                              Retirado
                            </span>
                            <span className="text-xs font-extrabold text-slate-900 dark:text-white block mt-0.5">
                              {hasNumericQty
                                ? `${formatStockQty(log.quantityWithdrawn)} ${log.unit}`
                                : 'Total do card'}
                            </span>
                          </div>

                          <div
                            className={`px-2.5 py-2 rounded-lg border ${
                              isFull
                                ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60'
                                : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/60'
                            }`}
                          >
                            <span
                              className={`text-[10px] font-semibold uppercase tracking-wider block ${
                                isFull
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              Restante
                            </span>
                            <span
                              className={`text-xs font-extrabold block mt-0.5 ${
                                isFull
                                  ? 'text-amber-900 dark:text-amber-200'
                                  : 'text-emerald-900 dark:text-emerald-200'
                              }`}
                            >
                              {hasNumericQty
                                ? `${formatStockQty(isFull ? 0 : log.quantityRemaining)} ${log.unit}`
                                : '0'}
                            </span>
                          </div>
                        </div>

                        {/* Rodapé do Registro: Responsável + Data/Hora exata */}
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex-wrap">
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            {matchedMember ? (
                              <UserAvatar user={matchedMember} size="xs" />
                            ) : (
                              <UserIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            <strong className="text-slate-700 dark:text-slate-300 font-semibold truncate">
                              {log.userName}
                            </strong>
                          </span>

                          <span className="inline-flex items-center gap-1 shrink-0 font-medium">
                            <Clock className="w-3 h-3 text-indigo-500 dark:text-indigo-400 shrink-0" />
                            <span>{formatDateTime(log.createdAt, true)}</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Modal de Retirada Parcial / Total de Estoque */}
      <StockWithdrawModal
        isOpen={Boolean(withdrawTask)}
        task={withdrawTask}
        onClose={() => setWithdrawTaskId(null)}
        onConfirmWithdraw={(taskId, qty) => {
          onRemoveFromStock(taskId, qty);
          setWithdrawTaskId(null);
        }}
      />

      {/* Modal de Etiqueta Térmica 60x60mm */}
      <StockLabelModal
        isOpen={Boolean(labelTask)}
        task={labelTask}
        currentUser={currentUser}
        onClose={() => setLabelTaskId(null)}
      />
    </div>
  );
};
