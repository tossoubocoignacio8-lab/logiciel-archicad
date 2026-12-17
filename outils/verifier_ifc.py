"""
verifier_ifc.py — vérifie un fichier IFC exporté par Ossature, avec IfcOpenShell
(la bibliothèque de référence pour lire les fichiers IFC).

Utilisation :
    python outils/verifier_ifc.py mon-projet.ifc

Il affiche le nombre d'éléments (murs, portes...) et les éventuelles erreurs
par rapport à la norme IFC4.
"""

import sys

import ifcopenshell
import ifcopenshell.validate

if len(sys.argv) < 2:
    print("Indiquez le fichier à vérifier, par exemple : python outils/verifier_ifc.py projet.ifc")
    sys.exit(1)

fichier = ifcopenshell.open(sys.argv[1])
print("Projet :", fichier.by_type("IfcProject")[0].Name)
for type_ifc, nom in [
    ("IfcWall", "Murs"),
    ("IfcDoor", "Portes"),
    ("IfcWindow", "Fenêtres"),
    ("IfcSlab", "Dalles"),
    ("IfcSpace", "Pièces"),
    ("IfcCovering", "Revêtements"),
    ("IfcFurnishingElement", "Meubles"),
    ("IfcFlowTerminal", "Sanitaires, électroménager, luminaires"),
    ("IfcTypeObject", "Types du catalogue"),
    ("IfcMaterial", "Matériaux"),
    ("IfcMaterialLayerSet", "Compositions de murs"),
]:
    print(f"  {nom} : {len(fichier.by_type(type_ifc))}")

journal = ifcopenshell.validate.json_logger()
ifcopenshell.validate.validate(fichier, journal, express_rules=True)
if journal.statements:
    print(f"\n{len(journal.statements)} problème(s) trouvé(s) :")
    for probleme in journal.statements[:20]:
        print(" -", probleme.get("message"))
    sys.exit(1)
print("\nAucune erreur : le fichier respecte la norme IFC4.")
