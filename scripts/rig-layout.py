"""Read the actual Studio mannequin. A prior personal R6 export can supplement its grip anchors."""
import base64
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

studio = Path(sys.argv[1])
extra = Path(sys.argv[2])
model = ET.parse(studio / "models/Thumbnails/Mannequins/R6.rbxmx")


def prop(node, name):
    return node.find("Properties/*[@name='%s']" % name)


def frame(node, name="CFrame"):
    cf = prop(node, name)
    names = ["X", "Y", "Z"] + ["R%d%d" % (r,c) for r in range(3) for c in range(3)]
    return [float(cf.find(p).text) for p in names]


parts = {}
refs = {}
for obj in model.findall(".//Item[@class='Part']"):
    name = prop(obj, "Name").text.lower().replace(" ", "")
    if name not in ("torso", "head", "leftarm", "rightarm", "leftleg", "rightleg"):
        continue
    parts[name] = {
        "frame": frame(obj),
        "attachments": {
            prop(node, "Name").text: frame(node)
            for node in obj.findall("Item[@class='Attachment']")
        }
    }
    refs[obj.attrib["referent"]] = name

for node in model.findall(".//Item[@class='Motor6D']"):
    if refs.get(prop(node, "Part0").text) != "torso":
        continue
    part = parts[refs[prop(node, "Part1").text]]
    part["c0"] = frame(node, "C0")
    part["c1"] = frame(node, "C1")

assert len(parts) == 6 and all("c0" in p for n,p in parts.items() if n != "torso")
reference = extra / "Rayro-R6.json"
if reference.exists():
    original = json.loads(reference.read_text())
    # Check all sources without ever shipping the input files.
    assert len(original["parts"]) == 6
    for source in original["parts"]:
        name = source["name"].lower().replace(" ", "")
        path = (studio / "avatar" / ("heads" if name == "head" else "meshes") / (name + ".mesh"))
        assert base64.b64decode(source["mesh"]) == path.read_bytes(), name
        for anchor,transform in source["attachments"].items():
            parts[name]["attachments"].setdefault(anchor, transform)
    assert base64.b64decode(original["face"]) == (studio / "textures/face.png").read_bytes()
    for name in ("girl","woman"):
        assert base64.b64decode(original[name]) == (extra / (name + ".mesh")).read_bytes(), name
    for name,suffix in (("shirt","ShirtTemplate"),("pants","PantsTemplate"),("tshirt","TShirt")):
        path = studio / "avatar/compositing" / ("Composit" + suffix + ".mesh")
        assert base64.b64decode(original["templates"][name]) == path.read_bytes(), name
    print("R6 reference matched 12/12", file=sys.stderr)
print(json.dumps(parts, separators=(",",":")))
