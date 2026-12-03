import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Task } from '../types/index.ts';
import {
  Package,
  X,
  Minus,
  Plus,
  AlertCircle,
  CheckCircle2,
  RotateCcw,
  ArrowDownCircle,
} from 'lucide-react';
import { formatStockQty, getTaskStockBalance } from '../utils/helpers.ts';

interface StockWithdrawModalProps {
  isOpen: boolean;
  task: Task | null;
  onClose: () => void;
  onConfirmWithdraw: (taskId: string, quantity?: number) => void;
}

export const StockWithdrawModal: React.FC<StockWithdrawModalProps> = ({
  isOpen,
  task,
  onClose,
  onConfirmWithdraw,
}) => {
  const [quantityStr, setQuantityStr] = useState<string>('1');
  const [touched, setTouched] = useState<boolean>(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const balance = task ? getTaskStockBalance(task) : null;
  const available = balance?.available ?? 0;
  const hasQuantity = Boolean(balance?.hasQuantity);
  const unit = balance?.unit || 'Lotes / Receitas';
  const itemName = task?.fichaTecnica?.nomeItem || task?.title || 'Item em estoque';
  const showCardSubtitle = Boolean(
    task?.fichaTecnica?.nomeItem &&
      task?.title &&
      task.fichaTecnica.nomeItem.trim().toLowerCase() !== task.title.trim().toLowerCase()
  );

  // Reinicia o valor inicial sempre que o modal abrir para um card
  useEffect(() => {
    if (!isOpen || !task) return;
    const b = getTaskStockBalance(task);
    if (b.hasQuantity) {
      const defaultQty = b.available >= 1 ? 1 : b.available;
      setQuantityStr(formatStockQty(defaultQty));
    } else {
      setQuantityStr('');
    }
    setTouched(false);

    // Foco suave no campo numérico no desktop (sem forçar teclado abrupto em telas pequenas)
    const timer = window.setTimeout(() => {
      if (window.innerWidth >= 640 && inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
      }
    }, 60);

    return () => window.clearTimeout(timer);
  }, [isOpen, task?.id]);

  // Fechar com tecla Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !task || typeof document === 'undefined') return null;

  const parseInputNumber = (raw: string): number => {
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned) return NaN;
    const n = Number(cleaned);
    return Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : NaN;
  };

  const parsedQty = parseInputNumber(quantityStr);
  const isEmpty = quantityStr.trim() === '';
  const isValidNumber = Number.isFinite(parsedQty);
  const isTooLow = isValidNumber && parsedQty <= 0;
  const isTooHigh = isValidNumber && parsedQty > available;
  const isValid = hasQuantity ? isValidNumber && parsedQty > 0 && parsedQty <= available : true;

  const remaining =
    hasQuantity && isValid
      ? Math.max(0, Math.round((available - parsedQty) * 1e6) / 1e6)
      : available;

  const remainingFator =
    balance && balance.base > 0
      ? Math.max(0, Math.round((remaining / balance.base) * 1e6) / 1e6)
      : remaining;

  const willDeplete = hasQuantity && isValid && remaining === 0;

  let validationError: string | null = null;
  if (hasQuantity && (touched || !isEmpty)) {
    if (isEmpty) {
      validationError = 'Informe a quantidade que deseja retirar.';
    } else if (!isValidNumber || isTooLow) {
      validationError = 'Informe um número maior que 0.';
    } else if (isTooHigh) {
      validationError = `Máximo disponível em estoque: ${formatStockQty(available)}.`;
    }
  }

  const handleAdjustStep = (delta: number) => {
    if (!hasQuantity) return;
    const currentVal = Number.isFinite(parsedQty) ? parsedQty : 0;
    const nextVal = Math.min(available, Math.max(1, Math.round((currentVal + delta) * 1e6) / 1e6));
    setQuantityStr(formatStockQty(nextVal));
    setTouched(true);
  };

  const handleSelectPreset = (qty: number) => {
    const clamped = Math.min(available, Math.max(0.01, Math.round(qty * 1e6) / 1e6));
    setQuantityStr(formatStockQty(clamped));
    setTouched(true);
  };

  const handleWithdrawAll = () => {
    setQuantityStr(formatStockQty(available));
    setTouched(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!hasQuantity) {
      onConfirmWithdraw(task.id, undefined);
      onClose();
      return;
    }
    if (!isValid) return;
    onConfirmWithdraw(task.id, parsedQty);
    onClose();
  };

  // Atalhos rápidos válidos conforme o saldo atual
  const quickPresets: Array<{ label: string; value: number }> = [];
  if (hasQuantity) {
    const candidates = [1, 5, 10, 25, 50];
    candidates.forEach((v) => {
      if (v < available && quickPresets.length < 4) {
        quickPresets.push({ label: `${v}`, value: v });
      }
    });
    const half = Math.floor(available / 2);
    if (half >= 2 && half < available && !quickPresets.some((p) => p.value === half)) {
      quickPresets.push({ label: `50% (${half})`, value: half });
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-3 sm:p-4 bg-slate-950/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-withdraw-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[400px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/90 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Faixa superior */}
        <div className="h-1.5 w-full bg-linear-to-r from-teal-500 to-emerald-500" />

        {/* Cabeçalho */}
        <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/70 text-teal-600 dark:text-teal-400 border border-teal-200/80 dark:border-teal-800/70 flex items-center justify-center shrink-0">
              <ArrowDownCircle className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h3
                id="stock-withdraw-modal-title"
                className="text-sm font-extrabold text-slate-900 dark:text-white leading-tight"
              >
                Retirar do Estoque
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {itemName}
                {showCardSubtitle ? ` · ${task.title}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de retirada"
            className="p-1.5 -mr-1 -mt-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corpo */}
        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          {hasQuantity ? (
            <>
              {/* Saldo atual disponível */}
              <div className="p-3 rounded-xl bg-teal-50/80 dark:bg-teal-950/40 border border-teal-200/80 dark:border-teal-800/60 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-teal-700 dark:text-teal-400 block">
                    Saldo disponível em estoque
                  </span>
                  <span className="text-base font-extrabold text-teal-950 dark:text-teal-100 block truncate mt-0.5">
                    {formatStockQty(available)} {unit}
                  </span>
                </div>
                <span className="px-2.5 py-1 rounded-lg text-xs font-mono font-extrabold bg-teal-600 text-white shrink-0">
                  {formatStockQty(balance?.fator ?? available)}x
                </span>
              </div>

              {/* Campo numérico + botões - / + */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="stock-withdraw-qty-input"
                    className="text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    Quantidade a retirar
                  </label>
                  <button
                    type="button"
                    onClick={handleWithdrawAll}
                    className="text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:text-teal-800 dark:hover:text-teal-300 underline underline-offset-2 cursor-pointer"
                  >
                    Retirar tudo ({formatStockQty(available)})
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleAdjustStep(-1)}
                    disabled={!isValidNumber || parsedQty <= 1}
                    aria-label="Diminuir quantidade"
                    className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-750 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer shrink-0 touch-manipulation"
                  >
                    <Minus className="w-4 h-4" />
                  </button>

                  <input
                    ref={inputRef}
                    id="stock-withdraw-qty-input"
                    type="text"
                    inputMode="decimal"
                    value={quantityStr}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9.,]/g, '');
                      setQuantityStr(val);
                      setTouched(true);
                    }}
                    placeholder="Ex: 10"
                    className={`flex-1 min-w-0 h-11 px-3 rounded-xl text-center text-lg font-extrabold bg-white dark:bg-slate-950 text-slate-900 dark:text-white border-2 outline-none transition-colors ${
                      validationError
                        ? 'border-red-400 dark:border-red-500 focus:border-red-500'
                        : 'border-slate-200 dark:border-slate-700 focus:border-teal-500 dark:focus:border-teal-400'
                    }`}
                  />

                  <button
                    type="button"
                    onClick={() => handleAdjustStep(1)}
                    disabled={isValidNumber && parsedQty >= available}
                    aria-label="Aumentar quantidade"
                    className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-750 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer shrink-0 touch-manipulation"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {/* Atalhos rápidos */}
                {quickPresets.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                    {quickPresets.map((preset) => {
                      const isActive = isValidNumber && parsedQty === preset.value;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => handleSelectPreset(preset.value)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer touch-manipulation ${
                            isActive
                              ? 'bg-teal-600 text-white border-teal-600'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-teal-50 hover:text-teal-700 dark:hover:bg-teal-950/50 dark:hover:text-teal-300'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={handleWithdrawAll}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer touch-manipulation ${
                        isValidNumber && parsedQty === available
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-950/70'
                      }`}
                    >
                      Tudo ({formatStockQty(available)})
                    </button>
                  </div>
                )}

                {validationError && (
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400 pt-0.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{validationError}</span>
                  </p>
                )}
              </div>

              {/* Prévia do saldo restante */}
              {isValid && (
                <div
                  className={`p-3 rounded-xl border text-xs space-y-1 ${
                    willDeplete
                      ? 'bg-amber-50/90 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold flex items-center gap-1.5">
                      {willDeplete ? (
                        <RotateCcw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )}
                      <span>Saldo restante</span>
                    </span>
                    <span className="font-extrabold">
                      {formatStockQty(remaining)} {unit}{' '}
                      <span className="font-mono text-[11px] opacity-80">
                        ({formatStockQty(remainingFator)}x)
                      </span>
                    </span>
                  </div>
                  <p className="text-[11px] opacity-80 leading-snug">
                    {willDeplete
                      ? 'Retirada completa: a movimentação será gravada em Registros e o card zerado será removido do estoque.'
                      : 'Retirada parcial: o card permanece na aba Estoque com o saldo restante atualizado e a movimentação é gravada em Registros.'}
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100">
                <Package className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                <span>Retirada completa do estoque</span>
              </div>
              <p className="leading-relaxed">
                Ao confirmar, a retirada completa de <strong>{task.title}</strong> será gravada no
                quadro <strong>Registros</strong> e o card será removido do estoque.
              </p>
            </div>
          )}

          {/* Ações */}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!isValid}
              className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold text-white shadow-xs transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                willDeplete || !hasQuantity
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-teal-600 hover:bg-teal-700'
              }`}
            >
              {hasQuantity ? (
                <span>
                  {willDeplete
                    ? 'Retirar Tudo e Zerar'
                    : `Confirmar Retirada (${isValid ? formatStockQty(parsedQty) : '0'})`}
                </span>
              ) : (
                <span>Retirar do Estoque</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
