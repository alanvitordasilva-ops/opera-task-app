import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Printer,
  FileDown,
  Share2,
  Bluetooth,
  Lock,
  Calendar,
  Minus,
  Plus,
  Tag,
  AlertCircle,
  CheckCircle2,
  Loader2,
  QrCode,
} from 'lucide-react';
import { Task, User } from '../types/index.ts';
import {
  CONSERVATION_PRESETS,
  ThermalLabelData,
  addDaysFromTodayDDMMYY,
  buildDefaultThermalLabelData,
  canSharePdfFiles,
  ddMmYyToInputDate,
  downloadGeneratedPdf,
  generateQrDataUrl,
  generateThermalLabelPdf,
  getTodayDDMMYY,
  isWebBluetoothSupported,
  isoOrInputDateToDDMMYY,
  maskDateDDMMYYInput,
  printThermalLabelBluetooth,
} from '../utils/thermalLabel.ts';

interface StockLabelModalProps {
  isOpen: boolean;
  task: Task | null;
  currentUser?: User | null;
  onClose: () => void;
}

interface ThermalLabelCanvasProps {
  data: ThermalLabelData;
  qrDataUrl: string;
  mode: 'preview' | 'print';
}

const ThermalLabelGraphic: React.FC<ThermalLabelCanvasProps> = ({ data, qrDataUrl, mode }) => {
  const itemName = (data.itemName || 'ITEM').trim().toUpperCase();
  const conservation = data.conservation.trim().toUpperCase();
  const originalExpiry = data.originalExpiry.trim() || '—';
  const manipulationDate = data.manipulationDate.trim() || getTodayDDMMYY();
  const expiryDate = data.expiryDate.trim() || '—';
  const lot = data.lot.trim().toUpperCase() || '—';
  const responsible = data.responsible.trim().toUpperCase() || '—';
  const controlCode = data.controlCode.trim() || '#000000';

  if (mode === 'print') {
    const titleSizePt = itemName.length > 26 ? '9.2pt' : itemName.length > 18 ? '11pt' : '13pt';
    return (
      <div
        className="operatask-thermal-label-page"
        style={{
          width: '60mm',
          height: '60mm',
          boxSizing: 'border-box',
          backgroundColor: '#FFFFFF',
          color: '#000000',
          padding: '3.2mm 3.4mm',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          fontFamily: 'Arial, Helvetica, sans-serif',
          overflow: 'hidden',
        }}
      >
        {/* TOPO: Nome do Item + Conservação */}
        <div
          style={{
            minHeight: '12.2mm',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-start',
          }}
        >
          <div
            style={{
              fontSize: titleSizePt,
              fontWeight: 900,
              lineHeight: 1.06,
              letterSpacing: '0.01em',
              wordBreak: 'break-word',
              maxHeight: '8.4mm',
              overflow: 'hidden',
            }}
          >
            {itemName}
          </div>
          {conservation && (
            <div
              style={{
                fontSize: '7.4pt',
                fontWeight: 800,
                lineHeight: 1.15,
                marginTop: '0.9mm',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {conservation}
            </div>
          )}
        </div>

        {/* DIVISÓRIA SUPERIOR */}
        <div style={{ width: '100%', height: '0.42mm', backgroundColor: '#000000', flexShrink: 0 }} />

        {/* BLOCO CENTRAL: Datas + Lote */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '1.7mm 0 1.4mm 0',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.05mm' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                fontSize: '7.5pt',
                fontWeight: 800,
                lineHeight: 1.15,
              }}
            >
              <span>VAL. ORIGINAL:</span>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{originalExpiry}</span>
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                fontSize: '7.5pt',
                fontWeight: 800,
                lineHeight: 1.15,
              }}
            >
              <span>MANIPULAÇÃO:</span>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{manipulationDate}</span>
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                fontSize: '7.5pt',
                fontWeight: 800,
                lineHeight: 1.15,
              }}
            >
              <span>VALIDADE:</span>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{expiryDate}</span>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              gap: '2mm',
              fontSize: lot.length > 22 ? '6.4pt' : '7.4pt',
              fontWeight: 800,
              lineHeight: 1.15,
            }}
          >
            <span style={{ flexShrink: 0 }}>LOTE:</span>
            <span
              style={{
                textAlign: 'right',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {lot}
            </span>
          </div>
        </div>

        {/* DIVISÓRIA INFERIOR */}
        <div style={{ width: '100%', height: '0.42mm', backgroundColor: '#000000', flexShrink: 0 }} />

        {/* RODAPÉ: Responsável + Código à esquerda, QR Code à direita */}
        <div
          style={{
            height: '16.6mm',
            paddingTop: '1.5mm',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'stretch',
            gap: '2mm',
          }}
        >
          <div
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div
              style={{
                fontSize: '6.9pt',
                fontWeight: 800,
                lineHeight: 1.2,
                wordBreak: 'break-word',
                maxHeight: '7.6mm',
                overflow: 'hidden',
              }}
            >
              RESP.:&nbsp;&nbsp;{responsible}
            </div>
            <div
              style={{
                fontSize: '7.5pt',
                fontWeight: 800,
                lineHeight: 1.1,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {controlCode}
            </div>
          </div>

          <div
            style={{
              width: '14.8mm',
              height: '14.8mm',
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt="QR Code da etiqueta"
                style={{
                  width: '14.8mm',
                  height: '14.8mm',
                  display: 'block',
                  imageRendering: 'pixelated',
                }}
              />
            )}
          </div>
        </div>
      </div>
    );
  }

  // Preview mode (faithful square 60x60mm scaled cleanly for screen)
  const titleSizeClass =
    itemName.length > 26
      ? 'text-[13px]'
      : itemName.length > 18
      ? 'text-[15px]'
      : 'text-[19px]';

  return (
    <div className="w-[244px] h-[244px] sm:w-[260px] sm:h-[260px] bg-white text-black rounded-lg border-2 border-slate-300 shadow-md p-[13px] sm:p-[14px] flex flex-col justify-between select-none font-sans overflow-hidden">
      {/* TOPO */}
      <div className="min-h-[50px] sm:min-h-[54px] flex flex-col justify-start">
        <div
          className={`${titleSizeClass} font-black leading-[1.06] tracking-tight break-words line-clamp-2 text-black`}
        >
          {itemName}
        </div>
        {conservation && (
          <div className="text-[10.5px] sm:text-[11px] font-extrabold leading-tight mt-1 truncate text-black">
            {conservation}
          </div>
        )}
      </div>

      {/* DIVISÓRIA 1 */}
      <div className="w-full h-[1.5px] bg-black shrink-0" />

      {/* BLOCO CENTRAL */}
      <div className="flex-1 flex flex-col justify-between py-2">
        <div className="space-y-1">
          <div className="flex items-baseline justify-between gap-2 text-[10.5px] sm:text-[11px] font-extrabold leading-tight text-black">
            <span>VAL. ORIGINAL:</span>
            <span className="tabular-nums">{originalExpiry}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2 text-[10.5px] sm:text-[11px] font-extrabold leading-tight text-black">
            <span>MANIPULAÇÃO:</span>
            <span className="tabular-nums">{manipulationDate}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2 text-[10.5px] sm:text-[11px] font-extrabold leading-tight text-black">
            <span>VALIDADE:</span>
            <span className="tabular-nums">{expiryDate}</span>
          </div>
        </div>

        <div
          className={`flex items-baseline justify-between gap-2 font-extrabold leading-tight text-black ${
            lot.length > 22 ? 'text-[9.5px]' : 'text-[10.5px] sm:text-[11px]'
          }`}
        >
          <span className="shrink-0">LOTE:</span>
          <span className="truncate text-right">{lot}</span>
        </div>
      </div>

      {/* DIVISÓRIA 2 */}
      <div className="w-full h-[1.5px] bg-black shrink-0" />

      {/* RODAPÉ */}
      <div className="h-[66px] sm:h-[70px] pt-2 flex items-stretch justify-between gap-2">
        <div className="flex-1 min-w-0 flex flex-col justify-between">
          <div className="text-[9.5px] sm:text-[10px] font-extrabold leading-[1.2] break-words line-clamp-2 text-black">
            RESP.:&nbsp;&nbsp;{responsible}
          </div>
          <div className="text-[10.5px] sm:text-[11px] font-extrabold leading-none tabular-nums text-black">
            {controlCode}
          </div>
        </div>

        <div className="w-[58px] h-[58px] sm:w-[62px] sm:h-[62px] shrink-0 flex items-center justify-center">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="QR Code da etiqueta"
              className="w-full h-full block [image-rendering:pixelated]"
            />
          ) : (
            <div className="w-full h-full border border-black/30 flex items-center justify-center text-black/40">
              <QrCode className="w-6 h-6" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const StockLabelModal: React.FC<StockLabelModalProps> = ({
  isOpen,
  task,
  currentUser,
  onClose,
}) => {
  const [labelData, setLabelData] = useState<ThermalLabelData | null>(null);
  const [quantityInput, setQuantityInput] = useState<string>('1');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isSharingPdf, setIsSharingPdf] = useState(false);
  const [isPrintingBle, setIsPrintingBle] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{
    type: 'info' | 'success' | 'error';
    message: string;
  } | null>(null);

  const originalDatePickerRef = useRef<HTMLInputElement | null>(null);
  const expiryDatePickerRef = useRef<HTMLInputElement | null>(null);
  const printCleanupTimerRef = useRef<number | null>(null);

  const supportsShareFiles = useMemo(() => canSharePdfFiles(), []);
  const supportsBluetooth = useMemo(() => isWebBluetoothSupported(), []);

  // Initialize form whenever modal opens for a task
  useEffect(() => {
    if (!isOpen || !task) return;
    setLabelData(buildDefaultThermalLabelData(task, currentUser));
    setQuantityInput('1');
    setStatusFeedback(null);
  }, [isOpen, task, currentUser]);

  // Regenerate high-contrast QR Code whenever label data changes
  useEffect(() => {
    if (!isOpen || !labelData) return;
    let cancelled = false;
    generateQrDataUrl(labelData)
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, labelData]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Cleanup print class and temporary @page style on unmount
  useEffect(() => {
    return () => {
      document.body.classList.remove('operatask-printing-label');
      document.getElementById('operatask-thermal-page-style')?.remove();
      if (printCleanupTimerRef.current) {
        window.clearTimeout(printCleanupTimerRef.current);
      }
    };
  }, []);

  if (!isOpen || !task || !labelData) return null;

  const trimmedQty = quantityInput.trim();
  const parsedQty = /^\d+$/.test(trimmedQty) ? Number.parseInt(trimmedQty, 10) : NaN;
  const isQuantityValid = Number.isInteger(parsedQty) && parsedQty >= 1 && parsedQty <= 200;
  const quantityError = !trimmedQty
    ? 'Informe a quantidade de etiquetas.'
    : !Number.isInteger(parsedQty) || parsedQty < 1
    ? 'A quantidade mínima é 1 etiqueta.'
    : parsedQty > 200
    ? 'Máximo de 200 etiquetas por lote de impressão.'
    : null;

  const validCopies = isQuantityValid ? parsedQty : 1;
  const isBusy = isExportingPdf || isSharingPdf || isPrintingBle;

  const updateField = <K extends keyof ThermalLabelData>(key: K, value: ThermalLabelData[K]) => {
    setLabelData((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const adjustQuantity = (delta: number) => {
    const base = Number.isInteger(parsedQty) && parsedQty >= 1 ? parsedQty : 1;
    const next = Math.min(200, Math.max(1, base + delta));
    setQuantityInput(String(next));
  };

  const handleDirectPrint = () => {
    if (!isQuantityValid) return;
    setStatusFeedback(null);

    document.getElementById('operatask-thermal-page-style')?.remove();
    const pageStyle = document.createElement('style');
    pageStyle.id = 'operatask-thermal-page-style';
    pageStyle.textContent = '@media print { @page { size: 60mm 60mm; margin: 0; } }';
    document.head.appendChild(pageStyle);

    document.body.classList.add('operatask-printing-label');

    const cleanup = () => {
      document.body.classList.remove('operatask-printing-label');
      document.getElementById('operatask-thermal-page-style')?.remove();
      window.removeEventListener('afterprint', cleanup);
      if (printCleanupTimerRef.current) {
        window.clearTimeout(printCleanupTimerRef.current);
        printCleanupTimerRef.current = null;
      }
    };

    window.addEventListener('afterprint', cleanup);
    // Fallback cleanup in case mobile browser doesn't fire afterprint
    printCleanupTimerRef.current = window.setTimeout(cleanup, 30000);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
      });
    });
  };

  const handleDownloadPdf = async () => {
    if (!isQuantityValid || isBusy) return;
    setIsExportingPdf(true);
    setStatusFeedback(null);
    try {
      const pdf = await generateThermalLabelPdf(labelData, validCopies);
      downloadGeneratedPdf(pdf);
      setStatusFeedback({
        type: 'success',
        message: `PDF 60x60mm gerado com ${validCopies} ${
          validCopies === 1 ? 'etiqueta' : 'etiquetas'
        }.`,
      });
    } catch (err) {
      setStatusFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível gerar o PDF da etiqueta.',
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleSharePdf = async () => {
    if (!isQuantityValid || isBusy) return;
    setIsSharingPdf(true);
    setStatusFeedback(null);
    try {
      const pdf = await generateThermalLabelPdf(labelData, validCopies);
      if (supportsShareFiles) {
        await navigator.share({
          title: `Etiqueta 60x60mm — ${labelData.itemName}`,
          text: `${validCopies} ${
            validCopies === 1 ? 'etiqueta térmica' : 'etiquetas térmicas'
          } 60x60mm (${labelData.itemName})`,
          files: [pdf.file],
        });
        setStatusFeedback({
          type: 'success',
          message: 'PDF 60x60mm enviado para compartilhamento/impressão.',
        });
      } else {
        downloadGeneratedPdf(pdf);
        setStatusFeedback({
          type: 'info',
          message: 'PDF 60x60mm baixado. Abra-o no aplicativo da sua impressora térmica.',
        });
      }
    } catch (err) {
      // User canceling native share sheet is not an error
      if (err instanceof Error && err.name === 'AbortError') {
        setStatusFeedback(null);
      } else {
        setStatusFeedback({
          type: 'error',
          message:
            err instanceof Error
              ? err.message
              : 'Não foi possível compartilhar o PDF da etiqueta.',
        });
      }
    } finally {
      setIsSharingPdf(false);
    }
  };

  const handleBluetoothPrint = async () => {
    if (!isQuantityValid || isBusy) return;
    setIsPrintingBle(true);
    setStatusFeedback({
      type: 'info',
      message: 'Procurando impressora térmica Bluetooth (BLE)...',
    });
    try {
      const successMsg = await printThermalLabelBluetooth(labelData, validCopies, (msg) => {
        setStatusFeedback({ type: 'info', message: msg });
      });
      setStatusFeedback({ type: 'success', message: successMsg });
    } catch (err) {
      if (err instanceof Error && err.name === 'NotFoundError') {
        setStatusFeedback(null);
      } else {
        setStatusFeedback({
          type: 'error',
          message:
            err instanceof Error
              ? err.message
              : 'Não foi possível conectar à impressora Bluetooth.',
        });
      }
    } finally {
      setIsPrintingBle(false);
    }
  };

  const printPortal = createPortal(
    <div className="operatask-thermal-print-root" aria-hidden="true">
      {Array.from({ length: validCopies }).map((_, index) => (
        <ThermalLabelGraphic
          key={`print-copy-${index}`}
          data={labelData}
          qrDataUrl={qrDataUrl}
          mode="print"
        />
      ))}
    </div>,
    document.body
  );

  const modalPortal = createPortal(
    <div
      className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4 animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-label-modal-title"
    >
      <div
        className="w-full sm:max-w-3xl max-h-[94dvh] sm:max-h-[90dvh] bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden animate-slideUp"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              <Tag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="stock-label-modal-title"
                className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-tight truncate"
              >
                Etiqueta Térmica 60×60mm
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Card: {task.title} • Alto contraste P&amp;B pronta para impressão
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer touch-manipulation"
            aria-label="Fechar janela de etiqueta"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 overflow-y-auto touch-scroll-y p-4 sm:p-5">
          <div className="grid grid-cols-1 md:grid-cols-[288px_1fr] gap-5 items-start">
            {/* COLUNA ESQUERDA: Pré-visualização 60x60mm + Quantidade */}
            <div className="flex flex-col items-center gap-3.5 md:sticky md:top-0">
              <div className="w-full rounded-2xl bg-slate-100 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-4 flex flex-col items-center gap-2.5">
                <div className="w-full flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <span>Pré-visualização</span>
                  <span className="font-mono text-slate-700 dark:text-slate-300">
                    60 × 60 mm
                  </span>
                </div>

                <ThermalLabelGraphic
                  data={labelData}
                  qrDataUrl={qrDataUrl}
                  mode="preview"
                />

                <p className="text-[10px] text-center text-slate-500 dark:text-slate-400 leading-snug">
                  Layout monocromático P&amp;B calibrado para etiquetas térmicas 60×60mm (Wi-Fi,
                  rede, USB e Bluetooth).
                </p>
              </div>

              {/* Controle de Quantidade de Etiquetas */}
              <div className="w-full rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="thermal-label-qty"
                    className="text-xs font-extrabold text-slate-800 dark:text-slate-100"
                  >
                    Quantidade de etiquetas
                  </label>
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    Mín. 1 • Máx. 200
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => adjustQuantity(-1)}
                    disabled={validCopies <= 1 && isQuantityValid}
                    className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer touch-manipulation shrink-0"
                    aria-label="Diminuir quantidade"
                  >
                    <Minus className="w-4 h-4" />
                  </button>

                  <input
                    id="thermal-label-qty"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={200}
                    step={1}
                    value={quantityInput}
                    onChange={(e) => setQuantityInput(e.target.value)}
                    className={`flex-1 h-10 px-3 rounded-xl text-center text-base font-extrabold tabular-nums bg-white dark:bg-slate-900 border focus:outline-none focus:ring-2 transition-colors ${
                      quantityError
                        ? 'border-rose-400 text-rose-700 dark:text-rose-300 focus:ring-rose-500/30'
                        : 'border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:border-teal-500 focus:ring-teal-500/20'
                    }`}
                  />

                  <button
                    type="button"
                    onClick={() => adjustQuantity(1)}
                    className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer touch-manipulation shrink-0"
                    aria-label="Aumentar quantidade"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {/* Atalhos rápidos de quantidade */}
                <div className="grid grid-cols-4 gap-1.5">
                  {[1, 2, 5, 10].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setQuantityInput(String(preset))}
                      className={`py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer touch-manipulation ${
                        isQuantityValid && validCopies === preset
                          ? 'bg-teal-600 text-white border-teal-600'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-teal-400'
                      }`}
                    >
                      {preset}x
                    </button>
                  ))}
                </div>

                {quantityError && (
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{quantityError}</span>
                  </p>
                )}
              </div>
            </div>

            {/* COLUNA DIREITA: Edição Rápida dos Campos */}
            <div className="space-y-3.5">
              {/* Nome do Item */}
              <div className="space-y-1">
                <label
                  htmlFor="label-item-name"
                  className="text-xs font-bold text-slate-700 dark:text-slate-200 block"
                >
                  Nome do Item
                </label>
                <input
                  id="label-item-name"
                  type="text"
                  value={labelData.itemName}
                  onChange={(e) => updateField('itemName', e.target.value)}
                  placeholder="Ex.: SORBET"
                  className="w-full px-3 py-2 rounded-xl text-sm font-bold uppercase bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
                />
              </div>

              {/* Conservação / Subcategoria */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="label-conservation"
                    className="text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    Conservação / Subcategoria{' '}
                    <span className="font-normal text-slate-400">(opcional)</span>
                  </label>
                  {labelData.conservation && (
                    <button
                      type="button"
                      onClick={() => updateField('conservation', '')}
                      className="text-[10px] font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                <input
                  id="label-conservation"
                  type="text"
                  value={labelData.conservation}
                  onChange={(e) => updateField('conservation', e.target.value)}
                  placeholder="Ex.: CONGELADO, RESFRIADO..."
                  className="w-full px-3 py-2 rounded-xl text-xs font-semibold uppercase bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
                />
                <div className="flex items-center gap-1.5 flex-wrap">
                  {CONSERVATION_PRESETS.map((preset) => {
                    const active = labelData.conservation.trim().toUpperCase() === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => updateField('conservation', active ? '' : preset)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer touch-manipulation ${
                          active
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Datas: VAL. ORIGINAL, MANIPULAÇÃO (fixa) e VALIDADE */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* VAL. ORIGINAL */}
                <div className="space-y-1">
                  <label
                    htmlFor="label-val-original"
                    className="text-xs font-bold text-slate-700 dark:text-slate-200 block"
                  >
                    VAL. ORIGINAL
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="label-val-original"
                      type="text"
                      inputMode="numeric"
                      maxLength={8}
                      value={labelData.originalExpiry}
                      onChange={(e) =>
                        updateField('originalExpiry', maskDateDDMMYYInput(e.target.value))
                      }
                      placeholder="DD/MM/AA"
                      className="w-full pl-3 pr-9 py-2 rounded-xl text-xs font-bold tabular-nums bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const el = originalDatePickerRef.current;
                        if (el) {
                          if (typeof el.showPicker === 'function') el.showPicker();
                          else el.click();
                        }
                      }}
                      className="absolute right-2 p-1 rounded-lg text-slate-400 hover:text-teal-600 dark:hover:text-teal-400 cursor-pointer"
                      title="Escolher data no calendário"
                      aria-label="Selecionar data de validade original"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                    </button>
                    <input
                      ref={originalDatePickerRef}
                      type="date"
                      value={ddMmYyToInputDate(labelData.originalExpiry)}
                      onChange={(e) =>
                        updateField('originalExpiry', isoOrInputDateToDDMMYY(e.target.value))
                      }
                      className="sr-only"
                      tabIndex={-1}
                    />
                  </div>
                </div>

                {/* MANIPULAÇÃO (FIXA DO SISTEMA) */}
                <div className="space-y-1">
                  <label
                    htmlFor="label-manipulation"
                    className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                  >
                    <span>MANIPULAÇÃO</span>
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200/70 dark:border-teal-800/70">
                      <Lock className="w-2.5 h-2.5" />
                      Automática
                    </span>
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="label-manipulation"
                      type="text"
                      value={labelData.manipulationDate}
                      readOnly
                      aria-readonly="true"
                      className="w-full pl-3 pr-9 py-2 rounded-xl text-xs font-extrabold tabular-nums bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-not-allowed"
                    />
                    <Lock className="w-3.5 h-3.5 text-slate-400 absolute right-3 pointer-events-none" />
                  </div>
                </div>
              </div>

              {/* VALIDADE + Atalhos rápidos */}
              <div className="space-y-1.5">
                <label
                  htmlFor="label-expiry"
                  className="text-xs font-bold text-slate-700 dark:text-slate-200 block"
                >
                  VALIDADE
                </label>
                <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                  <div className="relative flex items-center flex-1 min-w-[140px]">
                    <input
                      id="label-expiry"
                      type="text"
                      inputMode="numeric"
                      maxLength={8}
                      value={labelData.expiryDate}
                      onChange={(e) =>
                        updateField('expiryDate', maskDateDDMMYYInput(e.target.value))
                      }
                      placeholder="DD/MM/AA"
                      className="w-full pl-3 pr-9 py-2 rounded-xl text-xs font-bold tabular-nums bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const el = expiryDatePickerRef.current;
                        if (el) {
                          if (typeof el.showPicker === 'function') el.showPicker();
                          else el.click();
                        }
                      }}
                      className="absolute right-2 p-1 rounded-lg text-slate-400 hover:text-teal-600 dark:hover:text-teal-400 cursor-pointer"
                      title="Escolher data de validade no calendário"
                      aria-label="Selecionar data de validade"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                    </button>
                    <input
                      ref={expiryDatePickerRef}
                      type="date"
                      value={ddMmYyToInputDate(labelData.expiryDate)}
                      onChange={(e) =>
                        updateField('expiryDate', isoOrInputDateToDDMMYY(e.target.value))
                      }
                      className="sr-only"
                      tabIndex={-1}
                    />
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {[3, 7, 15, 30].map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => updateField('expiryDate', addDaysFromTodayDDMMYY(days))}
                        className="px-2 py-2 rounded-xl text-[10px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/50 text-slate-700 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-300 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer touch-manipulation"
                        title={`Definir validade para +${days} dias a partir de hoje`}
                      >
                        +{days}d
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* LOTE */}
              <div className="space-y-1">
                <label
                  htmlFor="label-lot"
                  className="text-xs font-bold text-slate-700 dark:text-slate-200 block"
                >
                  LOTE
                </label>
                <input
                  id="label-lot"
                  type="text"
                  value={labelData.lot}
                  onChange={(e) => updateField('lot', e.target.value)}
                  placeholder="Ex.: 160926 - MORANGO"
                  className="w-full px-3 py-2 rounded-xl text-xs font-bold uppercase bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
                />
              </div>

              {/* RESP. + Código automático */}
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_116px] gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="label-responsible"
                    className="text-xs font-bold text-slate-700 dark:text-slate-200 block"
                  >
                    RESP. (Responsável)
                  </label>
                  <input
                    id="label-responsible"
                    type="text"
                    value={labelData.responsible}
                    onChange={(e) => updateField('responsible', e.target.value)}
                    placeholder="Nome do responsável"
                    className="w-full px-3 py-2 rounded-xl text-xs font-bold uppercase bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="label-code"
                    className="text-xs font-bold text-slate-700 dark:text-slate-200 block"
                  >
                    Código / QR
                  </label>
                  <input
                    id="label-code"
                    type="text"
                    value={labelData.controlCode}
                    readOnly
                    className="w-full px-3 py-2 rounded-xl text-xs font-mono font-bold bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-not-allowed"
                  />
                </div>
              </div>

              {/* Feedback de impressão / PDF / Bluetooth */}
              {statusFeedback && (
                <div
                  className={`p-3 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
                    statusFeedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : statusFeedback.type === 'error'
                      ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                      : 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200'
                  }`}
                >
                  {statusFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : statusFeedback.type === 'error' ? (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <Loader2 className="w-4 h-4 shrink-0 mt-0.5 animate-spin" />
                  )}
                  <span className="leading-snug">{statusFeedback.message}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Rodapé de Ações */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/95 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={!isQuantityValid || isBusy}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer touch-manipulation"
              title="Baixar PDF no formato exato 60x60mm com todas as cópias"
            >
              {isExportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              <span>PDF 60×60mm</span>
            </button>

            {supportsShareFiles && (
              <button
                type="button"
                onClick={handleSharePdf}
                disabled={!isQuantityValid || isBusy}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer touch-manipulation"
                title="Enviar PDF 60x60mm para aplicativo da impressora Bluetooth/Wi-Fi"
              >
                {isSharingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Share2 className="w-3.5 h-3.5" />
                )}
                <span>Compartilhar</span>
              </button>
            )}

            {supportsBluetooth && (
              <button
                type="button"
                onClick={handleBluetoothPrint}
                disabled={!isQuantityValid || isBusy}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/60 border border-sky-200 dark:border-sky-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer touch-manipulation"
                title="Imprimir diretamente em impressora térmica Bluetooth (BLE)"
              >
                {isPrintingBle ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Bluetooth className="w-3.5 h-3.5" />
                )}
                <span>Bluetooth</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleDirectPrint}
            disabled={!isQuantityValid || isBusy}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold text-white bg-teal-600 hover:bg-teal-700 active:bg-teal-800 shadow-sm disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer touch-manipulation"
          >
            <Printer className="w-4 h-4" />
            <span>
              Imprimir Etiqueta
              {isQuantityValid && validCopies > 1 ? ` (${validCopies}x)` : ''}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );

  return (
    <>
      {modalPortal}
      {printPortal}
    </>
  );
};
