import React, { useMemo, useState } from 'react';
import { CheckCircle2, CheckSquare, Square, Search, X, AlertCircle, Banknote, Calendar } from 'lucide-react';
import { User } from '../types';
import { normalizeSearchText } from '../utils/textSearch';
import { getLocalSaoPauloDate, formatDisplayDate } from '../utils/dateUtils';
import { brl } from '../utils/financeReports';

export const MANUAL_PAYMENT_METHODS: Array<{ value: string; label: string }> = [
  { value: 'pix_externo', label: 'PIX (fora do sistema / conta externa)' },
  { value: 'dinheiro', label: 'Dinheiro (espécie)' },
  { value: 'transferencia', label: 'Transferência bancária (TED / DOC)' },
  { value: 'cartao_credito', label: 'Cartão de Crédito (maquininha)' },
  { value: 'cartao_debito', label: 'Cartão de Débito (maquininha)' },
  { value: 'boleto', label: 'Boleto / Depósito' },
  { value: 'outro', label: 'Outro meio de pagamento' },
];

export function formatManualPaymentMethod(method?: string | null): string {
  if (!method) return 'Manual';
  const found = MANUAL_PAYMENT_METHODS.find(m => m.value === method);
  if (found) return found.label.split(' (')[0];
  return method;
}

export interface ManualPendingItem {
  id: string;
  source: 'championship' | 'idsc';
  athleteName: string;
  athleteCpf?: string;
  clubId: string;
  clubName: string;
  championshipId: string;
  championshipTitle: string;
  stageLabel?: string;
  modalityName?: string;
  date: string; // YYYY-MM-DD
  origin: 'direta' | 'clube';
  netAmount: number;
  grossAmount: number;
  clubInvoiceId?: string;
}

interface ManualRegistrationsSettlementModalProps {
  currentUser: User | null;
  items: ManualPendingItem[];
  title?: string;
  subtitle?: string;
  defaultSelectAll?: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function ManualRegistrationsSettlementModal({
  currentUser,
  items,
  title = 'Baixa Manual de Pagamentos',
  subtitle,
  defaultSelectAll = true,
  onClose,
  onSuccess,
}: ManualRegistrationsSettlementModalProps) {
  const [search, setSearch] = useState('');
  const [originFilter, setOriginFilter] = useState<'all' | 'direta' | 'clube'>('all');
  const [clubFilter, setClubFilter] = useState('');
  const [champFilter, setChampFilter] = useState('');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() =>
    defaultSelectAll ? new Set(items.map(i => `${i.source}:${i.id}`)) : new Set()
  );

  const [paymentMethod, setPaymentMethod] = useState('pix_externo');
  const [paidAt, setPaidAt] = useState(() => getLocalSaoPauloDate());
  const [paymentNote, setPaymentNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const clubOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const it of items) {
      if (it.clubId) m.set(it.clubId, it.clubName);
    }
    return Array.from(m.entries()).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  }, [items]);

  const champOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const it of items) {
      if (it.championshipId) m.set(it.championshipId, it.championshipTitle);
    }
    return Array.from(m.entries()).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = normalizeSearchText(search.trim());
    const qDigits = search.replace(/\D/g, '');
    return items.filter(it => {
      if (originFilter !== 'all' && it.origin !== originFilter) return false;
      if (clubFilter && it.clubId !== clubFilter) return false;
      if (champFilter && it.championshipId !== champFilter) return false;
      if (q) {
        const matchName = normalizeSearchText(it.athleteName).includes(q);
        const matchClub = normalizeSearchText(it.clubName).includes(q);
        const matchChamp = normalizeSearchText(it.championshipTitle).includes(q);
        const matchStage = normalizeSearchText(it.stageLabel || '').includes(q);
        const matchMod = normalizeSearchText(it.modalityName || '').includes(q);
        const matchCpf = Boolean(qDigits && (it.athleteCpf || '').replace(/\D/g, '').includes(qDigits));
        if (!matchName && !matchClub && !matchChamp && !matchStage && !matchMod && !matchCpf) return false;
      }
      return true;
    });
  }, [items, search, originFilter, clubFilter, champFilter]);

  const keyOf = (it: ManualPendingItem) => `${it.source}:${it.id}`;

  const allFilteredSelected = filteredItems.length > 0 && filteredItems.every(it => selectedIds.has(keyOf(it)));

  const toggleOne = (it: ManualPendingItem) => {
    const k = keyOf(it);
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const toggleAllFiltered = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filteredItems.forEach(it => next.delete(keyOf(it)));
      } else {
        filteredItems.forEach(it => next.add(keyOf(it)));
      }
      return next;
    });
  };

  const selectedItems = useMemo(
    () => items.filter(it => selectedIds.has(keyOf(it))),
    [items, selectedIds]
  );

  const selectedTotal = useMemo(
    () => selectedItems.reduce((sum, it) => sum + (Number(it.netAmount) || 0), 0),
    [selectedItems]
  );

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (selectedItems.length === 0) {
      setError('Selecione ao menos uma inscrição pendente para dar baixa.');
      return;
    }
    if (!paymentMethod) {
      setError('Selecione a forma de pagamento recebida.');
      return;
    }
    if (!paidAt) {
      setError('Informe a data do recebimento.');
      return;
    }

    setSubmitting(true);
    try {
      const token = localStorage.getItem('gg_token') || '';
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-user-id': currentUser?.id || '',
      };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const registrationIds = selectedItems.filter(i => i.source === 'championship').map(i => i.id);
      const idscRegistrationIds = selectedItems.filter(i => i.source === 'idsc').map(i => i.id);

      const res = await fetch('/api/finance/registrations/manual-settle', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          registrationIds,
          idscRegistrationIds,
          paymentMethod,
          paidAt,
          paymentNote: paymentNote.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao confirmar baixa manual.');
      onSuccess(data.message || `Baixa manual confirmada para ${selectedItems.length} inscrição(ões).`);
    } catch (err: any) {
      setError(err.message || 'Erro ao registrar baixa manual.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white max-w-5xl w-full rounded-2xl shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden text-left"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 bg-emerald-700 text-white flex justify-between items-start gap-3 shrink-0">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Banknote className="w-5 h-5 text-emerald-200 shrink-0" />
              <h3 className="font-display font-bold text-sm sm:text-base">{title}</h3>
            </div>
            {subtitle && <p className="text-[11px] text-emerald-100">{subtitle}</p>}
            <p className="text-[11px] text-emerald-100/90">
              Selecione as inscrições recebidas por fora do sistema (dinheiro, PIX externo, maquininha, transferência, etc.) para confirmar o pagamento.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filters */}
        <div className="p-4 border-b border-slate-100 bg-slate-50/70 space-y-3 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-5 relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Buscar atleta, CPF, etapa ou modalidade..."
                className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-7 py-2 text-xs text-slate-700 outline-none focus:border-emerald-500"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="sm:col-span-2">
              <select
                value={originFilter}
                onChange={e => setOriginFilter(e.target.value as any)}
                className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-emerald-500"
              >
                <option value="all">Todas origens</option>
                <option value="direta">Direta (Atleta)</option>
                <option value="clube">Via Clube</option>
              </select>
            </div>

            {clubOptions.length > 1 && (
              <div className="sm:col-span-2">
                <select
                  value={clubFilter}
                  onChange={e => setClubFilter(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-emerald-500"
                >
                  <option value="">Todos os clubes ({clubOptions.length})</option>
                  {clubOptions.map(([id, name]) => (
                    <option key={id} value={id}>{name}</option>
                  ))}
                </select>
              </div>
            )}

            {champOptions.length > 1 && (
              <div className={clubOptions.length > 1 ? 'sm:col-span-3' : 'sm:col-span-5'}>
                <select
                  value={champFilter}
                  onChange={e => setChampFilter(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-emerald-500"
                >
                  <option value="">Todos os campeonatos ({champOptions.length})</option>
                  {champOptions.map(([id, name]) => (
                    <option key={id} value={id}>{name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleAllFiltered}
                className="inline-flex items-center gap-1.5 font-bold text-emerald-700 hover:text-emerald-900 cursor-pointer"
              >
                {allFilteredSelected ? (
                  <CheckSquare className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Square className="w-4 h-4 text-slate-400" />
                )}
                {allFilteredSelected ? 'Desmarcar filtradas' : `Selecionar todas exibidas (${filteredItems.length})`}
              </button>
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="text-[11px] text-slate-500 hover:text-rose-600 font-semibold cursor-pointer"
                >
                  Limpar seleção
                </button>
              )}
            </div>

            <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-3 py-1 rounded-lg font-mono text-xs font-bold">
              {selectedItems.length} selecionada(s) • Total: {brl(selectedTotal)}
            </div>
          </div>
        </div>

        {/* Pending Registrations Table */}
        <div className="overflow-auto flex-1 min-h-[180px] max-h-[38vh]">
          {filteredItems.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              Nenhuma inscrição pendente encontrada para os filtros aplicados.
            </div>
          ) : (
            <table className="w-full text-left text-xs text-slate-700">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10px] font-mono uppercase text-slate-500">
                <tr>
                  <th className="py-2.5 px-3 w-10 text-center">
                    <button type="button" onClick={toggleAllFiltered} className="cursor-pointer align-middle">
                      {allFilteredSelected ? (
                        <CheckSquare className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400" />
                      )}
                    </button>
                  </th>
                  <th className="py-2.5 px-2">Atleta</th>
                  <th className="py-2.5 px-2">Clube</th>
                  <th className="py-2.5 px-2">Campeonato / Etapa</th>
                  <th className="py-2.5 px-2 text-center">Data</th>
                  <th className="py-2.5 px-2 text-center">Origem</th>
                  <th className="py-2.5 px-3 text-right">Valor (Líq.)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map(it => {
                  const checked = selectedIds.has(keyOf(it));
                  return (
                    <tr
                      key={keyOf(it)}
                      onClick={() => toggleOne(it)}
                      className={`cursor-pointer transition ${checked ? 'bg-emerald-50/60 hover:bg-emerald-50' : 'hover:bg-slate-50'}`}
                    >
                      <td className="py-2.5 px-3 text-center">
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-emerald-600 inline" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-300 inline" />
                        )}
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="font-bold text-slate-800">{it.athleteName}</div>
                        {it.athleteCpf && (
                          <span className="text-[10px] text-slate-400 font-mono">{it.athleteCpf}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-slate-600 max-w-[180px] truncate" title={it.clubName}>
                        {it.clubName}
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="text-slate-700 font-semibold leading-snug">{it.championshipTitle}</div>
                        {(it.stageLabel || it.modalityName) && (
                          <span className="text-[10px] text-slate-400 block">
                            {[it.stageLabel, it.modalityName].filter(Boolean).join(' • ')}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-center font-mono text-slate-500 whitespace-nowrap">
                        {formatDisplayDate(it.date)}
                      </td>
                      <td className="py-2.5 px-2 text-center whitespace-nowrap">
                        <span className={`text-[9.5px] font-bold px-2 py-0.5 rounded-full border ${
                          it.origin === 'clube'
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}>
                          {it.origin === 'clube' ? 'Via Clube' : 'Direta'}
                        </span>
                        {it.clubInvoiceId && (
                          <span className="block text-[9px] text-amber-700 font-semibold mt-0.5">
                            Em fatura pendente
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                        {brl(it.netAmount)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Payment Form & Footer */}
        <form onSubmit={handleConfirm} className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50 space-y-4 shrink-0">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-4 space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Forma de Pagamento *</label>
              <select
                value={paymentMethod}
                onChange={e => setPaymentMethod(e.target.value)}
                required
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-800 outline-none focus:border-emerald-500"
              >
                {MANUAL_PAYMENT_METHODS.map(m => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3 space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Data do Recebimento *</label>
              <input
                type="date"
                value={paidAt}
                onChange={e => setPaidAt(e.target.value)}
                required
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-mono font-semibold text-slate-800 outline-none focus:border-emerald-500"
              />
            </div>

            <div className="sm:col-span-5 space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Observação / Comprovante (opcional)</label>
              <input
                type="text"
                value={paymentNote}
                onChange={e => setPaymentNote(e.target.value)}
                placeholder="Ex: PIX recebido na conta Itaú / Pago em espécie no estande"
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-800 outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-slate-500">
              Inscrições de clubes filiados terão fatura quitada registrada automaticamente para evitar cobrança duplicada.
            </p>
            <div className="flex items-center gap-2 self-end sm:self-auto">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || selectedItems.length === 0}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold transition shadow-sm cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                {submitting
                  ? 'Confirmando baixa...'
                  : `Confirmar Baixa Manual (${selectedItems.length} • ${brl(selectedTotal)})`}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

interface ManualInvoiceSettlementModalProps {
  currentUser: User | null;
  invoice: {
    id: string;
    clubName: string;
    totalAmount: number;
    createdAt: string;
  };
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function ManualInvoiceSettlementModal({
  currentUser,
  invoice,
  onClose,
  onSuccess,
}: ManualInvoiceSettlementModalProps) {
  const [paymentMethod, setPaymentMethod] = useState('pix_externo');
  const [paidAt, setPaidAt] = useState(() => getLocalSaoPauloDate());
  const [paymentNote, setPaymentNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const token = localStorage.getItem('gg_token') || '';
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-user-id': currentUser?.id || '',
      };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(`/api/club-invoices/${invoice.id}/manual-settle`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          paymentMethod,
          paidAt,
          paymentNote: paymentNote.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao baixar fatura manualmente.');
      onSuccess(data.message || `Fatura de ${invoice.clubName} baixada manualmente com sucesso.`);
    } catch (err: any) {
      setError(err.message || 'Erro ao baixar fatura.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white max-w-lg w-full rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-left"
        onClick={e => e.stopPropagation()}
      >
        <div className="p-4 sm:p-5 bg-emerald-700 text-white flex justify-between items-start gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Banknote className="w-5 h-5 text-emerald-200" />
              <h3 className="font-display font-bold text-sm sm:text-base">Baixa Manual de Fatura</h3>
            </div>
            <p className="text-[11px] text-emerald-100 mt-0.5">
              Confirme o recebimento desta fatura por outro meio fora do PIX Sicoob.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex items-center justify-between gap-3">
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Clube Filiado</span>
              <span className="text-xs font-bold text-slate-900 block">{invoice.clubName}</span>
              <span className="text-[10px] text-slate-500 font-mono flex items-center gap-1 mt-0.5">
                <Calendar className="w-3 h-3" /> Emitida em {formatDisplayDate(invoice.createdAt)}
              </span>
            </div>
            <div className="text-right">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Valor da Fatura</span>
              <span className="text-base font-mono font-bold text-emerald-700">{brl(invoice.totalAmount)}</span>
            </div>
          </div>

          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
            Ao confirmar, esta fatura e <strong>todas as inscrições vinculadas a ela</strong> passarão imediatamente para o status <strong>Paga</strong> nos relatórios e no painel do clube filiado.
          </p>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Forma de Pagamento *</label>
              <select
                value={paymentMethod}
                onChange={e => setPaymentMethod(e.target.value)}
                required
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-800 outline-none focus:border-emerald-500 focus:bg-white"
              >
                {MANUAL_PAYMENT_METHODS.map(m => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Data do Recebimento *</label>
              <input
                type="date"
                value={paidAt}
                onChange={e => setPaidAt(e.target.value)}
                required
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-mono font-semibold text-slate-800 outline-none focus:border-emerald-500 focus:bg-white"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Observação / Comprovante (opcional)</label>
              <input
                type="text"
                value={paymentNote}
                onChange={e => setPaymentNote(e.target.value)}
                placeholder="Ex: Transferência bancária confirmada no extrato"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-800 outline-none focus:border-emerald-500 focus:bg-white"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold transition shadow-xs cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              {submitting ? 'Confirmando...' : 'Confirmar Baixa Manual'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
