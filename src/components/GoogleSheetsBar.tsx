import React, { useState, useEffect } from 'react';
import { User } from 'firebase/auth';
import { FileSpreadsheet, ExternalLink, RefreshCw, CheckCircle2, AlertCircle } from 'lucide-react';
import { googleSignIn, initAuth, setAccessToken } from '../utils/firebase';
import {
  createStockSpreadsheet,
  fetchSpreadsheetDetails,
  getStoredSpreadsheetId,
  setStoredSpreadsheetId,
  syncProductsToSheet,
  syncRevenuesToSheet,
  SheetInfo
} from '../utils/googleSheets';
import { Product } from '../types';

interface GoogleSheetsBarProps {
  rouloteProducts: Product[];
  casaProducts: Product[];
  autoSyncTrigger?: number;
}

export const GoogleSheetsBar: React.FC<GoogleSheetsBarProps> = ({
  rouloteProducts,
  casaProducts,
  autoSyncTrigger
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  const [sheetInfo, setSheetInfo] = useState<SheetInfo | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{ type: 'success' | 'error' | 'info'; text: string; sheetUrl?: string } | null>(null);
  const [lastSynced, setLastSynced] = useState<string | null>(localStorage.getItem('google_sheets_last_synced') || null);

  // Auto-clear notification status after 5s
  useEffect(() => {
    if (syncStatus) {
      const timer = setTimeout(() => setSyncStatus(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [syncStatus]);

  // Auth initialization
  useEffect(() => {
    const unsubscribe = initAuth(
      async (u, t) => {
        setUser(u);
        setToken(t);
        setIsAuthLoading(false);
      },
      () => {
        setUser(null);
        setToken(null);
        setIsAuthLoading(false);
      }
    );
    return () => unsubscribe();
  }, []);

  // Check stored sheet ID
  useEffect(() => {
    if (user && token) {
      const storedId = getStoredSpreadsheetId();
      if (storedId) {
        fetchSpreadsheetDetails(token, storedId)
          .then(info => {
            setSheetInfo(info);
          })
          .catch(err => {
            console.warn('Folha anterior não encontrada:', err);
            setSheetInfo(null);
          });
      }
    } else {
      setSheetInfo(null);
    }
  }, [user, token]);

  // Background auto-sync when stock or revenue changes on site
  useEffect(() => {
    if (autoSyncTrigger && autoSyncTrigger > 0) {
      const activeToken = token || localStorage.getItem('google_sheets_access_token_backup');
      const storedSheetId = sheetInfo?.id || getStoredSpreadsheetId();

      if (activeToken && storedSheetId) {
        // Fetch fresh full stock from backend to guarantee latest accurate data
        fetch('/api/stock/all')
          .then(res => res.json())
          .then(async data => {
            const rProds = (data.roulote && Array.isArray(data.roulote)) ? data.roulote : rouloteProducts;
            const cProds = (data.casa && Array.isArray(data.casa)) ? data.casa : casaProducts;

            const res = await syncProductsToSheet(activeToken, storedSheetId, rProds, cProds);
            setLastSynced(res.timestamp);
            localStorage.setItem('google_sheets_last_synced', res.timestamp);

            // Also sync revenues
            try {
              const revRes = await fetch('/api/revenue');
              if (revRes.ok) {
                const revData = await revRes.json();
                if (revData.revenues) {
                  await syncRevenuesToSheet(activeToken, storedSheetId, revData.revenues);
                }
              }
            } catch (e) {
              console.warn('Auto sync revenues failed:', e);
            }

            setSyncStatus({ type: 'success', text: 'Folha do Google Sheets atualizada automaticamente!' });
          })
          .catch(err => {
            console.error('Auto sync failed:', err);
            setSyncStatus({
              type: 'info',
              text: 'Sincronização automática pendente. Clique em "Sincronizar com Google Sheets" para atualizar os dados no Google.',
            });
          });
      }
    }
  }, [autoSyncTrigger]);

  const handleOpenSheets = async () => {
    setIsProcessing(true);
    setSyncStatus(null);

    const runSyncProcess = async (currentToken: string | null, currentUser: any) => {
      let activeToken = currentToken;
      let activeUser = currentUser;

      // 1. Sign in if no token available
      if (!activeToken || !activeUser) {
        const authRes = await googleSignIn();
        if (!authRes) {
          throw new Error('Autenticação necessária para aceder ao Google Sheets.');
        }
        activeUser = authRes.user;
        activeToken = authRes.accessToken;
        setUser(activeUser);
        setToken(activeToken);
      }

      // 2. Get or create sheet
      let currentSheet = sheetInfo;
      if (!currentSheet) {
        const storedId = getStoredSpreadsheetId();
        if (storedId) {
          try {
            currentSheet = await fetchSpreadsheetDetails(activeToken, storedId);
          } catch (e: any) {
            if (e?.message?.includes('TOKEN_EXPIRED') || e?.message?.includes('authentication')) {
              throw e;
            }
            currentSheet = null;
          }
        }
      }

      if (!currentSheet) {
        // Create new sheet in user's Google Drive
        currentSheet = await createStockSpreadsheet(activeToken, 'Gestão de Stock e Rendimentos');
        setStoredSpreadsheetId(currentSheet.id);
        setSheetInfo(currentSheet);
      } else {
        setStoredSpreadsheetId(currentSheet.id);
      }

      // Fetch fresh full stock from backend before sync
      let rProds = rouloteProducts;
      let cProds = casaProducts;
      try {
        const stockRes = await fetch('/api/stock/all');
        if (stockRes.ok) {
          const stockData = await stockRes.json();
          if (stockData.roulote && Array.isArray(stockData.roulote)) rProds = stockData.roulote;
          if (stockData.casa && Array.isArray(stockData.casa)) cProds = stockData.casa;
        }
      } catch (e) {
        console.warn('Could not fetch latest stock before sheet sync:', e);
      }

      // 3. Sync current stock data & revenues
      const syncRes = await syncProductsToSheet(activeToken, currentSheet.id, rProds, cProds);

      try {
        const revRes = await fetch('/api/revenue');
        if (revRes.ok) {
          const revData = await revRes.json();
          if (revData.revenues) {
            await syncRevenuesToSheet(activeToken, currentSheet.id, revData.revenues);
          }
        }
      } catch (e) {
        console.warn('Sync revenues failed:', e);
      }

      setLastSynced(syncRes.timestamp);
      localStorage.setItem('google_sheets_last_synced', syncRes.timestamp);

      // 4. Try opening Google Sheet
      window.open(currentSheet.url, '_blank', 'noopener,noreferrer');

      setSyncStatus({ 
        type: 'success', 
        text: 'Folha do Google Sheets sincronizada com sucesso!',
        sheetUrl: currentSheet.url
      });
    };

    try {
      try {
        await runSyncProcess(token, user);
      } catch (err: any) {
        if (
          err?.message?.includes('TOKEN_EXPIRED') ||
          err?.message?.includes('invalid authentication credentials') ||
          err?.message?.includes('401') ||
          err?.message?.includes('UNAUTHENTICATED')
        ) {
          console.warn('Token de acesso expirado detetado, renovando sessão...');
          setAccessToken(null);
          setToken(null);
          setUser(null);
          
          const freshAuth = await googleSignIn();
          if (!freshAuth?.accessToken) {
            throw new Error('Não foi possível renovar a sessão do Google.');
          }
          setUser(freshAuth.user);
          setToken(freshAuth.accessToken);
          await runSyncProcess(freshAuth.accessToken, freshAuth.user);
        } else {
          throw err;
        }
      }
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user' || err?.message?.includes('popup-closed-by-user')) {
        setSyncStatus({ type: 'info', text: 'Autenticação cancelada.' });
      } else {
        console.error('Error opening sheets:', err);
        const cleanMsg = err.message?.replace('TOKEN_EXPIRED: ', '') || 'Erro ao abrir a folha do Google Sheets.';
        setSyncStatus({ type: 'error', text: cleanMsg });
      }
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="bg-slate-800/90 border border-slate-700/80 rounded-xl p-3.5 mb-4 text-white shadow-md backdrop-blur-md flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        <div className="p-2 bg-emerald-500/10 border border-emerald-500/20 rounded-lg text-emerald-400">
          <FileSpreadsheet className="w-5 h-5" />
        </div>
        <div>
          <div className="flex items-center gap-2 font-medium text-sm text-slate-100">
            <span>Google Sheets</span>
            {sheetInfo && (
              <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                Sincronizado
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Conta: <span className="text-slate-300 font-medium">{user?.email || 'gomo.food.drinks@gmail.com'}</span>
            {lastSynced ? ` • Última sincronização: ${lastSynced}` : ' • Guarda e sincroniza stock e rendimentos'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={handleOpenSheets}
          disabled={isProcessing || isAuthLoading}
          className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs sm:text-sm font-semibold transition-all shadow-md hover:shadow-lg disabled:opacity-50 active:scale-95"
        >
          {isProcessing ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : (
            <ExternalLink className="w-4 h-4" />
          )}
          <span>Ver Google Sheets</span>
        </button>
      </div>

      {syncStatus && (
        <div className="w-full pt-1 text-xs flex items-center justify-between gap-2">
          <span
            className={`flex items-center gap-1.5 font-medium ${
              syncStatus.type === 'error'
                ? 'text-red-400'
                : syncStatus.type === 'success'
                ? 'text-emerald-400'
                : 'text-blue-300'
            }`}
          >
            {syncStatus.type === 'error' ? (
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            )}
            {syncStatus.text}
          </span>
          {syncStatus.sheetUrl && (
            <a
              href={syncStatus.sheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-emerald-300 hover:text-emerald-200 font-semibold"
            >
              Abrir Folha ↗
            </a>
          )}
        </div>
      )}
    </div>
  );
};
