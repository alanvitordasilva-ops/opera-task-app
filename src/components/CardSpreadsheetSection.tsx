import React, { useMemo, useRef, useState } from 'react';
import {
  Table2,
  Plus,
  Trash2,
  FileDown,
  Columns3,
  Rows3,
  Loader2,
  X,
  CheckCircle2,
} from 'lucide-react';
import { CardSpreadsheet } from '../types/index.ts';
import {
  createEmptyRow,
  normalizeSpreadsheet,
  getExcelColumnLetter,
  hasSpreadsheetContent,
  countFilledSpreadsheetRows,
  exportSpreadsheetToPdf,
} from '../utils/spreadsheetPdf.ts';

interface CardSpreadsheetSectionProps {
  spreadsheet: CardSpreadsheet | null | undefined;
  onChange: (next: CardSpreadsheet) => void;
  workspaceName: string;
  projectName?: string;
  taskTitle: string;
  dueDateText?: string;
  assigneesText?: string;
  isReadOnly?: boolean;
}

export const CardSpreadsheetSection: React.FC<CardSpreadsheetSectionProps> = ({
  spreadsheet,
  onChange,
  workspaceName,
  projectName,
  taskTitle,
  dueDateText,
  assigneesText,
  isReadOnly = false,
}) => {
  const sheet = useMemo(() => normalizeSpreadsheet(spreadsheet), [spreadsheet]);
  const hasFilledData = useMemo(() => hasSpreadsheetContent(sheet), [sheet]);
  const filledRowsCount = useMemo(() => countFilledSpreadsheetRows(sheet), [sheet]);

  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [pdfFeedback, setPdfFeedback] = useState<string | null>(null);
  const cellRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const headerRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const emitChange = (next: CardSpreadsheet) => {
    onChange({
      ...next,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCellChange = (rowId: string, colId: string, value: string) => {
    if (isReadOnly) return;
    const nextRows = sheet.rows.map((row) =>
      row.id === rowId
        ? {
            ...row,
            cells: {
              ...row.cells,
              [colId]: value,
            },
          }
        : row
    );
    emitChange({
      ...sheet,
      rows: nextRows,
    });
  };

  const handleColumnLabelChange = (colId: string, label: string) => {
    if (isReadOnly) return;
    const nextCols = sheet.columns.map((col) =>
      col.id === colId ? { ...col, label } : col
    );
    emitChange({
      ...sheet,
      columns: nextCols,
    });
  };

  const handleAddRow = (focusColIndex: number = 0) => {
    if (isReadOnly) return;
    const newRow = createEmptyRow(sheet.columns);
    const nextRows = [...sheet.rows, newRow];
    emitChange({
      ...sheet,
      rows: nextRows,
    });
    const targetCol = sheet.columns[focusColIndex] || sheet.columns[0];
    if (targetCol) {
      setTimeout(() => {
        cellRefs.current[`${newRow.id}:${targetCol.id}`]?.focus();
      }, 30);
    }
  };

  const handleRemoveRow = (rowId: string) => {
    if (isReadOnly) return;
    if (sheet.rows.length <= 1) {
      // Se for a última linha, limpa os valores em vez de remover toda a grade
      const clearedRow = createEmptyRow(sheet.columns, '1');
      emitChange({
        ...sheet,
        rows: [clearedRow],
      });
      return;
    }
    emitChange({
      ...sheet,
      rows: sheet.rows.filter((r) => r.id !== rowId),
    });
  };

  const handleAddColumn = () => {
    if (isReadOnly) return;
    const newColId = `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newColLabel = `Coluna ${sheet.columns.length + 1}`;
    const nextCols = [...sheet.columns, { id: newColId, label: newColLabel }];
    const nextRows = sheet.rows.map((row) => ({
      ...row,
      cells: {
        ...row.cells,
        [newColId]: '',
      },
    }));
    emitChange({
      ...sheet,
      columns: nextCols,
      rows: nextRows,
    });
    setTimeout(() => {
      const input = headerRefs.current[newColId];
      if (input) {
        input.focus();
        input.select();
      }
    }, 30);
  };

  const handleRemoveColumn = (colId: string) => {
    if (isReadOnly || sheet.columns.length <= 1) return;
    const nextCols = sheet.columns.filter((c) => c.id !== colId);
    const nextRows = sheet.rows.map((row) => {
      const nextCells = { ...row.cells };
      delete nextCells[colId];
      return { ...row, cells: nextCells };
    });
    emitChange({
      ...sheet,
      columns: nextCols,
      rows: nextRows,
    });
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (rowIdx < sheet.rows.length - 1) {
        const nextRow = sheet.rows[rowIdx + 1];
        const col = sheet.columns[colIdx];
        if (nextRow && col) {
          cellRefs.current[`${nextRow.id}:${col.id}`]?.focus();
        }
      } else if (!isReadOnly) {
        handleAddRow(colIdx);
      }
    } else if (e.key === 'ArrowDown') {
      if (rowIdx < sheet.rows.length - 1) {
        e.preventDefault();
        const nextRow = sheet.rows[rowIdx + 1];
        const col = sheet.columns[colIdx];
        if (nextRow && col) {
          cellRefs.current[`${nextRow.id}:${col.id}`]?.focus();
        }
      }
    } else if (e.key === 'ArrowUp') {
      if (rowIdx > 0) {
        e.preventDefault();
        const prevRow = sheet.rows[rowIdx - 1];
        const col = sheet.columns[colIdx];
        if (prevRow && col) {
          cellRefs.current[`${prevRow.id}:${col.id}`]?.focus();
        }
      }
    }
  };

  const handleExportPdf = async () => {
    if (!hasFilledData || isExportingPdf) return;
    setIsExportingPdf(true);
    setPdfFeedback(null);
    try {
      const ok = await exportSpreadsheetToPdf({
        workspaceName,
        projectName,
        taskTitle: taskTitle || 'Card sem título',
        dueDateText,
        assigneesText,
        spreadsheet: sheet,
      });
      if (ok) {
        setPdfFeedback('PDF baixado!');
        setTimeout(() => setPdfFeedback(null), 2800);
      }
    } catch (err) {
      console.error('[CardSpreadsheetSection] Erro ao gerar PDF:', err);
      setPdfFeedback('Erro ao gerar PDF');
      setTimeout(() => setPdfFeedback(null), 3500);
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <div className="p-3.5 sm:p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-3">
      {/* Cabeçalho da Planilha + Ações + Sub-botão Condicional de PDF */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 flex items-center justify-center shrink-0">
            <Table2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Planilha / Tabela
              </h3>
              <span
                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md tabular-nums ${
                  hasFilledData
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70'
                    : 'bg-slate-200/70 dark:bg-slate-700/80 text-slate-500 dark:text-slate-400'
                }`}
              >
                {hasFilledData
                  ? `${filledRowsCount} ${filledRowsCount === 1 ? 'linha' : 'linhas'}`
                  : 'Vazia'}
              </span>
            </div>
          </div>
        </div>

        {/* Barra de controles da planilha */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {!isReadOnly && (
            <>
              <button
                type="button"
                onClick={() => handleAddRow(0)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors cursor-pointer"
                title="Adicionar nova linha à planilha"
              >
                <Rows3 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>+ Linha</span>
              </button>

              <button
                type="button"
                onClick={handleAddColumn}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors cursor-pointer"
                title="Adicionar nova coluna à planilha"
              >
                <Columns3 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>+ Coluna</span>
              </button>
            </>
          )}

          {/* Sub-botão Condicional: Baixar PDF (habilitado somente quando há dados preenchidos) */}
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={!hasFilledData || isExportingPdf}
            title={
              hasFilledData
                ? 'Baixar planilha preenchida em formato PDF'
                : 'Preencha ao menos uma célula da planilha para habilitar o download em PDF'
            }
            aria-disabled={!hasFilledData || isExportingPdf}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
              hasFilledData && !isExportingPdf
                ? 'bg-[#173653] hover:bg-[#1e466b] text-white shadow-xs active:scale-[0.98] cursor-pointer'
                : 'bg-slate-200 dark:bg-slate-700/70 text-slate-400 dark:text-slate-500 border border-slate-300/70 dark:border-slate-600/60 cursor-not-allowed opacity-70'
            }`}
          >
            {isExportingPdf ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Gerando...</span>
              </>
            ) : pdfFeedback === 'PDF baixado!' ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                <span>{pdfFeedback}</span>
              </>
            ) : (
              <>
                <FileDown className="w-3.5 h-3.5" />
                <span>Baixar PDF</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Grade Editável Estilo Excel com Rolagem Horizontal Suave (Desktop, Android e iOS) */}
      <div className="rounded-lg border border-slate-300/90 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs">
        <div className="overflow-x-auto touch-pan-x custom-scrollbar">
          <table className="w-full border-collapse text-left min-w-[540px]">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-800/95 border-b border-slate-300 dark:border-slate-700">
                {/* Coluna fixa de índice (#) */}
                <th className="w-9 min-w-[36px] sticky left-0 z-10 bg-slate-200/90 dark:bg-slate-800 border-r border-slate-300 dark:border-slate-700 text-center text-[10px] font-bold text-slate-500 dark:text-slate-400 select-none px-1 py-1.5">
                  #
                </th>

                {sheet.columns.map((col, colIdx) => (
                  <th
                    key={col.id}
                    className="min-w-[130px] border-r border-slate-300 dark:border-slate-700 p-0 align-middle group/col"
                  >
                    <div className="flex flex-col">
                      {/* Faixa de letra estilo Excel (A, B, C...) + botão remover coluna */}
                      <div className="flex items-center justify-between px-2 py-0.5 bg-slate-200/70 dark:bg-slate-800/90 border-b border-slate-200/90 dark:border-slate-700/80">
                        <span className="text-[9px] font-bold tracking-wider text-slate-400 dark:text-slate-500 select-none">
                          {getExcelColumnLetter(colIdx)}
                        </span>
                        {!isReadOnly && sheet.columns.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveColumn(col.id)}
                            className="p-0.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                            title={`Remover coluna "${col.label}"`}
                            aria-label={`Remover coluna ${col.label}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      {/* Título editável da coluna */}
                      <input
                        ref={(el) => {
                          headerRefs.current[col.id] = el;
                        }}
                        type="text"
                        value={col.label}
                        disabled={isReadOnly}
                        onChange={(e) => handleColumnLabelChange(col.id, e.target.value)}
                        placeholder={`Coluna ${colIdx + 1}`}
                        className="w-full px-2 py-1.5 bg-transparent text-[13px] sm:text-xs font-bold text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-emerald-50/60 dark:focus:bg-emerald-950/30 disabled:cursor-default"
                      />
                    </div>
                  </th>
                ))}

                {/* Coluna de ação da linha */}
                {!isReadOnly && (
                  <th className="w-9 min-w-[36px] bg-slate-100 dark:bg-slate-800/95 text-center text-[10px] font-bold text-slate-400 px-1 py-1.5">
                    <span className="sr-only">Ações</span>
                  </th>
                )}
              </tr>
            </thead>

            <tbody>
              {sheet.rows.map((row, rowIdx) => {
                const rowHasValue = sheet.columns.some(
                  (c) => (row.cells?.[c.id] || '').trim().length > 0
                );

                return (
                  <tr
                    key={row.id}
                    className={`border-b last:border-b-0 border-slate-200 dark:border-slate-700/80 transition-colors ${
                      rowIdx % 2 === 1
                        ? 'bg-slate-50/60 dark:bg-slate-800/30'
                        : 'bg-white dark:bg-slate-900'
                    }`}
                  >
                    {/* Número da linha estilo Excel */}
                    <td className="sticky left-0 z-10 bg-slate-100/95 dark:bg-slate-800/95 border-r border-slate-300/90 dark:border-slate-700 text-center text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums select-none px-1 py-1">
                      {rowIdx + 1}
                    </td>

                    {/* Células editáveis */}
                    {sheet.columns.map((col, colIdx) => (
                      <td
                        key={`${row.id}-${col.id}`}
                        className="border-r border-slate-200 dark:border-slate-700/80 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#34B1AC] focus-within:bg-teal-50/30 dark:focus-within:bg-teal-950/20"
                      >
                        <input
                          ref={(el) => {
                            cellRefs.current[`${row.id}:${col.id}`] = el;
                          }}
                          type="text"
                          value={row.cells?.[col.id] ?? ''}
                          disabled={isReadOnly}
                          onChange={(e) => handleCellChange(row.id, col.id, e.target.value)}
                          onKeyDown={(e) => handleCellKeyDown(e, rowIdx, colIdx)}
                          placeholder={rowIdx === 0 && !rowHasValue ? `${col.label}...` : ''}
                          aria-label={`${col.label} linha ${rowIdx + 1}`}
                          className="w-full min-h-[38px] sm:min-h-[34px] px-2.5 py-1.5 bg-transparent text-[14px] sm:text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-300 dark:placeholder:text-slate-600 focus:outline-none disabled:cursor-default"
                        />
                      </td>
                    ))}

                    {/* Botão remover / limpar linha */}
                    {!isReadOnly && (
                      <td className="text-center px-1 py-1">
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(row.id)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                          title={sheet.rows.length <= 1 ? 'Limpar linha' : `Remover linha ${rowIdx + 1}`}
                          aria-label={sheet.rows.length <= 1 ? 'Limpar linha' : `Remover linha ${rowIdx + 1}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Rodapé rápido da tabela */}
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700/80 text-[11px] text-slate-500 dark:text-slate-400">
          {!isReadOnly ? (
            <button
              type="button"
              onClick={() => handleAddRow(0)}
              className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar linha</span>
            </button>
          ) : (
            <span>Modo somente leitura</span>
          )}

          <span className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
            {hasFilledData
              ? 'Sincronizado automaticamente • Pronto para exportar em PDF'
              : 'Preencha ao menos uma célula para habilitar o PDF'}
          </span>
        </div>
      </div>
    </div>
  );
};
