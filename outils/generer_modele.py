"""
generer_modele.py
=================

Ce script crée un fichier IFC (le format standard des maquettes BIM, lu par
ArchiCAD, Revit, etc.) qui contient une pièce simple :

    - 4 murs
    - une dalle de sol
    - une porte
    - une fenêtre

(C'est le tout premier prototype du projet, conservé comme exemple
d'utilisation d'IfcOpenShell. L'application Ossature, elle, exporte
ses fichiers IFC directement depuis le navigateur : lib/export/ifc.ts.)

Le fichier est enregistré à côté de ce script : outils/piece.ifc

Pour le lancer, tapez dans le terminal :

    python outils/generer_modele.py
"""

import os

import numpy as np  # bibliothèque de calcul, utilisée pour positionner les objets
import ifcopenshell
import ifcopenshell.api
# Les "boîtes à outils" d'IfcOpenShell dont on a besoin :
import ifcopenshell.api.root        # créer des objets (mur, porte...)
import ifcopenshell.api.unit        # unités (mètres)
import ifcopenshell.api.context     # contexte de dessin 3D
import ifcopenshell.api.aggregate   # hiérarchie Terrain > Bâtiment > Étage
import ifcopenshell.api.spatial     # ranger un objet dans un étage
import ifcopenshell.api.geometry    # formes 3D et positions
import ifcopenshell.api.feature     # percer des trous (portes, fenêtres)
import ifcopenshell.api.pset        # propriétés (informations attachées aux objets)


# =============================================================================
# 1. LES DIMENSIONS DE LA PIÈCE (en mètres)
#    -> Modifiez ces valeurs, relancez le script, et la maquette change !
# =============================================================================

LONGUEUR_PIECE = 5.0       # longueur intérieure de la pièce (axe X)
LARGEUR_PIECE = 4.0        # largeur intérieure de la pièce (axe Y)
EPAISSEUR_MUR = 0.20       # épaisseur des murs (20 cm)
HAUTEUR_MUR = 2.70         # hauteur des murs
EPAISSEUR_DALLE = 0.20     # épaisseur de la dalle de sol

# La porte (placée dans le mur du bas, appelé "mur Sud")
LARGEUR_PORTE = 0.90
HAUTEUR_PORTE = 2.10
POSITION_PORTE = 1.00      # distance entre le coin intérieur gauche et la porte

# La fenêtre (placée dans le mur du haut, appelé "mur Nord")
LARGEUR_FENETRE = 1.20
HAUTEUR_FENETRE = 1.20
HAUTEUR_ALLEGE = 0.90      # hauteur entre le sol et le bas de la fenêtre
POSITION_FENETRE = 2.00    # distance entre le coin intérieur gauche et la fenêtre

# L'endroit où le fichier est enregistré
FICHIER_SORTIE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "piece.ifc")


# =============================================================================
# 2. PETITE FONCTION D'AIDE POUR PLACER UN OBJET DANS L'ESPACE
# =============================================================================

def matrice_position(x, y, z, rotation_degres=0.0):
    """
    Crée une "matrice de placement" : un tableau de nombres qui dit
    où se trouve un objet (x, y, z) et de combien il est tourné
    autour de l'axe vertical (en degrés).
    """
    angle = np.radians(rotation_degres)
    matrice = np.eye(4)  # matrice "neutre" : pas de déplacement, pas de rotation
    matrice[0][0] = np.cos(angle)
    matrice[0][1] = -np.sin(angle)
    matrice[1][0] = np.sin(angle)
    matrice[1][1] = np.cos(angle)
    matrice[0][3] = x
    matrice[1][3] = y
    matrice[2][3] = z
    return matrice


# =============================================================================
# 3. CRÉATION DU PROJET IFC
# =============================================================================

# Un fichier IFC vide, au format IFC4 (version récente et très répandue)
modele = ifcopenshell.file(schema="IFC4")

# Le projet : c'est la "racine" de tout fichier IFC
projet = ifcopenshell.api.root.create_entity(modele, ifc_class="IfcProject",
                                             name="Ma première pièce")

# Les unités : on travaille en mètres (longueurs), m² (surfaces) et m³ (volumes)
metre = ifcopenshell.api.unit.add_si_unit(modele, unit_type="LENGTHUNIT")
metre_carre = ifcopenshell.api.unit.add_si_unit(modele, unit_type="AREAUNIT")
metre_cube = ifcopenshell.api.unit.add_si_unit(modele, unit_type="VOLUMEUNIT")
ifcopenshell.api.unit.assign_unit(modele, units=[metre, metre_carre, metre_cube])

# Le "contexte" de géométrie : il indique qu'on dessine un modèle 3D
contexte_3d = ifcopenshell.api.context.add_context(modele, context_type="Model")
contexte_corps = ifcopenshell.api.context.add_context(
    modele,
    context_type="Model",
    context_identifier="Body",   # "Body" = le volume visible des objets
    target_view="MODEL_VIEW",
    parent=contexte_3d,
)

# La hiérarchie spatiale : Terrain > Bâtiment > Étage
terrain = ifcopenshell.api.root.create_entity(modele, ifc_class="IfcSite", name="Terrain")
batiment = ifcopenshell.api.root.create_entity(modele, ifc_class="IfcBuilding", name="Bâtiment")
etage = ifcopenshell.api.root.create_entity(modele, ifc_class="IfcBuildingStorey", name="Rez-de-chaussée")

ifcopenshell.api.aggregate.assign_object(modele, relating_object=projet, products=[terrain])
ifcopenshell.api.aggregate.assign_object(modele, relating_object=terrain, products=[batiment])
ifcopenshell.api.aggregate.assign_object(modele, relating_object=batiment, products=[etage])

# On place ces éléments à l'origine (0, 0, 0)
for element in (terrain, batiment, etage):
    ifcopenshell.api.geometry.edit_object_placement(modele, product=element)


# =============================================================================
# 4. LES MURS
# =============================================================================
# Repère : le coin intérieur en bas à gauche de la pièce est en (0, 0).
# Un mur est dessiné comme une boîte qui part de son point d'origine,
# s'allonge sur sa "longueur" et s'épaissit vers sa gauche.

L = LONGUEUR_PIECE
W = LARGEUR_PIECE
e = EPAISSEUR_MUR

# (nom, x, y, rotation en degrés, longueur)
liste_murs = [
    ("Mur Sud",   -e,    -e, 0,  L + 2 * e),  # mur du bas
    ("Mur Nord",  -e,     W, 0,  L + 2 * e),  # mur du haut
    ("Mur Ouest",  0,     0, 90, W),          # mur de gauche
    ("Mur Est",   L + e,  0, 90, W),          # mur de droite
]

murs = {}  # on garde les murs dans un dictionnaire pour y percer porte et fenêtre

for nom, x, y, rotation, longueur in liste_murs:
    mur = ifcopenshell.api.root.create_entity(modele, ifc_class="IfcWall", name=nom)

    # La forme 3D du mur : une boîte (longueur × épaisseur × hauteur)
    forme = ifcopenshell.api.geometry.add_wall_representation(
        modele, context=contexte_corps,
        length=longueur, height=HAUTEUR_MUR, thickness=EPAISSEUR_MUR,
    )
    ifcopenshell.api.geometry.assign_representation(modele, product=mur, representation=forme)

    # La position du mur dans la pièce
    ifcopenshell.api.geometry.edit_object_placement(
        modele, product=mur, matrix=matrice_position(x, y, 0, rotation))

    # On range le mur dans l'étage
    ifcopenshell.api.spatial.assign_container(modele, relating_structure=etage, products=[mur])

    # Quelques propriétés lisibles quand on clique sur le mur
    pset = ifcopenshell.api.pset.add_pset(modele, product=mur, name="Pset_WallCommon")
    ifcopenshell.api.pset.edit_pset(modele, pset=pset, properties={
        "IsExternal": True,
        "LoadBearing": True,
        "Reference": nom,
    })
    dims = ifcopenshell.api.pset.add_pset(modele, product=mur, name="Dimensions")
    ifcopenshell.api.pset.edit_pset(modele, pset=dims, properties={
        "Longueur (m)": float(longueur),
        "Hauteur (m)": float(HAUTEUR_MUR),
        "Epaisseur (m)": float(EPAISSEUR_MUR),
    })

    murs[nom] = mur


# =============================================================================
# 5. LA DALLE DE SOL
# =============================================================================

dalle = ifcopenshell.api.root.create_entity(modele, ifc_class="IfcSlab", name="Dalle de sol",
                                            predefined_type="FLOOR")

# Le contour de la dalle : un rectangle qui passe sous les murs
contour = [(-e, -e), (L + e, -e), (L + e, W + e), (-e, W + e)]
forme_dalle = ifcopenshell.api.geometry.add_slab_representation(
    modele, context=contexte_corps, depth=EPAISSEUR_DALLE, polyline=contour)
ifcopenshell.api.geometry.assign_representation(modele, product=dalle, representation=forme_dalle)

# La dalle est placée sous le niveau 0 (le dessus de la dalle = le sol de la pièce)
ifcopenshell.api.geometry.edit_object_placement(
    modele, product=dalle, matrix=matrice_position(0, 0, -EPAISSEUR_DALLE))
ifcopenshell.api.spatial.assign_container(modele, relating_structure=etage, products=[dalle])

pset_dalle = ifcopenshell.api.pset.add_pset(modele, product=dalle, name="Dimensions")
ifcopenshell.api.pset.edit_pset(modele, pset=pset_dalle, properties={
    "Longueur (m)": float(L + 2 * e),
    "Largeur (m)": float(W + 2 * e),
    "Epaisseur (m)": float(EPAISSEUR_DALLE),
    "Surface interieure (m2)": float(L * W),
})


# =============================================================================
# 6. FONCTION POUR PERCER UN MUR ET Y POSER UNE PORTE OU UNE FENÊTRE
# =============================================================================

def percer_et_remplir(mur, menuiserie, x, y, z, rotation, largeur, hauteur):
    """
    1) crée un "trou" (IfcOpeningElement) dans le mur,
    2) place la porte ou la fenêtre (menuiserie) dans ce trou.
    """
    trou = ifcopenshell.api.root.create_entity(modele, ifc_class="IfcOpeningElement",
                                               name="Ouverture " + menuiserie.Name)
    # Le trou est une boîte un peu plus épaisse que le mur, pour bien le traverser
    forme_trou = ifcopenshell.api.geometry.add_wall_representation(
        modele, context=contexte_corps,
        length=largeur, height=hauteur, thickness=EPAISSEUR_MUR + 0.10,
    )
    ifcopenshell.api.geometry.assign_representation(modele, product=trou, representation=forme_trou)
    # On décale le trou de 5 cm pour qu'il dépasse des deux côtés du mur
    ifcopenshell.api.geometry.edit_object_placement(
        modele, product=trou, matrix=matrice_position(x, y - 0.05, z, rotation))

    # Le trou "appartient" au mur : le mur est percé
    ifcopenshell.api.feature.add_feature(modele, feature=trou, element=mur)

    # La menuiserie est placée exactement dans le trou
    ifcopenshell.api.geometry.edit_object_placement(
        modele, product=menuiserie, matrix=matrice_position(x, y, z, rotation))
    ifcopenshell.api.feature.add_filling(modele, opening=trou, element=menuiserie)
    ifcopenshell.api.spatial.assign_container(modele, relating_structure=etage, products=[menuiserie])


# =============================================================================
# 7. LA PORTE (dans le mur Sud)
# =============================================================================

porte = ifcopenshell.api.root.create_entity(modele, ifc_class="IfcDoor", name="Porte d'entrée")
porte.OverallWidth = LARGEUR_PORTE
porte.OverallHeight = HAUTEUR_PORTE
forme_porte = ifcopenshell.api.geometry.add_door_representation(
    modele, context=contexte_corps,
    overall_width=LARGEUR_PORTE, overall_height=HAUTEUR_PORTE,
    operation_type="SINGLE_SWING_LEFT",
    lining_properties={"LiningDepth": EPAISSEUR_MUR},
)
ifcopenshell.api.geometry.assign_representation(modele, product=porte, representation=forme_porte)
percer_et_remplir(murs["Mur Sud"], porte,
                  x=POSITION_PORTE, y=-e, z=0, rotation=0,
                  largeur=LARGEUR_PORTE, hauteur=HAUTEUR_PORTE)


# =============================================================================
# 8. LA FENÊTRE (dans le mur Nord)
# =============================================================================

fenetre = ifcopenshell.api.root.create_entity(modele, ifc_class="IfcWindow", name="Fenêtre")
fenetre.OverallWidth = LARGEUR_FENETRE
fenetre.OverallHeight = HAUTEUR_FENETRE
forme_fenetre = ifcopenshell.api.geometry.add_window_representation(
    modele, context=contexte_corps,
    overall_width=LARGEUR_FENETRE, overall_height=HAUTEUR_FENETRE,
    lining_properties={"LiningDepth": EPAISSEUR_MUR, "LiningOffset": 0.0},
)
ifcopenshell.api.geometry.assign_representation(modele, product=fenetre, representation=forme_fenetre)
percer_et_remplir(murs["Mur Nord"], fenetre,
                  x=POSITION_FENETRE, y=W, z=HAUTEUR_ALLEGE, rotation=0,
                  largeur=LARGEUR_FENETRE, hauteur=HAUTEUR_FENETRE)


# =============================================================================
# 9. ENREGISTREMENT DU FICHIER
# =============================================================================

os.makedirs(os.path.dirname(FICHIER_SORTIE), exist_ok=True)  # crée le dossier s'il n'existe pas
modele.write(FICHIER_SORTIE)

print("Fichier IFC créé :", FICHIER_SORTIE)
print(f"  Pièce intérieure : {L} m x {W} m, murs de {e} m, hauteur {HAUTEUR_MUR} m")
print("  Éléments : 4 murs, 1 dalle, 1 porte, 1 fenêtre")
