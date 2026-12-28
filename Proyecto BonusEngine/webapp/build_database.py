import os
import json
import openpyxl

workspace_dir = r"C:\Users\YOUR_USER\.gemini\antigravity\scratch\Proyecto BonusEngine"
webapp_dir = os.path.join(workspace_dir, "webapp")
data_dir = os.path.join(webapp_dir, "data")
os.makedirs(data_dir, exist_ok=True)

all_campaigns = {}

# 1. Extract from PAYOUT_UNIT_A.xlsx
f_mass = os.path.join(workspace_dir, "PAYOUT_UNIT_A.xlsx")
wb_mass = openpyxl.load_workbook(f_mass, data_only=True)

mass_sheets = [
    ("MASS_NLM_Antiguos", "MASS UNIT_A - Antiguos (>3 Meses)"),
    ("MASS_NLM_Nuevos", "MASS UNIT_A - Nuevos (<3 Meses)"),
    ("Ops_Member_1216", "MASS UNIT_A - Ops_Member_1216"),
    ("Easy", "MASS UNIT_A - Easy"),
    ("Ops_Member_1289", "MASS UNIT_A - BO Easy"),
    ("OTTs_Antiguos", "MASS UNIT_A - Soho / OTTs Antiguos"),
    ("OTTs_Nuevos", "MASS UNIT_A - Soho / OTTs Nuevos"),
    ("NEO_FRONT", "MASS UNIT_A - Neo Front"),
    ("NEO_Easy", "MASS UNIT_A - Neo Easy"),
    ("NEO_Factura NH", "MASS UNIT_A - Neo Factura"),
    ("NEO_Soho", "MASS UNIT_A - Neo Soho"),
    ("UNIT_A Peru Antiguos", "MASS UNIT_A - Perú Antiguos"),
    ("UNIT_A Peru New Hire", "MASS UNIT_A - Perú New Hire")
]

for s_id, s_title in mass_sheets:
    if s_id not in wb_mass.sheetnames:
        continue
    ws = wb_mass[s_id]
    
    # Metadata
    cliente = ws['B3'].value or "Kestrel Telecom"
    lob = ws['C3'].value or "MASS_NLM"
    sublob = ws['D3'].value or s_id
    periodo = str(ws['G3'].value or "Octubre 2026")
    antiguedad = ws['I3'].value or "Todas"
    tipo_modelo = ws['K3'].value or "Customer Expert Atención"
    bono_base = ws['C6'].value
    if not isinstance(bono_base, (int, float)):
        bono_base = 263400
        
    # Gateway (Row 8-11)
    gateway_kpi = ws['D9'].value or "Llamadas Contestadas_VDF"
    gateway_op = ws['F9'].value or "<="
    gateway_meta = ws['D10'].value if isinstance(ws['D10'].value, (int, float)) else 280
    gateway_impacto = ws['D11'].value if isinstance(ws['D11'].value, (int, float)) else -1
    
    # Umbrales (Row 13-19)
    umbral_kpi = ws['D14'].value or "FCR7D_VDF"
    umbrales = [
        {"nombre": "Umbral 1 (Excelente)", "min": ws['D16'].value, "max": ws['E16'].value, "impacto": ws['F16'].value or 1.0},
        {"nombre": "Umbral 2 (Bueno)", "min": ws['D17'].value, "max": ws['E17'].value, "impacto": ws['F17'].value or 0.75},
        {"nombre": "Umbral 3 (Aceptable)", "min": ws['D18'].value, "max": ws['E18'].value, "impacto": ws['F18'].value or 0.50},
    ]
    
    # Modificadores individuales (Row 21-25)
    modificadores = []
    for col_kpi, col_min, col_max, col_imp in [('D', 'D', 'E', 'F'), ('G', 'G', 'H', 'I'), ('J', 'J', 'K', 'L'), ('M', 'M', 'N', 'O')]:
        kpi_name = ws[f'{col_kpi}22'].value
        if kpi_name:
            modificadores.append({
                "kpi": str(kpi_name).strip(),
                "min": ws[f'{col_min}24'].value,
                "max": ws[f'{col_max}24'].value,
                "impacto": ws[f'{col_imp}24'].value
            })
            
    # Pagos Unitarios (Row 28-39)
    pagos_unitarios = []
    for r in range(28, 41):
        concepto = ws[f'C{r}'].value
        valor = ws[f'E{r}'].value
        if concepto and isinstance(valor, (int, float)):
            pagos_unitarios.append({
                "concepto": str(concepto).strip(),
                "valor": valor
            })
            
    # Agent table headers
    header_row_idx = None
    headers = []
    for r in range(40, 52):
        row_vals = [ws.cell(r, c).value for c in range(1, ws.max_column+1)]
        if any(str(v).strip().upper() in ['IDBMS', 'AGENTE', 'CITRIX'] for v in row_vals if v):
            header_row_idx = r
            headers = [str(v).strip() if v is not None else f"Col_{c}" for c, v in enumerate(row_vals, start=1)]
            break
            
    agents = []
    if header_row_idx:
        for r in range(header_row_idx + 1, ws.max_row + 1):
            row_vals = [ws.cell(r, c).value for c in range(1, len(headers) + 1)]
            agente_idx = next((i for i, h in enumerate(headers) if 'AGENTE' in h.upper()), 2)
            agente_name = row_vals[agente_idx] if agente_idx < len(row_vals) else None
            if agente_name and str(agente_name).strip() != '' and str(agente_name).strip() != '0':
                agent_dict = {}
                for h, val in zip(headers, row_vals):
                    if isinstance(val, (int, float)):
                        agent_dict[h] = val
                    elif val is not None:
                        agent_dict[h] = str(val).strip()
                    else:
                        agent_dict[h] = ""
                agents.append(agent_dict)
                
    all_campaigns[s_id] = {
        "id": s_id,
        "title": s_title,
        "source_file": "PAYOUT_UNIT_A.xlsx",
        "metadata": {
            "cliente": cliente,
            "lob": lob,
            "sublob": sublob,
            "periodo": periodo,
            "antiguedad": antiguedad,
            "tipo_modelo": tipo_modelo,
            "bono_base": bono_base
        },
        "gateway": {
            "kpi": gateway_kpi,
            "operador": gateway_op,
            "meta": gateway_meta,
            "impacto": gateway_impacto
        },
        "umbrales": {
            "kpi": umbral_kpi,
            "escalones": umbrales
        },
        "modificadores": modificadores,
        "pagos_unitarios": pagos_unitarios,
        "headers": headers,
        "agentes": agents
    }

wb_mass.close()

# 2. Extract from PAYOUT_UNIT_B.xlsx
f_mass2 = os.path.join(workspace_dir, "PAYOUT_UNIT_B.xlsx")
wb_mass2 = openpyxl.load_workbook(f_mass2, data_only=True)

mass2_sheets = [
    ("NLM2_Antiguos", "MASS UNIT_A 2 - Antiguos"),
    ("NLM2_New_Hire", "MASS UNIT_A 2 - New Hire (Nuevos)"),
    ("NLM2_Neo_Conexion", "MASS UNIT_A 2 - Neo Conexión")
]

for s_id, s_title in mass2_sheets:
    if s_id not in wb_mass2.sheetnames:
        continue
    ws = wb_mass2[s_id]
    
    cliente = ws['B3'].value or "Kestrel Telecom"
    lob = ws['C3'].value or "MASS_NLM_2"
    sublob = ws['D3'].value or "NLM_2"
    periodo = str(ws['G3'].value or "Octubre 2026")
    antiguedad = ws['I3'].value or "Todas"
    tipo_modelo = ws['K3'].value or "Customer Expert Atención"
    bono_base = ws['C6'].value or 263500
    if not isinstance(bono_base, (int, float)):
        bono_base = 263500
        
    gateway_kpi = ws['D9'].value or "ADH_VDF"
    gateway_op = ws['F9'].value or ">="
    gateway_meta = ws['D10'].value if isinstance(ws['D10'].value, (int, float)) else 92
    gateway_impacto = ws['D11'].value if isinstance(ws['D11'].value, (int, float)) else -1
    
    umbral_kpi = ws['D14'].value or "FCR7D_VDF"
    umbrales = [
        {"nombre": "Umbral 1 (Excelente)", "min": ws['D16'].value, "max": ws['E16'].value, "impacto": ws['F16'].value or 1.0},
        {"nombre": "Umbral 2 (Bueno)", "min": ws['D17'].value, "max": ws['E17'].value, "impacto": ws['F17'].value or 0.75},
        {"nombre": "Umbral 3 (Aceptable)", "min": ws['D18'].value, "max": ws['E18'].value, "impacto": ws['F18'].value or 0.50},
    ]
    
    modificadores = []
    for col_kpi, col_min, col_max, col_imp in [('D', 'D', 'E', 'F'), ('G', 'G', 'H', 'I'), ('J', 'J', 'K', 'L'), ('M', 'M', 'N', 'O')]:
        kpi_name = ws[f'{col_kpi}22'].value
        if kpi_name:
            modificadores.append({
                "kpi": str(kpi_name).strip(),
                "min": ws[f'{col_min}24'].value,
                "max": ws[f'{col_max}24'].value,
                "impacto": ws[f'{col_imp}24'].value
            })
            
    pagos_unitarios = []
    for r in range(28, 45):
        concepto = ws[f'C{r}'].value
        valor = ws[f'E{r}'].value
        if concepto and isinstance(valor, (int, float)):
            pagos_unitarios.append({
                "concepto": str(concepto).strip(),
                "valor": valor
            })
            
    header_row_idx = None
    headers = []
    for r in range(45, 52):
        row_vals = [ws.cell(r, c).value for c in range(1, ws.max_column+1)]
        if any(str(v).strip().upper() in ['IDBMS', 'AGENTE', 'CITRIX'] for v in row_vals if v):
            header_row_idx = r
            headers = [str(v).strip() if v is not None else f"Col_{c}" for c, v in enumerate(row_vals, start=1)]
            break
            
    agents = []
    if header_row_idx:
        for r in range(header_row_idx + 1, ws.max_row + 1):
            row_vals = [ws.cell(r, c).value for c in range(1, len(headers) + 1)]
            agente_idx = next((i for i, h in enumerate(headers) if 'AGENTE' in h.upper()), 2)
            agente_name = row_vals[agente_idx] if agente_idx < len(row_vals) else None
            if agente_name and str(agente_name).strip() != '' and str(agente_name).strip() != '0':
                agent_dict = {}
                for h, val in zip(headers, row_vals):
                    if isinstance(val, (int, float)):
                        agent_dict[h] = val
                    elif val is not None:
                        agent_dict[h] = str(val).strip()
                    else:
                        agent_dict[h] = ""
                agents.append(agent_dict)
                
    all_campaigns[s_id] = {
        "id": s_id,
        "title": s_title,
        "source_file": "PAYOUT_UNIT_B.xlsx",
        "metadata": {
            "cliente": cliente,
            "lob": lob,
            "sublob": sublob,
            "periodo": periodo,
            "antiguedad": antiguedad,
            "tipo_modelo": tipo_modelo,
            "bono_base": bono_base
        },
        "gateway": {
            "kpi": gateway_kpi,
            "operador": gateway_op,
            "meta": gateway_meta,
            "impacto": gateway_impacto
        },
        "umbrales": {
            "kpi": umbral_kpi,
            "escalones": umbrales
        },
        "modificadores": modificadores,
        "pagos_unitarios": pagos_unitarios,
        "headers": headers,
        "agentes": agents
    }

wb_mass2.close()

db_path = os.path.join(data_dir, "database.json")
with open(db_path, "w", encoding="utf-8") as out:
    json.dump(all_campaigns, out, ensure_ascii=False, indent=2, default=str)

print(f"Total campaigns exported to {db_path}: {len(all_campaigns)}")
total_agents_all = sum(len(c["agentes"]) for c in all_campaigns.values())
print(f"Total agents extracted: {total_agents_all}")
