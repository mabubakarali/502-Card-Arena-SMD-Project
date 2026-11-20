import AsyncStorage from '@react-native-async-storage/async-storage';

const API_KEY = process.env.EXPO_PUBLIC_FIREBASE_API_KEY || '';
const DATABASE_URL = (process.env.EXPO_PUBLIC_FIREBASE_DATABASE_URL || '').replace(/\/$/, '');
const AUTH_KEY = '502-firebase-anonymous-auth';

export const firebaseHistoryEnabled = Boolean(API_KEY && DATABASE_URL);

async function identityToken() {
  if (!firebaseHistoryEnabled) throw new Error('Firebase history is not configured.');
  const saved = await AsyncStorage.getItem(AUTH_KEY);
  if (saved) {
    const session = JSON.parse(saved);
    if (session.expiresAt > Date.now() + 60_000) return session;
    if (session.refreshToken) {
      try {
        const response = await fetch(`https://securetoken.googleapis.com/v1/token?key=${API_KEY}`, {
          method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(session.refreshToken)}`,
        });
        if (response.ok) {
          const token = await response.json();
          const renewed = { ...session, idToken: token.id_token, refreshToken: token.refresh_token, expiresAt: Date.now() + Number(token.expires_in) * 1000 };
          await AsyncStorage.setItem(AUTH_KEY, JSON.stringify(renewed));
          return renewed;
        }
      } catch { /* Reauthenticate anonymously below if refresh is unavailable. */ }
    }
  }
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${API_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message || 'Firebase anonymous sign-in failed.');
  const session = { uid: result.localId, idToken: result.idToken, refreshToken: result.refreshToken, expiresAt: Date.now() + Number(result.expiresIn) * 1000 };
  await AsyncStorage.setItem(AUTH_KEY, JSON.stringify(session));
  return session;
}

export async function saveFirebaseResult(entry) {
  if (!firebaseHistoryEnabled) return false;
  const session = await identityToken();
  const response = await fetch(`${DATABASE_URL}/users/${session.uid}/games.json?auth=${encodeURIComponent(session.idToken)}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(entry),
  });
  if (!response.ok) throw new Error(`Firebase history save failed (${response.status}).`);
  return true;
}

export async function loadFirebaseHistory() {
  if (!firebaseHistoryEnabled) return [];
  const session = await identityToken();
  const response = await fetch(`${DATABASE_URL}/users/${session.uid}/games.json?auth=${encodeURIComponent(session.idToken)}`);
  if (!response.ok) throw new Error(`Firebase history load failed (${response.status}).`);
  const records = await response.json();
  if (!records || typeof records !== 'object') return [];
  return Object.entries(records).map(([key, entry]) => ({ ...entry, id: entry.id || key }))
    .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 40);
}
