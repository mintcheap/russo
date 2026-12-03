// Account sign-in and progress sync with Firebase (Auth + Firestore).
// Progress lives in Firestore at users/{uid} as a JSON string; app.html merges it with the local copy (window.AZ).
const V = "10.12.2";
const state = window.AZSYNC = { available: false, reason: "A carregar…", user: null, status: "", error: "", info: "" };
const refresh = () => window.AZ && window.AZ.refresh();

const MESSAGES = {
  "auth/invalid-credential": "Email ou palavra-passe errados.",
  "auth/wrong-password": "Email ou palavra-passe errados.",
  "auth/user-not-found": "Não existe conta com este email. Usa «Criar conta».",
  "auth/email-already-in-use": "Já existe uma conta com este email. Usa «Entrar».",
  "auth/weak-password": "A palavra-passe precisa de pelo menos 6 caracteres.",
  "auth/invalid-email": "Esse email não parece válido.",
  "auth/missing-password": "Escreve a palavra-passe.",
  "auth/too-many-requests": "Demasiadas tentativas. Espera um pouco e tenta outra vez.",
  "auth/network-request-failed": "Sem ligação à internet. Tenta outra vez quando estiveres online.",
  "auth/popup-closed-by-user": "A janela do Google foi fechada antes de terminar.",
  "auth/unauthorized-domain": "Este endereço não está autorizado no Firebase (Authentication → Settings → Authorized domains).",
  "auth/operation-not-allowed": "Este método de entrada não está ativo no Firebase (Authentication → Sign-in method).",
};
const msg = e => MESSAGES[e && e.code] || (/api-key/.test((e && e.code) || "") ? "As definições do Firebase (firebase-config.js) estão erradas." : null) || `Não foi possível entrar (${(e && e.code) || "erro"}).`;

async function start() {
  let config;
  try { config = (await import("./firebase-config.js")).default; } catch (e) { config = null; }
  if (!config) { state.reason = "A sincronização entre dispositivos ainda não está configurada."; refresh(); return; }
  let app, auth, db, A, F;
  try {
    [{ initializeApp: app }, A, F] = await Promise.all([
      import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`),
      import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`),
    ]);
    const fb = app(config);
    auth = A.getAuth(fb);
    db = F.getFirestore(fb);
  } catch (e) {
    state.reason = "Sem internet: a conta fica disponível quando voltares a estar online. O progresso continua guardado neste dispositivo.";
    refresh(); return;
  }
  state.available = true;
  A.getRedirectResult(auth).catch(e => { state.error = msg(e); refresh(); });

  let unsub = null, timer = null, lastPushed = "";
  const ref = () => F.doc(db, "users", state.user.uid);
  async function push() {
    if (!state.user || !window.AZ) return;
    const p = JSON.stringify(window.AZ.state);
    if (p === lastPushed) return;
    lastPushed = p;
    try {
      await F.setDoc(ref(), { p, updated: window.AZ.state.updated || 0, at: F.serverTimestamp() });
      state.status = "Sincronizado.";
    } catch (e) { lastPushed = ""; state.status = "Ainda não sincronizado (sem internet?). Tenta-se de novo automaticamente."; }
    refresh();
  }
  state.schedule = () => { clearTimeout(timer); timer = setTimeout(push, 1500); };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") { clearTimeout(timer); push(); } });
  window.addEventListener("online", () => state.schedule());

  A.onAuthStateChanged(auth, user => {
    if (unsub) { unsub(); unsub = null; }
    state.user = user ? { uid: user.uid, email: user.email } : null;
    state.error = ""; state.info = ""; lastPushed = "";
    if (user) {
      state.status = "A sincronizar…";
      unsub = F.onSnapshot(ref(), snap => {
        if (snap.metadata.hasPendingWrites) return;
        if (snap.exists()) {
          try { window.AZ && window.AZ.applyRemote(JSON.parse(snap.data().p)); } catch (e) {}
          lastPushed = snap.data().p;
        }
        state.status = "Sincronizado.";
        push();
      }, e => { state.status = "Erro ao sincronizar: " + (e.code || e.message); refresh(); });
    }
    refresh();
  });

  const run = async fn => { state.error = ""; state.info = ""; try { await fn(); } catch (e) { state.error = msg(e); } refresh(); };
  state.signInEmail = (email, pw) => run(() => A.signInWithEmailAndPassword(auth, email, pw));
  state.signUpEmail = (email, pw) => run(() => A.createUserWithEmailAndPassword(auth, email, pw));
  state.resetPassword = email => run(async () => {
    if (!email) { state.error = "Escreve o teu email primeiro."; return; }
    await A.sendPasswordResetEmail(auth, email);
    state.info = "Enviámos um email para redefinires a palavra-passe.";
  });
  state.signInGoogle = () => run(async () => {
    const provider = new A.GoogleAuthProvider();
    try { await A.signInWithPopup(auth, provider); }
    catch (e) {
      if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment", "auth/cancelled-popup-request"].includes(e.code)) await A.signInWithRedirect(auth, provider);
      else throw e;
    }
  });
  state.signOut = () => run(async () => { await push(); await A.signOut(auth); });
  refresh();
}
start();
