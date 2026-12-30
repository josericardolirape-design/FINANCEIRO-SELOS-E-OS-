import type { AppDatabase } from '../types';

export function gerarScriptPythonIntegrado(db: AppDatabase): string {
  const wf = db.wireFormula;
  const num = (v: number) => (Number.isFinite(v) ? v : 0);

  return `#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Selos Integrado — Script Python Companion (VS Code)
Compatível com o backup JSON exportado pela plataforma web / Google Drive
("selos_integrado_db.json" ou "selos_integrado_backup_AAAA-MM-DD.json").

Como usar no VS Code:
  1. Exporte o "Backup JSON" na aba Banco Offline & Sincronização.
  2. Salve o JSON na mesma pasta deste arquivo.
  3. Execute no terminal:
       python selos_integrado_cli.py selos_integrado_db.json
"""

from __future__ import annotations

import csv
import json
import math
import re
import sys
from pathlib import Path
from typing import Any, Dict, List

TETO_ORCAMENTO_MORAR_BEM = ${Number(db.tetoPrograma || 16200).toFixed(2)}

# Parâmetros ativos exportados da plataforma (atualize após nova calibração)
PARAMETROS_FIOS_PADRAO: Dict[str, float] = {
    "fatorRotaHorizontal": ${num(wf.fatorRotaHorizontal)},
    "fatorPerimetroComodo": ${num(wf.fatorPerimetroComodo)},
    "alturaInterruptor": ${num(wf.alturaInterruptor)},
    "alturaTomadaBaixa": ${num(wf.alturaTomadaBaixa)},
    "alturaTomadaMedia": ${num(wf.alturaTomadaMedia)},
    "alturaChuveiro": ${num(wf.alturaChuveiro)},
    "folgaPontoM": ${num(wf.folgaPontoM)},
    "reservaQdcM": ${num(wf.reservaQdcM)},
    "fatorPerdaPct": ${num(wf.fatorPerdaPct)},
    "condutoresIluminacao": ${num(wf.condutoresIluminacao)},
    "condutoresTomada": ${num(wf.condutoresTomada)},
    "condutoresChuveiro": ${num(wf.condutoresChuveiro)},
    "k15": ${num(wf.k15)},
    "b15": ${num(wf.b15)},
    "k25": ${num(wf.k25)},
    "b25": ${num(wf.b25)},
    "k40": ${num(wf.k40)},
    "b40": ${num(wf.b40)},
    "precoMetro15": ${num(wf.precoMetro15)},
    "precoMetro25": ${num(wf.precoMetro25)},
    "precoMetro40": ${num(wf.precoMetro40)},
}


def formatar_cpf(cpf_raw: str) -> str:
    d = re.sub(r"\\D", "", cpf_raw or "")
    if len(d) == 11:
        return f"{d[:3]}.{d[3:6]}.{d[6:9]}-{d[9:]}"
    return cpf_raw.strip() or "Não informado"


def parse_nome_laudo(nome_arquivo: str) -> Dict[str, Any]:
    """
    Interpreta o padrão oficial dos laudos:
      QA_U01_LE_07944015464_Maria_da_Conceicao_da_Silva_Oliveira(.pdf)
    Aceita '_' ou '-' como separador:
      - selo: letra após prefixo Q antes do 1º separador ('QA' -> 'A')
      - numero_uh: número após 1º separador sem zeros à esquerda ('U01' -> '1')
      - tipo_laudo: código entre 2º e 3º separador ('LE')
      - cpf: 11 dígitos após o 3º separador
      - proprietario: nome após o CPF sem separadores '_' ou '-'
    """
    base = re.sub(r"\\.pdf$", "", str(nome_arquivo or "").strip(), flags=re.IGNORECASE)
    partes = [p for p in re.split(r"[_-]+", base) if p]
    if len(partes) >= 5:
        p0, p1, p2 = partes[0].upper(), partes[1].upper(), partes[2].upper()
        cpf_digitos = re.sub(r"\\D", "", partes[3])
        if len(cpf_digitos) == 11:
            selo = re.sub(r"^Q", "", p0, flags=re.IGNORECASE).strip() or p0[0]
            uh_digitos = re.sub(r"\\D", "", p1)
            numero_uh = str(int(uh_digitos)) if uh_digitos else p1
            proprietario = re.sub(r"\\s+", " ", " ".join(partes[4:])).strip()
            return {
                "selo": selo,
                "quadra": selo,
                "numero_uh": numero_uh,
                "tipo_laudo": p2,
                "cpf_limpo": cpf_digitos,
                "cpf": formatar_cpf(cpf_digitos),
                "proprietario": proprietario,
                "padrao_reconhecido": True,
            }
    return {"padrao_reconhecido": False, "nome_original": base}


def calcular_fios_por_croqui(
    ambientes: List[Dict[str, Any]],
    params: Dict[str, float] | None = None,
) -> Dict[str, Any]:
    """Calcula metragem teórica e calibrada de fios (1,5 / 2,5 / 4,0 mm²) pelo croqui."""
    p = {**PARAMETROS_FIOS_PADRAO, **(params or {})}
    perda_mult = 1.0 + max(0.0, float(p["fatorPerdaPct"])) / 100.0

    total_15 = total_25 = total_40 = 0.0
    area_total = 0.0
    pontos_luz = tomadas_10a = tomadas_20a = chuveiros = 0
    detalhes: List[Dict[str, Any]] = []

    for amb in ambientes:
        L = max(0.5, float(amb.get("largura", 2.0)))
        C = max(0.5, float(amb.get("comprimento", 2.0)))
        H = max(2.0, float(amb.get("peDireito", 2.7)))
        area = round(L * C, 2)
        perimetro = 2.0 * (L + C)
        dist_qdc = max(1.0, float(amb.get("distanciaQdcM") or math.sqrt(area) * 1.4))
        nome = str(amb.get("nome", "AMBIENTE"))
        is_umida = (
            bool(amb.get("ehBanheiro"))
            or "COZINHA" in nome.upper()
            or "SERVI" in nome.upper()
        )

        p_luz = int(amb.get("pontosLuz", 0))
        p_int = int(amb.get("interruptores", 0))
        t10 = int(amb.get("tomadas10a", 0))
        t20 = int(amb.get("tomadas20a", 0))
        p_chuv = int(amb.get("pontoChuveiro", 0))

        area_total += area
        pontos_luz += p_luz
        tomadas_10a += t10
        tomadas_20a += t20
        chuveiros += p_chuv

        m15 = 0.0
        if p_luz > 0 or p_int > 0:
            horiz_ilum = (
                dist_qdc * 0.45 + perimetro * 0.22 * p["fatorPerimetroComodo"]
            ) * p["fatorRotaHorizontal"]
            vert_int = p_int * max(0.5, H - p["alturaInterruptor"])
            vert_luz = p_luz * 0.2
            folgas = (p_luz + p_int) * p["folgaPontoM"]
            m15 = ((horiz_ilum + vert_int + vert_luz) * p["condutoresIluminacao"] + folgas) * perda_mult

        total_tom = t10 + t20
        m25 = 0.0
        if total_tom > 0:
            alt_tom = p["alturaTomadaMedia"] if is_umida else p["alturaTomadaBaixa"]
            horiz_tom = (
                dist_qdc * 0.72 + perimetro * p["fatorPerimetroComodo"]
            ) * p["fatorRotaHorizontal"]
            vert_tom = total_tom * max(0.4, H - alt_tom)
            folgas = total_tom * p["folgaPontoM"]
            m25 = ((horiz_tom + vert_tom) * p["condutoresTomada"] + folgas) * perda_mult

        m40 = 0.0
        if p_chuv > 0:
            horiz_chuv = dist_qdc * p["fatorRotaHorizontal"]
            vert_chuv = max(0.5, H - p["alturaChuveiro"]) + max(0.8, H - 1.5)
            folgas = p_chuv * (p["folgaPontoM"] + 0.25)
            m40 = p_chuv * (((horiz_chuv + vert_chuv) * p["condutoresChuveiro"]) + folgas) * perda_mult

        total_15 += m15
        total_25 += m25
        total_40 += m40
        detalhes.append({
            "nome": nome,
            "area_m2": area,
            "m15": round(m15, 1),
            "m25": round(m25, 1),
            "m40": round(m40, 1),
        })

    teo_15 = round(total_15 + (p["reservaQdcM"] * p["condutoresIluminacao"] if pontos_luz > 0 else 0.0), 1)
    mult_25 = 1.5 if tomadas_20a > 0 else 1.0
    teo_25 = round(total_25 + (p["reservaQdcM"] * p["condutoresTomada"] * mult_25 if (tomadas_10a + tomadas_20a) > 0 else 0.0), 1)
    teo_40 = round(total_40 + (p["reservaQdcM"] * p["condutoresChuveiro"] if chuveiros > 0 else 0.0), 1)

    cal_15 = round(max(0.0, teo_15 * p["k15"] + p["b15"]), 1)
    cal_25 = round(max(0.0, teo_25 * p["k25"] + p["b25"]), 1)
    cal_40 = round(max(0.0, teo_40 * p["k40"] + p["b40"]), 1)

    return {
        "area_total_m2": round(area_total, 2),
        "teorico": {"1.5mm": teo_15, "2.5mm": teo_25, "4.0mm": teo_40, "total": round(teo_15 + teo_25 + teo_40, 1)},
        "calibrado": {"1.5mm": cal_15, "2.5mm": cal_25, "4.0mm": cal_40, "total": round(cal_15 + cal_25 + cal_40, 1)},
        "custo_calibrado_brl": round(
            cal_15 * p["precoMetro15"] + cal_25 * p["precoMetro25"] + cal_40 * p["precoMetro40"],
            2,
        ),
        "detalhes": detalhes,
    }


def ajustar_bitola(medicoes: List[Dict[str, Any]], chave: str) -> Dict[str, float]:
    """Calcula K e b por razão ponderada ou regressão linear simples (>= 4 amostras)."""
    pares = [
        (float(m.get(f"teorico{chave}", 0)), float(m.get(f"executado{chave}", 0)), float(m.get(f"orcado{chave}", 0)))
        for m in medicoes
        if float(m.get(f"teorico{chave}", 0)) > 0 and float(m.get(f"executado{chave}", 0)) > 0
    ]
    n = len(pares)
    if n == 0:
        return {"n": 0, "k": 1.0, "b": 0.0, "mape_orc_pct": 0.0, "mape_cal_pct": 0.0, "rmse": 0.0, "r2": 0.0}

    sum_x = sum(x for x, _, _ in pares)
    sum_y = sum(y for _, y, _ in pares)
    k = sum_y / sum_x if sum_x > 0 else 1.0
    b = 0.0

    if n >= 4:
        mx, my = sum_x / n, sum_y / n
        num = sum((x - mx) * (y - my) for x, y, _ in pares)
        den = sum((x - mx) ** 2 for x, _, _ in pares)
        if den > 1e-3:
            slope = num / den
            intercept = my - slope * mx
            if 0.5 <= slope <= 2.2:
                k = slope
                b = max(-25.0, min(40.0, intercept))

    errs_orc = [abs(y - o) / y for _, y, o in pares if o > 0]
    errs_cal = [abs(y - max(0.0, x * k + b)) / y for x, y, _ in pares]
    sq_errs = [(y - max(0.0, x * k + b)) ** 2 for x, y, _ in pares]
    rmse = math.sqrt(sum(sq_errs) / n)
    mean_y = sum_y / n
    ss_tot = sum((y - mean_y) ** 2 for _, y, _ in pares)
    r2 = max(0.0, 1.0 - (sum(sq_errs) / ss_tot)) if ss_tot > 0 else 1.0

    return {
        "n": n,
        "k": round(k, 3),
        "b": round(b, 1),
        "mape_orc_pct": round((sum(errs_orc) / len(errs_orc)) * 100, 1) if errs_orc else 0.0,
        "mape_cal_pct": round((sum(errs_cal) / len(errs_cal)) * 100, 1),
        "rmse": round(rmse, 1),
        "r2": round(r2, 3),
    }


def resumir_banco(caminho_json: Path) -> None:
    dados = json.loads(caminho_json.read_text(encoding="utf-8"))
    selos = dados.get("selosRecords", [])
    morar = dados.get("morarBemUnits", [])
    fios = dados.get("wireMeasurements", [])
    wcs = dados.get("wcSurveys", [])

    orc_selos = sum(float(r.get("valorOrcado", 0)) for r in selos)
    med_selos = sum(float(r.get("valorMedido", 0)) for r in selos)
    saldo_selos = orc_selos - med_selos

    print("=" * 64)
    print("SELOS INTEGRADO — RESUMO DO BANCO LOCAL")
    print("=" * 64)
    print(f"Arquivo       : {caminho_json.name}")
    print(f"Atualizado em : {dados.get('lastModified', '-')}")
    print("-" * 64)
    print(f"Selos         : {len(selos)} registros | Orçado R$ {orc_selos:,.2f} | Medido R$ {med_selos:,.2f} | Saldo R$ {saldo_selos:,.2f}")
    print(f"Morar Bem PE  : {len(morar)} UHs (teto R$ {TETO_ORCAMENTO_MORAR_BEM:,.2f})")
    print(f"Vistorias WC  : {len(wcs)} registros")
    print(f"Medições Fios : {len(fios)} amostras")

    if fios:
        print("-" * 64)
        print("CALIBRAÇÃO DA FÓRMULA DE FIOS:")
        for chave, rotulo in [("15", "1,5 mm²"), ("25", "2,5 mm²"), ("40", "4,0/6,0 mm²")]:
            res = ajustar_bitola(fios, chave)
            print(
                f"  {rotulo:<11} | n={res['n']:>2} | K={res['k']:.3f} | b={res['b']:+.1f}m "
                f"| Erro Orç.: {res['mape_orc_pct']:.1f}% -> Cal.: {res['mape_cal_pct']:.1f}% | R²={res['r2']:.3f}"
            )

    if selos:
        csv_out = caminho_json.with_name("selos_resumo_exportado.csv")
        with csv_out.open("w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f, delimiter=";")
            w.writerow(["Municipio", "Nucleo", "Quadra_UH", "Valor_Orcado", "Valor_Medido", "Saldo", "Status"])
            for r in selos:
                vo = float(r.get("valorOrcado", 0))
                vm = float(r.get("valorMedido", 0))
                w.writerow([
                    r.get("municipio", ""),
                    r.get("nucleo", ""),
                    r.get("quadraUh", ""),
                    f"{vo:.2f}",
                    f"{vm:.2f}",
                    f"{vo - vm:.2f}",
                    r.get("statusCategory", ""),
                ])
        print("-" * 64)
        print(f"CSV exportado : {csv_out}")


def demonstracao_croqui() -> None:
    exemplo_nome = "QA_U01_LE_07944015464_Maria_da_Conceicao_da_Silva_Oliveira.pdf"
    print("Teste do padrão de nome de laudo:")
    print(json.dumps(parse_nome_laudo(exemplo_nome), indent=2, ensure_ascii=False))
    print("-" * 64)
    ambientes_exemplo = [
        {"nome": "SALA", "largura": 3.0, "comprimento": 3.5, "peDireito": 2.7, "pontosLuz": 1, "interruptores": 1, "tomadas10a": 3, "tomadas20a": 0, "pontoChuveiro": 0, "distanciaQdcM": 2.5},
        {"nome": "COZINHA", "largura": 2.4, "comprimento": 3.0, "peDireito": 2.7, "pontosLuz": 1, "interruptores": 1, "tomadas10a": 2, "tomadas20a": 2, "pontoChuveiro": 0, "distanciaQdcM": 4.2},
        {"nome": "WC SOCIAL", "largura": 1.3, "comprimento": 2.2, "peDireito": 2.7, "ehBanheiro": True, "pontosLuz": 1, "interruptores": 1, "tomadas10a": 1, "tomadas20a": 0, "pontoChuveiro": 1, "distanciaQdcM": 5.0},
    ]
    res = calcular_fios_por_croqui(ambientes_exemplo)
    print("Simulação de exemplo (passe um backup .json como argumento para ler seus dados reais):")
    print(json.dumps(res, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    if len(sys.argv) > 1:
        arq = Path(sys.argv[1])
        if not arq.exists():
            print(f"Arquivo não encontrado: {arq}")
            sys.exit(1)
        resumir_banco(arq)
    else:
        demonstracao_croqui()
`;
}

export function baixarScriptPython(db: AppDatabase): void {
  const content = gerarScriptPythonIntegrado(db);
  const blob = new Blob([content], { type: 'text/x-python;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'selos_integrado_cli.py';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
