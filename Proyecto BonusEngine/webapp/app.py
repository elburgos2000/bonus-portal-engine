import os
import json
import io
import pandas as pd
from fastapi import FastAPI, HTTPException, Body, Query
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from collections import defaultdict

app = FastAPI(title="BonusEngine - Kestrel Telecom Performance Bonus System")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
STATIC_DIR = os.path.join(BASE_DIR, "static")
DB_FILE = os.path.join(DATA_DIR, "database.json")
CUSTOM_MODELS_FILE = os.path.join(DATA_DIR, "custom_models.json")

def load_database():
    if not os.path.exists(DB_FILE):
        return {}
    with open(DB_FILE, "r", encoding="utf-8") as f:
        return json.load(f)

def save_database(data):
    with open(DB_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

def load_custom_models():
    if not os.path.exists(CUSTOM_MODELS_FILE):
        return {}
    try:
        with open(CUSTOM_MODELS_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except:
        return {}

def save_custom_models(data):
    with open(CUSTOM_MODELS_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

def get_merged_campaigns():
    db = load_database()
    custom = load_custom_models()
    merged = {}
    for cid, camp in db.items():
        if cid in custom:
            c_over = custom[cid]
            merged[cid] = {
                **camp,
                "metadata": {**camp.get("metadata", {}), **c_over.get("metadata", {})},
                "gateway": {**camp.get("gateway", {}), **c_over.get("gateway", {})},
                "umbrales": {**camp.get("umbrales", {}), **c_over.get("umbrales", {})},
                "modificadores": c_over.get("modificadores", camp.get("modificadores", [])),
                "pagos_unitarios": c_over.get("pagos_unitarios", camp.get("pagos_unitarios", [])),
                "agentes": c_over.get("agentes", camp.get("agentes", [])),
                "is_customized": True
            }
        else:
            merged[cid] = {**camp, "is_customized": False}
    return merged

@app.get("/api/campaigns")
def get_campaigns():
    campaigns = get_merged_campaigns()
    result = []
    for cid, cdata in campaigns.items():
        meta = cdata.get("metadata", {})
        result.append({
            "id": cid,
            "title": cdata.get("title", cid),
            "source": cdata.get("source_file", ""),
            "cliente": meta.get("cliente", "Kestrel Telecom"),
            "lob": meta.get("lob", ""),
            "sublob": meta.get("sublob", ""),
            "periodo": meta.get("periodo", ""),
            "antiguedad": meta.get("antiguedad", ""),
            "total_agents": len(cdata.get("agentes", [])),
            "bono_base": meta.get("bono_base", 263400),
            "is_customized": cdata.get("is_customized", False)
        })
    return result

@app.get("/api/campaign/{campaign_id}")
def get_campaign(campaign_id: str):
    campaigns = get_merged_campaigns()
    if campaign_id not in campaigns:
        raise HTTPException(status_code=404, detail="Campaña no encontrada")
    return campaigns[campaign_id]

@app.get("/api/duplicates")
def get_duplicates():
    campaigns = get_merged_campaigns()
    bms_map = defaultdict(list)
    citrix_map = defaultdict(list)

    for cid, camp in campaigns.items():
        title = camp.get("title", cid)
        for idx, ag in enumerate(camp.get("agentes", [])):
            name = ag.get("Agente") or ag.get("Nombre") or ag.get("NOMBRE") or "Desconocido"
            bms = str(ag.get("IDBMS") or ag.get("ID_BMS") or ag.get("IdCCMS") or "").strip()
            citrix = str(ag.get("Citrix") or "").strip().lower()
            coord = ag.get("Coordinador") or ag.get("Supervisor") or ag.get("SUPERVISOR") or "Sin Coordinador"
            
            entry = {
                "campaign_id": cid,
                "campaign_title": title,
                "agent_index": idx,
                "name": name,
                "bms": bms,
                "citrix": citrix,
                "coordinador": coord
            }
            if bms and bms not in ["-", "0", ""]:
                bms_map[bms].append(entry)
            if citrix and citrix not in ["-", "0", ""]:
                citrix_map[citrix].append(entry)

    # Duplicates map keyed by BMS and Citrix
    dup_by_bms = {k: v for k, v in bms_map.items() if len(v) > 1}
    dup_by_citrix = {k: v for k, v in citrix_map.items() if len(v) > 1}

    # Consolidated list for modal
    all_dups = []
    seen_bms = set()
    for bms, apps in dup_by_bms.items():
        all_dups.append({
            "key_type": "BMS",
            "key_value": bms,
            "agent_name": apps[0]["name"],
            "count": len(apps),
            "appearances": apps
        })
        seen_bms.add(bms)

    for citrix, apps in dup_by_citrix.items():
        # Avoid duplicate report if already covered by BMS
        if not any(a["bms"] in seen_bms for a in apps):
            all_dups.append({
                "key_type": "Citrix",
                "key_value": citrix,
                "agent_name": apps[0]["name"],
                "count": len(apps),
                "appearances": apps
            })

    return {
        "total_duplicates": len(all_dups),
        "duplicates_by_bms": dup_by_bms,
        "duplicates_by_citrix": dup_by_citrix,
        "duplicate_list": all_dups
    }

@app.get("/api/search-agents")
def search_agents(q: str = Query(..., min_length=2)):
    campaigns = get_merged_campaigns()
    query = q.lower().strip()
    matches = []
    
    for cid, camp in campaigns.items():
        title = camp.get("title", cid)
        for ag in camp.get("agentes", []):
            name = str(ag.get("Agente") or ag.get("Nombre") or ag.get("NOMBRE") or "")
            bms = str(ag.get("IDBMS") or ag.get("ID_BMS") or ag.get("IdCCMS") or "")
            citrix = str(ag.get("Citrix") or "")
            coord = str(ag.get("Coordinador") or ag.get("Supervisor") or "")

            if query in name.lower() or query in bms.lower() or query in citrix.lower():
                matches.append({
                    "campaign_id": cid,
                    "campaign_title": title,
                    "agent": ag,
                    "name": name,
                    "bms": bms,
                    "citrix": citrix,
                    "coordinador": coord
                })
    return matches

@app.post("/api/agents/add")
def add_agent(payload: dict = Body(...)):
    campaign_id = payload.get("campaign_id")
    agent_data = payload.get("agent_data", {})
    transfer_from = payload.get("transfer_from") # campaign_id if user chose to remove from old campaign

    if not campaign_id or not agent_data:
        raise HTTPException(status_code=400, detail="Faltan datos de la campaña o del agente")

    custom = load_custom_models()
    db = load_database()

    if campaign_id not in db:
        raise HTTPException(status_code=404, detail="Campaña destino no encontrada")

    # If removing from old campaign (transfer)
    if transfer_from and transfer_from in db:
        old_agents = custom.get(transfer_from, {}).get("agentes", db[transfer_from].get("agentes", []))
        bms_target = str(agent_data.get("IDBMS") or agent_data.get("ID_BMS") or "").strip()
        citrix_target = str(agent_data.get("Citrix") or "").strip().lower()

        filtered_old = [
            a for a in old_agents 
            if str(a.get("IDBMS") or a.get("ID_BMS") or "").strip() != bms_target 
            and str(a.get("Citrix") or "").strip().lower() != citrix_target
        ]

        if transfer_from not in custom:
            custom[transfer_from] = {
                "metadata": db[transfer_from].get("metadata", {}),
                "gateway": db[transfer_from].get("gateway", {}),
                "umbrales": db[transfer_from].get("umbrales", {}),
                "modificadores": db[transfer_from].get("modificadores", []),
                "pagos_unitarios": db[transfer_from].get("pagos_unitarios", []),
            }
        custom[transfer_from]["agentes"] = filtered_old

    # Add to target campaign
    target_agents = custom.get(campaign_id, {}).get("agentes", db[campaign_id].get("agentes", []))
    target_agents.append(agent_data)

    if campaign_id not in custom:
        custom[campaign_id] = {
            "metadata": db[campaign_id].get("metadata", {}),
            "gateway": db[campaign_id].get("gateway", {}),
            "umbrales": db[campaign_id].get("umbrales", {}),
            "modificadores": db[campaign_id].get("modificadores", []),
            "pagos_unitarios": db[campaign_id].get("pagos_unitarios", []),
        }
    custom[campaign_id]["agentes"] = target_agents

    save_custom_models(custom)
    return {"status": "ok", "message": f"Agente agregado exitosamente a {campaign_id}"}

@app.post("/api/agents/update")
def update_agent(payload: dict = Body(...)):
    campaign_id = payload.get("campaign_id")
    agent_index = payload.get("agent_index")
    updated_fields = payload.get("updated_fields", {})

    if campaign_id is None or agent_index is None:
        raise HTTPException(status_code=400, detail="Faltan identificadores del agente")

    custom = load_custom_models()
    db = load_database()

    if campaign_id not in db:
        raise HTTPException(status_code=404, detail="Campaña no encontrada")

    agents = custom.get(campaign_id, {}).get("agentes", db[campaign_id].get("agentes", []))
    if agent_index < 0 or agent_index >= len(agents):
        raise HTTPException(status_code=400, detail="Índice de agente fuera de rango")

    # Update agent fields
    agents[agent_index] = {**agents[agent_index], **updated_fields}

    if campaign_id not in custom:
        custom[campaign_id] = {
            "metadata": db[campaign_id].get("metadata", {}),
            "gateway": db[campaign_id].get("gateway", {}),
            "umbrales": db[campaign_id].get("umbrales", {}),
            "modificadores": db[campaign_id].get("modificadores", []),
            "pagos_unitarios": db[campaign_id].get("pagos_unitarios", []),
        }
    custom[campaign_id]["agentes"] = agents

    save_custom_models(custom)
    return {"status": "ok", "message": "Agente actualizado exitosamente"}

@app.post("/api/agents/remove")
def remove_agent(payload: dict = Body(...)):
    campaign_id = payload.get("campaign_id")
    agent_index = payload.get("agent_index")

    if campaign_id is None or agent_index is None:
        raise HTTPException(status_code=400, detail="Faltan identificadores del agente")

    custom = load_custom_models()
    db = load_database()

    if campaign_id not in db:
        raise HTTPException(status_code=404, detail="Campaña no encontrada")

    agents = custom.get(campaign_id, {}).get("agentes", db[campaign_id].get("agentes", []))
    if agent_index < 0 or agent_index >= len(agents):
        raise HTTPException(status_code=400, detail="Índice de agente fuera de rango")

    removed = agents.pop(agent_index)

    if campaign_id not in custom:
        custom[campaign_id] = {
            "metadata": db[campaign_id].get("metadata", {}),
            "gateway": db[campaign_id].get("gateway", {}),
            "umbrales": db[campaign_id].get("umbrales", {}),
            "modificadores": db[campaign_id].get("modificadores", []),
            "pagos_unitarios": db[campaign_id].get("pagos_unitarios", []),
        }
    custom[campaign_id]["agentes"] = agents

    save_custom_models(custom)
    return {"status": "ok", "message": f"Agente '{removed.get('Agente') or removed.get('Nombre')}' removido del modelo"}

@app.post("/api/save-model/{campaign_id}")
def save_model(campaign_id: str, payload: dict = Body(...)):
    db = load_database()
    if campaign_id not in db:
        raise HTTPException(status_code=404, detail="Campaña no encontrada")
    
    custom = load_custom_models()
    custom[campaign_id] = {
        "metadata": payload.get("metadata", {}),
        "gateway": payload.get("gateway", {}),
        "umbrales": payload.get("umbrales", {}),
        "modificadores": payload.get("modificadores", []),
        "pagos_unitarios": payload.get("pagos_unitarios", []),
        "agentes": payload.get("agentes", custom.get(campaign_id, {}).get("agentes", db[campaign_id].get("agentes", [])))
    }
    save_custom_models(custom)
    return {"status": "ok", "message": f"Modelo {campaign_id} guardado exitosamente."}

@app.post("/api/reset-model/{campaign_id}")
def reset_model(campaign_id: str):
    custom = load_custom_models()
    if campaign_id in custom:
        del custom[campaign_id]
        save_custom_models(custom)
    return {"status": "ok", "message": f"Modelo {campaign_id} restaurado a valores originales."}

@app.post("/api/export-excel")
def export_excel(payload: dict = Body(...)):
    campaign_title = payload.get("title", "Liquidacion_Bonos")
    agents_data = payload.get("agents", [])
    if not agents_data:
        raise HTTPException(status_code=400, detail="No hay datos de agentes para exportar")
    
    df = pd.DataFrame(agents_data)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name="Liquidacion_Bonos")
        
    output.seek(0)
    filename = f"{campaign_title.replace(' ', '_')}_Export.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app:app", host="0.0.0.0", port=8000, reload=True)
