import React, { useState, useEffect } from 'react';
import {
  Banknote,
  CreditCard,
  Plus,
  Trash2,
  Edit2,
  Calendar,
  Euro,
  TrendingUp,
  X,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import { DailyRevenue } from '../types';

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

interface RevenuePageProps {
  onRevenueChange?: () => void;
}

export const RevenuePage: React.FC<RevenuePageProps> = ({ onRevenueChange }) => {
  const now = new Date();
  const [revenues, setRevenues] = useState<DailyRevenue[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedMonthFilter, setSelectedMonthFilter] = useState<number | 'all'>('all');

  // Form State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [day, setDay] = useState<number>(now.getDate());
  const [month, setMonth] = useState<number>(now.getMonth() + 1);
  const [year, setYear] = useState<number>(now.getFullYear());
  const [cash, setCash] = useState<string>('');
  const [card, setCard] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Load revenues from API and localStorage fallback
  const fetchRevenues = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/revenue');
      if (res.ok) {
        const data = await res.json();
        setRevenues(data.revenues || []);
        localStorage.setItem('stock_manager_revenues_backup', JSON.stringify(data.revenues || []));
      } else {
        throw new Error('Falha no servidor');
      }
    } catch (e) {
      const backup = localStorage.getItem('stock_manager_revenues_backup');
      if (backup) {
        setRevenues(JSON.parse(backup));
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchRevenues();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cashNum = parseFloat(cash.replace(',', '.')) || 0;
    const cardNum = parseFloat(card.replace(',', '.')) || 0;

    if (cashNum === 0 && cardNum === 0) {
      setFeedback({ type: 'error', message: 'Indique pelo menos o valor em dinheiro ou cartão.' });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    const payload = {
      id: editingId || undefined,
      day: Number(day),
      month: Number(month),
      year: Number(year),
      cash: cashNum,
      card: cardNum,
      notes: notes.trim(),
    };

    try {
      const res = await fetch('/api/revenue/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new Error('Erro ao guardar rendimento no servidor.');
      }

      const data = await res.json();
      setRevenues(data.revenues);
      localStorage.setItem('stock_manager_revenues_backup', JSON.stringify(data.revenues));

      setFeedback({
        type: 'success',
        message: editingId ? 'Rendimento atualizado com sucesso!' : 'Rendimento diário registado!',
      });

      if (onRevenueChange) onRevenueChange();

      // Reset form
      handleResetForm();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Erro ao guardar rendimento.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEdit = (item: DailyRevenue) => {
    setEditingId(item.id);
    setDay(item.day);
    setMonth(item.month);
    setYear(item.year);
    setCash(item.cash > 0 ? item.cash.toString() : '');
    setCard(item.card > 0 ? item.card.toString() : '');
    setNotes(item.notes || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Tem a certeza de que deseja eliminar este registo de rendimento?')) {
      return;
    }

    try {
      const res = await fetch('/api/revenue/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });

      if (res.ok) {
        const data = await res.json();
        setRevenues(data.revenues);
        localStorage.setItem('stock_manager_revenues_backup', JSON.stringify(data.revenues));
        setFeedback({ type: 'success', message: 'Registo eliminado com sucesso.' });
        if (onRevenueChange) onRevenueChange();
      }
    } catch (e) {
      setFeedback({ type: 'error', message: 'Erro ao eliminar registo.' });
    }
  };

  const handleResetForm = () => {
    setEditingId(null);
    setDay(now.getDate());
    setMonth(now.getMonth() + 1);
    setYear(now.getFullYear());
    setCash('');
    setCard('');
    setNotes('');
  };

  // Filtered revenues list
  const filteredRevenues = revenues
    .filter(r => (selectedMonthFilter === 'all' ? true : r.month === selectedMonthFilter))
    .sort((a, b) => {
      // Sort by Year desc, Month desc, Day desc
      if (a.year !== b.year) return b.year - a.year;
      if (a.month !== b.month) return b.month - a.month;
      return b.day - a.day;
    });

  // Calculate totals
  const totalCash = filteredRevenues.reduce((acc, r) => acc + (r.cash || 0), 0);
  const totalCard = filteredRevenues.reduce((acc, r) => acc + (r.card || 0), 0);
  const totalOverall = totalCash + totalCard;

  const totalCalculatedInput = (parseFloat(cash.replace(',', '.')) || 0) + (parseFloat(card.replace(',', '.')) || 0);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-emerald-900/60 via-slate-800 to-slate-900 border border-emerald-500/30 rounded-2xl p-4 sm:p-6 text-white shadow-lg">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-emerald-500/20 border border-emerald-500/40 rounded-xl text-emerald-400">
            <TrendingUp className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              Registo de Rendimentos Diários
            </h2>
            <p className="text-xs sm:text-sm text-slate-300">
              Insira o dia, mês e os valores recebidos em dinheiro e cartão.
            </p>
          </div>
        </div>
      </div>

      {/* Form Card */}
      <div className="bg-slate-800/90 border border-slate-700/80 rounded-2xl p-4 sm:p-6 text-white shadow-xl backdrop-blur-md">
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-700/80">
          <h3 className="text-base sm:text-lg font-semibold text-slate-100 flex items-center gap-2">
            <Calendar className="w-5 h-5 text-emerald-400" />
            <span>{editingId ? 'Editar Rendimento' : 'Novo Rendimento Diário'}</span>
          </h3>
          {editingId && (
            <button
              onClick={handleResetForm}
              className="text-xs text-slate-400 hover:text-slate-200 flex items-center gap-1 bg-slate-700 px-2.5 py-1 rounded-lg transition"
            >
              <X className="w-3.5 h-3.5" />
              Cancelar Edição
            </button>
          )}
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-xl mb-4 text-xs sm:text-sm flex items-center gap-2 font-medium ${
              feedback.type === 'success'
                ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border border-red-500/30 text-red-300'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          {/* Day, Month, Year Pickers */}
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Dia <span className="text-emerald-400">*</span>
              </label>
              <select
                value={day}
                onChange={e => setDay(Number(e.target.value))}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500 font-medium"
              >
                {Array.from({ length: 31 }, (_, i) => i + 1).map(d => (
                  <option key={d} value={d}>
                    Dia {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Mês <span className="text-emerald-400">*</span>
              </label>
              <select
                value={month}
                onChange={e => setMonth(Number(e.target.value))}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500 font-medium"
              >
                {MONTH_NAMES.map((mName, idx) => (
                  <option key={idx + 1} value={idx + 1}>
                    {mName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Ano</label>
              <select
                value={year}
                onChange={e => setYear(Number(e.target.value))}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500 font-medium"
              >
                <option value={2026}>2026</option>
                <option value={2025}>2025</option>
                <option value={2024}>2024</option>
              </select>
            </div>
          </div>

          {/* Cash & Card Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1.5">
                <Banknote className="w-4 h-4 text-emerald-400" />
                <span>Rendimento Dinheiro (€)</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={cash}
                  onChange={e => setCash(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-3 pr-8 py-2.5 text-base font-bold text-emerald-400 focus:outline-none focus:border-emerald-500 placeholder-slate-600"
                />
                <span className="absolute right-3 top-2.5 text-slate-400 font-bold">€</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-blue-400" />
                <span>Rendimento Cartão (€)</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={card}
                  onChange={e => setCard(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-3 pr-8 py-2.5 text-base font-bold text-blue-400 focus:outline-none focus:border-blue-500 placeholder-slate-600"
                />
                <span className="absolute right-3 top-2.5 text-slate-400 font-bold">€</span>
              </div>
            </div>
          </div>

          {/* Notes & Total Display */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Observações / Notas (opcional)
              </label>
              <input
                type="text"
                placeholder="Ex: Sábado movimentado, Evento especial"
                value={notes}
                onChange={e => setNotes(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500 placeholder-slate-500"
              />
            </div>

            <div className="bg-slate-900/80 border border-slate-700 p-2.5 rounded-xl text-center">
              <span className="text-[11px] text-slate-400 uppercase tracking-wider block">Total do Dia</span>
              <span className="text-lg font-black text-amber-400">
                {totalCalculatedInput.toFixed(2)} €
              </span>
            </div>
          </div>

          {/* Submit Button */}
          <div className="pt-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow-lg transition-all active:scale-[0.99] flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Plus className="w-5 h-5" />
              <span>{editingId ? 'Atualizar Rendimento' : 'Registar Rendimento Diário'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-slate-800/80 border border-emerald-500/20 rounded-xl p-4 flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-400 block font-medium">Total em Dinheiro</span>
            <span className="text-xl font-bold text-emerald-400">{totalCash.toFixed(2)} €</span>
          </div>
          <div className="p-2.5 bg-emerald-500/10 rounded-xl text-emerald-400">
            <Banknote className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-slate-800/80 border border-blue-500/20 rounded-xl p-4 flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-400 block font-medium">Total em Cartão</span>
            <span className="text-xl font-bold text-blue-400">{totalCard.toFixed(2)} €</span>
          </div>
          <div className="p-2.5 bg-blue-500/10 rounded-xl text-blue-400">
            <CreditCard className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-slate-800/80 border border-amber-500/20 rounded-xl p-4 flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-400 block font-medium">Total Geral</span>
            <span className="text-xl font-bold text-amber-400">{totalOverall.toFixed(2)} €</span>
          </div>
          <div className="p-2.5 bg-amber-500/10 rounded-xl text-amber-400">
            <Euro className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Revenues List Section */}
      <div className="bg-slate-800/90 border border-slate-700/80 rounded-2xl p-4 sm:p-6 text-white shadow-xl backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-700/80">
          <h3 className="text-base sm:text-lg font-semibold text-slate-100 flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-emerald-400" />
            <span>Histórico de Rendimentos</span>
            <span className="text-xs bg-slate-700 text-slate-300 px-2 py-0.5 rounded-full">
              {filteredRevenues.length} {filteredRevenues.length === 1 ? 'dia' : 'dias'}
            </span>
          </h3>

          {/* Month Filter */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400">Filtrar por Mês:</span>
            <select
              value={selectedMonthFilter}
              onChange={e =>
                setSelectedMonthFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-emerald-500"
            >
              <option value="all">Todos os Meses</option>
              {MONTH_NAMES.map((mName, idx) => (
                <option key={idx + 1} value={idx + 1}>
                  {mName}
                </option>
              ))}
            </select>
          </div>
        </div>

        {isLoading ? (
          <div className="py-12 text-center text-slate-400 text-sm">A carregar rendimentos...</div>
        ) : filteredRevenues.length === 0 ? (
          <div className="py-12 text-center text-slate-400 text-sm bg-slate-900/40 rounded-xl border border-slate-700/50">
            Nenhum rendimento registado para este período.
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredRevenues.map(item => {
              const itemTotal = (item.cash || 0) + (item.card || 0);
              const monthName = MONTH_NAMES[item.month - 1] || item.month;

              return (
                <div
                  key={item.id}
                  className="bg-slate-900/70 border border-slate-700/60 hover:border-slate-600 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 transition"
                >
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-slate-800 border border-slate-700 rounded-lg text-emerald-400 text-center min-w-[50px]">
                      <span className="block text-xs uppercase font-semibold text-slate-400">
                        {monthName.substring(0, 3)}
                      </span>
                      <span className="block text-base font-bold text-white">{item.day}</span>
                    </div>

                    <div>
                      <div className="font-semibold text-sm text-slate-100">
                        {item.day} de {monthName} de {item.year}
                      </div>
                      {item.notes && <p className="text-xs text-slate-400 mt-0.5">{item.notes}</p>}
                    </div>
                  </div>

                  <div className="flex items-center gap-4 flex-wrap">
                    <div className="flex items-center gap-3 text-xs">
                      <div className="text-right">
                        <span className="text-slate-400 block text-[10px]">Dinheiro</span>
                        <span className="font-semibold text-emerald-400">
                          {(item.cash || 0).toFixed(2)} €
                        </span>
                      </div>

                      <div className="text-right">
                        <span className="text-slate-400 block text-[10px]">Cartão</span>
                        <span className="font-semibold text-blue-400">
                          {(item.card || 0).toFixed(2)} €
                        </span>
                      </div>

                      <div className="text-right bg-slate-800/80 px-2.5 py-1 rounded-lg border border-slate-700">
                        <span className="text-slate-400 block text-[10px]">Total</span>
                        <span className="font-bold text-amber-400">{itemTotal.toFixed(2)} €</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleEdit(item)}
                        className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition"
                        title="Editar"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(item.id)}
                        className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-slate-800 rounded-lg transition"
                        title="Eliminar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
