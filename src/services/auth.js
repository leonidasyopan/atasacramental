import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  reauthenticateWithPopup,
  reauthenticateWithCredential,
  EmailAuthProvider,
  sendEmailVerification,
} from 'firebase/auth';
import { auth } from '../config/firebase';

export function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  return signInWithPopup(auth, provider);
}

export function signInWithEmail(email, password) {
  return signInWithEmailAndPassword(auth, email, password);
}

export function registerWithEmail(email, password) {
  return createUserWithEmailAndPassword(auth, email, password);
}

export function resetPassword(email) {
  return sendPasswordResetEmail(auth, email);
}

export function signOutUser() {
  return signOut(auth);
}

export async function reauthenticateForMcp(password = '') {
  const user = auth.currentUser;
  if (!user) throw new Error('Entre novamente na sua conta.');
  if (user.providerData.some(provider => provider.providerId === 'google.com')) {
    await reauthenticateWithPopup(user, new GoogleAuthProvider());
  } else {
    if (!password) throw new Error('Informe sua senha para confirmar o login.');
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  }
  await user.reload();
  await user.getIdToken(true);
}

export async function sendMcpVerificationEmail() {
  if (!auth.currentUser) throw new Error('Entre novamente na sua conta.');
  await sendEmailVerification(auth.currentUser);
}

const ERRORS_PT = {
  'auth/invalid-email': 'E-mail inválido.',
  'auth/user-disabled': 'Esta conta foi desativada.',
  'auth/user-not-found': 'Nenhuma conta encontrada com este e-mail.',
  'auth/wrong-password': 'Senha incorreta.',
  'auth/invalid-credential': 'E-mail ou senha incorretos.',
  'auth/email-already-in-use': 'Este e-mail já está cadastrado. Tente fazer login.',
  'auth/weak-password': 'A senha deve ter pelo menos 6 caracteres.',
  'auth/too-many-requests': 'Muitas tentativas. Aguarde alguns minutos.',
  'auth/network-request-failed': 'Erro de rede. Verifique sua conexão.',
  'auth/popup-blocked': 'Pop-up bloqueado. Permita pop-ups para este site.',
  'auth/popup-closed-by-user': '',
  'auth/cancelled-popup-request': '',
};

export function translateAuthError(code) {
  if (code in ERRORS_PT) return ERRORS_PT[code];
  return 'Erro de autenticação. Tente novamente.';
}
