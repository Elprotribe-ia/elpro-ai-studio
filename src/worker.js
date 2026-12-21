const json = (data, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extraHeaders }
  });

const cookie = (value, maxAge) =>
  `elpro_session=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
const clearCookie = "elpro_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";

const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2,"0")).join("");
const randomHex = n => {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return hex(bytes);
};
async function digest(value) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
async function passwordHash(password, saltHex) {
  const salt = Uint8Array.from(saltHex.match(/.{2}/g), x => parseInt(x,16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:310000,hash:"SHA-256"},key,256);
  return hex(bits);
}
function getCookie(request, name) {
  const item = (request.headers.get("Cookie") || "").split(";").map(v=>v.trim()).find(v=>v.startsWith(name+"="));
  return item ? item.slice(name.length+1) : "";
}
function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return !origin || origin === new URL(request.url).origin;
}
async function currentUser(request, env) {
  const token = getCookie(request,"elpro_session");
  if (!token) return null;
  const row = await env.DB.prepare(
    "SELECT u.id,u.email,u.display_name,u.role,u.status FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at > ? AND u.status='active'"
  ).bind(await digest(token),new Date().toISOString()).first();
  return row || null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/") && !env.DB) return json({error:"D1 database binding DB is missing"},503);

    if (url.pathname === "/api/health") {
      return json({ok:true,app:env.APP_NAME||"ELPRO AI STUDIO",databaseConfigured:Boolean(env.DB),geminiSecretConfigured:Boolean(env.GEMINI_API_KEY),videoGeneration:"not_configured"});
    }

    if (url.pathname.startsWith("/api/auth/") && request.method !== "POST" && url.pathname !== "/api/auth/me") {
      return json({error:"Method not allowed"},405);
    }

    if (url.pathname === "/api/auth/register" && request.method === "POST") {
      if (!sameOrigin(request)) return json({error:"Origin refusée"},403);
      let body;
      try { body = await request.json(); } catch { return json({error:"Requête invalide"},400); }
      const name = String(body.name||"").trim().slice(0,80);
      const email = String(body.email||"").trim().toLowerCase();
      const password = String(body.password||"");
      if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
        return json({error:"Vérifie ton nom et ton adresse e-mail."},400);
      if (password.length < 12 || password.length > 128)
        return json({error:"Le mot de passe doit contenir entre 12 et 128 caractères."},400);
      const existing = await env.DB.prepare("SELECT id FROM users WHERE email=?").bind(email).first();
      if (existing) return json({error:"Impossible de créer ce compte avec ces informations. Vérifie l'adresse e-mail."},409);
      const id = crypto.randomUUID();
      const salt = randomHex(16);
      const hash = await passwordHash(password,salt);
      const token = randomHex(32);
      const expires = new Date(Date.now()+7*24*60*60*1000).toISOString();
      try {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO users (id,email,display_name,password_hash,password_salt) VALUES (?,?,?,?,?)").bind(id,email,name,hash,salt),
          env.DB.prepare("INSERT INTO subscriptions (id,user_id,plan_id,status,starts_at,renewal_mode) VALUES (?,?,?,'active',?,'manual')").bind(crypto.randomUUID(),id,"free",new Date().toISOString()),
          env.DB.prepare("INSERT INTO credit_ledger (id,user_id,amount,reason) VALUES (?,?,?,'Bienvenue - offre Free')").bind(crypto.randomUUID(),id,10),
          env.DB.prepare("INSERT INTO sessions (id,user_id,token_hash,expires_at) VALUES (?,?,?,?)").bind(crypto.randomUUID(),id,await digest(token),expires)
        ]);
      } catch (e) {
        return json({error:"Création du compte impossible. Vérifie que la migration D1 a été appliquée."},503);
      }
      return json({ok:true,user:{id,email,name,role:"user"}},201,{"Set-Cookie":cookie(token,604800)});
    }

    if (url.pathname === "/api/auth/login" && request.method === "POST") {
      if (!sameOrigin(request)) return json({error:"Origin refusée"},403);
      let body;
      try { body = await request.json(); } catch { return json({error:"Requête invalide"},400); }
      const email = String(body.email||"").trim().toLowerCase();
      const password = String(body.password||"");
      const user = await env.DB.prepare("SELECT id,email,display_name,password_hash,password_salt,role,status FROM users WHERE email=?").bind(email).first();
      if (!user || user.status !== "active" || !(await passwordHash(password,user.password_salt)).localeCompare(user.password_hash) === 0)
        return json({error:"E-mail ou mot de passe incorrect."},401);
      const token = randomHex(32);
      const expires = new Date(Date.now()+7*24*60*60*1000).toISOString();
      await env.DB.prepare("INSERT INTO sessions (id,user_id,token_hash,expires_at) VALUES (?,?,?,?)").bind(crypto.randomUUID(),user.id,await digest(token),expires).run();
      return json({ok:true,user:{id:user.id,email:user.email,name:user.display_name,role:user.role}},200,{"Set-Cookie":cookie(token,604800)});
    }

    if (url.pathname === "/api/auth/logout" && request.method === "POST") {
      if (!sameOrigin(request)) return json({error:"Origin refusée"},403);
      const token = getCookie(request,"elpro_session");
      if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await digest(token)).run();
      return json({ok:true},200,{"Set-Cookie":clearCookie});
    }

    if (url.pathname === "/api/auth/me" && request.method === "GET") {
      const user = await currentUser(request,env);
      return user ? json({ok:true,user:{id:user.id,email:user.email,name:user.display_name,role:user.role}}) : json({ok:false,user:null},401);
    }

    if (url.pathname.startsWith("/api/")) return json({error:"API route not implemented yet"},501);
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("ELPRO AI STUDIO assets are not configured.",{status:503});
  }
};
