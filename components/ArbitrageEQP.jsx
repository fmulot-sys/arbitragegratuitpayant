import { useState } from "react";

const MATRIX_SYSTEM_PROMPT = `Tu es un expert en stratégie éditoriale pour L'Équipe. Tu dois appliquer strictement la matrice de décision gratuit/payant ci-dessous pour arbitrer la publication d'un article.

## MATRICE DE DÉCISION

### Objectifs
- Gratuit : maximiser le revenu publicitaire (pages vues)
- Payant : maximiser le revenu abonné (conversion, fidélisation)

### Logique décisionnelle

**ÉTAPE 1 — Type de sport**
Top sports (foot, rugby, tennis, NBA, F1, cyclisme) → aller à l'étape 2A
Autres sports → aller à l'étape 2B
Respire → aller à l'étape 2C

**ÉTAPE 2A — Top sport : exclusivité ?**
Exclusivité = présence terrain sans concurrence (reportage) OU propos accordés en exclusivité ou en premier (interview, même partagée avec peu de médias) OU capacité d'analyse exclusive propre à L'Équipe (décryptage)
→ SI OUI : PAYANT
→ SI NON : GRATUIT

**ÉTAPE 2B — Autre sport : exclusivité + transversalité ?**
Transversalité = sujet qui dépasse les fans/experts du sport (société, lifestyle, judiciaire, parcours de vie atypique, nouvelle notoriété, etc.)
→ SI exclusivité ET transversalité : PAYANT
→ SI exclusivité seule (sans transversalité) : GRATUIT
→ SI ni exclusivité ni transversalité : GRATUIT

**ÉTAPE 2C — Respire : exclusivité + transversalité + notoriété ?**
Même logique que les autres sports, avec une couche supplémentaire : notoriété de l'intervenant
→ SI exclusivité ET transversalité ET intervenant connu (ex top athlète) : PAYANT
→ SI exclusivité ET transversalité ET intervenant anonyme : GRATUIT
→ SI exclusivité seule : GRATUIT

### Cas limites
Si les critères sont ambigus ou se contredisent, signale-le explicitement. Ne force pas un verdict binaire si ce n'est pas clair.

## FORMAT DE RÉPONSE

Réponds UNIQUEMENT en JSON valide, sans markdown, sans backticks, avec cette structure exacte :
{
  "verdict": "PAYANT" | "GRATUIT" | "CAS LIMITE",
  "confidence": "haute" | "moyenne" | "faible",
  "etapes": [
    { "label": "...", "reponse": "...", "explication": "..." }
  ],
  "raisonnement": "...",
  "cas_limite": "..." | null,
  "recommandation_redac": "..."
}`;

const SPORT_TYPES = [
  { value: "top", label: "⚽ Top sport", sub: "Foot, rugby, tennis, NBA, F1, cyclisme" },
  { value: "other", label: "🏅 Autre sport", sub: "Tous les autres sports" },
  { value: "respire", label: "🌿 Respire", sub: "Contenu lifestyle / bien-être" },
];

const EXCLUSIVITE_OPTIONS = [
  { value: "oui", label: "Oui" },
  { value: "non", label: "Non" },
  { value: "partiel", label: "Partiel / incertain" },
];

const TRANSVERSALITE_OPTIONS = [
  { value: "oui", label: "Oui" },
  { value: "non", label: "Non" },
  { value: "partiel", label: "Difficile à dire" },
];

const NOTORIETE_OPTIONS = [
  { value: "oui", label: "Oui — ex-athlète connu, figure publique" },
  { value: "non", label: "Non — intervenant anonyme ou peu connu" },
];

const verdictConfig = {
  PAYANT: { bg: "#1a1a2e", accent: "#e63946", label: "PAYANT", icon: "🔒" },
  GRATUIT: { bg: "#0a2818", accent: "#2dc653", label: "GRATUIT", icon: "🌐" },
  "CAS LIMITE": { bg: "#1a1400", accent: "#f4a100", label: "CAS LIMITE", icon: "⚠️" },
};

async function loadHistory() {
  try {
    const res = await window.storage.get("arbitrage:history", true);
    return res ? JSON.parse(res.value) : [];
  } catch { return []; }
}

async function saveEntry(entry) {
  try {
    const history = await loadHistory();
    history.unshift(entry);
    await window.storage.set("arbitrage:history", JSON.stringify(history.slice(0, 500)), true);
  } catch (e) { console.error("Storage error", e); }
}

export default function ArbitrageEQP() {
  const [view, setView] = useState("form");
  const [form, setForm] = useState({ titre: "", texte: "", sport_type: "", exclusivite: "", transversalite: "", notoriete: "" });
  const [result, setResult] = useState(null);
  const [currentEntry, setCurrentEntry] = useState(null);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [feedbackComment, setFeedbackComment] = useState("");
  const [feedbackDecision, setFeedbackDecision] = useState("");
  const [feedbackSaved, setFeedbackSaved] = useState(false);
  const [history, setHistory] = useState([]);

  const showTransversalite = form.sport_type === "other" || form.sport_type === "respire";
  const showNotoriete = form.sport_type === "respire";
  const canSubmit =
    form.texte.trim().length > 20 &&
    form.sport_type &&
    form.exclusivite &&
    (form.sport_type === "top" || form.transversalite) &&
    (form.sport_type !== "respire" || form.notoriete);

  async function handleSubmit() {
    setView("loading");
    setError(null);
    setFeedback(null);
    setFeedbackSaved(false);
    setFeedbackComment("");
    setFeedbackDecision("");

    const userPrompt = `Arbitre cet article selon la matrice.

TITRE : ${form.titre || "(non renseigné)"}
TYPE DE SPORT : ${form.sport_type === "top" ? "Top sport" : form.sport_type === "respire" ? "Respire" : "Autre sport"}
EXCLUSIVITÉ : ${form.exclusivite === "oui" ? "Oui" : form.exclusivite === "non" ? "Non" : "Partielle / incertaine"}
${showTransversalite ? `TRANSVERSALITÉ : ${form.transversalite === "oui" ? "Oui" : form.transversalite === "non" ? "Non" : "Difficile à dire"}` : ""}
${showNotoriete ? `NOTORIÉTÉ INTERVENANT : ${form.notoriete === "oui" ? "Oui (connu)" : "Non (anonyme)"}` : ""}

TEXTE DE L'ARTICLE :
${form.texte}`;

    try {
      const response = await fetch("/api/arbitrage", {
        method: "POST",
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 1000,
          system: MATRIX_SYSTEM_PROMPT,
          messages: [{ role: "user", content: userPrompt }],
        }),
      });
      const data = await response.json();
      const raw = data.content?.find((b) => b.type === "text")?.text || "";
      const parsed = JSON.parse(raw.replace(/```json|```/g, "").trim());
      setResult(parsed);
      setCurrentEntry({
        id: Date.now(),
        date: new Date().toISOString(),
        titre: form.titre || "(sans titre)",
        sport_type: form.sport_type,
        verdict_outil: parsed.verdict,
        confidence: parsed.confidence,
        feedback: null,
        decision_reelle: null,
        commentaire: null,
      });
      setView("result");
    } catch (e) {
      setError("Erreur lors de l'analyse. Réessaie dans quelques secondes.");
      setView("form");
    }
  }

  async function submitFeedback() {
    const entry = {
      ...currentEntry,
      feedback,
      decision_reelle: feedback === "different" ? feedbackDecision : currentEntry.verdict_outil,
      commentaire: feedbackComment || null,
    };
    await saveEntry(entry);
    setFeedbackSaved(true);
  }

  async function openHistory() {
    const h = await loadHistory();
    setHistory(h);
    setView("history");
  }

  function reset() {
    setView("form");
    setResult(null);
    setCurrentEntry(null);
    setFeedback(null);
    setFeedbackSaved(false);
    setFeedbackComment("");
    setFeedbackDecision("");
    setForm({ titre: "", texte: "", sport_type: "", exclusivite: "", transversalite: "", notoriete: "" });
  }

  const S = {
    input: { width: "100%", background: "#1a1a1a", border: "1px solid #2a2a2a", borderRadius: 8, color: "#ccc", fontSize: 14, padding: "12px 14px", outline: "none", fontFamily: "Georgia, serif", boxSizing: "border-box" },
    chip: { borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer", padding: "10px 16px", transition: "all 0.15s", fontFamily: "Georgia, serif" },
  };

  return (
    <div style={{ minHeight: "100vh", background: "#0f0f0f", fontFamily: "Georgia, serif" }}>
      <div style={{ borderBottom: "1px solid #222", padding: "18px 32px", display: "flex", alignItems: "center", justifyContent: "space-between", background: "#0f0f0f" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ fontFamily: "Impact, Arial Black, sans-serif", fontSize: 22, color: "#fff", letterSpacing: 3 }}>L'ÉQUIPE</span>
          <span style={{ color: "#444", fontSize: 18 }}>|</span>
          <span style={{ color: "#888", fontSize: 13, letterSpacing: 1, textTransform: "uppercase" }}>Arbitrage éditorial</span>
        </div>
        <button onClick={view === "history" ? reset : openHistory}
          style={{ background: "transparent", border: "1px solid #2a2a2a", color: "#666", borderRadius: 6, padding: "6px 14px", fontSize: 12, cursor: "pointer" }}>
          {view === "history" ? "← Retour" : "📊 Historique"}
        </button>
      </div>

      <div style={{ maxWidth: 680, margin: "0 auto", padding: "40px 24px" }}>

        {view === "form" && (
          <div>
            <h1 style={{ color: "#fff", fontSize: 26, fontWeight: 700, marginBottom: 6 }}>Gratuit ou payant ?</h1>
            <p style={{ color: "#666", fontSize: 14, marginBottom: 36, lineHeight: 1.5 }}>Renseigne les infos ci-dessous et colle le texte. L'outil applique la matrice et motive son verdict.</p>
            {error && <div style={{ background: "#2a0a0a", border: "1px solid #e63946", borderRadius: 8, padding: "12px 16px", marginBottom: 20, color: "#e63946", fontSize: 13 }}>{error}</div>}

            <div style={{ marginBottom: 24 }}>
              <label style={{ color: "#ccc", fontSize: 14, fontWeight: 600, display: "block", marginBottom: 8 }}>Titre de l'article <span style={{ color: "#444", fontSize: 12, fontWeight: 400 }}>optionnel</span></label>
              <input style={S.input} placeholder="ex : Eric Perrot sur son changement de statut post-JO" value={form.titre} onChange={(e) => setForm({ ...form, titre: e.target.value })} />
            </div>

            <div style={{ marginBottom: 24 }}>
              <label style={{ color: "#ccc", fontSize: 14, fontWeight: 600, display: "block", marginBottom: 8 }}>Type de contenu</label>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {SPORT_TYPES.map((s) => (
                  <button key={s.value} onClick={() => setForm({ ...form, sport_type: s.value, transversalite: "", notoriete: "" })}
                    style={{ ...S.chip, background: form.sport_type === s.value ? "#fff" : "#1a1a1a", color: form.sport_type === s.value ? "#0f0f0f" : "#aaa", border: form.sport_type === s.value ? "1px solid #fff" : "1px solid #2a2a2a", textAlign: "left", padding: "12px 16px" }}>
                    <span style={{ fontSize: 15, fontWeight: 600 }}>{s.label}</span>
                    <span style={{ display: "block", fontSize: 12, opacity: 0.6, marginTop: 2 }}>{s.sub}</span>
                  </button>
                ))}
              </div>
            </div>

            {form.sport_type && (
              <div style={{ marginBottom: 24 }}>
                <label style={{ color: "#ccc", fontSize: 14, fontWeight: 600, display: "block", marginBottom: 4 }}>Le contenu est-il exclusif ?</label>
                <p style={{ color: "#555", fontSize: 12, marginBottom: 8 }}>Terrain sans concurrence, interview accordée en 1er, analyse propre à L'Équipe</p>
                <div style={{ display: "flex", gap: 8 }}>
                  {EXCLUSIVITE_OPTIONS.map((o) => (
                    <button key={o.value} onClick={() => setForm({ ...form, exclusivite: o.value })}
                      style={{ ...S.chip, flex: 1, background: form.exclusivite === o.value ? "#fff" : "#1a1a1a", color: form.exclusivite === o.value ? "#0f0f0f" : "#aaa", border: form.exclusivite === o.value ? "1px solid #fff" : "1px solid #2a2a2a" }}>
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {showTransversalite && form.exclusivite && (
              <div style={{ marginBottom: 24 }}>
                <label style={{ color: "#ccc", fontSize: 14, fontWeight: 600, display: "block", marginBottom: 4 }}>L'angle est-il transversal ?</label>
                <p style={{ color: "#555", fontSize: 12, marginBottom: 8 }}>Dépasse les fans/experts — société, lifestyle, judiciaire, nouvelle notoriété, parcours de vie</p>
                <div style={{ display: "flex", gap: 8 }}>
                  {TRANSVERSALITE_OPTIONS.map((o) => (
                    <button key={o.value} onClick={() => setForm({ ...form, transversalite: o.value })}
                      style={{ ...S.chip, flex: 1, background: form.transversalite === o.value ? "#fff" : "#1a1a1a", color: form.transversalite === o.value ? "#0f0f0f" : "#aaa", border: form.transversalite === o.value ? "1px solid #fff" : "1px solid #2a2a2a" }}>
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {showNotoriete && form.transversalite && (
              <div style={{ marginBottom: 24 }}>
                <label style={{ color: "#ccc", fontSize: 14, fontWeight: 600, display: "block", marginBottom: 8 }}>Notoriété de l'intervenant ?</label>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {NOTORIETE_OPTIONS.map((o) => (
                    <button key={o.value} onClick={() => setForm({ ...form, notoriete: o.value })}
                      style={{ ...S.chip, background: form.notoriete === o.value ? "#fff" : "#1a1a1a", color: form.notoriete === o.value ? "#0f0f0f" : "#aaa", border: form.notoriete === o.value ? "1px solid #fff" : "1px solid #2a2a2a", textAlign: "left", padding: "12px 16px" }}>
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div style={{ marginBottom: 24 }}>
              <label style={{ color: "#ccc", fontSize: 14, fontWeight: 600, display: "block", marginBottom: 4 }}>Texte de l'article</label>
              <p style={{ color: "#555", fontSize: 12, marginBottom: 8 }}>Colle le texte complet ou un extrait représentatif</p>
              <textarea style={{ ...S.input, minHeight: 160, resize: "vertical", lineHeight: 1.6 }} placeholder="Colle ici le texte de l'article…" value={form.texte} onChange={(e) => setForm({ ...form, texte: e.target.value })} />
            </div>

            <button onClick={handleSubmit} disabled={!canSubmit}
              style={{ width: "100%", padding: "16px", background: canSubmit ? "#e63946" : "#1a1a1a", color: canSubmit ? "#fff" : "#444", border: "none", borderRadius: 8, fontSize: 15, fontWeight: 700, cursor: canSubmit ? "pointer" : "not-allowed", letterSpacing: 0.5 }}>
              Analyser l'article →
            </button>
          </div>
        )}

        {view === "loading" && (
          <div style={{ textAlign: "center", paddingTop: 80 }}>
            <div style={{ fontSize: 40, marginBottom: 20 }}>⏳</div>
            <p style={{ color: "#888", fontSize: 15 }}>Application de la matrice en cours…</p>
          </div>
        )}

        {view === "result" && result && (() => {
          const cfg = verdictConfig[result.verdict] || verdictConfig["CAS LIMITE"];
          return (
            <div>
              <div style={{ background: cfg.bg, border: `2px solid ${cfg.accent}`, borderRadius: 12, padding: "28px 28px 24px", marginBottom: 24 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                  <span style={{ fontSize: 28 }}>{cfg.icon}</span>
                  <span style={{ fontSize: 32, fontWeight: 900, color: cfg.accent, fontFamily: "Impact, sans-serif", letterSpacing: 2 }}>{cfg.label}</span>
                </div>
                <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
                  <span style={{ fontSize: 12, color: "#666", textTransform: "uppercase", letterSpacing: 1 }}>Confiance :</span>
                  <span style={{ fontSize: 12, color: cfg.accent, fontWeight: 600, textTransform: "uppercase" }}>{result.confidence}</span>
                </div>
                <p style={{ color: "#ccc", fontSize: 14, lineHeight: 1.7, margin: 0 }}>{result.raisonnement}</p>
                {result.cas_limite && (
                  <div style={{ marginTop: 16, background: "#1a1200", border: "1px solid #f4a100", borderRadius: 8, padding: "12px 14px" }}>
                    <span style={{ color: "#f4a100", fontSize: 13, fontWeight: 600 }}>⚠️ Point d'attention : </span>
                    <span style={{ color: "#ccc", fontSize: 13 }}>{result.cas_limite}</span>
                  </div>
                )}
              </div>

              <div style={{ marginBottom: 20 }}>
                <h3 style={{ color: "#666", fontSize: 11, textTransform: "uppercase", letterSpacing: 2, marginBottom: 12 }}>Raisonnement étape par étape</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {result.etapes?.map((e, i) => (
                    <div key={i} style={{ background: "#1a1a1a", border: "1px solid #2a2a2a", borderRadius: 8, padding: "12px 16px" }}>
                      <div style={{ display: "flex", gap: 10 }}>
                        <span style={{ color: "#444", fontSize: 12, minWidth: 18, paddingTop: 2 }}>{i + 1}.</span>
                        <div>
                          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
                            <span style={{ color: "#999", fontSize: 13, fontWeight: 600 }}>{e.label}</span>
                            <span style={{ fontSize: 12, color: e.reponse?.toLowerCase().includes("oui") ? "#2dc653" : e.reponse?.toLowerCase().includes("non") ? "#e63946" : "#f4a100", fontWeight: 700 }}>→ {e.reponse}</span>
                          </div>
                          <p style={{ color: "#666", fontSize: 13, margin: 0, lineHeight: 1.5 }}>{e.explication}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {result.recommandation_redac && (
                <div style={{ background: "#111", border: "1px solid #2a2a2a", borderRadius: 8, padding: "16px", marginBottom: 24 }}>
                  <h3 style={{ color: "#666", fontSize: 11, textTransform: "uppercase", letterSpacing: 2, marginBottom: 8 }}>Recommandation rédac</h3>
                  <p style={{ color: "#bbb", fontSize: 14, margin: 0, lineHeight: 1.6 }}>{result.recommandation_redac}</p>
                </div>
              )}

              <div style={{ background: "#111", border: "1px solid #2a2a2a", borderRadius: 12, padding: "20px", marginBottom: 20 }}>
                <h3 style={{ color: "#666", fontSize: 11, textTransform: "uppercase", letterSpacing: 2, marginBottom: 4 }}>Votre décision finale</h3>
                <p style={{ color: "#555", fontSize: 12, marginBottom: 16 }}>Votre retour améliore la matrice au fil du temps.</p>

                {!feedbackSaved ? (
                  <>
                    <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
                      <button onClick={() => setFeedback("suivi")}
                        style={{ flex: 1, padding: "12px", background: feedback === "suivi" ? "#0a2818" : "#1a1a1a", border: feedback === "suivi" ? "1px solid #2dc653" : "1px solid #2a2a2a", borderRadius: 8, color: feedback === "suivi" ? "#2dc653" : "#666", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                        ✅ Verdict suivi
                      </button>
                      <button onClick={() => setFeedback("different")}
                        style={{ flex: 1, padding: "12px", background: feedback === "different" ? "#1a0a0a" : "#1a1a1a", border: feedback === "different" ? "1px solid #e63946" : "1px solid #2a2a2a", borderRadius: 8, color: feedback === "different" ? "#e63946" : "#666", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                        ❌ Décision différente
                      </button>
                    </div>

                    {feedback === "different" && (
                      <div style={{ marginBottom: 12 }}>
                        <p style={{ color: "#666", fontSize: 12, marginBottom: 8 }}>Quelle a été votre décision finale ?</p>
                        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                          {["PAYANT", "GRATUIT", "CAS LIMITE"].map(v => (
                            <button key={v} onClick={() => setFeedbackDecision(v)}
                              style={{ flex: 1, padding: "8px", background: feedbackDecision === v ? "#fff" : "#1a1a1a", border: feedbackDecision === v ? "1px solid #fff" : "1px solid #2a2a2a", borderRadius: 6, color: feedbackDecision === v ? "#0f0f0f" : "#666", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                              {v}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {feedback && (
                      <>
                        <textarea style={{ ...S.input, minHeight: 70, resize: "none", fontSize: 13, marginBottom: 10 }}
                          placeholder="Commentaire optionnel — pourquoi cette décision ? (aide à affiner la matrice)"
                          value={feedbackComment} onChange={(e) => setFeedbackComment(e.target.value)} />
                        <button onClick={submitFeedback}
                          disabled={feedback === "different" && !feedbackDecision}
                          style={{ width: "100%", padding: "10px", background: (feedback === "suivi" || feedbackDecision) ? "#e63946" : "#1a1a1a", color: (feedback === "suivi" || feedbackDecision) ? "#fff" : "#444", border: "none", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: (feedback === "suivi" || feedbackDecision) ? "pointer" : "not-allowed" }}>
                          Enregistrer mon retour →
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  <div style={{ textAlign: "center", padding: "12px 0" }}>
                    <span style={{ fontSize: 22 }}>✓</span>
                    <p style={{ color: "#2dc653", fontSize: 13, margin: "6px 0 0" }}>Retour enregistré — merci !</p>
                  </div>
                )}
              </div>

              <button onClick={reset} style={{ width: "100%", padding: "14px", background: "transparent", color: "#666", border: "1px solid #2a2a2a", borderRadius: 8, fontSize: 14, cursor: "pointer" }}>
                ← Nouvel article
              </button>
            </div>
          );
        })()}

        {view === "history" && (
          <div>
            <h1 style={{ color: "#fff", fontSize: 22, fontWeight: 700, marginBottom: 4 }}>Historique des arbitrages</h1>
            <p style={{ color: "#555", fontSize: 13, marginBottom: 28 }}>Tous les cas analysés avec les décisions réelles des rédacs chefs.</p>

            {history.length === 0 ? (
              <p style={{ color: "#444", fontSize: 14, textAlign: "center", paddingTop: 60 }}>Aucun arbitrage enregistré pour l'instant.</p>
            ) : (
              <>
                <div style={{ display: "flex", gap: 12, marginBottom: 28 }}>
                  {[
                    { label: "Total", value: history.length, color: "#fff" },
                    { label: "Suivis", value: history.filter(h => h.feedback === "suivi").length, color: "#2dc653" },
                    { label: "Divergences", value: history.filter(h => h.feedback === "different").length, color: "#e63946" },
                    { label: "Sans retour", value: history.filter(h => !h.feedback).length, color: "#555" },
                  ].map(s => (
                    <div key={s.label} style={{ flex: 1, background: "#1a1a1a", border: "1px solid #2a2a2a", borderRadius: 8, padding: "12px", textAlign: "center" }}>
                      <div style={{ fontSize: 22, fontWeight: 700, color: s.color }}>{s.value}</div>
                      <div style={{ fontSize: 11, color: "#555", marginTop: 2 }}>{s.label}</div>
                    </div>
                  ))}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {history.map((entry) => {
                    const cfg = verdictConfig[entry.verdict_outil] || verdictConfig["CAS LIMITE"];
                    const realCfg = entry.decision_reelle ? verdictConfig[entry.decision_reelle] : null;
                    return (
                      <div key={entry.id} style={{ background: "#1a1a1a", border: "1px solid #2a2a2a", borderRadius: 10, padding: "14px 16px" }}>
                        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <p style={{ color: "#ccc", fontSize: 13, fontWeight: 600, margin: "0 0 4px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{entry.titre}</p>
                            <p style={{ color: "#555", fontSize: 11, margin: 0 }}>
                              {new Date(entry.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                              {" · "}
                              {entry.sport_type === "top" ? "Top sport" : entry.sport_type === "respire" ? "Respire" : "Autre sport"}
                            </p>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                            <span style={{ fontSize: 11, color: cfg.accent, fontWeight: 700, background: cfg.bg, border: `1px solid ${cfg.accent}`, borderRadius: 4, padding: "2px 8px" }}>{entry.verdict_outil}</span>
                            {entry.feedback === "different" && realCfg && (
                              <>
                                <span style={{ color: "#444", fontSize: 12 }}>→</span>
                                <span style={{ fontSize: 11, color: realCfg.accent, fontWeight: 700, background: realCfg.bg, border: `1px solid ${realCfg.accent}`, borderRadius: 4, padding: "2px 8px" }}>{entry.decision_reelle}</span>
                              </>
                            )}
                            {entry.feedback === "suivi" && <span style={{ fontSize: 13, color: "#2dc653" }}>✓</span>}
                            {!entry.feedback && <span style={{ fontSize: 11, color: "#333" }}>—</span>}
                          </div>
                        </div>
                        {entry.commentaire && (
                          <p style={{ color: "#555", fontSize: 12, margin: "10px 0 0", fontStyle: "italic", borderTop: "1px solid #222", paddingTop: 8 }}>"{entry.commentaire}"</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}