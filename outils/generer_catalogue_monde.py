"""
generer_catalogue_monde.py — génère catalogue/mobilier-monde.json et catalogue/formes-monde.json
(mobilier de styles du monde entier + nouvelles catégories). Objets GÉNÉRIQUES, aucune marque.
Lancement : python3 outils/generer_catalogue_monde.py
"""
import json, os

B = lambda c, d, col="principal", **k: {"t": "b", "c": c, "d": d, "col": col, **k}
C = lambda c, r, h, col="principal", **k: {"t": "c", "c": c, "r": r, "h": h, "col": col, **k}

# --- Recettes : ref = [largeur, profondeur, hauteur] ; y vers le DOS du meuble
F = {
 "futon": {"ref": [1.4, 2.0, 0.22], "solides": [B([0,0,0],[1.4,2.0,0.06],"secondaire"), B([0,-0.02,0.06],[1.36,1.94,0.14]), B([0,0.82,0.2],[1.1,0.3,0.08],"#FFFFFF")],
   "plan": [{"t":"r","c":[0,0.82],"d":[1.0,0.25]}]},
 "chabudai": {"ref": [0.9, 0.9, 0.33], "solides": [B([0,0,0.29],[0.9,0.9,0.04]), *[B([x,y,0],[0.06,0.06,0.29],"secondaire") for x in (-0.38,0.38) for y in (-0.38,0.38)]]},
 "zabuton": {"ref": [0.55, 0.55, 0.08], "solides": [B([0,0,0],[0.55,0.55,0.08])]},
 "tatami": {"ref": [0.9, 1.8, 0.02], "solides": [B([0,0,0],[0.9,1.8,0.02])], "plan": [{"t":"r","c":[0,0],"d":[0.84,1.74]}]},
 "paravent": {"ref": [1.6, 0.06, 1.7], "solides": [B([x,0,0.05],[0.38,0.03,1.65], "principal", op=0.85) for x in (-0.6,-0.2,0.2,0.6)] + [B([x,0,0],[0.02,0.06,1.7],"secondaire") for x in (-0.8,-0.4,0,0.4,0.8)]},
 "banquette": {"ref": [2.0, 0.8, 0.75], "solides": [B([0,0,0],[2.0,0.8,0.3],"secondaire"), B([0,-0.05,0.3],[2.0,0.7,0.14]), B([0,0.32,0.44],[2.0,0.16,0.31],"accent")],
   "plan": [{"t":"l","p":[-1.0,0.24,1.0,0.24]}]},
 "banc": {"ref": [1.4, 0.4, 0.45], "solides": [B([0,0,0.4],[1.4,0.4,0.05]), B([-0.6,0,0],[0.06,0.36,0.4],"secondaire"), B([0.6,0,0],[0.06,0.36,0.4],"secondaire")]},
 "lanterne": {"ref": [0.3, 0.3, 0.6], "solides": [C([0,0,0],0.12,0.5,"principal",op=0.8), C([0,0,0.5],0.06,0.1,"secondaire")], "plan": [{"t":"o","c":[0,0],"r":0.1}]},
 "lanterne-murale": {"ref": [0.25, 0.15, 0.4], "solides": [B([0,0,0],[0.2,0.12,0.4],"principal",op=0.8)]},
 "tabouret": {"ref": [0.4, 0.4, 0.45], "solides": [C([0,0,0],0.17,0.08,"secondaire"), C([0,0,0.08],0.09,0.3), C([0,0,0.38],0.2,0.07)], "plan": [{"t":"o","c":[0,0],"r":0.12}]},
 "tabouret-bar": {"ref": [0.4, 0.4, 0.75], "solides": [C([0,0,0],0.17,0.03,"secondaire"), C([0,0,0.03],0.03,0.65,"secondaire"), C([0,0,0.68],0.18,0.07)]},
 "panier": {"ref": [0.45, 0.45, 0.5], "solides": [C([0,0,0],0.22,0.5)], "plan": [{"t":"o","c":[0,0],"r":0.16}]},
 "tenture": {"ref": [1.2, 0.02, 1.6], "solides": [B([0,0,0],[1.2,0.02,1.6]), B([0,0,1.55],[1.3,0.03,0.05],"secondaire")]},
 "lit-baldaquin": {"ref": [1.7, 2.2, 2.1], "solides": [B([0,0,0],[1.7,2.2,0.35],"secondaire"), B([0,-0.02,0.35],[1.6,2.0,0.2],"#EEEAE2"), B([0,1.08,0],[1.7,0.06,1.1],"secondaire"),
   *[B([x,y,0],[0.08,0.08,2.1],"secondaire") for x in (-0.81,0.81) for y in (-1.06,1.06)], B([0,0,2.05],[1.7,2.2,0.05],"principal",op=0.5,pointille=True)]},
 "hamac": {"ref": [3.0, 1.0, 1.0], "solides": [B([-1.45,0,0],[0.08,0.08,1.0],"secondaire"), B([1.45,0,0],[0.08,0.08,1.0],"secondaire"), B([0,0,0.55],[2.4,0.9,0.05])],
   "plan": [{"t":"pl","p":[-1.45,0,-1.1,0.45,1.1,0.45,1.45,0,1.1,-0.45,-1.1,-0.45,-1.45,0]}]},
 "pergola": {"ref": [3.0, 3.0, 2.5], "solides": [*[B([x,y,0],[0.12,0.12,2.4],"secondaire") for x in (-1.44,1.44) for y in (-1.44,1.44)],
   *[B([0,y,2.4],[3.0,0.12,0.1],"secondaire") for y in (-1.44,1.44)], *[B([x,0,2.5],[0.06,3.0,0.08],"principal") for x in (-1.2,-0.6,0,0.6,1.2)]],
   "plan": [{"t":"r","c":[0,0],"d":[2.9,2.9]}]},
 "abri-voiture": {"ref": [3.0, 5.0, 2.4], "solides": [*[B([x,y,0],[0.1,0.1,2.3],"secondaire") for x in (-1.45,1.45) for y in (-2.4,0,2.4)], B([0,0,2.3],[3.0,5.0,0.1],"principal",pointille=True)],
   "plan": [{"t":"l","p":[-1.5,-2.5,1.5,2.5]},{"t":"l","p":[-1.5,2.5,1.5,-2.5]}]},
 "piscine-hors-sol": {"ref": [3.6, 3.6, 1.2], "solides": [C([0,0,0],1.8,1.2,"secondaire"), C([0,0,1.0],1.7,0.18,"#4FB3D9",op=0.8)], "plan": [{"t":"o","c":[0,0],"r":1.65}]},
 "barbecue": {"ref": [1.2, 0.6, 1.0], "solides": [B([0,0,0],[1.2,0.6,0.85],"secondaire"), B([0,0,0.85],[0.7,0.5,0.15],"principal")], "plan": [{"t":"r","c":[0,0],"d":[0.7,0.5]}]},
 "bureau-angle": {"ref": [1.6, 1.4, 0.75], "solides": [B([0,0.4,0.71],[1.6,0.6,0.04]), B([-0.5,-0.3,0.71],[0.6,0.8,0.04]), B([0.75,0.4,0],[0.04,0.56,0.71],"secondaire"), B([-0.75,-0.3,0],[0.04,0.76,0.71],"secondaire")],
   "plan": [{"t":"pl","p":[-0.8,0.7,0.8,0.7,0.8,0.1,-0.2,0.1,-0.2,-0.7,-0.8,-0.7,-0.8,0.7]}]},
 "chaise-bureau": {"ref": [0.6, 0.6, 1.1], "solides": [C([0,0,0],0.3,0.05,"secondaire"), C([0,0,0.05],0.03,0.4,"secondaire"), B([0,0,0.45],[0.5,0.5,0.08]), B([0,0.24,0.55],[0.46,0.06,0.55])]},
 "lits-superposes": {"ref": [0.97, 2.05, 1.6], "solides": [*[B([x,y,0],[0.05,0.05,1.6],"secondaire") for x in (-0.46,0.46) for y in (-1.0,1.0)], B([0,0,0.2],[0.95,2.0,0.18],"#EEEAE2"), B([0,0,1.1],[0.95,2.0,0.18],"#EEEAE2"), B([0,-0.4,0.38],[0.93,1.2,0.04]), B([0,-0.4,1.28],[0.93,1.2,0.04])],
   "plan": [{"t":"l","p":[-0.48,-1.0,0.48,1.0]}]},
 "berceau": {"ref": [0.65, 1.25, 0.9], "solides": [B([0,0,0.25],[0.65,1.25,0.15],"#EEEAE2"), B([0,-0.6,0],[0.65,0.04,0.9],"secondaire"), B([0,0.6,0],[0.65,0.04,0.9],"secondaire"), B([-0.31,0,0.4],[0.03,1.25,0.5],"principal",op=0.5), B([0.31,0,0.4],[0.03,1.25,0.5],"principal",op=0.5)]},
 "dressing": {"ref": [2.0, 0.6, 2.2], "solides": [B([x,0,0],[0.03,0.6,2.2],"secondaire") for x in (-0.985,-0.33,0.33,0.985)] + [B([0,0.02,z],[2.0,0.56,0.03]) for z in (0.3,1.0,1.9)] + [C([-0.66,0,1.75],0.015,0.01,"accent")],
   "plan": [{"t":"l","p":[-1.0,0,1.0,0]}]},
 "penderie": {"ref": [1.2, 0.5, 1.7], "solides": [B([-0.58,0,0],[0.04,0.5,1.7],"secondaire"), B([0.58,0,0],[0.04,0.5,1.7],"secondaire"), B([0,0,1.6],[1.2,0.04,0.04],"secondaire"), B([0,0,0.9],[1.0,0.35,0.7],"principal",op=0.7)],
   "plan": [{"t":"l","p":[-0.58,0,0.58,0]}]},
 "lave-linge": {"ref": [0.6, 0.6, 0.85], "solides": [B([0,0,0],[0.6,0.6,0.85]), C([0,-0.29,0.3],0.18,0.02,"secondaire")], "plan": [{"t":"o","c":[0,-0.05],"r":0.2}]},
 "etendoir": {"ref": [1.6, 0.6, 1.0], "solides": [B([0,0,0.95],[1.6,0.6,0.03],"principal",op=0.6), B([-0.7,0,0],[0.03,0.55,0.95],"secondaire"), B([0.7,0,0],[0.03,0.55,0.95],"secondaire")]},
 "comptoir": {"ref": [2.0, 0.7, 1.05], "solides": [B([0,0.05,0],[2.0,0.6,1.0],"secondaire"), B([0,0,1.0],[2.0,0.7,0.05])], "plan": [{"t":"l","p":[-1.0,-0.25,1.0,-0.25]}]},
 "etagere-magasin": {"ref": [1.0, 0.5, 2.0], "solides": [B([x,0,0],[0.04,0.5,2.0],"secondaire") for x in (-0.48,0.48)] + [B([0,0,z],[1.0,0.5,0.03]) for z in (0.1,0.55,1.0,1.45,1.9)] + [B([0,0.24,0],[1.0,0.02,2.0],"secondaire")]},
 "vitrine": {"ref": [1.2, 0.6, 1.0], "solides": [B([0,0,0],[1.2,0.6,0.15],"secondaire"), B([0,0,0.15],[1.2,0.6,0.85],"#BFE3F2",op=0.35)]},
 "autel": {"ref": [1.0, 0.45, 1.1], "solides": [B([0,0,0],[1.0,0.45,0.8]), B([0,0.2,0.8],[1.0,0.05,0.3],"secondaire"), C([-0.3,-0.05,0.8],0.04,0.15,"accent"), C([0.3,-0.05,0.8],0.04,0.15,"accent")]},
 "lutrin": {"ref": [0.5, 0.45, 1.1], "solides": [B([0,0,0],[0.4,0.35,0.05],"secondaire"), B([0,0,0.05],[0.06,0.06,0.95],"secondaire"), B([0,0,1.0],[0.5,0.4,0.05])]},
 "banc-musculation": {"ref": [0.6, 1.3, 1.2], "solides": [B([0,0,0.35],[0.3,1.2,0.1]), B([0,-0.5,0],[0.5,0.08,0.35],"secondaire"), B([0,0.5,0],[0.5,0.08,0.35],"secondaire"), B([-0.28,0.45,0],[0.05,0.05,1.2],"secondaire"), B([0.28,0.45,0],[0.05,0.05,1.2],"secondaire")]},
 "tapis-course": {"ref": [0.8, 1.8, 1.35], "solides": [B([0,-0.05,0],[0.8,1.7,0.2],"secondaire"), B([0,-0.05,0.2],[0.5,1.5,0.02]), B([0,0.85,0],[0.7,0.08,1.35],"secondaire")]},
 "velo-appartement": {"ref": [0.55, 1.1, 1.3], "solides": [B([0,0,0],[0.5,1.0,0.06],"secondaire"), C([0,0.35,0.06],0.2,0.08,"principal"), B([0,-0.2,0.06],[0.06,0.06,0.85],"secondaire"), B([0,-0.2,0.9],[0.25,0.3,0.08]), B([0,0.4,0.06],[0.06,0.06,1.2],"secondaire"), B([0,0.42,1.2],[0.5,0.06,0.04],"secondaire")]},
}

def obj(id, nom, cat, forme, l, p, h, col, sec=None, styles=None, pieces=None, mots=None, classe="IfcFurniture", alt=0, pose=None, desc=None):
    o = {"id": id, "nom": nom, "categorie": cat, "forme": forme, "largeur": l, "profondeur": p, "hauteur": h}
    if alt: o["altitude"] = alt
    o["couleurs"] = {"principal": col, **({"secondaire": sec} if sec else {})}
    o["ifc"] = {"classe": classe, "typePredefini": "USERDEFINED"}
    if styles: o["styles"] = styles
    if pieces: o["pieces"] = pieces
    if mots: o["motsCles"] = mots
    if pose: o["pose"] = pose
    if desc: o["description"] = desc
    return o

M = []
S = "scandinave"; J = "japonais"; I = "industriel"; MA = "marocain"; AF = "africain contemporain"; CL = "classique français"; US = "américain"; ME = "méditerranéen"; TR = "tropical"; MI = "minimaliste"
# Japonais
for l, n in ((0.9, "1 place"), (1.4, "2 places"), (1.6, "2 places large")):
    M.append(obj(f"futon-{int(l*100)}", f"Futon {n} ({int(l*100)} × 200)", "Chambre", "futon", l, 2.0, 0.22, "#E8E2D4", "#7A6A55", [J, MI], ["Chambre"], ["lit", "matelas", "sol"]))
M.append(obj("chabudai", "Table basse chabudai", "Salon", "chabudai", 0.9, 0.9, 0.33, "#8B5A2B", "#5E3B1C", [J], ["Salon", "Salle à manger"], ["table basse", "bois"]))
M.append(obj("chabudai-120", "Table chabudai rectangulaire 120", "Salle à manger", "chabudai", 1.2, 0.75, 0.33, "#8B5A2B", "#5E3B1C", [J], ["Salle à manger", "Salon"], ["table", "basse"]))
M.append(obj("zabuton", "Coussin de sol zabuton", "Salon", "zabuton", 0.55, 0.55, 0.08, "#3F5A7A", None, [J], ["Salon", "Salle à manger"], ["coussin", "assise", "sol"], pose={"siege": True}))
M.append(obj("tatami", "Tatami 90 × 180", "Salon", "tatami", 0.9, 1.8, 0.02, "#C9C08A", None, [J], ["Salon", "Chambre"], ["natte", "sol"]))
M.append(obj("paravent", "Paravent 4 panneaux", "Salon", "paravent", 1.6, 0.06, 1.7, "#F3EEE2", "#4A3B2C", [J, CL], ["Salon", "Chambre"], ["séparation", "shoji", "cloison mobile"]))
# Marocain
for l in (2.0, 3.0):
    M.append(obj(f"banquette-marocaine-{int(l*100)}", f"Banquette marocaine (sedari) {int(l*100)} cm", "Salon", "banquette", l, 0.8, 0.75, "#A3362E", "#6B3E26", [MA], ["Salon"], ["sedari", "canapé", "salon marocain"], pose={"accent": None} and None))
    M[-1]["couleurs"]["accent"] = "#D9A441"
M.append(obj("pouf-cuir", "Pouf en cuir", "Salon", "tabouret", 0.5, 0.5, 0.4, "#B5763C", "#8A5A2E", [MA, AF], ["Salon", "Chambre"], ["pouf", "assise"], pose={"siege": True}))
M.append(obj("table-marocaine", "Table basse ronde plateau cuivre", "Salon", "table-basse-ronde", 0.7, 0.7, 0.45, "#B87333", "#5E3B1C", [MA], ["Salon"], ["plateau", "thé"]))
M.append(obj("lanterne-sol", "Lanterne ajourée à poser", "Luminaires", "lanterne", 0.3, 0.3, 0.6, "#C99A3A", "#7A5A1E", [MA, ME], ["Salon", "Extérieur"], ["lampe", "fanal"], classe="IfcLightFixture"))
M.append(obj("lanterne-murale", "Lanterne murale ajourée", "Luminaires", "lanterne-murale", 0.25, 0.15, 0.4, "#C99A3A", None, [MA, ME], ["Salon", "Entrée"], ["applique"], classe="IfcLightFixture", alt=1.7, pose={"mural": True}))
# Africain contemporain
M.append(obj("tabouret-sculpte", "Tabouret sculpté en bois", "Salon", "tabouret", 0.4, 0.4, 0.45, "#6B4226", "#3E2614", [AF, TR], ["Salon", "Chambre"], ["tabouret", "bois", "artisanat"], pose={"siege": True}))
M.append(obj("tenture-wax", "Tenture murale en pagne wax", "Décoration murale", "tenture", 1.2, 0.02, 1.6, "#E2761B", "#3E2614", [AF], ["Salon", "Chambre"], ["pagne", "wax", "tissu", "tableau"], alt=0.8, pose={"mural": True}))
M.append(obj("panier-tresse", "Panier en vannerie tressée", "Rangements", "panier", 0.45, 0.45, 0.5, "#C8A46B", None, [AF, TR, S], ["Salon", "Chambre", "Salle d'eau"], ["vannerie", "corbeille", "osier", "rangement"]))
M.append(obj("table-basse-teck", "Table basse en teck massif", "Salon", "table-basse", 1.2, 0.65, 0.4, "#7B4A24", "#5A3418", [AF, TR], ["Salon"], ["teck", "bois"]))
M.append(obj("canape-bois-coussins", "Canapé en bois et coussins wax", "Salon", "canape-3", 2.0, 0.85, 0.85, "#E2761B", "#6B4226", [AF], ["Salon"], ["canapé", "wax", "bois"]))
# Classique français
M.append(obj("bergere", "Fauteuil bergère", "Salon", "fauteuil", 0.75, 0.75, 1.0, "#C9B79C", "#8A6E48", [CL], ["Salon", "Chambre"], ["fauteuil", "louis"]))
M.append(obj("commode-galbee", "Commode galbée", "Chambre", "commode", 1.1, 0.5, 0.88, "#8A5A35", "#5E3B1C", [CL], ["Chambre", "Salon"], ["commode", "tiroirs"]))
M.append(obj("lit-baldaquin-160", "Lit à baldaquin 160 × 200", "Chambre", "lit-baldaquin", 1.75, 2.2, 2.1, "#F2EEE6", "#5E3B1C", [CL, TR], ["Chambre"], ["lit", "ciel de lit", "moustiquaire"]))
M.append(obj("buffet-vaisselier", "Buffet vaisselier", "Salle à manger", "armoire", 1.4, 0.5, 2.0, "#9A7A55", "#6B4E30", [CL, ME], ["Salle à manger", "Cuisine"], ["vaisselier", "rangement"]))
# Américain
M.append(obj("canape-sectionnel", "Canapé sectionnel en L", "Salon", "canape-angle", 3.0, 2.0, 0.9, "#6F7782", "#8E96A0", [US], ["Salon"], ["canapé", "angle", "sectionnel"]))
M.append(obj("fauteuil-inclinable", "Fauteuil inclinable", "Salon", "fauteuil", 0.95, 0.95, 1.05, "#5A4636", "#3E3026", [US], ["Salon"], ["relax", "fauteuil"]))
M.append(obj("lit-king", "Lit king 193 × 203", "Chambre", "lit-2", 1.98, 2.15, 1.1, "#ECE7DC", "#4B4F55", [US], ["Chambre"], ["lit", "king size", "grand lit"]))
M.append(obj("tabouret-bar", "Tabouret de bar", "Cuisine", "tabouret-bar", 0.4, 0.4, 0.75, "#2F2F2F", "#8A8A8A", [US, I], ["Cuisine"], ["tabouret", "comptoir", "îlot"], pose={"siege": True}))
# Industriel
M.append(obj("etagere-metal-bois", "Étagère métal et bois", "Rangements", "bibliotheque", 1.0, 0.4, 1.9, "#7B5A3C", "#2B2B2B", [I], ["Salon", "Bureau"], ["étagère", "bibliothèque", "loft"]))
M.append(obj("table-industrielle-6", "Table bois et métal 6 places", "Salle à manger", "table-6", 1.8, 1.8, 0.9, "#7B5A3C", "#2B2B2B", [I], ["Salle à manger"], ["table", "loft"]))
# Méditerranéen
M.append(obj("banc-maconne", "Banc maçonné enduit", "Salon", "banquette", 2.0, 0.6, 0.75, "#EDE6D8", "#C9BFA9", [ME], ["Salon", "Extérieur"], ["banquette", "chaux"]))
M[-1]["couleurs"]["accent"] = "#2F6FA5"
M.append(obj("table-fer-forge", "Table ronde fer forgé 4 places", "Salle à manger", "table-ronde-4", 1.7, 1.7, 0.85, "#3B3B3B", "#D9D2C3", [ME], ["Salle à manger", "Extérieur"], ["table", "fer forgé"]))
# Tropical
M.append(obj("canape-rotin", "Canapé en rotin 2 places", "Salon", "canape-2", 1.5, 0.8, 0.85, "#C8A46B", "#F2EAD8", [TR], ["Salon", "Extérieur"], ["rotin", "osier", "canapé"]))
M.append(obj("fauteuil-rotin", "Fauteuil en rotin", "Salon", "fauteuil", 0.8, 0.8, 0.9, "#C8A46B", "#F2EAD8", [TR], ["Salon", "Extérieur"], ["rotin", "osier"]))
M.append(obj("fauteuil-bambou", "Fauteuil en bambou", "Salon", "fauteuil", 0.75, 0.75, 0.85, "#B89B5E", "#E8E0C8", [TR], ["Salon", "Extérieur"], ["bambou"]))
# Scandinave / minimaliste
M.append(obj("chaise-scandinave", "Chaise scandinave", "Salle à manger", "chaise", 0.47, 0.52, 0.82, "#E9E6DF", "#C9A26B", [S], ["Salle à manger", "Bureau"], ["chaise", "bois clair"], pose={"siege": True}))
M.append(obj("table-ronde-scandinave", "Table ronde bois clair 4 places", "Salle à manger", "table-ronde-4", 1.8, 1.8, 0.9, "#D9C29C", "#F2EEE6", [S], ["Salle à manger"], ["table ronde"]))
M.append(obj("lit-plateforme-160", "Lit plateforme bas 160 × 200", "Chambre", "lit-2", 1.7, 2.1, 0.8, "#E9E6DF", "#B9A27E", [MI, J], ["Chambre"], ["lit", "bas"]))
M.append(obj("console-murale", "Console fine", "Salon", "buffet", 1.2, 0.3, 0.8, "#2B2B2B", "#E9E6DF", [MI, S], ["Salon", "Entrée"], ["console", "entrée"]))
# Bureau / télétravail
for l in (1.4, 1.6):
    M.append(obj(f"bureau-angle-{int(l*100)}", f"Bureau d'angle {int(l*100)} cm", "Bureau", "bureau-angle", l, 1.4, 0.75, "#E9E6DF", "#6F7782", [MI], ["Bureau", "Chambre"], ["bureau", "télétravail", "angle"], pose={"table": True, "contreMur": True, "avant": 0.7}))
M.append(obj("bureau-140", "Bureau droit 140 cm", "Bureau", "bureau", 1.4, 0.7, 0.75, "#D9C29C", "#2B2B2B", [S, I], ["Bureau", "Chambre"], ["bureau", "télétravail"]))
M.append(obj("fauteuil-bureau", "Fauteuil de bureau à roulettes", "Bureau", "chaise-bureau", 0.6, 0.6, 1.1, "#2F3640", "#8A8F96", None, ["Bureau", "Chambre"], ["chaise", "siège", "télétravail"], pose={"siege": True}))
M.append(obj("caisson-bureau", "Caisson 3 tiroirs", "Bureau", "commode", 0.42, 0.55, 0.6, "#E9E6DF", "#8A8F96", None, ["Bureau"], ["tiroirs", "rangement"]))
M.append(obj("armoire-dossiers", "Armoire à dossiers", "Bureau", "armoire", 0.9, 0.45, 1.9, "#C9CDD2", "#8A8F96", [I], ["Bureau"], ["classeurs", "rangement"]))
# Chambre d'enfant
M.append(obj("lit-enfant-70", "Lit enfant 70 × 140", "Chambre d'enfant", "lit-1", 0.78, 1.48, 0.8, "#F2EEE6", "#8FB3D9", None, ["Chambre d'enfant", "Chambre"], ["lit", "enfant"]))
M.append(obj("lits-superposes-90", "Lits superposés 90 × 190", "Chambre d'enfant", "lits-superposes", 0.97, 2.05, 1.6, "#9AA6B2", "#D9C29C", None, ["Chambre d'enfant", "Chambre"], ["lit", "superposé", "enfants"]))
M.append(obj("berceau", "Lit bébé à barreaux 60 × 120", "Chambre d'enfant", "berceau", 0.65, 1.25, 0.9, "#F2EEE6", "#D9C29C", None, ["Chambre d'enfant", "Chambre"], ["bébé", "lit"], pose={"contreMur": True, "cotes": 0.5}))
M.append(obj("coffre-jouets", "Coffre à jouets", "Chambre d'enfant", "commode", 0.8, 0.45, 0.5, "#8FB3D9", "#F2EEE6", None, ["Chambre d'enfant"], ["jouets", "rangement"]))
M.append(obj("bureau-enfant", "Bureau enfant 90 cm", "Chambre d'enfant", "bureau", 0.9, 0.55, 0.6, "#F2EEE6", "#8FB3D9", None, ["Chambre d'enfant"], ["bureau", "devoirs"]))
M.append(obj("tapis-jeux", "Tapis de jeux 120 × 180", "Chambre d'enfant", "tapis", 1.2, 1.8, 0.01, "#9CCB8A", None, None, ["Chambre d'enfant"], ["tapis", "jeux"]))
# Dressing
for l in (1.5, 2.0, 2.5):
    M.append(obj(f"dressing-{int(l*100)}", f"Dressing ouvert {int(l*100)} cm", "Dressing", "dressing", l, 0.6, 2.2, "#E9E6DF", "#B9A27E", None, ["Dressing", "Chambre"], ["penderie", "étagères", "rangement"]))
M.append(obj("penderie-mobile", "Penderie mobile", "Dressing", "penderie", 1.2, 0.5, 1.7, "#6F7782", "#2B2B2B", [I], ["Dressing", "Chambre"], ["portant", "vêtements"]))
M.append(obj("banc-dressing", "Banc de dressing", "Dressing", "banc", 1.0, 0.4, 0.45, "#D9C29C", "#8A6E48", None, ["Dressing", "Chambre", "Entrée"], ["banc", "chaussures"]))
# Buanderie
M.append(obj("lave-linge", "Lave-linge", "Buanderie", "lave-linge", 0.6, 0.6, 0.85, "#F4F5F6", "#9AA3AD", None, ["Buanderie", "Salle d'eau", "Cuisine"], ["machine à laver"], classe="IfcElectricAppliance"))
M.append(obj("seche-linge", "Sèche-linge", "Buanderie", "lave-linge", 0.6, 0.6, 0.85, "#F4F5F6", "#9AA3AD", None, ["Buanderie"], ["séchoir"], classe="IfcElectricAppliance", pose={"avant": 0.8, "contreMur": True}))
M.append(obj("bac-lavage", "Bac à laver sur pieds", "Buanderie", "lavabo", 0.6, 0.5, 0.85, "#E9ECEF", "#9AA3AD", None, ["Buanderie"], ["évier", "lavoir"], classe="IfcSanitaryTerminal"))
M.append(obj("etendoir", "Étendoir à linge", "Buanderie", "etendoir", 1.6, 0.6, 1.0, "#C9CDD2", "#8A8F96", None, ["Buanderie", "Extérieur"], ["séchoir", "linge"]))
M.append(obj("panier-linge", "Panier à linge", "Buanderie", "panier", 0.45, 0.45, 0.6, "#C8A46B", None, None, ["Buanderie", "Salle d'eau"], ["linge", "corbeille"]))
# Extérieur
for (l, p) in ((3.0, 3.0), (3.0, 4.0)):
    M.append(obj(f"pergola-{int(l*10)}x{int(p*10)}", f"Pergola {l:g} × {p:g} m", "Extérieur", "pergola", l, p, 2.5, "#8A6E48", "#6B4E30", [ME, TR], ["Extérieur"], ["terrasse", "ombrage", "tonnelle"]))
for d in (3.6, 4.6):
    M.append(obj(f"piscine-hors-sol-{int(d*10)}", f"Piscine hors-sol ronde Ø {d:g} m", "Extérieur", "piscine-hors-sol", d, d, 1.2, "#4FB3D9", "#D9DDE1", None, ["Extérieur"], ["bassin", "baignade"]))
M.append(obj("barbecue", "Barbecue maçonné", "Extérieur", "barbecue", 1.2, 0.6, 1.0, "#3B3B3B", "#B5643F", None, ["Extérieur"], ["grill", "cuisine d'été"]))
M.append(obj("hamac", "Hamac sur support", "Extérieur", "hamac", 3.0, 1.0, 1.0, "#E2761B", "#6B4226", [TR], ["Extérieur"], ["détente", "repos"]))
M.append(obj("abri-voiture", "Abri voiture (carport) 3 × 5 m", "Extérieur", "abri-voiture", 3.0, 5.0, 2.4, "#9AA3AD", "#6F7782", None, ["Extérieur"], ["carport", "garage", "auvent"]))
M.append(obj("banc-jardin", "Banc de jardin", "Extérieur", "banc", 1.5, 0.5, 0.45, "#8A6E48", "#3B3B3B", None, ["Extérieur"], ["banc"]))
# Commerce
for l in (1.5, 2.0, 3.0):
    M.append(obj(f"comptoir-{int(l*100)}", f"Comptoir de vente {int(l*100)} cm", "Commerce", "comptoir", l, 0.7, 1.05, "#D9C29C", "#5A6270", None, ["Commerce"], ["caisse", "accueil", "boutique"], pose={"table": True, "contreMur": False, "avant": 0.9}))
M.append(obj("etagere-magasin", "Étagère de magasin 100 cm", "Commerce", "etagere-magasin", 1.0, 0.5, 2.0, "#E9ECEF", "#6F7782", None, ["Commerce"], ["rayonnage", "gondole", "boutique"], pose={"avant": 0.9, "contreMur": True}))
M.append(obj("vitrine-comptoir", "Vitrine d'exposition", "Commerce", "vitrine", 1.2, 0.6, 1.0, "#BFE3F2", "#5A6270", None, ["Commerce"], ["présentoir", "vitrine"]))
# Religieux / culturel
M.append(obj("tapis-priere", "Tapis de prière", "Religieux et culturel", "tapis", 0.7, 1.2, 0.01, "#7A2E2E", None, [MA], ["Espace de prière", "Chambre", "Salon"], ["prière", "tapis"]))
M.append(obj("espace-priere", "Espace de prière (zone 2 × 2 m)", "Religieux et culturel", "tapis", 2.0, 2.0, 0.01, "#2F5D50", None, None, ["Espace de prière"], ["prière", "méditation", "recueillement"]))
M.append(obj("autel-familial", "Autel familial", "Religieux et culturel", "autel", 1.0, 0.45, 1.1, "#7B4A24", "#3E2614", [AF, J], ["Salon", "Espace de prière"], ["autel", "recueillement", "ancêtres"], pose={"contreMur": True}))
M[-1]["couleurs"]["accent"] = "#E8C96B"
M.append(obj("lutrin", "Lutrin (support de lecture)", "Religieux et culturel", "lutrin", 0.5, 0.45, 1.1, "#7B4A24", "#5A3418", None, ["Espace de prière", "Bureau"], ["pupitre", "lecture"]))
M.append(obj("banc-assemblee", "Banc d'assemblée 2 m", "Religieux et culturel", "banc", 2.0, 0.45, 0.45, "#8A6E48", "#6B4E30", None, ["Espace de prière"], ["banc", "assemblée"]))
# Sport
M.append(obj("tapis-sport", "Tapis de sol (sport, yoga)", "Sport", "tapis", 0.6, 1.8, 0.01, "#3F7FBF", None, None, ["Sport", "Chambre", "Salon"], ["yoga", "gym", "fitness"]))
M.append(obj("banc-musculation", "Banc de musculation", "Sport", "banc-musculation", 0.6, 1.3, 1.2, "#2B2B2B", "#8A8F96", None, ["Sport"], ["musculation", "gym"], pose={"cotes": 0.6}))
M.append(obj("tapis-course", "Tapis de course", "Sport", "tapis-course", 0.8, 1.8, 1.35, "#2B2B2B", "#5A6270", None, ["Sport"], ["course", "cardio"], classe="IfcElectricAppliance", pose={"avant": 0.0}))
M.append(obj("velo-appartement", "Vélo d'appartement", "Sport", "velo-appartement", 0.55, 1.1, 1.3, "#2B2B2B", "#C63D3D", None, ["Sport"], ["vélo", "cardio"]))

for o in M:
    assert o["forme"] in F or o["forme"] in ("tapis","table-basse-ronde","fauteuil","commode","armoire","canape-angle","lit-2","lit-1","bibliotheque","table-6","table-ronde-4","canape-2","canape-3","chaise","buffet","bureau","lavabo","table-basse"), o["id"]
    if o.get("pose") is None: o.pop("pose", None)

racine = os.path.join(os.path.dirname(__file__), "..", "catalogue")
with open(os.path.join(racine, "mobilier-monde.json"), "w", encoding="utf-8") as f:
    f.write('{\n  "$commentaire": "Mobilier du monde (styles) et nouvelles catégories. Généré par outils/generer_catalogue_monde.py (même format que mobilier.json, + styles, pieces, pose). Objets génériques, sans marque.",\n  "elements": [\n')
    f.write(",\n".join("    " + json.dumps(o, ensure_ascii=False) for o in M))
    f.write("\n  ]\n}\n")
with open(os.path.join(racine, "formes-monde.json"), "w", encoding="utf-8") as f:
    f.write('{\n  "$commentaire": "Recettes de formes des meubles du monde (même format que formes.json).",\n  "formes": {\n')
    f.write(",\n".join(f'    "{k}": ' + json.dumps(v, ensure_ascii=False) for k, v in F.items()))
    f.write("\n  }\n}\n")
print(len(M), "éléments,", len(F), "formes")
