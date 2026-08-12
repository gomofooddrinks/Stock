import { Product, DailyRevenue } from '../types';

export interface SheetInfo {
  id: string;
  title: string;
  url: string;
  lastSyncedAt?: string;
}

export const SPREADSHEET_ID_STORAGE_KEY = 'google_sheet_stock_id';

const handleApiResponseError = async (response: Response, defaultMsg: string) => {
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    const errMsg = err.error?.message || defaultMsg;
    if (
      response.status === 401 ||
      err.error?.status === 'UNAUTHENTICATED' ||
      errMsg.toLowerCase().includes('authentication') ||
      errMsg.toLowerCase().includes('credential') ||
      errMsg.toLowerCase().includes('token') ||
      errMsg.toLowerCase().includes('oauth')
    ) {
      throw new Error(`TOKEN_EXPIRED: ${errMsg}`);
    }
    throw new Error(errMsg);
  }
};

/**
 * Gets the stored spreadsheet ID from local storage or server config
 */
export const getStoredSpreadsheetId = (): string | null => {
  return localStorage.getItem(SPREADSHEET_ID_STORAGE_KEY);
};

export const setStoredSpreadsheetId = (id: string | null) => {
  if (id) {
    localStorage.setItem(SPREADSHEET_ID_STORAGE_KEY, id);
  } else {
    localStorage.removeItem(SPREADSHEET_ID_STORAGE_KEY);
  }
};

export const shareSpreadsheetWithUser = async (
  accessToken: string,
  spreadsheetId: string,
  email = 'gomo.food.drinks@gmail.com'
): Promise<void> => {
  try {
    await fetch(`https://www.googleapis.com/drive/v3/files/${spreadsheetId}/permissions?sendNotificationEmail=false`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'writer',
        type: 'user',
        emailAddress: email,
      }),
    });
  } catch (e) {
    console.warn('Permissão de partilha individual:', e);
  }

  try {
    await fetch(`https://www.googleapis.com/drive/v3/files/${spreadsheetId}/permissions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'writer',
        type: 'anyone',
      }),
    });
  } catch (e) {
    console.warn('Permissão de partilha pública:', e);
  }
};

/**
 * Create a new spreadsheet in user's Google Drive with 'Stock Geral' and 'Rendimentos' sheets
 */
export const createStockSpreadsheet = async (
  accessToken: string,
  title = 'Gestão de Stock e Rendimentos'
): Promise<SheetInfo> => {
  const response = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title,
      },
      sheets: [
        {
          properties: {
            title: 'Stock Geral',
            gridProperties: {
              frozenRowCount: 1,
            },
          },
        },
        {
          properties: {
            title: 'Rendimentos',
            gridProperties: {
              frozenRowCount: 1,
            },
          },
        },
      ],
    }),
  });

  if (!response.ok) {
    await handleApiResponseError(response, 'Erro ao criar folha do Google Sheets.');
  }

  const data = await response.json();
  const spreadsheetId = data.spreadsheetId;
  const url = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;

  setStoredSpreadsheetId(spreadsheetId);

  // Auto share with gomo.food.drinks@gmail.com
  await shareSpreadsheetWithUser(accessToken, spreadsheetId, 'gomo.food.drinks@gmail.com');

  return {
    id: spreadsheetId,
    title: data.properties?.title || title,
    url,
  };
};

/**
 * Fetch spreadsheet metadata to check if valid and access granted
 */
export const fetchSpreadsheetDetails = async (
  accessToken: string,
  spreadsheetId: string
): Promise<SheetInfo> => {
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    await handleApiResponseError(response, 'Folha não encontrada ou sem permissões de acesso.');
  }

  // Ensure file permissions are configured
  shareSpreadsheetWithUser(accessToken, spreadsheetId, 'gomo.food.drinks@gmail.com');

  const data = await response.json();
  return {
    id: spreadsheetId,
    title: data.properties?.title || 'Folha de Stock',
    url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
  };
};

/**
 * Ensures 'Stock Geral' and 'Rendimentos' tabs exist on the spreadsheet.
 */
export const ensureSheetsTabsExist = async (
  accessToken: string,
  spreadsheetId: string
): Promise<void> => {
  try {
    const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return;

    const data = await response.json();
    const sheets = data.sheets || [];

    const hasStockGeral = sheets.some((s: any) => s.properties?.title === 'Stock Geral');
    const hasRendimentos = sheets.some((s: any) => s.properties?.title === 'Rendimentos');

    const requests: any[] = [];

    if (!hasStockGeral && sheets.length > 0) {
      // Rename first sheet (Sheet1 / Página1) to 'Stock Geral' if 'Stock Geral' doesn't exist
      const firstSheetId = sheets[0].properties?.sheetId ?? 0;
      requests.push({
        updateSheetProperties: {
          properties: {
            sheetId: firstSheetId,
            title: 'Stock Geral',
            gridProperties: { frozenRowCount: 1 },
          },
          fields: 'title,gridProperties.frozenRowCount',
        },
      });
    }

    if (!hasRendimentos) {
      requests.push({
        addSheet: {
          properties: {
            title: 'Rendimentos',
            gridProperties: { frozenRowCount: 1 },
          },
        },
      });
    }

    if (requests.length > 0) {
      await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ requests }),
      });
    }
  } catch (err) {
    console.warn('Error in ensureSheetsTabsExist:', err);
  }
};

/**
 * Sync all products and stocks (Roulote + Casa) to the Google Sheet
 */
export const syncProductsToSheet = async (
  accessToken: string,
  spreadsheetId: string,
  rouloteProducts: Product[],
  casaProducts: Product[]
): Promise<{ success: boolean; timestamp: string }> => {
  await ensureSheetsTabsExist(accessToken, spreadsheetId);

  const headers = [
    'ID',
    'Nome do Produto',
    'Categoria',
    'Stock Roulote',
    'Stock Casa',
    'Unidade',
    'Ativo',
    'Última Atualização',
  ];

  // Map products ensuring all unique product IDs are included
  const allProductIds = new Set<string>();
  rouloteProducts.forEach(p => allProductIds.add(p.id));
  casaProducts.forEach(p => allProductIds.add(p.id));

  const rows: (string | number)[][] = [headers];

  const nowFormatted = new Date().toLocaleString('pt-PT');

  allProductIds.forEach(id => {
    const rProd = rouloteProducts.find(p => p.id === id);
    const cProd = casaProducts.find(p => p.id === id);
    const prod = rProd || cProd;

    if (prod) {
      const rouloteStock = rProd ? (typeof rProd.stock === 'number' ? rProd.stock : Number(rProd.stock) || 0) : 0;
      const casaStock = cProd ? (typeof cProd.stock === 'number' ? cProd.stock : Number(cProd.stock) || 0) : 0;
      const categoryLabel = prod.category || 'geral';
      const unitLabel = prod.unitType === 'ml' ? 'ml' : prod.unitType === 'bars' ? 'barras' : 'unidades';

      rows.push([
        prod.id,
        prod.name,
        categoryLabel,
        rouloteStock,
        casaStock,
        unitLabel,
        prod.active !== false ? 'Sim' : 'Não',
        nowFormatted,
      ]);
    }
  });

  // Clear range first to remove stale rows
  try {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent('Stock Geral!A1:H1000')}:clear`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch (e) {
    console.warn('Could not clear Stock Geral range before update:', e);
  }

  // Write values to Stock Geral tab
  const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent('Stock Geral!A1:H1000')}?valueInputOption=USER_ENTERED`;

  const response = await fetch(updateUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      values: rows,
    }),
  });

  if (!response.ok) {
    await handleApiResponseError(response, 'Erro ao guardar dados no Google Sheets.');
  }

  return { success: true, timestamp: nowFormatted };
};

/**
 * Fetch products and stocks from Google Sheet
 */
export const fetchProductsFromSheet = async (
  accessToken: string,
  spreadsheetId: string
): Promise<{ rouloteProducts: Partial<Product>[]; casaProducts: Partial<Product>[] }> => {
  const range = 'A2:H150';
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    await handleApiResponseError(response, 'Erro ao carregar dados do Google Sheets.');
  }

  const data = await response.json();
  const rows = data.values || [];

  const rouloteProducts: Partial<Product>[] = [];
  const casaProducts: Partial<Product>[] = [];

  rows.forEach((row: any[]) => {
    const id = row[0];
    const name = row[1];
    const category = row[2];
    const rStock = parseFloat(row[3]) || 0;
    const cStock = parseFloat(row[4]) || 0;
    const unitType = row[5] === 'ml' ? 'ml' : row[5] === 'barras' ? 'bars' : 'unit';
    const active = row[6] === 'Sim';

    if (id && name) {
      rouloteProducts.push({
        id,
        name,
        category,
        stock: rStock,
        unitType,
        active,
      });
      casaProducts.push({
        id,
        name,
        category,
        stock: cStock,
        unitType,
        active,
      });
    }
  });

  return { rouloteProducts, casaProducts };
};

/**
 * Sync all daily revenues to the Google Sheet 'Rendimentos' tab
 */
export const syncRevenuesToSheet = async (
  accessToken: string,
  spreadsheetId: string,
  revenues: DailyRevenue[]
): Promise<{ success: boolean; timestamp: string }> => {
  await ensureSheetsTabsExist(accessToken, spreadsheetId);

  const headers = [
    'ID',
    'Dia',
    'Mês',
    'Ano',
    'Dinheiro (€)',
    'Cartão (€)',
    'Total (€)',
    'Notas / Observações',
    'Registado em',
  ];

  const nowFormatted = new Date().toLocaleString('pt-PT');

  // Sort revenues by Year desc, Month desc, Day desc
  const sortedRevenues = [...revenues].sort((a, b) => {
    if (a.year !== b.year) return b.year - a.year;
    if (a.month !== b.month) return b.month - a.month;
    return b.day - a.day;
  });

  const rows: (string | number)[][] = [headers];

  sortedRevenues.forEach(r => {
    const cash = Number(r.cash) || 0;
    const card = Number(r.card) || 0;
    const total = cash + card;

    rows.push([
      r.id,
      r.day,
      r.month,
      r.year,
      cash,
      card,
      total,
      r.notes || '',
      r.createdAt ? new Date(r.createdAt).toLocaleString('pt-PT') : nowFormatted,
    ]);
  });

  // Clear range first to remove stale rows
  try {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent('Rendimentos!A1:I1000')}:clear`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch (e) {
    console.warn('Could not clear Rendimentos range before update:', e);
  }

  const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent('Rendimentos!A1:I1000')}?valueInputOption=USER_ENTERED`;

  const response = await fetch(updateUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      values: rows,
    }),
  });

  if (!response.ok) {
    await handleApiResponseError(response, 'Erro ao sincronizar rendimentos com o Google Sheets.');
  }

  // Format header row for Rendimentos
  try {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            repeatCell: {
              range: {
                sheetId: 1, // Optional sheet ID or range
                startRowIndex: 0,
                endRowIndex: 1,
              },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.02, green: 0.55, blue: 0.35 },
                  textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
                  horizontalAlignment: 'CENTER',
                },
              },
              fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment)',
            },
          },
        ],
      }),
    });
  } catch (e) {
    // Ignore formatting error
  }

  return { success: true, timestamp: nowFormatted };
};

