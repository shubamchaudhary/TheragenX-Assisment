"""Create a disposable catalog for the live change exercise."""
import json
from pathlib import Path

catalog = json.loads(Path("catalog/field_catalog.json").read_text(encoding="utf-8"))
section = catalog["sections"][-1]["id"]
catalog["catalog_version"] += "-rehearsal"
catalog["fields"].append({
    "id": "follow_up_requested", "label": "Follow-up requested", "section": section,
    "type": "coded", "options": [{"code": "yes", "label": "Yes"}, {"code": "no", "label": "No"}],
    "guidance": "Extract only when the reporter explicitly requests or declines follow-up.",
})
bounded = next(f for f in catalog["fields"] if f["type"] == "integer" and "max" in f.get("validation", {}))
bounded["validation"]["max"] = 30
destination = Path(".local/drill/catalog.json")
destination.parent.mkdir(parents=True, exist_ok=True)
destination.write_text(json.dumps(catalog, indent=2, ensure_ascii=False), encoding="utf-8")
print(f"Created {destination}. Added Follow-up requested; {bounded['label']} now has a maximum of 30.")
