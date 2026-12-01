import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CardSpreadsheet, CardSpreadsheetColumn, CardSpreadsheetRow } from '../types/index.ts';

export const DEFAULT_SPREADSHEET_COLUMNS: CardSpreadsheetColumn[] = [
  { id: 'col-item', label: 'Item' },
  { id: 'col-descricao', label: 'Descrição' },
  { id: 'col-quantidade', label: 'Quantidade' },
  { id: 'col-valor-obs', label: 'Valor / Observação' },
];

export function createEmptyRow(columns: CardSpreadsheetColumn[], seed?: string): CardSpreadsheetRow {
  const cells: Record<string, string> = {};
  columns.forEach((col) => {
    cells[col.id] = '';
  });
  return {
    id: `row-${Date.now()}-${seed || Math.random().toString(36).slice(2, 7)}`,
    cells,
  };
}

export function createDefaultSpreadsheet(initialRows: number = 3): CardSpreadsheet {
  const columns = DEFAULT_SPREADSHEET_COLUMNS.map((c) => ({ ...c }));
  const rows: CardSpreadsheetRow[] = [];
  for (let i = 0; i < initialRows; i++) {
    rows.push(createEmptyRow(columns, String(i + 1)));
  }
  return {
    columns,
    rows,
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeSpreadsheet(sheet?: CardSpreadsheet | null): CardSpreadsheet {
  if (!sheet || !Array.isArray(sheet.columns) || sheet.columns.length === 0) {
    return createDefaultSpreadsheet(3);
  }
  const columns = sheet.columns.map((col, idx) => ({
    id: col.id || `col-${idx + 1}`,
    label: typeof col.label === 'string' ? col.label : `Coluna ${idx + 1}`,
    width: col.width,
  }));
  const rawRows = Array.isArray(sheet.rows) && sheet.rows.length > 0 ? sheet.rows : [createEmptyRow(columns, '1')];
  const rows: CardSpreadsheetRow[] = rawRows.map((row, rIdx) => {
    const cells: Record<string, string> = {};
    columns.forEach((col) => {
      const val = row?.cells?.[col.id];
      cells[col.id] = typeof val === 'string' ? val : val != null ? String(val) : '';
    });
    return {
      id: row?.id || `row-${rIdx + 1}`,
      cells,
    };
  });

  return {
    title: sheet.title,
    columns,
    rows,
    updatedAt: sheet.updatedAt,
  };
}

/**
 * Converte índice de coluna (0, 1, 2...) em letra estilo Excel (A, B, ..., Z, AA...)
 */
export function getExcelColumnLetter(index: number): string {
  let n = index;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

/**
 * Verifica estritamente se há pelo menos uma célula com conteúdo válido preenchido.
 */
export function hasSpreadsheetContent(sheet?: CardSpreadsheet | null): boolean {
  if (!sheet || !Array.isArray(sheet.columns) || sheet.columns.length === 0 || !Array.isArray(sheet.rows)) {
    return false;
  }
  const colIds = sheet.columns.map((c) => c.id);
  return sheet.rows.some((row) =>
    colIds.some((colId) => {
      const val = row?.cells?.[colId];
      return typeof val === 'string' && val.trim().length > 0;
    })
  );
}

/**
 * Conta quantas linhas possuem pelo menos uma célula preenchida.
 */
export function countFilledSpreadsheetRows(sheet?: CardSpreadsheet | null): number {
  if (!sheet || !Array.isArray(sheet.columns) || !Array.isArray(sheet.rows)) return 0;
  const colIds = sheet.columns.map((c) => c.id);
  return sheet.rows.filter((row) =>
    colIds.some((colId) => {
      const val = row?.cells?.[colId];
      return typeof val === 'string' && val.trim().length > 0;
    })
  ).length;
}

function slugifyFileName(text: string): string {
  return (
    (text || 'planilha-card')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'planilha-card'
  );
}

export interface SpreadsheetPdfExportOptions {
  workspaceName: string;
  projectName?: string;
  taskTitle: string;
  dueDateText?: string;
  assigneesText?: string;
  spreadsheet: CardSpreadsheet;
}

/**
 * Gera e faz download de um documento PDF formatado da planilha do card,
 * compatível com Desktop, Android e iOS (incluindo PWA).
 */
export async function exportSpreadsheetToPdf(options: SpreadsheetPdfExportOptions): Promise<boolean> {
  const { workspaceName, projectName, taskTitle, dueDateText, assigneesText, spreadsheet } = options;

  if (!hasSpreadsheetContent(spreadsheet)) {
    return false;
  }

  const columns = spreadsheet.columns;
  const colIds = columns.map((c) => c.id);

  // Filtra apenas linhas que tenham ao menos uma célula preenchida
  const filledRows = spreadsheet.rows.filter((row) =>
    colIds.some((colId) => (row.cells?.[colId] || '').trim().length > 0)
  );

  if (filledRows.length === 0) {
    return false;
  }

  // Usa orientação paisagem automaticamente para tabelas mais largas (>= 6 colunas)
  const orientation: 'portrait' | 'landscape' = columns.length >= 6 ? 'landscape' : 'portrait';
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  const now = new Date();
  const formattedEmission = now.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const dateStamp = now.toISOString().slice(0, 10);

  // 1. Cabeçalho institucional (Navy OperaTask + faixa teal)
  doc.setFillColor(23, 54, 83); // #173653
  doc.rect(0, 0, pageWidth, 26, 'F');
  doc.setFillColor(52, 177, 172); // #34B1AC
  doc.rect(0, 26, pageWidth, 1.8, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text((workspaceName || 'OperaTask').trim(), marginX, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  const subtitle = projectName ? `Planilha do Card  •  ${projectName}` : 'Planilha do Card';
  doc.text(subtitle, marginX, 18.5);

  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(`Emitido em ${formattedEmission}`, pageWidth - marginX, 11.5, { align: 'right' });
  doc.text(
    `${filledRows.length} ${filledRows.length === 1 ? 'registro' : 'registros'}`,
    pageWidth - marginX,
    18.5,
    { align: 'right' }
  );

  // 2. Bloco de Metadados do Card (Título, Responsável, Data)
  const metaTop = 33;
  const cardTitleLines = doc.splitTextToSize(taskTitle || 'Card sem título', contentWidth - 10);
  const titleBlockHeight = Math.max(6, cardTitleLines.length * 5.2);
  const metaBoxHeight = 14 + titleBlockHeight;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, metaTop, contentWidth, metaBoxHeight, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('CARD / TAREFA', marginX + 4, metaTop + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(cardTitleLines, marginX + 4, metaTop + 10.5);

  const infoRowY = metaTop + 10.5 + (cardTitleLines.length - 1) * 5.2 + 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);

  const safeAssignee = (assigneesText || 'Não atribuído').trim();
  const safeDate = (dueDateText || formattedEmission.split(',')[0]).trim();

  doc.setFont('helvetica', 'bold');
  doc.text('Responsável:', marginX + 4, infoRowY);
  doc.setFont('helvetica', 'normal');
  const maxRespWidth = contentWidth * 0.56 - 24;
  const respText = doc.splitTextToSize(safeAssignee, Math.max(30, maxRespWidth))[0] || safeAssignee;
  doc.text(respText, marginX + 26, infoRowY);

  const dateLabelX = marginX + contentWidth * 0.64;
  doc.setFont('helvetica', 'bold');
  doc.text('Data:', dateLabelX, infoRowY);
  doc.setFont('helvetica', 'normal');
  doc.text(safeDate, dateLabelX + 10, infoRowY);

  // 3. Tabela Completa com AutoTable (quebra de linha limpa, cabeçalho em todas as páginas)
  const tableHead = [['#', ...columns.map((c, idx) => (c.label || `Coluna ${idx + 1}`).trim())]];
  const tableBody = filledRows.map((row, rowIndex) => [
    String(rowIndex + 1),
    ...columns.map((col) => (row.cells?.[col.id] || '').trim()),
  ]);

  autoTable(doc, {
    startY: metaTop + metaBoxHeight + 6,
    head: tableHead,
    body: tableBody,
    margin: { left: marginX, right: marginX, bottom: 18 },
    theme: 'grid',
    showHead: 'everyPage',
    styles: {
      font: 'helvetica',
      fontSize: columns.length >= 6 ? 8 : 9,
      cellPadding: { top: 3, right: 3.5, bottom: 3, left: 3.5 },
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
      overflow: 'linebreak',
      valign: 'middle',
    },
    headStyles: {
      fillColor: [23, 54, 83],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: columns.length >= 6 ? 8 : 9,
      halign: 'left',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: {
        cellWidth: 10,
        halign: 'center',
        fontStyle: 'bold',
        textColor: [100, 116, 139],
      },
    },
    didDrawPage: (data) => {
      const totalPages = doc.getNumberOfPages();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184);
      doc.text(
        `${workspaceName || 'OperaTask'}  •  ${taskTitle || 'Planilha do Card'}`,
        marginX,
        pageHeight - 8
      );
      doc.text(
        `Página ${data.pageNumber} de ${totalPages}`,
        pageWidth - marginX,
        pageHeight - 8,
        { align: 'right' }
      );
    },
  });

  // Atualiza total de páginas corretamente em todas as páginas caso haja múltiplas páginas
  const finalTotalPages = doc.getNumberOfPages();
  if (finalTotalPages > 1) {
    for (let p = 1; p <= finalTotalPages; p++) {
      doc.setPage(p);
      doc.setFillColor(255, 255, 255);
      doc.rect(pageWidth - marginX - 35, pageHeight - 12, 36, 7, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184);
      doc.text(`Página ${p} de ${finalTotalPages}`, pageWidth - marginX, pageHeight - 8, {
        align: 'right',
      });
    }
  }

  const fileName = `planilha-${slugifyFileName(taskTitle)}-${dateStamp}.pdf`;

  // Download compatível com Desktop, Android e iOS (incluindo PWA standalone)
  const pdfBlob = doc.output('blob');
  const isIOS =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)')?.matches ||
      Boolean((window.navigator as any)?.standalone));

  if (isIOS && isStandalone && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });
      if (!navigator.canShare || navigator.canShare({ files: [pdfFile] })) {
        await navigator.share({
          files: [pdfFile],
          title: `Planilha - ${taskTitle}`,
        });
        return true;
      }
    } catch (shareErr: any) {
      if (shareErr?.name === 'AbortError') return true;
    }
  }

  // Fallback universal via Blob ObjectURL + <a download> (funciona sem window.open)
  const blobUrl = URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);

  return true;
}
