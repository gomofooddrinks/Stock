import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  signOut,
  User
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

const provider = new GoogleAuthProvider();
provider.addScope('https://www.googleapis.com/auth/spreadsheets');
provider.addScope('https://www.googleapis.com/auth/drive.file');
provider.setCustomParameters({
  prompt: 'select_account',
  login_hint: 'gomo.food.drinks@gmail.com',
});

const defaultClientId = (firebaseConfig as any).oAuthClientId || '';
let isSigningIn = false;
let cachedAccessToken: string | null = localStorage.getItem('google_sheets_access_token_backup') || null;
let cachedUser: any = null;
let cachedClientId: string | null = defaultClientId || null;
let clientIdPromise: Promise<string> | null = null;

export const prefetchClientId = (): Promise<string> => {
  if (cachedClientId && cachedClientId !== '1234') return Promise.resolve(cachedClientId);
  if (!clientIdPromise) {
    clientIdPromise = fetch('/api/auth/client-id')
      .then((res) => res.json())
      .then((data) => {
        if (data.clientId && data.clientId !== '1234') {
          cachedClientId = data.clientId;
        } else {
          cachedClientId = defaultClientId;
        }
        return cachedClientId || defaultClientId;
      })
      .catch((err) => {
        console.warn('Falha ao obter client ID:', err);
        cachedClientId = defaultClientId;
        return defaultClientId;
      });
  }
  return clientIdPromise;
};

export const loadGsiScript = (): Promise<void> => {
  return new Promise((resolve, reject) => {
    if (typeof window !== 'undefined' && (window as any).google?.accounts?.oauth2) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = (err) => reject(err);
    document.head.appendChild(script);
  });
};

// Eagerly preload client ID and GSI script on module load
prefetchClientId();
loadGsiScript();

export const getClientIdSync = (): string => {
  if (cachedClientId && cachedClientId !== '1234') {
    return cachedClientId;
  }
  return defaultClientId;
};

export const requestGisToken = async (): Promise<{ user: any; accessToken: string }> => {
  if (typeof window === 'undefined') {
    throw new Error('O ambiente de browser é necessário para autenticação.');
  }

  if (!(window as any).google?.accounts?.oauth2) {
    await loadGsiScript();
  }

  let clientId = getClientIdSync();
  if (!clientId) {
    clientId = await prefetchClientId();
  }
  if (!clientId) {
    throw new Error('ID do cliente OAuth do Google não configurado.');
  }

  return new Promise((resolve, reject) => {
    try {
      const client = (window as any).google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope:
          'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email',
        hint: 'gomo.food.drinks@gmail.com',
        callback: async (response: any) => {
          if (response.error) {
            reject(new Error(response.error_description || response.error));
            return;
          }
          const accessToken = response.access_token;
          if (!accessToken) {
            reject(new Error('Nenhum token de acesso retornado pelo Google.'));
            return;
          }

          let userInfo: any = { displayName: 'Utilizador Google', email: '', photoURL: '' };
          try {
            const uRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
              headers: { Authorization: `Bearer ${accessToken}` },
            });
            if (uRes.ok) {
              const uData = await uRes.json();
              userInfo = {
                displayName: uData.name || uData.given_name || 'Utilizador Google',
                email: uData.email || '',
                photoURL: uData.picture || '',
              };
            }
          } catch (e) {
            console.warn('Erro ao carregar perfil do utilizador Google:', e);
          }

          cachedAccessToken = accessToken;
          cachedUser = userInfo;
          localStorage.setItem('google_sheets_access_token_backup', accessToken);
          localStorage.setItem('google_sheets_token_timestamp', Date.now().toString());
          localStorage.setItem('google_sheets_user_backup', JSON.stringify(userInfo));

          resolve({ user: userInfo, accessToken });
        },
        error_callback: (err: any) => {
          reject(err);
        },
      });

      client.requestAccessToken({ prompt: 'consent', hint: 'gomo.food.drinks@gmail.com' });
    } catch (err) {
      reject(err);
    }
  });
};

export const initAuth = (
  onAuthSuccess?: (user: User | any, token: string) => void,
  onAuthFailure?: () => void
) => {
  // Check backup user/token in localStorage and verify freshness (Google tokens expire in 1h)
  const savedToken = localStorage.getItem('google_sheets_access_token_backup');
  const savedTimestamp = localStorage.getItem('google_sheets_token_timestamp');
  const savedUserStr = localStorage.getItem('google_sheets_user_backup');

  const isExpired = savedTimestamp ? (Date.now() - parseInt(savedTimestamp, 10)) > 50 * 60 * 1000 : false;

  if (savedToken && !isExpired) {
    cachedAccessToken = savedToken;
    if (savedUserStr) {
      try {
        cachedUser = JSON.parse(savedUserStr);
      } catch (e) {}
    }
    if (onAuthSuccess) {
      onAuthSuccess(cachedUser || { displayName: 'Utilizador Google' }, savedToken);
    }
  } else if (savedToken && isExpired) {
    localStorage.removeItem('google_sheets_access_token_backup');
    localStorage.removeItem('google_sheets_token_timestamp');
    cachedAccessToken = null;
  }

  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        if (onAuthFailure && !savedToken) onAuthFailure();
      }
    } else {
      if (!savedToken) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    }
  });
};

export const googleSignIn = async (): Promise<{ user: User | any; accessToken: string } | null> => {
  isSigningIn = true;
  try {
    // 1. Try Google Identity Services (GIS) first using pre-fetched OAuth Client ID synchronously
    let clientId = getClientIdSync();
    if (!clientId) {
      clientId = await prefetchClientId();
    }

    if (clientId) {
      try {
        return await requestGisToken();
      } catch (gisErr: any) {
        console.warn('Tentativa GIS falhou, tentando Firebase auth popup:', gisErr);
        if (gisErr?.message?.includes('popup') || gisErr?.error === 'popup_blocked_by_browser') {
          throw new Error('Pop-up bloqueado pelo navegador. Por favor, desative o bloqueador de pop-ups e tente novamente.');
        }
      }
    }

    // 2. Fallback to Firebase popup sign-in
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Não foi possível obter o token de acesso do Google.');
    }

    cachedAccessToken = credential.accessToken;
    localStorage.setItem('google_sheets_access_token_backup', cachedAccessToken);
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error: any) {
    if (error?.code === 'auth/unauthorized-domain') {
      console.warn('Firebase unauthorized-domain, tentando GIS novamente como recuperação final...');
      try {
        return await requestGisToken();
      } catch (finalGisErr: any) {
        console.error('Erro no login via GIS:', finalGisErr);
        throw new Error('Não foi possível autenticar com o Google. Por favor, verifique as permissões.');
      }
    }
    if (error?.code === 'auth/popup-blocked' || error?.message?.includes('popup-blocked')) {
      throw new Error('A janela de autenticação foi bloqueada pelo navegador. Por favor, permita pop-ups para este site e tente novamente.');
    }
    if (error?.code !== 'auth/popup-closed-by-user') {
      console.error('Erro no login do Google:', error);
    }
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const setAccessToken = (token: string | null) => {
  cachedAccessToken = token;
  if (token) {
    localStorage.setItem('google_sheets_access_token_backup', token);
    localStorage.setItem('google_sheets_token_timestamp', Date.now().toString());
  } else {
    localStorage.removeItem('google_sheets_access_token_backup');
    localStorage.removeItem('google_sheets_token_timestamp');
  }
};

export const logout = async () => {
  try {
    await signOut(auth);
  } catch (e) {}
  cachedAccessToken = null;
  cachedUser = null;
  localStorage.removeItem('google_sheets_access_token_backup');
  localStorage.removeItem('google_sheets_user_backup');
};

