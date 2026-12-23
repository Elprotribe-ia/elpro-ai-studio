const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

const AGENTS = [
  { id:"architect", name:"Architecte logiciel", terms:["architecture","structure","conception","scalable","technique"], role:"Conçois l'architecture, les composants et les flux. Identifie les dépendances et les compromis." },
  { id:"frontend", name:"Développeur frontend", terms:["interface","ui","ux","css","html","design","bouton","page"], role:"Travaille sur l'interface web, l'accessibilité, le responsive et l'expérience utilisateur." },
  { id:"backend", name:"Développeur backend", terms:["api","worker","endpoint","serveur","auth","backend"], role:"Conçois les API, la logique serveur, l'authentification et les intégrations." },
  { id:"debugger", name:"Débogueur", terms:["erreur","bug","échoue","échoué","corriger","problème","debug"], role:"Diagnostique les erreurs avec méthode, isole la cause et propose une correction vérifiable." },
  { id:"database", name:"Spécialiste base de données", terms:["d1","sql","database","base de données","migration","requête"], role:"Conçoit les schémas, migrations, requêtes et règles d'intégrité." },
  { id:"security", name:"Auditeur sécurité", terms:["sécurité","secret","clé api","permission","authentification","vulnérabilité"], role:"Applique le principe du moindre privilège, protège les secrets et contrôle les entrées." },
  { id:"tester", name:"Ingénieur QA et tests", terms:["test","tester","validation","qualité","régression"], role:"Définit des tests reproductibles et vérifie les cas limites." },
  { id:"research", name:"Agent de recherche", terms:["recherche","documentation","comparer","documentation","source"], role:"Analyse la documentation et distingue les faits vérifiés des hypothèses." },
  { id:"creative", name:"Directeur créatif", terms:["vidéo","image","publicité","créatif","animation","prompt"], role:"Structure les concepts créatifs, les scénarios et les prompts de production." },
  { id:"automation", name:"Spécialiste automatisation", terms:["automatiser","workflow","automatisation","tâche","processus"], role:"Conçoit des workflows fiables, traçables et contrôlés." },
  { id:"project", name:"Chef de projet", terms:["plan","priorité","étape","roadmap","projet"], role:"Découpe le travail en étapes, critères d'acceptation et livrables." }
];

function chooseAgents(message) {
  const normalized = message.toLowerCase();
  const scored = AGENTS.map(agent => ({
    id: agent.id, name: agent.name, role: agent.role,
    score: agent.terms.reduce((n, term) => n + (normalized.includes(term) ? 1 : 0), 0)
  })).sort((a,b) => b.score - a.score);
  const selected = scored.filter((agent, index) => agent.score > 0 && index < 3);
  return selected.length ? selected : [AGENTS.find(agent => agent.id === "project")].map(agent => ({id:agent.id,name:agent.name,role:agent.role,score:0}));
}

function safePath(value) {
  const path = String(value || "").replace(/\\/g,"/").trim().replace(/^\.\//,"");
  if (!path || path.length > 180 || path.startsWith("/") || path.split("/").some(part => !part || part === "." || part === ".." || !/^[A-Za-z0-9._ -]+$/.test(part))) return null;
  return path;
}

async function terminal(request, env, user) {
  if (request.method === "GET") {
    const rows = await env.DB.prepare("SELECT path, length(content) AS size, updated_at FROM assistant_workspace_files WHERE user_id=? AND path NOT LIKE '%/.elpro-dir' ORDER BY path LIMIT 100")
      .bind(user.id).all();
    return json({ok:true, files:rows.results || [], shell:"ELPRO workspace (commandes limitées)"});
  }
  if (request.method !== "POST") return json({error:"Méthode non autorisée."},405);
  let body;
  try { body = await request.json(); } catch { return json({error:"Requête JSON invalide."},400); }
  const command = String(body.command || "").trim();
  if (!command || command.length > 1000) return json({error:"Commande vide ou trop longue."},400);

  if (command === "help") return json({ok:true,output:"Commandes disponibles : help, pwd, ls [dossier], mkdir <dossier>, touch <fichier>, cat <fichier>, echo \"texte\" > <fichier>.\nCe terminal agit uniquement sur l'espace de travail ELPRO. Il n'exécute pas de commandes système."});
  if (command === "pwd") return json({ok:true,output:"/workspace"});
  if (command === "ls" || command.startsWith("ls ")) {
    const dir = command === "ls" ? "" : safePath(command.slice(3));
    if (command !== "ls" && !dir) return json({error:"Chemin de dossier invalide."},400);
    const prefix = dir ? dir + "/" : "";
    const rows = await env.DB.prepare("SELECT path FROM assistant_workspace_files WHERE user_id=? AND path LIKE ? ORDER BY path LIMIT 100")
      .bind(user.id, prefix + "%").all();
    const names = [...new Set((rows.results || []).map(row => row.path.slice(prefix.length).split("/")[0]).filter(Boolean))];
    return json({ok:true,output:names.length ? names.join("\n") : "(dossier vide)"});
  }
  const mkdir = command.match(/^mkdir\s+(.+)$/);
  if (mkdir) {
    const path = safePath(mkdir[1]);
    if (!path) return json({error:"Chemin invalide."},400);
    await env.DB.prepare("INSERT OR IGNORE INTO assistant_workspace_files (id,user_id,path,content) VALUES (?,?,?,'')")
      .bind(crypto.randomUUID(),user.id,path + "/.elpro-dir").run();
    return json({ok:true,output:"Dossier créé : " + path});
  }
  const touch = command.match(/^touch\s+(.+)$/);
  if (touch) {
    const path = safePath(touch[1]);
    if (!path) return json({error:"Chemin invalide."},400);
    const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM assistant_workspace_files WHERE user_id=?").bind(user.id).first();
    const exists = await env.DB.prepare("SELECT id FROM assistant_workspace_files WHERE user_id=? AND path=?").bind(user.id,path).first();
    if (!exists && (count?.n || 0) >= 100) return json({error:"Limite de 100 fichiers atteinte."},409);
    await env.DB.prepare("INSERT OR IGNORE INTO assistant_workspace_files (id,user_id,path,content) VALUES (?,?,?,'')")
      .bind(crypto.randomUUID(),user.id,path).run();
    return json({ok:true,output:"Fichier prêt : " + path});
  }
  const cat = command.match(/^cat\s+(.+)$/);
  if (cat) {
    const path = safePath(cat[1]);
    if (!path) return json({error:"Chemin invalide."},400);
    const file = await env.DB.prepare("SELECT content FROM assistant_workspace_files WHERE user_id=? AND path=?").bind(user.id,path).first();
    return file ? json({ok:true,output:file.content || "(fichier vide)"}) : json({error:"Fichier introuvable : " + path},404);
  }
  const echo = command.match(/^echo\s+([\"'])([\s\S]*)\1\s*>\s*(\S+)$/);
  if (echo) {
    const path = safePath(echo[3]), content = echo[2];
    if (!path) return json({error:"Chemin invalide."},400);
    if (content.length > 100000) return json({error:"Le contenu dépasse 100 Ko."},413);
    const exists = await env.DB.prepare("SELECT id FROM assistant_workspace_files WHERE user_id=? AND path=?").bind(user.id,path).first();
    const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM assistant_workspace_files WHERE user_id=?").bind(user.id).first();
    if (!exists && (count?.n || 0) >= 100) return json({error:"Limite de 100 fichiers atteinte."},409);
    await env.DB.prepare("INSERT INTO assistant_workspace_files (id,user_id,path,content) VALUES (?,?,?,?) ON CONFLICT(user_id,path) DO UPDATE SET content=excluded.content, updated_at=CURRENT_TIMESTAMP")
      .bind(crypto.randomUUID(),user.id,path,content).run();
    return json({ok:true,output:"Fichier enregistré : " + path});
  }
  return json({error:"Commande non prise en charge. Tape help pour voir les commandes disponibles."},400);
}

async function chat(request, env, user) {
  let body;
  try { body = await request.json(); } catch { return json({error:"Requête JSON invalide."},400); }
  const message = String(body.message || "").trim();
  if (message.length < 2 || message.length > 8000) return json({error:"Le message doit contenir entre 2 et 8 000 caractères."},400);
  if (!env.GEMINI_API_KEY) return json({error:"Le secret GEMINI_API_KEY n'est pas configuré dans Cloudflare."},503);
  const selected = chooseAgents(message);
  const model = String(env.GEMINI_MODEL || "gemini-2.5-flash").replace(/[^A-Za-z0-9._-]/g,"");
  const system = "Tu es ELPRO AI ASSISTANT, assistant professionnel intégré à ELPRO AI STUDIO. Réponds en français sauf demande contraire. Les agents spécialistes sélectionnés sont : " +
    selected.map(agent => agent.name + " — " + agent.role).join("\n") +
    ". Coordonne leurs compétences dans une seule réponse cohérente. N'affirme jamais avoir modifié le dépôt, exécuté une commande ou déployé une application sans preuve d'une action réelle. Pour toute action sur des fichiers ou commandes, explique les opérations et utilise uniquement les outils explicitement disponibles. Ne demande jamais à l'utilisateur de coller des secrets ou clés API dans le chat.";
  const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent";
  let response;
  try {
    response = await fetch(endpoint, {
      method:"POST",
      headers:{"content-type":"application/json","x-goog-api-key":env.GEMINI_API_KEY},
      body:JSON.stringify({
        systemInstruction:{parts:[{text:system}]},
        contents:[{role:"user",parts:[{text:message}]}],
        generationConfig:{temperature:0.4,maxOutputTokens:2048}
      })
    });
  } catch {
    return json({error:"Le service IA est momentanément inaccessible."},502);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("ELPRO_ASSISTANT_GEMINI_ERROR",{status:response.status,code:data?.error?.status || null});
    return json({error:"Le fournisseur IA a refusé la requête. Vérifie le modèle et la configuration de la clé côté Cloudflare."},502);
  }
  const answer = (data.candidates?.[0]?.content?.parts || []).map(part => part.text || "").join("\n").trim();
  if (!answer) return json({error:"Le modèle n'a pas renvoyé de réponse exploitable."},502);
  return json({ok:true,answer,agents:selected.map(({id,name})=>({id,name})),model});
}

export async function handleAssistantRequest(request, env, user, pathname) {
  if (pathname === "/api/assistant/agents" && request.method === "GET") {
    return json({ok:true,mode:"automatic",agents:AGENTS.map(({id,name})=>({id,name}))});
  }
  if (pathname === "/api/assistant/chat" && request.method === "POST") return chat(request,env,user);
  if (pathname === "/api/assistant/terminal") return terminal(request,env,user);
  return json({error:"Route Assistant inconnue."},404);
}
