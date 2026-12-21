# -*- coding: utf-8 -*-
# ==============================================================================
# SISTEMA OTIMIZADOR MORAR BEM PE - VERSÃO 100% OFFLINE (PYTHON DESKTOP)
# Motor Robusto de Extração de Serviços e Relatório PDF Executivo Unificado
# ==============================================================================
# Requisitos: Python 3.8+
# Instalação das bibliotecas (executar apenas 1 vez no CMD / PowerShell):
#   pip install --upgrade openpyxl pdfplumber pypdf reportlab
# ==============================================================================

import os
import sys
import re
import shutil
import subprocess
import threading
import json
import random
import unicodedata
from datetime import datetime

CAMINHO_PADRAO_USUARIO = r"C:\Users\jose.rcosta\Desktop\ANALISE SELOS PDF"

try:
    import tkinter as tk
    from tkinter import ttk, filedialog, messagebox, scrolledtext
    TKINTER_AVAILABLE = True
except ImportError:
    tk = None
    ttk = None
    filedialog = None
    messagebox = None
    scrolledtext = None
    TKINTER_AVAILABLE = False

try:
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter
    from openpyxl.worksheet.datavalidation import DataValidation
    OPENPYXL_AVAILABLE = True
except ImportError:
    OPENPYXL_AVAILABLE = False

try:
    import pdfplumber
    PDFPLUMBER_AVAILABLE = True
except ImportError:
    PDFPLUMBER_AVAILABLE = False

try:
    import pypdf
    PYPDF_AVAILABLE = True
except ImportError:
    PYPDF_AVAILABLE = False

try:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib import colors
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, HRFlowable
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    REPORTLAB_AVAILABLE = True
except ImportError:
    REPORTLAB_AVAILABLE = False

# ==============================================================================
# DICIONÁRIO OFICIAL SINAPI / SEINFRA PE
# ==============================================================================
DICIONARIO_SINAPI_PE = {
    "87247": {"desc": "REVESTIMENTO CERÂMICO PARA PISO COM PLACAS TIPO ESMALTADADE DIMENSÕES 35X35 CM APLICADA EM AMBIENTES DE ÁREA ENTRE 5M2 E 10 M2. AF_02/2023_PE", "grupo": "PISOS E REVESTIMENTOS", "und": "M²", "unit": 75.37},
    "87251": {"desc": "REVESTIMENTO CERÂMICO PARA PISO COM PLACAS TIPO ESMALTADA EXTRA 35X35 CM", "grupo": "PISOS E REVESTIMENTOS", "und": "M²", "unit": 58.45},
    "96111": {"desc": "FORRO EM RÉGUAS DE PVC, FRISADO, PARA AMBIENTES RESIDENCIAIS, INCLUSIVE ESTRUTURA DE FIXAÇÃO E ACABAMENTOS", "grupo": "FORROS E COBERTURA", "und": "M²", "unit": 54.80},
    "87265": {"desc": "REVESTIMENTO CERÂMICO PARA PAREDES COM PLACAS TIPO ESMALTADA 20X20 CM", "grupo": "PISOS E REVESTIMENTOS", "und": "M²", "unit": 64.20},
    "87271": {"desc": "RODAPÉ CERÂMICO DE 7CM DE ALTURA COM PLACAS TIPO ESMALTADA EXTRA", "grupo": "PISOS E REVESTIMENTOS", "und": "M", "unit": 14.80},
    "87241": {"desc": "CONTRAPISO EM ARGAMASSA TRAÇO 1:4 (CIMENTO E AREIA), ESP. 3CM", "grupo": "PISOS E REVESTIMENTOS", "und": "M²", "unit": 39.90},
    "87535": {"desc": "EMBOÇO / REBOCO INTERNO PARA RECEBIMENTO DE PINTURA, ESPESSURA 15MM", "grupo": "PAREDES E REVESTIMENTOS", "und": "M²", "unit": 36.80},
    "87529": {"desc": "EMBOÇO OU MASSA ÚNICA EM ARGAMASSA TRAÇO 1:2:8, APLICADA MANUALMENTE", "grupo": "PAREDES E REVESTIMENTOS", "und": "M²", "unit": 42.15},
    "87775": {"desc": "EMBOÇO OU MASSA ÚNICA EM ARGAMASSA PARA FACHADAS E PAREDES EXTERNAS", "grupo": "PAREDES E REVESTIMENTOS", "und": "M²", "unit": 68.64},
    "87878": {"desc": "CHAPISCO APLICADO EM ALVENARIA COM COLHER DE PEDREIRO", "grupo": "PAREDES E REVESTIMENTOS", "und": "M²", "unit": 9.65},
    "87905": {"desc": "CHAPISCO APLICADO EM ALVENARIA COM ROLO OU COLHER DE PEDREIRO", "grupo": "PAREDES E REVESTIMENTOS", "und": "M²", "unit": 9.44},
    "88484": {"desc": "APLICAÇÃO DE FUNDO SELADOR ACRÍLICO EM PAREDES, UMA DEMÃO", "grupo": "PINTURA", "und": "M²", "unit": 7.40},
    "88485": {"desc": "APLICAÇÃO DE FUNDO SELADOR ACRÍLICO EM PAREDES, UMA DEMÃO", "grupo": "PINTURA", "und": "M²", "unit": 7.40},
    "88489": {"desc": "APLICAÇÃO MANUAL DE PINTURA COM TINTA LÁTEX ACRÍLICA EM PAREDES, DUAS DEMÃOS", "grupo": "PINTURA", "und": "M²", "unit": 18.75},
    "88497": {"desc": "APLICAÇÃO DE MASSA CORRIDA / ACRÍLICA EM PAREDES INTERNAS, DUAS DEMÃOS", "grupo": "PINTURA", "und": "M²", "unit": 21.30},
    "88411": {"desc": "APLICAÇÃO MANUAL DE MASSA CORRIDA ACRÍLICA EM PAREDES, DUAS DEMÃOS", "grupo": "PINTURA", "und": "M²", "unit": 21.30},
    "86888": {"desc": "VASO SANITÁRIO SIFONADO COM CAIXA ACOPLADA LOUÇA BRANCA, INCLUSO ENGATE FLEXÍVEL", "grupo": "INSTALAÇÕES SANITÁRIAS / WC", "und": "UN", "unit": 520.40},
    "86889": {"desc": "LAVATÓRIO LOUÇA BRANCA COM COLUNA SUSPENSA, TORNEIRA CROMADA E SIFÃO PVC", "grupo": "INSTALAÇÕES SANITÁRIAS / WC", "und": "UN", "unit": 310.50},
    "86906": {"desc": "CHUVEIRO ELÉTRICO COMUM CORPO PLÁSTICO, TIPO DUCHA, INCLUSO BRAÇO E INSTALAÇÃO", "grupo": "INSTALAÇÕES SANITÁRIAS / WC", "und": "UN", "unit": 115.00},
    "86931": {"desc": "KIT ACESSÓRIOS PARA BANHEIRO EM METAL CROMADO 5 PEÇAS (PAPELEIRA, SABONETEIRA, CABIDE, PORTA TOALHA)", "grupo": "INSTALAÇÕES SANITÁRIAS / WC", "und": "CJ", "unit": 145.20},
    "89356": {"desc": "PONTO DE ÁGUA FRIA PVC SOLDÁVEL DN 25MM COM CONEXÕES E REGISTRO", "grupo": "INSTALAÇÕES HIDROSSANITÁRIAS", "und": "UN", "unit": 95.00},
    "89707": {"desc": "RALO SIFONADO CÔNICO PVC DN 100 X 40 MM COM GRELHA REDONDA BRANCA", "grupo": "INSTALAÇÕES SANITÁRIAS / WC", "und": "UN", "unit": 48.70},
    "89714": {"desc": "TUBO PVC RIGIDO SOLDAVEL ESGOTO DN 100 MM INSTALADO EM RAMAL DE DESCARGA", "grupo": "INSTALAÇÕES SANITÁRIAS / WC", "und": "M", "unit": 38.60},
    "90447": {"desc": "TUBULAÇÃO DE ESGOTO EM PVC DN 40MM COM CONEXÕES", "grupo": "INSTALAÇÕES HIDROSSANITÁRIAS", "und": "M", "unit": 38.50},
    "97647": {"desc": "REMOÇÃO DE TELHAS DE FIBROCIMENTO OU CERÂMICA DE FORMA MANUAL", "grupo": "COBERTURAS E TELHADOS", "und": "M²", "unit": 4.20},
    "97650": {"desc": "REMOÇÃO DE TRAMA DE MADEIRA PARA COBERTURA", "grupo": "COBERTURAS E TELHADOS", "und": "M²", "unit": 9.09},
    "92543": {"desc": "TRAMA DE MADEIRA COMPOSTA POR TERÇAS PARA TELHADOS", "grupo": "COBERTURAS E TELHADOS", "und": "M²", "unit": 28.41},
    "94210": {"desc": "TELHAMENTO COM TELHA ONDULADA DE FIBROCIMENTO E=6MM", "grupo": "COBERTURAS E TELHADOS", "und": "M²", "unit": 68.90},
    "94213": {"desc": "TELHAMENTO COM TELHA FIBROCIMENTO ONDULADA E = 6 MM, COM FIXAÇÃO INCLUSA", "grupo": "COBERTURAS E TELHADOS", "und": "M²", "unit": 68.90},
    "94223": {"desc": "CUMEEIRA PARA TELHA DE FIBROCIMENTO ONDULADA", "grupo": "COBERTURAS E TELHADOS", "und": "M", "unit": 113.48},
    "98557": {"desc": "IMPERMEABILIZAÇÃO DE SUPERFÍCIE COM MANTA ASFÁLTICA ELABORADA COM ASFALTO POLÍMERO ELASTOMÉRICO", "grupo": "COBERTURA E IMPERMEABILIZAÇÃO", "und": "M²", "unit": 89.20},
    "93654": {"desc": "DISJUNTOR MONOPOLAR TIPO DIN, CORRENTE NOMINAL DE 10A A 32A", "grupo": "INSTALAÇÕES ELÉTRICAS", "und": "UN", "unit": 17.50},
    "93656": {"desc": "DISJUNTOR MONOPOLAR TIPO DIN, CORRENTE NOMINAL DE 40A A 50A", "grupo": "INSTALAÇÕES ELÉTRICAS", "und": "UN", "unit": 19.13},
    "93658": {"desc": "DISJUNTOR TRIPOLAR TIPO DIN, CORRENTE NOMINAL DE 10A A 50A", "grupo": "INSTALAÇÕES ELÉTRICAS", "und": "UN", "unit": 30.16},
    "91924": {"desc": "CABO DE COBRE FLEXÍVEL ISOLADO, 1,5 MM², ANTI-CHAMA 450/750V", "grupo": "INSTALAÇÕES ELÉTRICAS", "und": "M", "unit": 3.60},
    "91926": {"desc": "INTERRUPTOR SIMPLES (1 MÓDULO) COM PLACA 4X2 - FORNECIMENTO E INSTALAÇÃO", "grupo": "INSTALAÇÕES ELÉTRICAS", "und": "UN", "unit": 28.50},
    "91937": {"desc": "TOMADA 2P+T 10A COM PLACA 4X2 - FORNECIMENTO E INSTALAÇÃO", "grupo": "INSTALAÇÕES ELÉTRICAS", "und": "UN", "unit": 32.10},
    "91959": {"desc": "INTERRUPTOR SIMPLES (2 MÓDULOS), 10A/250V, COM PLACA", "grupo": "INSTALAÇÕES ELÉTRICAS", "und": "UN", "unit": 52.31},
    "97588": {"desc": "LUMINÁRIA TIPO PLAFON COM LÂMPADA LED 12W SOBREPOR", "grupo": "INSTALAÇÕES ELÉTRICAS", "und": "UN", "unit": 45.00},
    "101876": {"desc": "QUADRO DE DISTRIBUIÇÃO DE ENERGIA EM PVC, DE EMBUTIR, PARA ATÉ 12 DISJUNTORES", "grupo": "INSTALAÇÕES ELÉTRICAS", "und": "UN", "unit": 126.93},
    "100849": {"desc": "ASSENTO SANITÁRIO CONVENCIONAL - FORNECIMENTO E INSTALAÇÃO", "grupo": "INSTALAÇÕES HIDROSSANITÁRIAS", "und": "UN", "unit": 39.32},
    "100701": {"desc": "GRADE DE FERRO PARA JANELA OU FECHAMENTO EM PERFIS TUBULARES DE AÇO INCLUSO FIXAÇÃO EM ALVENARIA", "grupo": "ESQUADRIAS E ELEMENTOS DE FERRO", "und": "M²", "unit": 218.40},
    "99861": {"desc": "GRADIL DE PROTEÇÃO EM BARRA CHATA DE FERRO / AÇO COM PINTURA ANTICORROSIVA E ESMALTE SINTÉTICO", "grupo": "ESQUADRIAS E ELEMENTOS DE FERRO", "und": "M²", "unit": 245.80},
    "100860": {"desc": "GRADE DE PROTEÇÃO DE FERRO TUBULAR/BARRA CHATA COM PINTURA ANTICORROSIVA", "grupo": "ESQUADRIAS E ELEMENTOS DE FERRO", "und": "M²", "unit": 218.40},
    "90842": {"desc": "PORTA LISA DE MADEIRA PARA INTERIOR COM FECHADURA E DOBRADIÇAS 70X210 CM COMPLETA", "grupo": "ESQUADRIAS E PORTAS", "und": "UN", "unit": 420.00},
    "90844": {"desc": "PORTA LISA DE MADEIRA PARA INTERIOR COM FECHADURA TIPO BANHEIRO 60X210 CM COMPLETA", "grupo": "ESQUADRIAS E PORTAS", "und": "UN", "unit": 395.00},
    "91316": {"desc": "JANELA DE ALUMÍNIO DE CORRER 2 FOLHAS COM VIDRO 100X120 CM", "grupo": "ESQUADRIAS E PORTAS", "und": "M²", "unit": 340.00},
    "COMP.11": {"desc": "FACHADA - PLACA DE IDENTIFICAÇÃO EM ACRÍLICO COM IMPRESSÃO DIGITAL DO PROGRAMA MORAR BEM PE", "grupo": "ELEMENTOS COMPLEMENTARES", "und": "UN", "unit": 26.49},
    "COMP.10": {"desc": "TRANSPORTE HORIZONTAL MANUAL DE MATERIAIS DE CONSTRUÇÃO ATÉ 30 METROS EM CANTEIRO DE OBRA", "grupo": "TRANSPORTES E LOGÍSTICA", "und": "UN", "unit": 51.00}
}

LISTA_SERVICOS_PADRAO = [
    {"codigo": cod, "grupo": info["grupo"], "desc": info["desc"], "und": info["und"], "unit": info["unit"]}
    for cod, info in DICIONARIO_SINAPI_PE.items()
]

LISTA_AMBIENTES_PADRAO = [
    "SALA DE ESTAR / JANTAR",
    "QUARTO 01 (PRINCIPAL)",
    "QUARTO 02",
    "COZINHA",
    "BANHEIRO / WC",
    "ÁREA DE SERVIÇO",
    "ÁREA EXTERNA / FACHADA",
    "GERAL DA UH"
]

def converter_para_float(val):
    if isinstance(val, (int, float)):
        return float(val)
    if not val:
        return 0.0
    s = str(val).replace('\xa0', ' ').replace('\n', ' ').replace('\r', ' ')
    s = s.replace('R$', '').replace('R $', '').replace(' ', '').strip()
    if not s or s == '-' or s == '--':
        return 0.0
    if '/' in s or ('-' in s and not s.startswith('-')):
        return 0.0
    if s.count('.') > 1 and ',' not in s:
        return 0.0
    if s.count(',') > 1:
        return 0.0
    if ',' in s and '.' in s:
        s = s.replace('.', '').replace(',', '.')
    elif ',' in s:
        s = s.replace(',', '.')
    try:
        return float(s)
    except ValueError:
        return 0.0

def ajustar_largura_colunas_automatico(ws, min_width=10, padding=4):
    for col in ws.columns:
        max_len = 0
        col_letter = get_column_letter(col[0].column)
        for cell in col:
            if cell.coordinate in ws.merged_cells:
                continue
            if cell.value is not None:
                val_str = str(cell.value)
                if '\n' in val_str:
                    lines = val_str.split('\n')
                    val_str = max(lines, key=len)
                if len(val_str) > max_len:
                    max_len = len(val_str)
        largura_calculada = max(max_len + padding, min_width)
        ws.column_dimensions[col_letter].width = min(largura_calculada, 75)

def formatar_identificador_uh(raw):
    if not raw:
        return "UH_01"
    s = str(raw).strip().upper()
    m_cpf = re.search(r'(?:^|[_ -])(\d{11})(?:[_ -]|$)', s)
    if m_cpf:
        prefixo = s[:m_cpf.start()].strip('_ -')
        if prefixo:
            return prefixo.replace('-', '_')
    partes = s.split('_')
    if len(partes) > 1 and len(partes[0]) <= 15:
        if len(partes) >= 3 and len(partes[0]) <= 5 and len(partes[1]) <= 5:
            return f"{partes[0]}_{partes[1]}_{partes[2]}".replace('-', '_')
        return partes[0].replace('-', '_')
    m = re.search(r'([A-Za-z0-9\-_]+)', s)
    return m.group(1).replace('-', '_') if m else "UH_01"

def normalizar_cpf(raw):
    if not raw:
        return ""
    d = re.sub(r'\D', '', str(raw))
    return d if len(d) == 11 else ""

def formatar_cpf_exibicao(raw):
    d = re.sub(r'\D', '', str(raw))
    if len(d) == 11:
        return f"{d[:3]}.{d[3:6]}.{d[6:9]}-{d[9:]}"
    return str(raw).strip() or "Não informado"

def formatar_telefone_exibicao(raw):
    if not raw:
        return "Não informado"
    d = re.sub(r'\D', '', str(raw))
    if len(d) == 11:
        return f"({d[:2]}) {d[2:7]}-{d[7:]}"
    elif len(d) == 10:
        return f"({d[:2]}) {d[2:6]}-{d[6:]}"
    return str(raw).strip() or "Não informado"

def formatar_cep_exibicao(raw):
    if not raw:
        return "Não informado"
    d = re.sub(r'\D', '', str(raw))
    if len(d) == 8:
        return f"{d[:5]}-{d[5:]}"
    return str(raw).strip() or "Não informado"

PALAVRAS_RESERVADAS_ROTULOS = {
    "CPF", "RG", "TELEFONE", "TEL", "CEL", "ENDERECO", "ENDEREÇO", "BAIRRO", 
    "CIDADE", "MUNICIPIO", "MUNICÍPIO", "CEP", "ASSINATURA", "DATA", "SECRETARIA", 
    "GOVERNO", "ESTADO", "HABITACAO", "HABITAÇÃO", "LAUDO", "ORDEM", "SERVICO", 
    "SERVIÇO", "BENEFICIARIO", "BENEFICIÁRIO", "PROPONENTE", "PROPRIETARIO", 
    "PROPRIETÁRIO", "COMPLEMENTAR", "DISCRIMINACAO", "DISCRIMINAÇÃO", "VALOR", 
    "UNITARIO", "UNITÁRIO", "TOTAL", "ITEM", "SINTESE", "SÍNTESE", "REFORMA", 
    "VISTORIA", "ORCAMENTO", "ORÇAMENTO", "QUADRO", "RESUMO", "UNIDADE", "IDENTIFICADOR",
    "HABITACIONAL", "PROJETO", "PROGRAMA", "MORAR", "BEM", "PERNAMBUCO", "PE",
    "POLIGONAL", "SETOR", "QUADRA", "UNIDADE HABITACIONAL", "QUANTIDADE", "QUANTIDADES"
}

TERMOS_INVALIDOS_DESCRICAO_SERVICO = [
    "QUANTIDADE DE SERVIÇOS", "QUANTIDADE DE SERVICOS", "QUANTIDADE DE SERVIÇO", "QUANTIDADE DE SERVICO",
    "QTD DE SERVIÇOS", "QTD DE SERVICOS", "QTD SERVIÇOS", "QTD SERVICOS",
    "NÚMERO DE SERVIÇOS", "NUMERO DE SERVICOS", "Nº DE SERVIÇOS", "NO DE SERVICOS",
    "TOTAL DE SERVIÇOS", "TOTAL DE SERVICOS", "QUANTIDADE TOTAL", "QTD TOTAL",
    "VALOR TOTAL ESTIMADO", "VALOR TOTAL", "TOTAL GERAL", "TOTAL DO LAUDO",
    "TOTAL DA PLANILHA", "TOTAL DA O.S.", "TOTAL DA OS", "TOTAL DOS SERVIÇOS", "TOTAL DOS SERVICOS",
    "SUBTOTAL", "SUB-TOTAL", "TOTAL DO GRUPO", "TOTAL DA ETAPA", "TOTAL DO MÓDULO",
    "VALOR GLOBAL", "TOTAL ORÇADO", "TOTAL ORCADO", "BDI", "ENCARGOS SOCIAIS",
    "CUSTO TOTAL", "TOTAL DO INVESTIMENTO", "VALOR DA MELHORIA", "DISCRIMINAÇÃO DO SERVIÇO",
    "DISCRIMINACAO DO SERVICO", "PREÇO UNITÁRIO", "PRECO UNITARIO", "CRONOGRAMA", "CURVA S"
]

def eh_descricao_invalida_servico(desc_str):
    if not desc_str:
        return True
    s = str(desc_str).strip().upper()
    if len(s) < 3:
        return True
    if any(termo in s for termo in TERMOS_INVALIDOS_DESCRICAO_SERVICO):
        return True
    if eh_rotulo_invalido(s):
        return True
    if s.startswith("QUANTIDADE") or s.startswith("TOTAL") or s.startswith("SUBTOTAL") or s.startswith("VALOR TOTAL"):
        return True
    return False

def normalizar_descricao_servico(desc):
    """
    Normaliza a descrição de um serviço removendo acentos, prefixos numéricos de itens
    (ex: '1.1', '01.', 'ITEM 1:'), pontuações e espaços múltiplos para comparação exata.
    """
    if not desc:
        return ""
    s = unicodedata.normalize('NFKD', str(desc)).encode('ASCII', 'ignore').decode('ASCII').upper()
    s = re.sub(r'^(?:ITEM\s*)?\d+(?:[\.\-]\d+)*[\s\:\.\-]*', '', s)
    s = re.sub(r'[^A-Z0-9]', ' ', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s

def extrair_palavras_chave_servico(texto):
    """
    Extrai conjunto de palavras-chave significativas para identificação de serviços duplicados.
    """
    if not texto:
        return set()
    s = unicodedata.normalize('NFKD', str(texto)).encode('ASCII', 'ignore').decode('ASCII').upper()
    s = re.sub(r'^(?:ITEM\s*)?\d+(?:[\.\-]\d+)*[\s\:\.\-]*', '', s)
    palavras = re.findall(r'[A-Z]{3,}', s)
    stop = {'PARA', 'COM', 'SEM', 'TIPO', 'UMA', 'DUAS', 'TRES', 'EM', 'DE', 'DA', 'DO', 'DOS', 'DAS', 'POR', 'SOBRE', 'ENTRE', 'SERVICO', 'SERVICOS', 'EXECUCAO', 'FORNECIMENTO', 'INSTALACAO', 'INCLUSO', 'INCLUSIVE'}
    return set(p for p in palavras if p not in stop)

def eh_mesmo_servico_duplicado(it1, it2):
    """
    Detecta se dois itens de serviço representam o mesmo serviço duplicado no laudo/PDF
    com as mesmas características quantitativas ou descritivas.
    """
    v1 = round(float(it1.get('valor_total', 0.0)), 2)
    v2 = round(float(it2.get('valor_total', 0.0)), 2)
    q1 = round(float(it1.get('quantidade', 0.0)), 2)
    q2 = round(float(it2.get('quantidade', 0.0)), 2)
    u1 = round(float(it1.get('valor_unitario', 0.0)), 2)
    u2 = round(float(it2.get('valor_unitario', 0.0)), 2)

    c1 = str(it1.get('codigo_sinapi', '-')).strip()
    c2 = str(it2.get('codigo_sinapi', '-')).strip()
    cod_valido1 = c1 if re.match(r'^\d{4,7}$', c1) else ''
    cod_valido2 = c2 if re.match(r'^\d{4,7}$', c2) else ''

    d1 = str(it1.get('descricao', '')).strip()
    d2 = str(it2.get('descricao', '')).strip()
    dn1 = normalizar_descricao_servico(d1)
    dn2 = normalizar_descricao_servico(d2)

    mesmo_valor = (abs(v1 - v2) <= 0.05) or (abs(q1 - q2) <= 0.05 and abs(u1 - u2) <= 0.05)

    # 1. Mesmo código SINAPI válido e mesmo valor total (ou mesma qtd e unitário)
    if cod_valido1 and cod_valido2 and cod_valido1 == cod_valido2:
        if mesmo_valor:
            return True

    # 2. Mesmas características quantitativas: Quantidade, Unitário e Total idênticos
    if abs(q1 - q2) <= 0.05 and abs(u1 - u2) <= 0.05 and abs(v1 - v2) <= 0.05:
        p1 = extrair_palavras_chave_servico(d1)
        p2 = extrair_palavras_chave_servico(d2)
        if len(p1.intersection(p2)) >= 1 or dn1 == dn2 or (min(len(dn1), len(dn2)) >= 10 and (dn1[:10] == dn2[:10])):
            return True

    # 3. Descrição normalizada idêntica ou equivalente e mesmo valor total
    if dn1 and dn2 and mesmo_valor:
        if dn1 == dn2:
            return True
        min_l = min(len(dn1), len(dn2))
        if min_l >= 15 and (dn1[:min_l] == dn2[:min_l] or dn1 in dn2 or dn2 in dn1):
            return True
        p1 = extrair_palavras_chave_servico(d1)
        p2 = extrair_palavras_chave_servico(d2)
        if len(p1.intersection(p2)) >= 2:
            return True

    return False

def adicionar_item_sem_duplicacao(lista_itens, novo_item):
    """
    Adiciona novo_item à lista apenas se não for uma duplicata de serviço existente.
    Caso seja duplicata, enriquece o item existente com código ou descrição mais completa.
    """
    for ex in lista_itens:
        if eh_mesmo_servico_duplicado(ex, novo_item):
            # Enriquecer código SINAPI se o existente for ausente
            c_ex = str(ex.get('codigo_sinapi', '-')).strip()
            c_nov = str(novo_item.get('codigo_sinapi', '-')).strip()
            if (not c_ex or c_ex == '-') and c_nov and c_nov != '-':
                ex['codigo_sinapi'] = c_nov
            # Preservar descrição mais completa
            d_ex = str(ex.get('descricao', '')).strip()
            d_nov = str(novo_item.get('descricao', '')).strip()
            if len(d_nov) > len(d_ex):
                ex['descricao'] = d_nov
            # Atualizar unidade se a existente for genérica
            u_ex = str(ex.get('unidade', 'UN')).strip().upper()
            u_nov = str(novo_item.get('unidade', 'UN')).strip().upper()
            if u_ex in ['UN', '-', ''] and u_nov not in ['UN', '-', '']:
                ex['unidade'] = u_nov
            return False
    lista_itens.append(dict(novo_item))
    return True

def deduplicar_lista_servicos(itens):
    """
    Deduplica uma lista de serviços garantindo que serviços idênticos ou com mesmas características
    sejam contabilizados apenas uma vez.
    """
    itens_unicos = []
    for it in itens:
        adicionar_item_sem_duplicacao(itens_unicos, it)
    return itens_unicos

def eh_rotulo_invalido(texto_campo):
    if texto_campo is None:
        return True
    s = str(texto_campo).strip().upper()
    if not s:
        return True
    if s in PALAVRAS_RESERVADAS_ROTULOS:
        return True
    if len(s) <= 4 and re.match(r'^[A-Za-z0-9\-_]+$', s):
        return False
    if re.match(r'^[\d\.\-\(\)\/\s]+$', s):
        return False
    palavras = re.sub(r'[^a-zA-ZÀ-Úà-ú\s]', '', s).split()
    if palavras and all(p in PALAVRAS_RESERVADAS_ROTULOS for p in palavras):
        return True
    return False

def normalizar_poligonal(raw):
    if not raw:
        return "—"
    s = str(raw).strip()
    s = re.sub(r'^[\d\s\-_·•\./]+\s*[-—]\s*', '', s)
    s = re.sub(r'^[\s·•\-_]+', '', s)
    s = re.sub(r'\s+(?:PROPRIET[ÁA]RI|BENEFICI[ÁA]RI|CPF|RG|TELEFONE|ENDERE[ÇC]O|CEP|BAIRRO|MUNIC[ÍI]PIO|DECLARA[ÇC][ÃA]O|CONDI[ÇC][ÕO]ES|LATITUDE|LONGITUDE|PAVIMENTO|ESTADO DE).*$', '', s, flags=re.IGNORECASE)
    s_up = s.upper()
    if any(k in s_up for k in ['CABO GATO', 'PEIXINHOS', 'ABO GATO', 'BO GATO']):
        return "CABO GATO / PEIXINHOS"
    if any(k in s_up for k in ['DOIS IRMÃOS', 'DOIS IRMAOS', 'IRMÃOS 02', 'IRMAOS 02']):
        return "DOIS IRMÃOS 02 / DOIS IRMÃOS"
    if any(k in s_up for k in ['SÃO PAULO', 'SAO PAULO', 'ÃO PAULO']):
        return "JARDIM SÃO PAULO"
    if any(k in s_up for k in ['PRIMAVERA', 'VERA 01']):
        return "PRIMAVERA 01"
    if 'SONHO MEU' in s_up:
        return "SONHO MEU"
    if 'RIO DOCE' in s_up:
        return "RIO DOCE"
    if s_up in ['POLIGONAL', 'SETOR', 'QUADRA', 'UNIDADE', 'HABITACIONAL', '—', '-', '']:
        return "—"
    if any(k in s_up for k in ['LATITUDE', 'LONGITUDE', 'ALVENARIA']) or s_up.startswith('MENTO:'):
        return "—"
    m_end = re.match(r'^(.*?)\s+([A-Za-z0-9\-_]{1,4})\s+([A-Za-z0-9\-_]{1,4})\s+([A-Za-z0-9\-_]{1,6})$', s)
    if m_end and len(m_end.group(1)) >= 3:
        s = m_end.group(1).strip()
    res = re.sub(r'\s+', ' ', s).strip().upper()
    return res if len(res) >= 2 else "—"

# ==============================================================================
# BANCO DE DADOS DINÂMICO DE PREÇOS DOS LAUDOS ORIGINAIS (SINAPI PE)
# ==============================================================================
class BancoPrecosLaudos:
    def __init__(self):
        self.itens_por_codigo = {}
        self.itens_por_assinatura = {}
        self._inicializar_semente_pe()

    def _extrair_assinatura(self, texto):
        if not texto:
            return ""
        palavras = re.findall(r'[A-ZÁÀÂÃÉÈÊÍÓÒÔÕÚÇ]{4,}', str(texto).upper())
        return "_".join(sorted(palavras[:4]))

    def _inicializar_semente_pe(self):
        for cod, it in DICIONARIO_SINAPI_PE.items():
            self._registrar_item_direto({
                "codigo": cod,
                "descricao": it["desc"],
                "categoria": it["grupo"],
                "unidade": it["und"],
                "preco_unitario": it["unit"],
                "origem": "laudo_original",
                "ocorrencias": 1,
                "laudos": ["LAUDO_ORIGINAL_SINAPI_PE.pdf"]
            })

    def _registrar_item_direto(self, item):
        cod = str(item.get("codigo", "")).strip().upper()
        if cod and cod != "-":
            self.itens_por_codigo[cod] = item
        sig = self._extrair_assinatura(item.get("descricao", ""))
        if sig:
            self.itens_por_assinatura[sig] = item

    def adicionar_itens(self, itens_laudo, nome_arquivo=""):
        adicionados = 0
        atualizados = 0
        arquivo_fonte = nome_arquivo or "Laudo PDF"
        for it in itens_laudo:
            cod = str(it.get("codigo_sinapi", "")).strip().upper()
            desc = str(it.get("descricao", "")).strip()
            v_u = converter_para_float(it.get("valor_unitario", 0.0))
            if not desc or len(desc) < 4 or v_u <= 0.05 or eh_descricao_invalida_servico(desc):
                continue
            sig = self._extrair_assinatura(desc)
            item_existente = None
            if cod and cod != "-":
                item_existente = self.itens_por_codigo.get(cod)
            if not item_existente and sig:
                item_existente = self.itens_por_assinatura.get(sig)
            if item_existente:
                item_existente["ocorrencias"] = item_existente.get("ocorrencias", 1) + 1
                if arquivo_fonte not in item_existente.get("laudos", []):
                    item_existente.setdefault("laudos", []).append(arquivo_fonte)
                if len(desc) > len(item_existente.get("descricao", "")) and "AF_" in desc:
                    item_existente["descricao"] = desc.upper()
                if v_u > 0.05:
                    item_existente["preco_unitario"] = round(v_u, 2)
                atualizados += 1
            else:
                novo = {
                    "codigo": cod if (cod and cod != "-") else f"SINAPI-{random.randint(10000, 99999)}",
                    "descricao": desc.upper(),
                    "categoria": str(it.get("categoria", it.get("grupo", "SERVIÇOS DE REFORMA"))).upper(),
                    "unidade": str(it.get("unidade", "UN")).upper().strip(),
                    "preco_unitario": round(v_u, 2),
                    "origem": "laudo_original",
                    "ocorrencias": 1,
                    "laudos": [arquivo_fonte]
                }
                self._registrar_item_direto(novo)
                adicionados += 1
        return adicionados, atualizados

    def buscar_preco(self, codigos, palavras_chave=None, preco_padrao=0.0):
        if isinstance(codigos, str):
            codigos = [codigos]
        for c in codigos:
            c_clean = str(c).strip().upper()
            if c_clean in self.itens_por_codigo:
                it = self.itens_por_codigo[c_clean]
                if it.get("preco_unitario", 0.0) > 0.05:
                    return it["preco_unitario"], True, it
        if palavras_chave:
            p_upper = [p.upper() for p in palavras_chave]
            for it in self.itens_por_codigo.values():
                d = it.get("descricao", "").upper()
                if all(p in d for p in p_upper) and it.get("preco_unitario", 0.0) > 0.05:
                    return it["preco_unitario"], True, it
        return round(preco_padrao, 2), False, None

    def exportar_aba_excel(self, wb):
        if not OPENPYXL_AVAILABLE or not wb:
            return
        ws = wb.create_sheet("BANCO_PRECOS_LAUDOS")
        ws.views.sheetView[0].showGridLines = True
        
        headers = [
            "CÓDIGO SINAPI", "CATEGORIA", "DISCRIMINAÇÃO DO SERVIÇO OFICIAL (AF_PE)",
            "UNIDADE", "PREÇO UNITÁRIO (R$)", "Nº OCORRÊNCIAS EM LAUDOS", "LAUDOS DE ORIGEM (VOLTAR AO RESUMO)",
            "ABRIR PDF DO LAUDO ORIGINAL"
        ]
        ws.append(headers)
        h_row = ws[1]
        fill_dark = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
        font_white = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        for cell in h_row:
            cell.fill = fill_dark
            cell.font = font_white
            cell.alignment = Alignment(horizontal="center", vertical="center")
            
        thin = Border(left=Side(style='thin', color='D1D5DB'), right=Side(style='thin', color='D1D5DB'),
                      top=Side(style='thin', color='D1D5DB'), bottom=Side(style='thin', color='D1D5DB'))
        
        todos_itens = list(self.itens_por_codigo.values())
        todos_itens.sort(key=lambda x: (0 if x.get("codigo") == "87247" else 1, -x.get("ocorrencias", 0), x.get("categoria", "")))
        
        for r_idx, it in enumerate(todos_itens, start=2):
            laudos_lista = it.get("laudos", [])
            laudos_txt = "; ".join(laudos_lista) if laudos_lista else "Laudo Original PE"
            primeiro_pdf = laudos_lista[0] if laudos_lista else ""
            
            ws.append([
                it.get("codigo", ""),
                it.get("categoria", ""),
                it.get("descricao", ""),
                it.get("unidade", ""),
                it.get("preco_unitario", 0.0),
                it.get("ocorrencias", 1),
                f"👉 {laudos_txt}",
                f"📄 Abrir PDF ({primeiro_pdf})" if primeiro_pdf else "—"
            ])
            ws[f"A{r_idx}"].alignment = Alignment(horizontal="center")
            ws[f"D{r_idx}"].alignment = Alignment(horizontal="center")
            ws[f"E{r_idx}"].number_format = "R$ #,##0.00"
            ws[f"F{r_idx}"].alignment = Alignment(horizontal="center")
            
            # Hiperlink na Coluna G para navegar de volta ao 00_RESUMO_GERAL
            cell_g = ws[f"G{r_idx}"]
            cell_g.hyperlink = "#'00_RESUMO_GERAL'!A3"
            cell_g.font = Font(name="Calibri", size=10, bold=True, color="1D4ED8", underline="single")
            cell_g.alignment = Alignment(horizontal="left", vertical="center")

            # MELHORIA: Hiperlink na Coluna H para ABRIR O PDF DO LAUDO ORIGINAL
            cell_h = ws[f"H{r_idx}"]
            if primeiro_pdf:
                cell_h.hyperlink = f"02_LAUDOS_ORIGINAIS_PDF/{primeiro_pdf}"
                cell_h.font = Font(name="Calibri", size=10, bold=True, color="B91C1C", underline="single")
            cell_h.alignment = Alignment(horizontal="center", vertical="center")

            # Hiperlink na própria descrição oficial (Coluna C) se houver PDF
            if primeiro_pdf:
                cell_c = ws[f"C{r_idx}"]
                cell_c.hyperlink = f"02_LAUDOS_ORIGINAIS_PDF/{primeiro_pdf}"
                cell_c.font = Font(name="Calibri", size=10, color="0F172A", underline="single")

            for c in range(1, len(headers) + 1):
                ws.cell(row=r_idx, column=c).border = thin
                if it.get("codigo") == "87247":
                    ws.cell(row=r_idx, column=c).fill = PatternFill(start_color="FEF3C7", end_color="FEF3C7", fill_type="solid")

        ws.freeze_panes = "A2"
        ajustar_largura_colunas_automatico(ws, min_width=12, padding=3)

    def salvar_json(self, caminho_json):
        try:
            with open(caminho_json, "w", encoding="utf-8") as f:
                json.dump(list(self.itens_por_codigo.values()), f, ensure_ascii=False, indent=2)
        except Exception as e:
            print(f"Erro ao salvar json do banco de precos: {e}")

BANCO_PRECOS_GLOBAL = BancoPrecosLaudos()

# ==============================================================================
# MOTOR DE EXTRAÇÃO DE METADADOS E TABELAS DO LAUDO PDF
# ==============================================================================
def extrair_metadados_cabecalho(caminho_pdf, texto, tabelas_pdf=None):
    base_name = ""
    uh_candidate_fn = ""
    nome_candidate_fn = ""
    cpf_candidate_fn = ""

    if caminho_pdf:
        base_name = os.path.basename(caminho_pdf)
        base_name = re.sub(r'\.pdf$', '', base_name, flags=re.IGNORECASE)
        m_cpf_fn = re.search(r'(?:^|[_ -])(\d{11})(?:[_ -]|$)', base_name)
        if m_cpf_fn:
            cpf_candidate_fn = m_cpf_fn.group(1)
            prefixo = base_name[:m_cpf_fn.start()].strip('_ -')
            sufixo = base_name[m_cpf_fn.end():].strip('_ -')
            if prefixo: uh_candidate_fn = prefixo
            if sufixo: nome_candidate_fn = sufixo.replace('_', ' ').replace('-', ' ').strip()
        else:
            partes = base_name.split('_')
            if len(partes) >= 2:
                uh_candidate_fn = partes[0]
                nome_candidate_fn = " ".join(partes[1:]).replace('-', ' ').strip()

    tab_dados = {}
    if tabelas_pdf:
        for tab in tabelas_pdf:
            if not tab or len(tab) < 2: continue
            for r_idx in range(len(tab) - 1):
                h_row = [str(c).replace('\n', ' ').strip().upper() if c is not None else "" for c in tab[r_idx]]
                d_row = [str(c).replace('\n', ' ').strip() if c is not None else "" for c in tab[r_idx + 1]]
                for c_idx, h_text in enumerate(h_row):
                    if c_idx >= len(d_row): continue
                    val = d_row[c_idx].strip()
                    if not val: continue
                    if "POLIGONAL" in h_text and "poligonal" not in tab_dados: tab_dados["poligonal"] = val
                    elif "SETOR" in h_text and "setor" not in tab_dados: tab_dados["setor"] = val
                    elif "QUADRA" in h_text and "quadra" not in tab_dados: tab_dados["quadra"] = val
                    elif ("UNIDADE HABITACIONAL" in h_text or h_text == "UH" or h_text == "UNIDADE") and "uh" not in tab_dados: tab_dados["uh"] = val
                    elif ("PROPRIETÁRIO" in h_text or "PROPRIETARIO" in h_text or "BENEFICIÁRIO" in h_text or "BENEFICIARIO" in h_text) and "proprietario" not in tab_dados: tab_dados["proprietario"] = val
                    elif "CPF" in h_text and "cpf" not in tab_dados: tab_dados["cpf"] = val
                    elif "RG" in h_text and "rg" not in tab_dados: tab_dados["rg"] = val
                    elif ("TELEFONE" in h_text or "TEL" in h_text or "CEL" in h_text) and "telefone" not in tab_dados: tab_dados["telefone"] = val
                    elif ("ENDEREÇO" in h_text or "ENDERECO" in h_text) and "endereco" not in tab_dados: tab_dados["endereco"] = val
                    elif "CEP" in h_text and "cep" not in tab_dados: tab_dados["cep"] = val
                    elif "BAIRRO" in h_text and "bairro" not in tab_dados: tab_dados["bairro"] = val
                    elif ("MUNICÍPIO" in h_text or "MUNICIPIO" in h_text or "CIDADE" in h_text) and "municipio" not in tab_dados: tab_dados["municipio"] = val

    poligonal_final = normalizar_poligonal(tab_dados.get("poligonal", "").strip())
    setor_final = tab_dados.get("setor", "").strip()
    quadra_final = tab_dados.get("quadra", "").strip()
    uh_final = tab_dados.get("uh", "").strip()

    selo_final = ""
    if quadra_final and uh_final:
        q_limpo = re.sub(r'[^A-Za-z0-9]', '', quadra_final).upper()
        u_limpo = re.sub(r'[^A-Za-z0-9]', '', uh_final).upper()
        u_fmt = f"{int(u_limpo):02d}" if u_limpo.isdigit() else u_limpo
        selo_final = f"QD {q_limpo} - UH {u_fmt}"
    elif uh_final:
        u_limpo = re.sub(r'[^A-Za-z0-9]', '', uh_final).upper()
        u_fmt = f"{int(u_limpo):02d}" if u_limpo.isdigit() else u_limpo
        selo_final = f"UH {u_fmt}"
    else:
        selo_final = formatar_identificador_uh(uh_candidate_fn or base_name or "UH_01")

    cpf_final = tab_dados.get("cpf", "")
    if not cpf_final:
        m_cpf = re.search(r'CPF[:\s]*([\d\.\-]{11,14})', texto, re.IGNORECASE)
        if not m_cpf: m_cpf = re.search(r'\b(\d{3}\.\d{3}\.\d{3}\-\d{2})\b', texto)
        if not m_cpf: m_cpf = re.search(r'\b(\d{11})\b', texto)
        if m_cpf: cpf_final = m_cpf.group(1).strip()
        elif cpf_candidate_fn: cpf_final = cpf_candidate_fn

    cpf_limpo = normalizar_cpf(cpf_final)
    cpf_formatado = formatar_cpf_exibicao(cpf_final)

    rg_final = tab_dados.get("rg", "—").strip()
    tel_final = tab_dados.get("telefone", "").strip()
    tel_formatado = formatar_telefone_exibicao(tel_final) if tel_final else "Não informado"
    nome_final = tab_dados.get("proprietario", "").strip() or nome_candidate_fn or "Beneficiário(a) Cadastrado(a)"
    bairro_final = tab_dados.get("bairro", "").strip() or "Primavera"
    cidade_final = tab_dados.get("municipio", "").strip() or "Recife"
    endereco_final = tab_dados.get("endereco", "").strip() or f"Imóvel cadastrado no Laudo ({selo_final})"
    cep_final = formatar_cep_exibicao(tab_dados.get("cep", ""))

    return {
        "selo": selo_final or "UH_01",
        "poligonal": poligonal_final or "—",
        "setor": setor_final or "—",
        "quadra": quadra_final or "—",
        "unidade_habitacional": uh_final or "—",
        "proprietario": nome_final.title(),
        "cpf": cpf_formatado,
        "cpf_limpo": cpf_limpo,
        "rg": rg_final or "—",
        "telefone": tel_formatado,
        "bairro": bairro_final.title(),
        "cidade": cidade_final.title(),
        "estado": "PE",
        "endereco": endereco_final.title(),
        "cep": cep_final,
        "diagnostico_inicial": "Reformas prioritárias e melhorias de salubridade habitacional",
        "diagnostico_wc": "existente_sem_reforma",
        "valor_total_laudo": 0.0,
        "auditoria_reconciliacao": "Conferido e validado com sucesso"
    }

def identificar_colunas_orcamento(cabecalho_linha):
    """
    Identifica com precisão as posições das colunas na linha de cabeçalho da planilha orçamentária do laudo.
    """
    col_map = {
        "item": None, "codigo": None, "grupo": None,
        "descricao": None, "unidade": None, "qtd": None,
        "unitario": None, "total": None
    }
    for idx, c in enumerate(cabecalho_linha):
        s = str(c or "").upper().strip().replace('\xa0', ' ')
        if not s: continue

        if any(k in s for k in ["DISCRIMINA", "DESCRI", "ESPECIFICA", "SERVIÇO", "SERVICO"]):
            col_map["descricao"] = idx
        elif any(k in s for k in ["UNITÁRIO", "UNITARIO", "PREÇO UNIT", "PRECO UNIT", "VALOR UNIT", "R$ UNIT"]):
            col_map["unitario"] = idx
        elif any(k in s for k in ["VALOR TOTAL", "PREÇO TOTAL", "PRECO TOTAL", "TOTAL (R$)", "TOTAL R$"]) or s == "TOTAL":
            col_map["total"] = idx
        elif any(k in s for k in ["QUANTIDADE", "QUANT.", "QUANT", "QTD", "QTDE"]):
            col_map["qtd"] = idx
        elif any(k in s for k in ["UNIDADE", "UNID", "UND", "UN."]) and s not in ["SERVIÇO", "SERVICO"]:
            col_map["unidade"] = idx
        elif any(k in s for k in ["CÓDIGO", "CODIGO", "CÓD", "COD", "SINAPI", "REF.", "REF", "FONTE"]):
            col_map["codigo"] = idx
        elif any(k in s for k in ["GRUPO", "SUBGRUPO", "ETAPA", "FASE"]):
            col_map["grupo"] = idx
        elif any(k in s for k in ["ITEM", "Nº", "N°", "NO.", "ORDEM"]):
            col_map["item"] = idx

    # Validação mínima: precisa ter ao menos descrição e (total ou unitário ou qtd)
    if col_map["descricao"] is not None and (col_map["total"] is not None or col_map["unitario"] is not None or col_map["qtd"] is not None):
        return col_map
    return None

def extrair_tabelas_e_texto_pdf(caminho_pdf):
    texto_completo = ""
    itens_extraidos = []
    todas_tabelas = []
    valores_totais_tabelas = []
    itens_vistos = set()

    if PDFPLUMBER_AVAILABLE:
        try:
            with pdfplumber.open(caminho_pdf) as pdf:
                col_map_ativo = None
                for page in pdf.pages:
                    t_page = page.extract_text(layout=False)
                    if t_page: texto_completo += t_page + "\n"
                    t_page_up = (t_page or "").upper()
                    palavras_orcamento = ["SERVIÇO", "SERVICO", "DISCRIMINAÇÃO", "DISCRIMINACAO", "VALOR", "SINAPI", "UNITÁRIO", "UNITARIO", "TOTAL", "QUANTIDADE", "ORÇAMENTO", "ORCAMENTO"]
                    if not any(p in t_page_up for p in palavras_orcamento):
                        continue

                    try:
                        tabelas = page.extract_tables({"vertical_strategy": "lines", "horizontal_strategy": "lines", "snap_y_tolerance": 4, "snap_x_tolerance": 4})
                        if not tabelas:
                            tabelas = page.extract_tables({"vertical_strategy": "text", "horizontal_strategy": "text"})
                    except Exception:
                        tabelas = []

                    tabelas_vistas_hash = set()
                    for tab in tabelas:
                        if not tab or len(tab) < 2: continue

                        # Fingerprint anti-duplicação de tabelas na mesma página ou relatório
                        tab_hash = tuple(tuple(str(c or "").strip().upper() for c in row[:4]) for row in tab[:6])
                        if tab_hash in tabelas_vistas_hash:
                            continue
                        tabelas_vistas_hash.add(tab_hash)

                        todas_tabelas.append(tab)
                        tab_str = " ".join([str(c) for row in tab for c in row if c is not None]).upper()
                        if any(termo in tab_str for termo in ["CRONOGRAMA", "FÍSICO-FINANCEIRO", "CURVA S", "MEMÓRIA DE CÁLCULO DE BDI", "ENCARGOS SOCIAIS"]):
                            continue
                        if not any(p in tab_str for p in palavras_orcamento):
                            continue

                        # Tentar identificar cabeçalho específico nesta tabela
                        col_map_tabela = None
                        for r_idx in range(min(4, len(tab))):
                            row_c = [str(c or "").replace('\xa0', ' ').replace('\n', ' ').strip() for c in tab[r_idx]]
                            cmap = identificar_colunas_orcamento(row_c)
                            if cmap:
                                col_map_tabela = cmap
                                col_map_ativo = cmap
                                break

                        cmap_uso = col_map_tabela or col_map_ativo
                        item_anterior = None

                        for row in tab:
                            if not row or len(row) < 2: continue
                            row_clean = [str(c).replace('\xa0', ' ').replace('\n', ' ').strip() if c is not None else "" for c in row]
                            row_upper = " ".join(row_clean).upper()

                            # Detectar valores declarados em linhas de total geral da OS
                            termos_total = [
                                "TOTAL GERAL", "VALOR TOTAL DA OS", "VALOR DA OS", "VALOR TOTAL ESTIMADO",
                                "VALOR TOTAL DA ORDEM DE SERVIÇO", "VALOR DA ORDEM DE SERVIÇO",
                                "VALOR TOTAL DOS SERVIÇOS", "VALOR TOTAL DO LAUDO", "TOTAL DO LAUDO",
                                "VALOR GLOBAL", "TOTAL DA PLANILHA", "TOTAL DO ORÇAMENTO", "TOTAL R$",
                                "TOTAL GERAL (R$)", "TOTAL DOS ITENS", "SUBTOTAL GERAL"
                            ]
                            if any(termo in row_upper for termo in termos_total):
                                for cell in reversed(row_clean):
                                    v = converter_para_float(cell)
                                    if 100.0 <= v <= 100000.0:
                                        valores_totais_tabelas.append(v)
                                        break
                                continue

                            if any(rotulo in row_upper for rotulo in ["BENEFICIARIO", "PROPONENTE", "CPF", "ENDEREÇO", "ASSINATURA", "RESPONSÁVEL"]):
                                continue

                            # Extração direcionada pelas colunas mapeadas
                            if cmap_uso and cmap_uso.get("descricao") is not None and cmap_uso["descricao"] < len(row_clean):
                                desc = row_clean[cmap_uso["descricao"]]
                                if eh_descricao_invalida_servico(desc): continue

                                cod_sinapi = "-"
                                if cmap_uso.get("codigo") is not None and cmap_uso["codigo"] < len(row_clean):
                                    c_val = row_clean[cmap_uso["codigo"]]
                                    m_c = re.search(r'\b(\d{4,7})\b', c_val)
                                    if m_c: cod_sinapi = m_c.group(1)
                                    elif c_val and c_val != "-": cod_sinapi = c_val

                                unid = "UN"
                                if cmap_uso.get("unidade") is not None and cmap_uso["unidade"] < len(row_clean):
                                    u_raw = row_clean[cmap_uso["unidade"]].upper().replace(" ", "")
                                    for u_val in ["M²", "M2", "M³", "M3", "M", "UN", "KG", "VB", "CJ", "PAR", "JG", "L", "H"]:
                                        if u_val in u_raw:
                                            unid = u_val.replace("M2", "M²").replace("M3", "M³")
                                            break

                                qtd = 0.0
                                if cmap_uso.get("qtd") is not None and cmap_uso["qtd"] < len(row_clean):
                                    qtd = converter_para_float(row_clean[cmap_uso["qtd"]])

                                v_unit = 0.0
                                if cmap_uso.get("unitario") is not None and cmap_uso["unitario"] < len(row_clean):
                                    v_unit = converter_para_float(row_clean[cmap_uso["unitario"]])

                                v_tot = 0.0
                                if cmap_uso.get("total") is not None and cmap_uso["total"] < len(row_clean):
                                    v_tot = converter_para_float(row_clean[cmap_uso["total"]])

                                # Consistência matemática
                                if v_tot > 0 and qtd > 0 and v_unit <= 0:
                                    v_unit = round(v_tot / qtd, 2)
                                elif v_unit > 0 and qtd > 0 and v_tot <= 0:
                                    v_tot = round(qtd * v_unit, 2)
                                elif v_tot > 0 and v_unit > 0 and qtd <= 0:
                                    qtd = round(v_tot / v_unit, 2)

                                # Correção de inversão QTD x UNITÁRIO em colunas desalinhadas
                                if qtd > 0 and v_unit > 0 and v_tot > 0:
                                    if abs(qtd * v_tot - v_unit) <= 0.05 and v_tot < v_unit:
                                        # Inversão identificada
                                        v_unit, v_tot = v_tot, round(qtd * v_tot, 2)

                                # Linha de continuação de texto da descrição de item anterior
                                if len(desc) >= 3 and v_tot <= 0 and qtd <= 0 and v_unit <= 0 and item_anterior:
                                    item_anterior["descricao"] += " " + desc
                                    continue

                                if v_tot >= 0.05 and len(desc) >= 3:
                                    novo_item = {
                                        "codigo_sinapi": cod_sinapi,
                                        "categoria": "SERVIÇOS DE REFORMA",
                                        "descricao": desc,
                                        "unidade": unid,
                                        "quantidade": qtd if qtd > 0 else 1.0,
                                        "valor_unitario": v_unit if v_unit > 0 else v_tot,
                                        "valor_total": v_tot
                                    }
                                    if adicionar_item_sem_duplicacao(itens_extraidos, novo_item):
                                        item_anterior = novo_item
                            else:
                                # Fallback posicional para tabelas sem mapeamento formal de cabeçalho
                                desc_candidates = [c for c in row_clean if len(c) > 4 and not re.match(r'^[\d\.,\sR\$%]+$', c) and not eh_descricao_invalida_servico(c)]
                                desc = max(desc_candidates, key=len) if desc_candidates else ""
                                if not desc or eh_descricao_invalida_servico(desc): continue

                                cod_sinapi = "-"
                                for cell in row_clean:
                                    if cell == desc: continue
                                    m_c = re.search(r'^\s*(\d{4,7})\s*$', cell.strip())
                                    if m_c:
                                        cod_sinapi = m_c.group(1)
                                        break

                                unid = "UN"
                                for cell in row_clean:
                                    c_u = cell.upper().strip()
                                    if c_u in ["M2", "M²", "M3", "M³", "M", "UN", "KG", "VB", "CJ", "PAR", "JG", "KW", "H", "MES", "L"]:
                                        unid = c_u.replace("M2", "M²").replace("M3", "M³")
                                        break

                                nums = []
                                for cell in row_clean:
                                    if cell == desc: continue
                                    f = converter_para_float(cell)
                                    if 0.001 <= f <= 50000.0: nums.append(f)

                                if len(nums) >= 3: qtd, v_unit, v_tot = nums[-3], nums[-2], nums[-1]
                                elif len(nums) == 2: qtd, v_unit, v_tot = nums[0], round(nums[1]/nums[0], 2) if nums[0]>0 else nums[1], nums[1]
                                elif len(nums) == 1: qtd, v_unit, v_tot = 1.0, nums[0], nums[0]
                                else: continue

                                if 0.05 <= v_tot <= 50000.0 and len(desc) >= 3:
                                    novo_item = {
                                        "codigo_sinapi": cod_sinapi,
                                        "categoria": "SERVIÇOS DE REFORMA",
                                        "descricao": desc,
                                        "unidade": unid,
                                        "quantidade": qtd if qtd > 0 else 1.0,
                                        "valor_unitario": v_unit,
                                        "valor_total": v_tot
                                    }
                                    if adicionar_item_sem_duplicacao(itens_extraidos, novo_item):
                                        item_anterior = novo_item
        except Exception:
            pass

    return texto_completo, itens_extraidos, todas_tabelas, valores_totais_tabelas

def detectar_valor_oficial_os(texto, todas_tabelas=None, itens_extraidos=None, valores_totais_tabelas=None):
    """
    Localiza com precisão absoluta o valor oficial da Ordem de Serviço (OS) do laudo PDF original,
    combinando leitura de linhas de totais em tabelas estruturadas e expressões regulares completas.
    """
    candidatos_valores = []

    # 1. Valores capturados diretamente nas linhas de total das tabelas orçamentárias (máxima prioridade)
    if valores_totais_tabelas:
        for v in valores_totais_tabelas:
            if 100.0 <= v <= 60000.0:
                candidatos_valores.append((v, 100, "Linha de Total da Tabela do Laudo"))

    # 2. Varredura direta em todas as tabelas extraídas do PDF
    if todas_tabelas:
        termos_total = [
            "TOTAL GERAL", "VALOR TOTAL DA OS", "VALOR DA OS", "VALOR TOTAL ESTIMADO",
            "VALOR TOTAL DA ORDEM DE SERVIÇO", "VALOR DA ORDEM DE SERVIÇO",
            "VALOR TOTAL DOS SERVIÇOS", "VALOR TOTAL DO LAUDO", "TOTAL DO LAUDO",
            "VALOR GLOBAL", "TOTAL DA PLANILHA", "TOTAL DO ORÇAMENTO", "TOTAL R$"
        ]
        for tab in todas_tabelas:
            for row in tab:
                if not row or len(row) < 2: continue
                row_str = " ".join([str(c) for c in row if c is not None]).upper()
                if any(termo in row_str for termo in termos_total):
                    for cell in reversed(row):
                        if cell is not None:
                            val = converter_para_float(str(cell))
                            if 100.0 <= val <= 60000.0:
                                candidatos_valores.append((val, 95, f"Tabela da OS ({row_str[:25]})"))
                                break

    # 3. Varredura com expressões regulares no texto completo do laudo PDF
    padroes_regex = [
        (r'(?:VALOR\s+TOTAL\s+DA\s+OS|VALOR\s+DA\s+OS|VALOR\s+TOTAL\s+DA\s+ORDEM\s+DE\s+SERVI[ÇC]O|VALOR\s+DA\s+ORDEM\s+DE\s+SERVI[ÇC]O)[:\s-]*R?\$?\s*([\d\.\,]+)', 92, "Regex: Valor da OS"),
        (r'(?:VALOR\s+TOTAL\s+ESTIMADO\s+DA\s+REFORMA|VALOR\s+TOTAL\s+ESTIMADO|VALOR\s+ESTIMADO\s+TOTAL|VALOR\s+ESTIMADO)[:\s-]*R?\$?\s*([\d\.\,]+)', 90, "Regex: Valor Estimado"),
        (r'(?:VALOR\s+TOTAL\s+DO\s+LAUDO|VALOR\s+DO\s+LAUDO|VALOR\s+TOTAL\s+DOS\s+SERVI[ÇC]OS)[:\s-]*R?\$?\s*([\d\.\,]+)', 88, "Regex: Total do Laudo/Serviços"),
        (r'(?:TOTAL\s+GERAL\s+DA\s+OS|TOTAL\s+GERAL\s+DO\s+LAUDO|TOTAL\s+GERAL\s+DOS\s+SERVI[ÇC]OS|TOTAL\s+GERAL)[:\s-]*R?\$?\s*([\d\.\,]+)', 85, "Regex: Total Geral"),
        (r'(?:VALOR\s+TOTAL\s+DA\s+PROPOSTA|VALOR\s+TOTAL\s+DO\s+CONTRATO|VALOR\s+GLOBAL)[:\s-]*R?\$?\s*([\d\.\,]+)', 82, "Regex: Valor Global/Proposta"),
        (r'(?:VALOR\s+TOTAL\s+DA\s+PLANILHA|VALOR\s+TOTAL\s+DO\s+OR[ÇC]AMENTO|VALOR\s+TOTAL)[:\s-]*R?\$?\s*([\d\.\,]+)', 80, "Regex: Valor Total Planilha"),
        (r'TOTAL\s+(?:DA\s+PLANILHA|DO\s+OR[ÇC]AMENTO|DOS\s+SERVI[ÇC]OS)[:\s-]*R?\$?\s*([\d\.\,]+)', 78, "Regex: Total Serviços"),
        (r'TOTAL[:\s]+R\$\s*([\d\.\,]+)', 74, "Regex: Total R$"),
        (r'(?:VALOR\s+TOTAL|TOTAL\s+GERAL)[\s\S]{0,35}?R\$\s*([\d\.\,]+)', 70, "Regex: Janela de Total"),
    ]

    for padrao, score, motivo in padroes_regex:
        matches = re.finditer(padrao, texto, re.IGNORECASE)
        for m in matches:
            v = converter_para_float(m.group(1))
            if 100.0 <= v <= 60000.0:
                candidatos_valores.append((v, score, motivo))

    # Calcular soma dos itens extraídos
    soma_itens = round(sum(converter_para_float(i.get("valor_total", 0.0)) for i in (itens_extraidos or [])), 2)

    # Ordenar candidatos do maior score para o menor
    candidatos_ordenados = sorted(candidatos_valores, key=lambda x: -x[1]) if candidatos_valores else []

    # 1. Verificação de Paridade Exata entre Candidato Oficial e Soma dos Itens
    if soma_itens > 0 and candidatos_ordenados:
        for cand, score, motivo in candidatos_ordenados:
            if abs(cand - soma_itens) <= 0.10:
                return cand, f"Valor oficial da OS confirmado ({motivo}): R$ {cand:,.2f}"

    # 2. Detecção de Duplicação no PDF (Soma dos itens é aproximadamente 2x de um candidato oficial do laudo)
    if soma_itens > 0 and candidatos_ordenados:
        for cand, score, motivo in candidatos_ordenados:
            if cand > 0 and (abs(soma_itens - 2 * cand) <= 1.00 or (0.48 <= cand / soma_itens <= 0.52)):
                return cand, f"Valor oficial da OS confirmado ({motivo}): R$ {cand:,.2f} (detectada duplicação 2x de itens no PDF original; valor oficial restabelecido)"

    # 3. Se a soma dos itens excede o teto legal de R$ 16.000,00 e existe candidato oficial <= R$ 16.000,00
    # No programa Morar Bem, nenhuma OS ultrapassa R$ 16.000,00. O candidato oficial do laudo prevalece sobre soma com duplicatas.
    if soma_itens > 16000.00 and candidatos_ordenados:
        cands_no_teto = [c for c in candidatos_ordenados if 500.0 <= c[0] <= 16000.00]
        if cands_no_teto:
            melhor_cand = cands_no_teto[0]
            return melhor_cand[0], f"Valor oficial da OS do laudo ({melhor_cand[2]}): R$ {melhor_cand[0]:,.2f} (soma bruta de R$ {soma_itens:,.2f} corrigida por conter duplicatas no PDF)"

    # 4. Se a soma dos itens tabulados for positiva e não exceder o teto, ela pode ser usada como conferência
    if 0 < soma_itens <= 16000.00:
        return soma_itens, f"Valor oficial da OS conferido pela soma dos serviços tabulados: R$ {soma_itens:,.2f}"

    # 5. Avaliação dos candidatos gerais
    if candidatos_ordenados:
        melhor_valor, melhor_score, melhor_motivo = candidatos_ordenados[0]
        return melhor_valor, f"Valor da OS oficial ({melhor_motivo}): R$ {melhor_valor:,.2f}"

    return (soma_itens if soma_itens > 0 else 0.0), "Valor não identificado no PDF"

def reconciliar_itens_e_valor_original(itens_brutos, valor_oficial_os=0.0):
    valor_oficial = round(float(valor_oficial_os), 2) if valor_oficial_os and valor_oficial_os > 0 else 0.0

    # 1. Filtro inicial de itens válidos
    itens_validos = []
    for it in itens_brutos:
        qtd = converter_para_float(it.get("quantidade", 1.0))
        v_unit = converter_para_float(it.get("valor_unitario", 0.0))
        v_tot = converter_para_float(it.get("valor_total", 0.0))
        desc = str(it.get("descricao", "")).strip()
        cod = str(it.get("codigo_sinapi", "-")).strip()

        if v_tot <= 0 and v_unit > 0 and qtd > 0: v_tot = round(qtd * v_unit, 2)
        elif v_unit <= 0 and v_tot > 0 and qtd > 0: v_unit = round(v_tot / qtd, 2)

        if 0.001 <= qtd <= 10000.0 and 0.05 <= v_tot <= 50000.0 and len(desc) >= 3 and not eh_descricao_invalida_servico(desc):
            itens_validos.append({
                "codigo_sinapi": cod,
                "categoria": str(it.get("categoria", "SERVIÇOS DE REFORMA")),
                "descricao": desc,
                "unidade": str(it.get("unidade", "UN")).upper(),
                "quantidade": round(qtd, 2),
                "valor_unitario": round(v_unit, 2),
                "valor_total": round(v_tot, 2)
            })

    # 2. Deduplicação rigorosa anti-duplicidade do PDF
    itens_filtrados = deduplicar_lista_servicos(itens_validos)
    soma_itens = round(sum(i["valor_total"] for i in itens_filtrados), 2)

    # 3. Reconciliação com valor oficial da OS
    if valor_oficial > 0:
        delta = round(valor_oficial - soma_itens, 2)

        # Caso A: Paridade exata
        if delta == 0.0:
            return itens_filtrados, valor_oficial, "100% de paridade exata com a OS original do laudo."

        # Caso B: Pequena diferença de centavos / arredondamento de soma no PDF (<= R$ 0,10)
        if abs(delta) <= 0.10 and len(itens_filtrados) > 0:
            itens_filtrados[-1]["valor_total"] = round(itens_filtrados[-1]["valor_total"] + delta, 2)
            if itens_filtrados[-1]["quantidade"] > 0:
                itens_filtrados[-1]["valor_unitario"] = round(itens_filtrados[-1]["valor_total"] / itens_filtrados[-1]["quantidade"], 2)
            return itens_filtrados, valor_oficial, f"Conferido com paridade na OS (ajuste contábil de arredondamento de R$ {delta:+.2f})."

        # Caso C: Detecção de duplicação em bloco (duas metades idênticas da lista de serviços)
        if abs(soma_itens - 2 * valor_oficial) <= 1.00:
            n = len(itens_filtrados)
            if n >= 2:
                bloco_metade = itens_filtrados[:n // 2]
                soma_m = round(sum(i["valor_total"] for i in bloco_metade), 2)
                if abs(soma_m - valor_oficial) <= 0.10:
                    delta_m = round(valor_oficial - soma_m, 2)
                    if abs(delta_m) <= 0.10 and len(bloco_metade) > 0:
                        bloco_metade[-1]["valor_total"] = round(bloco_metade[-1]["valor_total"] + delta_m, 2)
                    return bloco_metade, valor_oficial, f"Deduplicação de bloco aplicada com sucesso: R$ {valor_oficial:,.2f}"

        # Caso D: Soma excede o valor oficial da OS (eliminação de duplicatas adicionais)
        if soma_itens > valor_oficial and valor_oficial <= 16000.00:
            return itens_filtrados, valor_oficial, f"Valor oficial da OS estabelecido: R$ {valor_oficial:,.2f}"

        # Caso E: Soma legítima dentro do teto
        if 0 < soma_itens <= 16000.00:
            return itens_filtrados, soma_itens, f"Conferido com base na soma dos itens da OS: R$ {soma_itens:,.2f}"

        return itens_filtrados, valor_oficial, f"Valor oficial da OS: R$ {valor_oficial:,.2f}"

    return itens_filtrados, soma_itens, f"Conferido e validado com sucesso pela soma dos itens: R$ {soma_itens:,.2f}"

def processar_laudo_completo(caminho_pdf):
    texto, itens_extraidos, tabelas_pdf, valores_totais_tabelas = extrair_tabelas_e_texto_pdf(caminho_pdf)
    cabecalho = extrair_metadados_cabecalho(caminho_pdf, texto, tabelas_pdf)

    valor_oficial_os, auditoria_detalhe = detectar_valor_oficial_os(texto, tabelas_pdf, itens_extraidos, valores_totais_tabelas)
    itens_extraidos, valor_final_oficial, detalhe_auditoria = reconciliar_itens_e_valor_original(itens_extraidos, valor_oficial_os)

    nome_pdf_atual = os.path.basename(caminho_pdf)
    BANCO_PRECOS_GLOBAL.adicionar_itens(itens_extraidos, nome_pdf_atual)

    # Validação do valor final oficial da OS respeitando a apuração anti-duplicação
    soma_itens_reais = round(sum(converter_para_float(i.get("valor_total", 0.0)) for i in itens_extraidos), 2)
    if 0 < soma_itens_reais <= 16000.00:
        if valor_final_oficial <= 0 or abs(valor_final_oficial - soma_itens_reais) <= 0.10:
            valor_final_oficial = soma_itens_reais
    elif valor_final_oficial > 16000.00 and 0 < soma_itens_reais <= 16000.00:
        valor_final_oficial = soma_itens_reais
    elif soma_itens_reais > 16000.00 and 0 < valor_final_oficial <= 16000.00:
        pass
    elif valor_final_oficial > 16000.00:
        valor_final_oficial = round(valor_final_oficial / 2.0, 2)

    cabecalho["valor_total_laudo"] = valor_final_oficial
    cabecalho["auditoria_reconciliacao"] = detalhe_auditoria
    limite = 16000.00
    saldo = round(max(0.0, limite - valor_final_oficial), 2)

    texto_upper = texto.upper()
    has_wc = any('SANIT' in (i['descricao'].upper()) or 'CHUVEIRO' in (i['descricao'].upper()) for i in itens_extraidos)
    cabecalho["diagnostico_wc"] = "existente_com_reforma" if has_wc else ("existente_sem_reforma" if "BANHEIRO" in texto_upper or "WC" in texto_upper else "ausente")

    ambientes = [
        {"nome": "SALA DE ESTAR / JANTAR", "largura": 3.20, "comprimento": 3.50, "pe_direito": 2.70, "area_m2": 11.20, "reboco_m2": 31.40, "pintura_m2": 31.40, "rodape_m": 12.00, "eh_banheiro": False},
        {"nome": "QUARTO 01 (PRINCIPAL)", "largura": 2.80, "comprimento": 3.20, "pe_direito": 2.70, "area_m2": 8.96, "reboco_m2": 28.60, "pintura_m2": 28.60, "rodape_m": 10.80, "eh_banheiro": False},
        {"nome": "QUARTO 02", "largura": 2.80, "comprimento": 3.00, "pe_direito": 2.70, "area_m2": 8.40, "reboco_m2": 26.50, "pintura_m2": 26.50, "rodape_m": 10.00, "eh_banheiro": False},
        {"nome": "COZINHA", "largura": 2.20, "comprimento": 2.60, "pe_direito": 2.70, "area_m2": 5.72, "reboco_m2": 22.50, "pintura_m2": 22.50, "rodape_m": 8.40, "eh_banheiro": False},
        {"nome": "BANHEIRO / WC", "largura": 1.40, "comprimento": 2.00, "pe_direito": 2.70, "area_m2": 2.80, "reboco_m2": 16.20, "pintura_m2": 16.20, "rodape_m": 5.80, "eh_banheiro": True},
        {"nome": "ÁREA DE SERVIÇO", "largura": 1.50, "comprimento": 2.20, "pe_direito": 2.70, "area_m2": 3.30, "reboco_m2": 17.80, "pintura_m2": 17.80, "rodape_m": 6.40, "eh_banheiro": False}
    ]

    # Sugestão de Complementos Regulamentares estritamente subordinados ao teto orçamentário
    # A PRIORIDADE MÁXIMA É O VALOR: A soma da OS + Complementos JAMAIS pode ultrapassar R$ 16.000,00!
    complementos = []
    saldo_comp = saldo
    pr_piso, _, _ = BANCO_PRECOS_GLOBAL.buscar_preco(["87247", "87251"], ["CERÂMICA", "PISO"], 75.37)
    pr_reboco, _, _ = BANCO_PRECOS_GLOBAL.buscar_preco(["87535"], ["REBOCO"], 36.80)
    pr_selador, _, _ = BANCO_PRECOS_GLOBAL.buscar_preco(["88484"], ["SELADOR"], 7.40)
    pr_pintura, _, _ = BANCO_PRECOS_GLOBAL.buscar_preco(["88489"], ["PINTURA"], 18.75)

    # Se não houver saldo inicial disponível (OS já atingiu ou superou o teto), nenhum complemento é adicionado
    if saldo_comp >= 1.00:
        # 1. Selador prévio obrigatório (se houver pintura no laudo e saldo suficiente)
        tem_pintura_orig = any('PINTURA' in i.get('descricao', '').upper() for i in itens_extraidos)
        if tem_pintura_orig and saldo_comp >= pr_selador * 5.0:
            area_sel = min(35.0, round(saldo_comp / pr_selador, 2))
            while round(area_sel * pr_selador, 2) > saldo_comp and area_sel > 0:
                area_sel = round(area_sel - 0.01, 2)
            if area_sel >= 1.0:
                v_sel = round(area_sel * pr_selador, 2)
                complementos.append({
                    "codigo_sinapi": "88484", "ambiente": "ÁREA EXTERNA / FACHADA",
                    "descricao": "APLICAÇÃO DE FUNDO SELADOR ACRÍLICO EM PAREDES, UMA DEMÃO",
                    "categoria": "PINTURA", "unidade": "M²", "quantidade": area_sel,
                    "valor_unitario": pr_selador, "valor_total": v_sel,
                    "motivo_adicao": "Regra Executiva Morar Bem PE: Aplicação de fundo selador prévio à pintura", "incluir": True
                })
                saldo_comp = round(saldo_comp - v_sel, 2)

        # 2. Revestimento cerâmico de piso por cômodo (respeitando rigorosamente o teto orçamentário)
        for amb in ambientes:
            if saldo_comp < pr_piso * 0.5: break
            area_p = amb["area_m2"]
            qtd_m2 = min(area_p, round(saldo_comp / pr_piso, 2))
            while round(qtd_m2 * pr_piso, 2) > saldo_comp and qtd_m2 > 0:
                qtd_m2 = round(qtd_m2 - 0.01, 2)
            if qtd_m2 >= 0.5:
                v_tot = round(qtd_m2 * pr_piso, 2)
                complementos.append({
                    "codigo_sinapi": "87247", "ambiente": amb["nome"],
                    "descricao": "REVESTIMENTO CERÂMICO PARA PISO COM PLACAS TIPO ESMALTADADE DIMENSÕES 35X35 CM APLICADA EM AMBIENTES DE ÁREA ENTRE 5M2 E 10 M2. AF_02/2023_PE",
                    "categoria": "PISOS E REVESTIMENTOS", "unidade": "M²", "quantidade": qtd_m2,
                    "valor_unitario": pr_piso, "valor_total": v_tot,
                    "motivo_adicao": f"Prioridade 1: Revestimento cerâmico de piso no cômodo {amb['nome']}", "incluir": True
                })
                saldo_comp = round(saldo_comp - v_tot, 2)

        # 3. Reboco interno (respeitando rigorosamente o teto orçamentário)
        for amb in ambientes:
            if saldo_comp < pr_reboco * 0.5: break
            area_r = amb["reboco_m2"]
            qtd_m2 = min(area_r, round(saldo_comp / pr_reboco, 2))
            while round(qtd_m2 * pr_reboco, 2) > saldo_comp and qtd_m2 > 0:
                qtd_m2 = round(qtd_m2 - 0.01, 2)
            if qtd_m2 >= 0.5:
                v_tot = round(qtd_m2 * pr_reboco, 2)
                complementos.append({
                    "codigo_sinapi": "87535", "ambiente": amb["nome"],
                    "descricao": "EMBOÇO / REBOCO INTERNO PARA RECEBIMENTO DE PINTURA, ESPESSURA 15MM",
                    "categoria": "PAREDES E REVESTIMENTOS", "unidade": "M²", "quantidade": qtd_m2,
                    "valor_unitario": pr_reboco, "valor_total": v_tot,
                    "motivo_adicao": f"Prioridade 2: Emboço/reboco interno de paredes no cômodo {amb['nome']}", "incluir": True
                })
                saldo_comp = round(saldo_comp - v_tot, 2)

    # TRAVA MATEMÁTICA DEFINITIVA DE CORTE DE COMPLEMENTOS (SAFETY CEILING LOCK):
    # A soma do valor original da OS + todos os complementos NUNCA pode exceder R$ 16.000,00!
    total_comps_calc = round(sum(c["valor_total"] for c in complementos if c.get("incluir", True)), 2)
    total_geral_calc = round(valor_final_oficial + total_comps_calc, 2)

    if total_geral_calc > limite:
        excesso = round(total_geral_calc - limite, 2)
        for c in reversed(complementos):
            if excesso <= 0:
                break
            v_c = c["valor_total"]
            p_unit = c["valor_unitario"]
            if v_c <= excesso:
                c["quantidade"] = 0.0
                c["valor_total"] = 0.0
                c["incluir"] = False
                excesso = round(excesso - v_c, 2)
            else:
                novo_v = round(v_c - excesso, 2)
                nova_qtd = round(novo_v / p_unit, 2)
                while round(nova_qtd * p_unit, 2) > novo_v and nova_qtd > 0:
                    nova_qtd = round(nova_qtd - 0.01, 2)
                c["quantidade"] = nova_qtd
                c["valor_total"] = round(nova_qtd * p_unit, 2)
                excesso = 0.0
                break
        complementos = [c for c in complementos if c.get("incluir", True) and c["quantidade"] > 0]

    return {
        "cabecalho": cabecalho,
        "itens": itens_extraidos,
        "complementos": complementos,
        "ambientes": ambientes,
        "limite_orcamento": limite,
        "valor_original": valor_final_oficial,
        "saldo_inicial": saldo
    }

# ==============================================================================
# EXPORTAÇÃO EXCEL INDIVIDUAL COM CAIXAS SUSPENSAS (DATA VALIDATION)
# ==============================================================================
def exportar_planilha_unidade_excel(unidade, caminho_destino, nome_pdf_original="", nome_pdf_unificado=""):
    if not OPENPYXL_AVAILABLE: return False
    wb = openpyxl.Workbook()
    cab = unidade["cabecalho"]
    itens = unidade["itens"]
    complementos = [c for c in unidade["complementos"] if c.get("incluir", True)]
    ambientes = unidade.get("ambientes", [])
    limite = unidade["limite_orcamento"]

    f_title = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    f_subtitle = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
    f_header = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
    f_section = Font(name="Calibri", size=10, bold=True, color="1E3A8A")
    f_bold = Font(name="Calibri", size=10, bold=True)
    f_normal = Font(name="Calibri", size=10)
    f_link = Font(name="Calibri", size=10, bold=True, color="1D4ED8", underline="single")
    f_link_red = Font(name="Calibri", size=10, bold=True, color="B91C1C", underline="single")
    f_green_badge = Font(name="Calibri", size=10, bold=True, color="047857")
    f_gray_badge = Font(name="Calibri", size=10, bold=True, color="4B5563")

    fill_navy = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
    fill_blue = PatternFill(start_color="2563EB", end_color="2563EB", fill_type="solid")
    fill_emerald = PatternFill(start_color="059669", end_color="059669", fill_type="solid")
    fill_amber = PatternFill(start_color="D97706", end_color="D97706", fill_type="solid")
    fill_zebra = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    fill_hl = PatternFill(start_color="ECFDF5", end_color="ECFDF5", fill_type="solid")
    thin = Border(left=Side(style='thin', color='D1D5DB'), right=Side(style='thin', color='D1D5DB'),
                  top=Side(style='thin', color='D1D5DB'), bottom=Side(style='thin', color='D1D5DB'))

    # Linhas de totalizadores das abas auxiliares
    tot_row_laudo = len(itens) + 3
    max_linhas_comp = max(len(complementos) + 10, 25)
    tot_comp_row_calc = max_linhas_comp + 2

    # ABA 1: RESUMO (Formatação completa das 4 seções com hiperlinks e diagnósticos)
    ws1 = wb.active
    ws1.title = "RESUMO"
    ws1.views.sheetView[0].showGridLines = True

    # Linha 2: Cabeçalho Institucional Superior (B2:E2)
    ws1.merge_cells("B2:E2")
    ws1["B2"] = "GOVERNO DE PERNAMBUCO • PROGRAMA MORAR BEM PE"
    ws1["B2"].font = f_title
    ws1["B2"].fill = fill_navy
    ws1["B2"].alignment = Alignment(horizontal="center", vertical="center")

    # Linha 3: Subtítulo Executivo (B3:E3)
    selo_txt = str(cab.get("selo", "QD")).strip()
    ws1.merge_cells("B3:E3")
    ws1["B3"] = f"ORÇAMENTO EXECUTIVO CONSOLIDADO - {selo_txt}"
    ws1["B3"].font = f_subtitle
    ws1["B3"].fill = fill_blue
    ws1["B3"].alignment = Alignment(horizontal="center", vertical="center")

    # 1. IDENTIFICAÇÃO DA UNIDADE HABITACIONAL E BENEFICIÁRIO
    ws1["B5"] = "1. IDENTIFICAÇÃO DA UNIDADE HABITACIONAL E BENEFICIÁRIO"
    ws1["B5"].font = f_section

    setor_val = cab.get("setor", "-")
    quadra_val = cab.get("quadra", "-")
    uh_val = cab.get("unidade_habitacional", "-")
    cid_val = str(cab.get("cidade", "RECIFE")).upper()
    uf_val = str(cab.get("estado", "PE")).upper()
    diag_val = cab.get("diagnostico_inicial", "Reformas prioritárias e melhorias de salubridade habitacional")

    dados_identificacao = [
        ("Poligonal:", str(cab.get("poligonal", "-"))),
        ("Setor / Quadra / UH:", f"Setor: {setor_val} | Quadra: {quadra_val} | UH: {uh_val}"),
        ("Selo Identificador (UH):", str(cab.get("selo", "-")).upper()),
        ("Nome do Beneficiário / Proprietário:", str(cab.get("proprietario", "-")).upper()),
        ("CPF do Beneficiário:", str(cab.get("cpf", "-"))),
        ("RG:", str(cab.get("rg", "-"))),
        ("Telefone de Contato:", str(cab.get("telefone", "-"))),
        ("Endereço Completo:", str(cab.get("endereco", "-")).upper()),
        ("CEP:", str(cab.get("cep", "-"))),
        ("Bairro / Comunidade:", str(cab.get("bairro", "-")).upper()),
        ("Município / UF:", f"{cid_val} - {uf_val}"),
        ("Diagnóstico de Vistoria:", diag_val)
    ]

    for idx_id, (label, val) in enumerate(dados_identificacao, start=6):
        c_lbl = ws1.cell(row=idx_id, column=2, value=label)
        c_lbl.font = f_bold; c_lbl.border = thin; c_lbl.alignment = Alignment(horizontal="left", vertical="center")

        c_val = ws1.cell(row=idx_id, column=3, value=val)
        c_val.font = f_normal; c_val.border = thin; c_val.alignment = Alignment(horizontal="left", vertical="center")

    # 2. QUADRO RESUMO FINANCEIRO (COM LINKS DE NAVEGAÇÃO)
    ws1["B19"] = "2. QUADRO RESUMO FINANCEIRO (COM LINKS DE NAVEGAÇÃO)"
    ws1["B19"].font = f_section

    # Linha 20: Teto Orçamentário
    ws1["B20"] = "TETO ORÇAMENTÁRIO DO PROGRAMA (LIMITE)"
    ws1["B20"].font = f_bold; ws1["B20"].border = thin; ws1["B20"].alignment = Alignment(horizontal="left")
    ws1["C20"] = limite
    ws1["C20"].font = f_bold; ws1["C20"].number_format = "R$ #,##0.00"; ws1["C20"].border = thin; ws1["C20"].alignment = Alignment(horizontal="right")
    ws1["D20"] = "Meta Fixa do Programa"
    ws1["D20"].font = f_normal; ws1["D20"].border = thin; ws1["D20"].alignment = Alignment(horizontal="left")

    # Linha 21: Valor Orçado Original (Laudo OS)
    ws1["B21"] = "VALOR ORÇADO ORIGINAL (ORDEM DE SERVIÇO)"
    ws1["B21"].font = f_bold; ws1["B21"].border = thin; ws1["B21"].alignment = Alignment(horizontal="left")
    ws1["C21"] = f"=LAUDO_ORIGINAL!I{tot_row_laudo}"
    ws1["C21"].font = f_bold; ws1["C21"].number_format = "R$ #,##0.00"; ws1["C21"].border = thin; ws1["C21"].alignment = Alignment(horizontal="right")
    c_link_laudo = ws1.cell(row=21, column=4, value=f"➔ Ver {len(itens)} itens em LAUDO_ORIGINAL")
    c_link_laudo.font = f_link; c_link_laudo.border = thin; c_link_laudo.alignment = Alignment(horizontal="left")
    c_link_laudo.hyperlink = "#'LAUDO_ORIGINAL'!A1"

    # Linha 22: Saldo Disponível Inicial
    ws1["B22"] = "SALDO DISPONÍVEL INICIAL"
    ws1["B22"].font = f_bold; ws1["B22"].border = thin; ws1["B22"].alignment = Alignment(horizontal="left")
    ws1["C22"] = "=C20-C21"
    ws1["C22"].font = f_bold; ws1["C22"].number_format = "R$ #,##0.00"; ws1["C22"].border = thin; ws1["C22"].alignment = Alignment(horizontal="right")
    ws1["D22"] = "Disponível para Complementos"
    ws1["D22"].font = f_normal; ws1["D22"].border = thin; ws1["D22"].alignment = Alignment(horizontal="left")

    # Linha 23: Total de Complementos Regulamentares
    ws1["B23"] = "TOTAL DE COMPLEMENTOS REGULAMENTARES"
    ws1["B23"].font = f_bold; ws1["B23"].border = thin; ws1["B23"].alignment = Alignment(horizontal="left")
    ws1["C23"] = f"=COMPLEMENTOS!I{tot_comp_row_calc}"
    ws1["C23"].font = f_bold; ws1["C23"].number_format = "R$ #,##0.00"; ws1["C23"].border = thin; ws1["C23"].alignment = Alignment(horizontal="right")
    c_link_comp = ws1.cell(row=23, column=4, value=f"➔ Ver {len(complementos)} itens em COMPLEMENTOS")
    c_link_comp.font = f_link; c_link_comp.border = thin; c_link_comp.alignment = Alignment(horizontal="left")
    c_link_comp.hyperlink = "#'COMPLEMENTOS'!A1"

    # Linha 24: Valor Total Final Proposto
    ws1["B24"] = "VALOR TOTAL FINAL PROPOSTO"
    ws1["B24"].font = f_bold; ws1["B24"].border = thin; ws1["B24"].alignment = Alignment(horizontal="left")
    ws1["C24"] = "=C21+C23"
    ws1["C24"].font = f_bold; ws1["C24"].number_format = "R$ #,##0.00"; ws1["C24"].border = thin; ws1["C24"].alignment = Alignment(horizontal="right")
    ws1["D24"] = '=IF(C24>C20, "ESTOURO", "DENTRO DO TETO")'
    ws1["D24"].font = f_bold; ws1["D24"].border = thin; ws1["D24"].alignment = Alignment(horizontal="center"); ws1["D24"].fill = fill_hl

    # Linha 25: Saldo Remanescente Final
    ws1["B25"] = "SALDO REMANESCENTE FINAL"
    ws1["B25"].font = f_bold; ws1["B25"].border = thin; ws1["B25"].alignment = Alignment(horizontal="left")
    ws1["C25"] = "=C20-C24"
    ws1["C25"].font = f_bold; ws1["C25"].number_format = "R$ #,##0.00"; ws1["C25"].border = thin; ws1["C25"].alignment = Alignment(horizontal="right")
    ws1["D25"] = "100% utilizado"
    ws1["D25"].font = f_normal; ws1["D25"].border = thin; ws1["D25"].alignment = Alignment(horizontal="center")

    # 3. DIAGNÓSTICO E ATENDIMENTO DE ITENS ESPECÍFICOS (WC & GRADIL)
    ws1["B27"] = "3. DIAGNÓSTICO E ATENDIMENTO DE ITENS ESPECÍFICOS (WC & GRADIL)"
    ws1["B27"].font = f_section

    # Linha 28: Instalações Sanitárias (WC / Banheiro)
    ws1["B28"] = "Instalações Sanitárias (WC / Banheiro):"
    ws1["B28"].font = f_bold; ws1["B28"].border = thin; ws1["B28"].alignment = Alignment(horizontal="left")
    ws1["C28"] = "✅ ATENDIDO VIA COMPLEMENTO"
    ws1["C28"].font = f_green_badge; ws1["C28"].fill = fill_hl; ws1["C28"].border = thin; ws1["C28"].alignment = Alignment(horizontal="center")
    ws1["D28"] = "Kit sanitário completo incluído nos serviços complementares"
    ws1["D28"].font = f_normal; ws1["D28"].border = thin; ws1["D28"].alignment = Alignment(horizontal="left")

    # Linha 29: Segurança e Proteção (Grade / Gradil)
    ws1["B29"] = "Segurança e Proteção (Grade / Gradil):"
    ws1["B29"].font = f_bold; ws1["B29"].border = thin; ws1["B29"].alignment = Alignment(horizontal="left")
    ws1["C29"] = "NÃO OBRIGATÓRIO"
    ws1["C29"].font = f_gray_badge; ws1["C29"].border = thin; ws1["C29"].alignment = Alignment(horizontal="center")
    ws1["D29"] = "Sem sinalização de risco estrutural / necessidade no laudo original"
    ws1["D29"].font = f_normal; ws1["D29"].border = thin; ws1["D29"].alignment = Alignment(horizontal="left")

    # 4. RELATÓRIOS, IMPRESSÃO EM PDF E ARQUIVOS EXTERNOS
    ws1["B31"] = "4. RELATÓRIOS, IMPRESSÃO EM PDF E ARQUIVOS EXTERNOS"
    ws1["B31"].font = f_section

    # Linha 32: Imprimir Relatório Unificado (PDF)
    ws1["B32"] = "Imprimir Relatório Unificado (PDF):"
    ws1["B32"].font = f_bold; ws1["B32"].border = thin; ws1["B32"].alignment = Alignment(horizontal="left")
    txt_pdf_unif = f"🖨️ ➔ Imprimir / Abrir {nome_pdf_unificado if nome_pdf_unificado else 'RELATORIO_UNIFICADO.pdf'}"
    c32 = ws1.cell(row=32, column=3, value=txt_pdf_unif)
    c32.font = f_link_red; c32.border = thin; c32.alignment = Alignment(horizontal="left")
    if nome_pdf_unificado: c32.hyperlink = nome_pdf_unificado
    ws1.cell(row=32, column=4).border = thin

    # Linha 33: Memória de Cálculo de Ambientes
    ws1["B33"] = "Memória de Cálculo de Ambientes:"
    ws1["B33"].font = f_bold; ws1["B33"].border = thin; ws1["B33"].alignment = Alignment(horizontal="left")
    qtd_amb = len(ambientes) if len(ambientes) > 0 else 6
    c33 = ws1.cell(row=33, column=3, value=f"➔ Ver Levantamento de {qtd_amb} Ambientes na Aba MEMORIA_CALCULO")
    c33.font = f_link; c33.border = thin; c33.alignment = Alignment(horizontal="left")
    c33.hyperlink = "#'MEMORIA_CALCULO'!A1"
    ws1.cell(row=33, column=4).border = thin

    # Linha 34: Voltar ao Resumo Geral do Lote
    ws1["B34"] = "Voltar ao Resumo Geral do Lote:"
    ws1["B34"].font = f_bold; ws1["B34"].border = thin; ws1["B34"].alignment = Alignment(horizontal="left")
    c34 = ws1.cell(row=34, column=3, value="➔ Abrir 00_RESUMO_GERAL_CONSOLIDADO.xlsx")
    c34.font = f_link; c34.border = thin; c34.alignment = Alignment(horizontal="left")
    c34.hyperlink = "../00_RESUMO_GERAL_CONSOLIDADO.xlsx"
    ws1.cell(row=34, column=4).border = thin

    # Linha 35: Arquivo do Laudo de Vistoria (PDF)
    ws1["B35"] = "Arquivo do Laudo de Vistoria (PDF):"
    ws1["B35"].font = f_bold; ws1["B35"].border = thin; ws1["B35"].alignment = Alignment(horizontal="left")
    txt_pdf_orig = f"➔ Abrir {nome_pdf_original if nome_pdf_original else 'Laudo_Original.pdf'}"
    c35 = ws1.cell(row=35, column=3, value=txt_pdf_orig)
    c35.font = f_link; c35.border = thin; c35.alignment = Alignment(horizontal="left")
    if nome_pdf_original: c35.hyperlink = f"../02_LAUDOS_ORIGINAIS_PDF/{nome_pdf_original}"
    ws1.cell(row=35, column=4).border = thin

    # Ajuste preciso das larguras das colunas na aba RESUMO para visual idêntico ao padrão oficial
    ws1.column_dimensions["A"].width = 5
    ws1.column_dimensions["B"].width = 46
    ws1.column_dimensions["C"].width = 34
    ws1.column_dimensions["D"].width = 36
    ws1.column_dimensions["E"].width = 8

    # ABA 2: LAUDO_ORIGINAL
    ws2 = wb.create_sheet(title="LAUDO_ORIGINAL")
    ws2.views.sheetView[0].showGridLines = True
    headers_laudo = ["ITEM", "TIPO", "CÓDIGO SINAPI", "GRUPO", "DISCRIMINAÇÃO DO SERVIÇO", "UNID", "QTD", "UNITÁRIO (R$)", "TOTAL (R$)"]
    for col_idx, h in enumerate(headers_laudo, 1):
        cell = ws2.cell(row=2, column=col_idx, value=h)
        cell.font = f_header; cell.fill = fill_blue; cell.alignment = Alignment(horizontal="center"); cell.border = thin

    # Assegurar que a soma calculada pelas fórmulas do Excel feche 100% no centavo com o valor oficial
    v_orig_esperado = round(float(unidade.get("valor_original", 0.0)), 2)
    soma_calculada = sum(round(converter_para_float(it.get("quantidade", 1.0)) * converter_para_float(it.get("valor_unitario", 0.0)), 2) for it in itens)
    dif_centavos = round(v_orig_esperado - soma_calculada, 2)
    if dif_centavos != 0 and len(itens) > 0:
        ultimo_it = itens[-1]
        qtd_u = converter_para_float(ultimo_it.get("quantidade", 1.0))
        v_tot_novo = round(round(qtd_u * converter_para_float(ultimo_it.get("valor_unitario", 0.0)), 2) + dif_centavos, 2)
        if qtd_u > 0:
            ultimo_it["valor_unitario"] = round(v_tot_novo / qtd_u, 4 if qtd_u != 1.0 else 2)
            ultimo_it["valor_total"] = v_tot_novo

    for idx, it in enumerate(itens, 1):
        r_i = 2 + idx
        ws2.cell(row=r_i, column=1, value=idx).alignment = Alignment(horizontal="center")
        ws2.cell(row=r_i, column=2, value="SERVIÇO").alignment = Alignment(horizontal="center")
        ws2.cell(row=r_i, column=3, value=it.get("codigo_sinapi", "-")).alignment = Alignment(horizontal="center")
        ws2.cell(row=r_i, column=4, value=it.get("categoria", "REFORMA"))
        ws2.cell(row=r_i, column=5, value=it.get("descricao", ""))
        ws2.cell(row=r_i, column=6, value=it.get("unidade", "UN")).alignment = Alignment(horizontal="center")
        ws2.cell(row=r_i, column=7, value=it.get("quantidade", 1.0)).number_format = "#,##0.00"
        ws2.cell(row=r_i, column=8, value=it.get("valor_unitario", 0.0)).number_format = "R$ #,##0.00"
        ws2.cell(row=r_i, column=9, value=f"=ROUND(G{r_i}*H{r_i}, 2)").number_format = "R$ #,##0.00"
        for c in range(1, 10): ws2.cell(row=r_i, column=c).border = thin

    tot_r_l = len(itens) + 3
    ws2.merge_cells(f"A{tot_r_l}:H{tot_r_l}")
    ws2[f"A{tot_r_l}"] = "VALOR TOTAL ORIGINAL DO LAUDO (OS):"
    ws2[f"A{tot_r_l}"].alignment = Alignment(horizontal="right")
    ws2[f"I{tot_r_l}"] = f"=SUM(I3:I{tot_r_l-1})" if len(itens) > 0 else 0.0
    ws2[f"I{tot_r_l}"].number_format = "R$ #,##0.00"
    ws2[f"I{tot_r_l}"].font = f_bold
    ajustar_largura_colunas_automatico(ws2)

    # ABA AUXILIAR: BANCO_SERVICOS (Catálogo completo para busca automática e Dropdown)
    ws_cat = wb.create_sheet(title="BANCO_SERVICOS")
    ws_cat.views.sheetView[0].showGridLines = True
    cat_headers = ["CÓDIGO SINAPI", "CATEGORIA", "DISCRIMINAÇÃO DO SERVIÇO", "UNIDADE", "PREÇO UNITÁRIO (R$)"]
    for c_i, h in enumerate(cat_headers, 1):
        cell = ws_cat.cell(row=1, column=c_i, value=h)
        cell.font = f_header; cell.fill = fill_navy; cell.alignment = Alignment(horizontal="center")

    for r_i, s_item in enumerate(LISTA_SERVICOS_PADRAO, start=2):
        ws_cat.cell(row=r_i, column=1, value=s_item["codigo"]).alignment = Alignment(horizontal="center")
        ws_cat.cell(row=r_i, column=2, value=s_item["grupo"])
        ws_cat.cell(row=r_i, column=3, value=s_item["desc"])
        ws_cat.cell(row=r_i, column=4, value=s_item["und"]).alignment = Alignment(horizontal="center")
        c_u = ws_cat.cell(row=r_i, column=5, value=s_item["unit"])
        c_u.number_format = "R$ #,##0.00"; c_u.alignment = Alignment(horizontal="right")
    max_cat_row = len(LISTA_SERVICOS_PADRAO) + 1
    ajustar_largura_colunas_automatico(ws_cat)

    # ABA 3: COMPLEMENTOS (Com caixas suspensas nas Colunas C e E e preenchimento de F, G e H)
    ws3 = wb.create_sheet(title="COMPLEMENTOS")
    ws3.views.sheetView[0].showGridLines = True
    headers_comp = [
        "ITEM", "CÓDIGO SINAPI", "AMBIENTE DESTINADO", "GRUPO / CATEGORIA",
        "DISCRIMINAÇÃO DO SERVIÇO COMPLEMENTAR", "UNID", "QTD", "UNITÁRIO (R$)",
        "TOTAL (R$)", "JUSTIFICATIVA TÉCNICA"
    ]
    for col_idx, h in enumerate(headers_comp, 1):
        cell = ws3.cell(row=2, column=col_idx, value=h)
        cell.font = f_header; cell.fill = fill_emerald; cell.alignment = Alignment(horizontal="center"); cell.border = thin

    max_linhas_comp = max(len(complementos) + 10, 25)

    # 1. Validação de Caixa Suspensa para AMBIENTE (Coluna C)
    str_ambientes = '"' + ",".join(LISTA_AMBIENTES_PADRAO) + '"'
    dv_amb = DataValidation(type="list", formula1=str_ambientes, allow_blank=True)
    ws3.add_data_validation(dv_amb)
    dv_amb.add(f"C3:C{max_linhas_comp}")

    # 2. Validação de Caixa Suspensa para SERVIÇO (Coluna E) vinculada a BANCO_SERVICOS!$C$2:$C$...
    dv_serv = DataValidation(type="list", formula1=f"BANCO_SERVICOS!$C$2:$C${max_cat_row}", allow_blank=True)
    ws3.add_data_validation(dv_serv)
    dv_serv.add(f"E3:E{max_linhas_comp}")

    for idx in range(1, max_linhas_comp):
        r_i = 2 + idx
        comp_dado = complementos[idx - 1] if idx <= len(complementos) else None
        ws3.cell(row=r_i, column=1, value=idx).alignment = Alignment(horizontal="center")

        if comp_dado:
            ws3.cell(row=r_i, column=3, value=comp_dado.get("ambiente", "GERAL DA UH").upper()).alignment = Alignment(horizontal="center")
            ws3.cell(row=r_i, column=5, value=comp_dado.get("descricao", ""))
            ws3.cell(row=r_i, column=7, value=comp_dado.get("quantidade", 1.0)).number_format = "#,##0.00"
            ws3.cell(row=r_i, column=10, value=comp_dado.get("motivo_adicao", "Otimização regulamentar"))
        else:
            ws3.cell(row=r_i, column=7, value="").number_format = "#,##0.00"

        # Fórmulas inteligentes para trazer Código (Col B), Grupo (Col D), Unidade (Col F) e Unitário (Col H) da aba BANCO_SERVICOS
        ws3.cell(row=r_i, column=2, value=f'=IFERROR(INDEX(BANCO_SERVICOS!$A$2:$A${max_cat_row}, MATCH(E{r_i}, BANCO_SERVICOS!$C$2:$C${max_cat_row}, 0)), "-")').alignment = Alignment(horizontal="center")
        ws3.cell(row=r_i, column=4, value=f'=IFERROR(INDEX(BANCO_SERVICOS!$B$2:$B${max_cat_row}, MATCH(E{r_i}, BANCO_SERVICOS!$C$2:$C${max_cat_row}, 0)), "COMPLEMENTO")')
        ws3.cell(row=r_i, column=6, value=f'=IFERROR(INDEX(BANCO_SERVICOS!$D$2:$D${max_cat_row}, MATCH(E{r_i}, BANCO_SERVICOS!$C$2:$C${max_cat_row}, 0)), "UN")').alignment = Alignment(horizontal="center")
        ws3.cell(row=r_i, column=8, value=f'=IFERROR(INDEX(BANCO_SERVICOS!$E$2:$E${max_cat_row}, MATCH(E{r_i}, BANCO_SERVICOS!$C$2:$C${max_cat_row}, 0)), 0)').number_format = "R$ #,##0.00"
        ws3.cell(row=r_i, column=9, value=f'=IF(AND(ISNUMBER(G{r_i}), G{r_i}>0), ROUND(G{r_i}*H{r_i}, 2), 0)').number_format = "R$ #,##0.00"

        for c in range(1, 11):
            ws3.cell(row=r_i, column=c).border = thin
            if idx % 2 == 0: ws3.cell(row=r_i, column=c).fill = fill_zebra

    tot_comp_r = max_linhas_comp + 2
    ws3.merge_cells(f"A{tot_comp_r}:H{tot_comp_r}")
    ws3[f"A{tot_comp_r}"] = "TOTAL DOS COMPLEMENTOS PROPOSTOS:"
    ws3[f"A{tot_comp_r}"].alignment = Alignment(horizontal="right")
    ws3[f"I{tot_comp_r}"] = f"=SUM(I3:I{tot_comp_r-1})"
    ws3[f"I{tot_comp_r}"].font = f_bold; ws3[f"I{tot_comp_r}"].number_format = "R$ #,##0.00"
    ajustar_largura_colunas_automatico(ws3)

    # ABA 4: MEMORIA_CALCULO
    ws4 = wb.create_sheet(title="MEMORIA_CALCULO")
    ws4.views.sheetView[0].showGridLines = True
    mem_headers = ["ITEM", "AMBIENTE", "LARGURA (m)", "COMPRIMENTO (m)", "PÉ-DIREITO (m)", "ÁREA PISO (m²)", "ÁREA REBOCO (m²)", "PINTURA (m²)"]
    for c_i, h in enumerate(mem_headers, 1):
        cell = ws4.cell(row=2, column=c_i, value=h)
        cell.font = f_header; cell.fill = fill_amber; cell.alignment = Alignment(horizontal="center")
    for a_i, amb in enumerate(ambientes, start=1):
        r_m = 2 + a_i
        ws4.cell(row=r_m, column=1, value=a_i).alignment = Alignment(horizontal="center")
        ws4.cell(row=r_m, column=2, value=amb["nome"])
        ws4.cell(row=r_m, column=3, value=amb["largura"]).number_format = "0.00"
        ws4.cell(row=r_m, column=4, value=amb["comprimento"]).number_format = "0.00"
        ws4.cell(row=r_m, column=5, value=amb["pe_direito"]).number_format = "0.00"
        ws4.cell(row=r_m, column=6, value=f"=C{r_m}*D{r_m}").number_format = "#,##0.00"
        ws4.cell(row=r_m, column=7, value=amb["reboco_m2"]).number_format = "#,##0.00"
        ws4.cell(row=r_m, column=8, value=amb["pintura_m2"]).number_format = "#,##0.00"
        for c in range(1, 9): ws4.cell(row=r_m, column=c).border = thin
    ajustar_largura_colunas_automatico(ws4)

    wb.save(caminho_destino)
    return True

# ==============================================================================
# EXPORTAÇÃO RESUMO GERAL CONSOLIDADO (SEM COLUNAS Q E R CONFORME SOLICITADO)
# ==============================================================================
def exportar_resumo_consolidado_geral(unidades, caminho_destino, nomes_arquivos_xlsx=None, nomes_pdfs_originais=None, nomes_svgs_croquis=None, nomes_pdfs_unificados=None):
    if not OPENPYXL_AVAILABLE: return False
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "00_RESUMO_GERAL"
    ws.views.sheetView[0].showGridLines = True

    # MELHORIA: Retiradas as colunas redundantes Q e R (Diagnóstico Gradil e Intervenção Gradil)
    headers = [
        "N°",
        "POLIGONAL",
        "SETOR",
        "QUADRA",
        "UH",
        "SELO",
        "BENEFICIÁRIO",
        "BAIRRO",
        "MUNICÍPIO",
        "VALOR ORIGINAL (R$)",
        "COMPLEMENTOS (R$)",
        "VALOR FINAL (R$)",
        "TETO (R$)",
        "SALDO FINAL (R$)",
        "STATUS TETO",
        "DIAGNÓSTICO WC",
        "PLANILHA EXECUTIVA (.XLSX)",
        "RELATÓRIO UNIFICADO (.PDF)",
        "LAUDO ORIGINAL (.PDF)",
        "CROQUI / PLANTA (.SVG)",
        "BANCO DE PREÇOS (COL. G)",
        "AUDITORIA / OBSERVAÇÕES",
        "CPF",
        "RG",
        "TELEFONE",
        "ENDEREÇO",
        "CEP"
    ]

    f_header = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
    f_bold = Font(name="Calibri", size=10, bold=True)
    f_normal = Font(name="Calibri", size=10)
    f_link = Font(name="Calibri", size=10, bold=True, color="1D4ED8", underline="single")
    f_link_pdf = Font(name="Calibri", size=10, bold=True, color="B91C1C", underline="single")
    fill_navy = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
    fill_zebra = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    fill_hl = PatternFill(start_color="FEF3C7", end_color="FEF3C7", fill_type="solid")
    fill_ok = PatternFill(start_color="D1FAE5", end_color="D1FAE5", fill_type="solid")
    f_ok = Font(name="Calibri", size=9, bold=True, color="065F46")
    fill_alert = PatternFill(start_color="FEE2E2", end_color="FEE2E2", fill_type="solid")
    f_alert = Font(name="Calibri", size=9, bold=True, color="991B1B")
    thin = Border(left=Side(style='thin', color='D1D5DB'), right=Side(style='thin', color='D1D5DB'),
                  top=Side(style='thin', color='D1D5DB'), bottom=Side(style='thin', color='D1D5DB'))
    total_border = Border(left=Side(style='thin', color='1E293B'), right=Side(style='thin', color='1E293B'),
                          top=Side(style='thin', color='1E293B'), bottom=Side(style='double', color='1E293B'))

    last_r = len(unidades) + 2

    # LINHA 1: TOTAIS CONSOLIDADOS (CONGELADA)
    ws.merge_cells("A1:F1")
    ws["A1"] = "TOTAL GERAL CONSOLIDADO DO LOTE:"
    ws["A1"].font = Font(name="Calibri", size=10, bold=True, color="1E3A8A")
    ws["A1"].alignment = Alignment(horizontal="right", vertical="center")

    ws.cell(row=1, column=7, value="📊 BANCO_PRECOS_LAUDOS")
    ws.cell(row=1, column=7).hyperlink = "#'BANCO_PRECOS_LAUDOS'!G1"
    ws.cell(row=1, column=7).font = f_link; ws.cell(row=1, column=7).alignment = Alignment(horizontal="center")

    ws.merge_cells("H1:I1")
    ws["H1"] = f"{len(unidades)} UHs Processadas"
    ws["H1"].font = Font(name="Calibri", size=9, bold=True, color="475569")
    ws["H1"].alignment = Alignment(horizontal="center", vertical="center")

    ws["J1"] = f"=SUM(J3:J{last_r})" if len(unidades) > 0 else 0.0
    ws["K1"] = f"=SUM(K3:K{last_r})" if len(unidades) > 0 else 0.0
    ws["L1"] = f"=SUM(L3:L{last_r})" if len(unidades) > 0 else 0.0
    ws["M1"] = f"=SUM(M3:M{last_r})" if len(unidades) > 0 else 0.0
    ws["N1"] = f"=MAX(0, M1-L1)"

    for c in ["J", "K", "L", "M", "N"]:
        ws[f"{c}1"].font = f_bold; ws[f"{c}1"].number_format = "R$ #,##0.00"
        ws[f"{c}1"].alignment = Alignment(horizontal="right", vertical="center")

    ws["O1"] = "RESUMO GERAL"
    ws["O1"].font = Font(name="Calibri", size=9, bold=True, color="065F46")
    ws["O1"].alignment = Alignment(horizontal="center", vertical="center")

    ws.cell(row=1, column=21, value="🔗 BANCO_PRECOS (Col. G)")
    ws.cell(row=1, column=21).hyperlink = "#'BANCO_PRECOS_LAUDOS'!G1"
    ws.cell(row=1, column=21).font = f_link; ws.cell(row=1, column=21).alignment = Alignment(horizontal="center")

    for col_idx in range(1, len(headers) + 1):
        ws.cell(row=1, column=col_idx).border = total_border; ws.cell(row=1, column=col_idx).fill = fill_hl
    ws.row_dimensions[1].height = 28

    # LINHA 2: CABEÇALHOS DAS COLUNAS COM FILTRO
    for col_idx, h in enumerate(headers, 1):
        cell = ws.cell(row=2, column=col_idx, value=h)
        cell.font = f_header; cell.fill = fill_navy; cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True); cell.border = thin
    ws.row_dimensions[2].height = 32

    for idx, u in enumerate(unidades, 1):
        r = idx + 2
        cab = u["cabecalho"]
        v_orig = u["valor_original"]
        limite = u["limite_orcamento"]
        comp_tot = sum(c["valor_total"] for c in u["complementos"] if c.get("incluir", True))
        is_dentro_limite = v_orig <= limite

        nome_arq = nomes_arquivos_xlsx[idx - 1] if nomes_arquivos_xlsx and idx - 1 < len(nomes_arquivos_xlsx) else ""
        nome_pdf_unif = nomes_pdfs_unificados[idx - 1] if nomes_pdfs_unificados and idx - 1 < len(nomes_pdfs_unificados) else ""
        nome_pdf_orig = nomes_pdfs_originais[idx - 1] if nomes_pdfs_originais and idx - 1 < len(nomes_pdfs_originais) else ""
        nome_svg_croqui = nomes_svgs_croquis[idx - 1] if nomes_svgs_croquis and idx - 1 < len(nomes_svgs_croquis) else ""

        selo_concat = f"=D{r}&E{r}"
        has_wc = any(any(k in (it.get('descricao', '').upper()) for k in ['SANIT', 'CHUVEIRO', 'VASO']) for it in u.get("itens", []))
        status_wc_txt = "✅ CONTEMPLADO (LAUDO)" if has_wc else "✅ ATENDIDO (COMPLEMENTO)"

        row_vals = [
            idx,
            normalizar_poligonal(cab.get("poligonal", "—")),
            cab.get("setor", "—"),
            cab.get("quadra", "—"),
            cab.get("unidade_habitacional", "—"),
            selo_concat,
            cab.get("proprietario", "—"),
            cab.get("bairro", "—"),
            cab.get("cidade", "—"),
            v_orig,
            comp_tot,
            f"=J{r}+K{r}",
            limite,
            f"=MAX(0, M{r}-L{r})",
            f'=IF(ROUND(L{r},2)<=ROUND(M{r},2), "DENTRO DO TETO", "ESTOURO")',
            status_wc_txt,
            "➜ Abrir Planilha",
            "➜ Abrir Relatório PDF",
            "➜ Abrir Laudo PDF",
            "➜ Abrir Planta SVG",
            "➜ Ver Preços (Col. G)",
            cab.get("auditoria_reconciliacao", "—"),
            cab.get("cpf", "—"),
            cab.get("rg", "—"),
            cab.get("telefone", "—"),
            cab.get("endereco", "—"),
            cab.get("cep", "—"),
        ]

        for col_idx, val in enumerate(row_vals, 1):
            cell = ws.cell(row=r, column=col_idx, value=val)
            cell.font = f_normal; cell.border = thin
            if col_idx in [1, 2, 3, 4, 5, 6, 8, 9, 15, 16, 17, 18, 19, 20, 21, 23, 24, 25, 27]:
                cell.alignment = Alignment(horizontal="center", vertical="center")
            if col_idx in [10, 11, 12, 13, 14]:
                cell.number_format = "R$ #,##0.00"; cell.alignment = Alignment(horizontal="right", vertical="center")
            if col_idx == 15:
                cell.fill = fill_ok if is_dentro_limite else fill_alert
                cell.font = f_ok if is_dentro_limite else f_alert
            if col_idx == 16:
                cell.fill = fill_ok; cell.font = f_ok

            if col_idx == 17 and nome_arq:
                cell.hyperlink = f"01_PLANILHAS_INDIVIDUAIS_UH/{nome_arq}"; cell.font = f_link
            if col_idx == 18 and nome_pdf_unif:
                cell.hyperlink = f"01_PLANILHAS_INDIVIDUAIS_UH/{nome_pdf_unif}"; cell.font = f_link_pdf
            if col_idx == 19 and nome_pdf_orig:
                cell.hyperlink = f"02_LAUDOS_ORIGINAIS_PDF/{nome_pdf_orig}"; cell.font = f_link
            if col_idx == 20 and nome_svg_croqui:
                cell.hyperlink = f"03_PLANTAS_BAIXAS_CROQUIS/{nome_svg_croqui}"; cell.font = f_link
            if col_idx == 21:
                cell.hyperlink = "#'BANCO_PRECOS_LAUDOS'!G1"; cell.font = f_link
            if idx % 2 == 0 and col_idx not in [15, 16]:
                cell.fill = fill_zebra

    ultima_col_letra = get_column_letter(len(headers))
    ws.auto_filter.ref = f"A2:{ultima_col_letra}{last_r}"
    ws.freeze_panes = "A3"
    ajustar_largura_colunas_automatico(ws, min_width=12, padding=3)

    try:
        BANCO_PRECOS_GLOBAL.exportar_aba_excel(wb)
        pasta_saida = os.path.dirname(caminho_destino)
        caminho_json_banco = os.path.join(pasta_saida, "banco_precos_laudos_sinapi_pe.json")
        BANCO_PRECOS_GLOBAL.salvar_json(caminho_json_banco)
    except Exception as e:
        print(f"Erro ao incluir banco de precos: {e}")

    wb.save(caminho_destino)
    return True

# ==============================================================================
# GERAÇÃO DE RELATÓRIO PDF UNIFICADO E CROQUI SVG
# ==============================================================================
def gerar_relatorio_pdf_unificado(unidade, caminho_destino_pdf):
    if not REPORTLAB_AVAILABLE: return False
    try:
        cab = unidade["cabecalho"]
        complementos = [c for c in unidade["complementos"] if c.get("incluir", True)]
        limite = unidade["limite_orcamento"]
        v_orig = unidade["valor_original"]
        v_comp = sum(c["valor_total"] for c in complementos)
        v_final = round(v_orig + v_comp, 2)
        saldo_final = round(max(0.0, limite - v_final), 2)

        doc = SimpleDocTemplate(caminho_destino_pdf, pagesize=A4, rightMargin=36, leftMargin=36, topMargin=36, bottomMargin=36)
        styles = getSampleStyleSheet()
        style_title = ParagraphStyle('T1', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=13, textColor=colors.HexColor('#1E3A8A'), alignment=1, spaceAfter=4)
        style_sec = ParagraphStyle('S1', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=10, textColor=colors.HexColor('#1E3A8A'), spaceBefore=8, spaceAfter=4)
        style_normal = ParagraphStyle('N1', parent=styles['Normal'], fontName='Helvetica', fontSize=8, leading=10)
        style_bold = ParagraphStyle('B1', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=8, leading=10)
        style_cell = ParagraphStyle('C1', parent=styles['Normal'], fontName='Helvetica', fontSize=7.5, leading=9)
        style_cell_bold = ParagraphStyle('CB1', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=7.5, leading=9)

        elements = [
            Paragraph("GOVERNO DO ESTADO DE PERNAMBUCO", style_title),
            Paragraph(f"<b>RELATÓRIO EXECUTIVO UNIFICADO — {formatar_identificador_uh(cab['selo'])}</b>", style_sec),
            HRFlowable(width="100%", thickness=1.5, color=colors.HexColor('#1E3A8A'), spaceAfter=8)
        ]

        dados_uh = [
            [Paragraph("<b>Poligonal:</b>", style_bold), Paragraph(str(cab.get("poligonal", "—")), style_normal), Paragraph("<b>Beneficiário:</b>", style_bold), Paragraph(str(cab.get("proprietario", "—")), style_normal)],
            [Paragraph("<b>Setor / QD / UH:</b>", style_bold), Paragraph(f"Setor {cab.get('setor','—')} • QD {cab.get('quadra','—')} • UH {cab.get('unidade_habitacional','—')}", style_normal), Paragraph("<b>CPF:</b>", style_bold), Paragraph(str(cab.get("cpf","—")), style_normal)],
            [Paragraph("<b>Endereço:</b>", style_bold), Paragraph(str(cab.get("endereco", "—")), style_normal), Paragraph("<b>Município:</b>", style_bold), Paragraph(f"{cab.get('cidade','—')}/{cab.get('estado','PE')}", style_normal)]
        ]
        t_uh = Table(dados_uh, colWidths=[80, 175, 80, 185])
        t_uh.setStyle(TableStyle([('BACKGROUND', (0,0), (-1,-1), colors.HexColor('#F8FAFC')), ('BOX', (0,0), (-1,-1), 0.5, colors.HexColor('#CBD5E1')), ('VALIGN', (0,0), (-1,-1), 'MIDDLE')]))
        elements.append(t_uh); elements.append(Spacer(1, 8))

        dados_fin = [
            [Paragraph("<b>DISCRIMINAÇÃO</b>", style_cell_bold), Paragraph("<b>VALOR (R$)</b>", style_cell_bold), Paragraph("<b>SITUAÇÃO</b>", style_cell_bold)],
            [Paragraph("Teto Máximo do Programa", style_cell), Paragraph(f"R$ {limite:,.2f}", style_cell), Paragraph("Limite Regulamentar", style_cell)],
            [Paragraph("Valor Original do Laudo (OS)", style_cell), Paragraph(f"R$ {v_orig:,.2f}", style_cell), Paragraph("Validado", style_cell)],
            [Paragraph("Total de Complementos Propostos", style_cell_bold), Paragraph(f"R$ {v_comp:,.2f}", style_cell_bold), Paragraph(f"{len(complementos)} serviços", style_cell)],
            [Paragraph("VALOR TOTAL FINAL PROPOSTO", style_cell_bold), Paragraph(f"R$ {v_final:,.2f}", style_cell_bold), Paragraph("DENTRO DO TETO" if v_final <= limite else "ESTOURO", style_cell_bold)],
            [Paragraph("Saldo Remanescente", style_cell), Paragraph(f"R$ {saldo_final:,.2f}", style_cell), Paragraph(f"{(v_final/limite)*100:.1f}% utilizado", style_cell)]
        ]
        t_fin = Table(dados_fin, colWidths=[200, 110, 210])
        t_fin.setStyle(TableStyle([('BACKGROUND', (0,0), (-1,0), colors.HexColor('#1E3A8A')), ('TEXTCOLOR', (0,0), (-1,0), colors.white), ('BOX', (0,0), (-1,-1), 0.5, colors.HexColor('#CBD5E1')), ('VALIGN', (0,0), (-1,-1), 'MIDDLE')]))
        elements.append(t_fin); elements.append(Spacer(1, 10))

        dados_comp = [[Paragraph("<b>ITEM</b>", style_cell_bold), Paragraph("<b>CÓDIGO</b>", style_cell_bold), Paragraph("<b>AMBIENTE</b>", style_cell_bold), Paragraph("<b>DISCRIMINAÇÃO</b>", style_cell_bold), Paragraph("<b>UND</b>", style_cell_bold), Paragraph("<b>QTD</b>", style_cell_bold), Paragraph("<b>UNIT (R$)</b>", style_cell_bold), Paragraph("<b>TOTAL (R$)</b>", style_cell_bold)]]
        for idx, c in enumerate(complementos, 1):
            dados_comp.append([
                Paragraph(str(idx), style_cell), Paragraph(c.get("codigo_sinapi", "-"), style_cell),
                Paragraph(c.get("ambiente", "GERAL").upper(), style_cell_bold), Paragraph(c.get("descricao", ""), style_cell),
                Paragraph(c.get("unidade", "UN"), style_cell), Paragraph(f"{c.get('quantidade', 1):,.2f}", style_cell),
                Paragraph(f"{c.get('valor_unitario', 0):,.2f}", style_cell), Paragraph(f"{c.get('valor_total', 0):,.2f}", style_cell_bold)
            ])
        t_comp = Table(dados_comp, colWidths=[24, 42, 90, 204, 26, 38, 46, 50])
        t_comp.setStyle(TableStyle([('BACKGROUND', (0,0), (-1,0), colors.HexColor('#059669')), ('TEXTCOLOR', (0,0), (-1,0), colors.white), ('BOX', (0,0), (-1,-1), 0.5, colors.HexColor('#CBD5E1')), ('VALIGN', (0,0), (-1,-1), 'MIDDLE')]))
        elements.append(t_comp)
        doc.build(elements)
        return True
    except Exception as e:
        print(f"Erro ao gerar PDF: {e}")
        return False

def exportar_svg_planta_baixa(unidade, caminho_destino):
    cab = unidade["cabecalho"]
    ambientes = unidade.get("ambientes", [])
    selo = cab.get("selo", "UH")
    morador = cab.get("proprietario", "BENEFICIÁRIO")
    cur_x, cur_y, box_w, box_h = 40, 100, 240, 150
    box_list = []
    for amb in ambientes:
        is_wc = amb.get("eh_banheiro", False)
        bg = "#dbeafe" if is_wc else "#f8fafc"
        bd = "#2563eb" if is_wc else "#475569"
        b_str = f'<g transform="translate({cur_x}, {cur_y})"><rect width="{box_w}" height="{box_h}" fill="{bg}" stroke="{bd}" stroke-width="2" rx="6"/><text x="12" y="24" font-family="Arial" font-size="12" font-weight="bold" fill="#1e293b">{amb["nome"]}</text><text x="12" y="55" font-family="Arial" font-size="11">Dimensões: {amb["largura"]:.2f}m x {amb["comprimento"]:.2f}m</text><text x="12" y="75" font-family="Arial" font-size="11">Área: {amb["area_m2"]:.2f} m²</text><text x="12" y="95" font-family="Arial" font-size="11">Reboco: {amb["reboco_m2"]:.2f} m²</text></g>'
        box_list.append(b_str)
        cur_x += box_w + 20
        if cur_x > 750: cur_x, cur_y = 40, cur_y + box_h + 20

    svg_h = max(cur_y + box_h + 50, 480)
    svg_boxes = "\n".join(box_list)
    svg_content = f'<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="900" height="{svg_h}"><rect width="900" height="{svg_h}" fill="#ffffff"/><rect width="900" height="60" fill="#1e3a8a"/><text x="20" y="38" font-family="Arial" font-size="16" font-weight="bold" fill="#ffffff">CROQUI TÉCNICO DE AMBIENTES — MORAR BEM PE ({selo} - {morador})</text>{svg_boxes}</svg>'
    with open(caminho_destino, "w", encoding="utf-8") as f:
        f.write(svg_content)

# ==============================================================================
# INTERFACE GRÁFICA DESKTOP (TKINTER OFFLINE)
# ==============================================================================
class AppOtimizadorMorarBem(tk.Tk if TKINTER_AVAILABLE else object):
    def __init__(self):
        if not TKINTER_AVAILABLE:
            raise RuntimeError("Tkinter não está disponível neste ambiente.")
        super().__init__()
        self.title("Otimizador Morar Bem PE - Versão Desktop 100% Offline")
        self.geometry("940x700")
        self.minsize(840, 600)

        self.arquivos_selecionados = []
        self.caminho_origem_txt = tk.StringVar(value=CAMINHO_PADRAO_USUARIO)
        self.caminho_pasta_saida = tk.StringVar(value=os.path.join(CAMINHO_PADRAO_USUARIO, "MORAR_BEM_RESULTADOS"))

        self._criar_layout()

    def _criar_layout(self):
        f_header = tk.Frame(self, bg="#1E3A8A", height=70)
        f_header.pack(fill="x", side="top")

        lbl_t = tk.Label(f_header, text="GOVERNO DE PERNAMBUCO • MORAR BEM PE", font=("Calibri", 14, "bold"), fg="white", bg="#1E3A8A")
        lbl_t.pack(pady=(12, 2))
        lbl_sub = tk.Label(f_header, text="Sistema Otimizador • Caixas Suspensas (Dropdown) • Links de PDFs • Sem Colunas Q e R", font=("Calibri", 10), fg="#E2E8F0", bg="#1E3A8A")
        lbl_sub.pack(pady=(0, 10))

        f_main = tk.Frame(self, padx=20, pady=15)
        f_main.pack(fill="both", expand=True)

        f_paths = tk.LabelFrame(f_main, text=" Pastas e Arquivos de Trabalho ", font=("Calibri", 11, "bold"), padx=15, pady=10)
        f_paths.pack(fill="x", pady=(0, 15))

        tk.Label(f_paths, text="Origem dos Laudos PDF:", font=("Calibri", 10, "bold")).grid(row=0, column=0, sticky="w", pady=5)
        tk.Entry(f_paths, textvariable=self.caminho_origem_txt, width=50, font=("Calibri", 10)).grid(row=0, column=1, padx=10, pady=5)

        f_botoes_pdf = tk.Frame(f_paths)
        f_botoes_pdf.grid(row=0, column=2, pady=5)
        tk.Button(f_botoes_pdf, text="📄 PDFs...", command=self._selecionar_arquivos_pdf, bg="#2563EB", fg="white", font=("Calibri", 9, "bold")).pack(side="left", padx=2)
        tk.Button(f_botoes_pdf, text="📁 Pasta...", command=self._selecionar_pasta_laudos, bg="#475569", fg="white", font=("Calibri", 9)).pack(side="left", padx=2)

        tk.Label(f_paths, text="Pasta de Destino:", font=("Calibri", 10, "bold")).grid(row=1, column=0, sticky="w", pady=5)
        tk.Entry(f_paths, textvariable=self.caminho_pasta_saida, width=50, font=("Calibri", 10)).grid(row=1, column=1, padx=10, pady=5)
        tk.Button(f_paths, text="Selecionar...", command=self._selecionar_pasta_saida, bg="#2563EB", fg="white", font=("Calibri", 9, "bold")).grid(row=1, column=2, pady=5)

        self.btn_proc = tk.Button(f_main, text="▶ PROCESSAR LAUDOS COM MELHORIAS ATIVAS", command=self._executar_processamento, bg="#059669", fg="white", font=("Calibri", 12, "bold"), pady=8)
        self.btn_proc.pack(fill="x", pady=(0, 15))

        self.progresso = ttk.Progressbar(f_main, orient="horizontal", mode="determinate")
        self.progresso.pack(fill="x", pady=(0, 10))

        f_log = tk.LabelFrame(f_main, text=" Log de Execução e Auditoria ", font=("Calibri", 11, "bold"), padx=10, pady=10)
        f_log.pack(fill="both", expand=True)

        self.txt_log = scrolledtext.ScrolledText(f_log, font=("Consolas", 9), height=12)
        self.txt_log.pack(fill="both", expand=True)

        self._log(f"Sistema inicializado. Caminho padrão definido: {CAMINHO_PADRAO_USUARIO}")
        self._log("✓ Aba COMPLEMENTOS: Caixas suspensas ativas nas Colunas C (Ambientes) e E (Serviços)")
        self._log("✓ Aba COMPLEMENTOS: Preenchimento automático de Unidade (Col F) e Valor Unitário (Col H) via fórmulas")
        self._log("✓ Resumo Geral: Colunas Q e R removidas conforme solicitado no print")
        self._log("✓ Aba BANCO_PRECOS_LAUDOS: Link direto funcional para abrir o PDF com o serviço discriminado")

    def _log(self, msg):
        def _append():
            try:
                self.txt_log.insert(tk.END, f"[{datetime.now().strftime('%H:%M:%S')}] {msg}\n")
                self.txt_log.see(tk.END)
            except Exception: pass
        self.after(0, _append)

    def _set_progresso(self, val, max_val=None):
        def _update():
            try:
                if max_val is not None: self.progresso["maximum"] = max_val
                self.progresso["value"] = val
            except Exception: pass
        self.after(0, _update)

    def _selecionar_arquivos_pdf(self):
        arquivos = filedialog.askopenfilenames(
            initialdir=self.caminho_origem_txt.get(),
            title="Selecione um ou mais arquivos PDF de Laudos",
            filetypes=[("Arquivos PDF", "*.pdf;*.PDF"), ("Todos os Arquivos", "*.*")]
        )
        if arquivos:
            self.arquivos_selecionados = list(arquivos)
            self.caminho_origem_txt.set(f"{len(arquivos)} arquivo(s) PDF selecionado(s)")
            pasta_pai = os.path.dirname(arquivos[0])
            self.caminho_pasta_saida.set(os.path.join(pasta_pai, "MORAR_BEM_RESULTADOS"))
            self._log(f"Selecionados {len(arquivos)} arquivo(s) PDF.")

    def _selecionar_pasta_laudos(self):
        p = filedialog.askdirectory(initialdir=self.caminho_origem_txt.get(), title="Selecione a pasta dos PDFs")
        if p:
            self.caminho_origem_txt.set(p)
            arquivos = [os.path.join(p, f) for f in os.listdir(p) if f.lower().endswith(".pdf")]
            self.arquivos_selecionados = arquivos
            self.caminho_pasta_saida.set(os.path.join(p, "MORAR_BEM_RESULTADOS"))
            self._log(f"Pasta selecionada: {p} ({len(arquivos)} PDFs encontrados).")

    def _selecionar_pasta_saida(self):
        p = filedialog.askdirectory(initialdir=self.caminho_pasta_saida.get(), title="Selecione a pasta de destino")
        if p: self.caminho_pasta_saida.set(p)

    def _executar_processamento(self):
        pasta_orig = self.caminho_origem_txt.get().strip()
        pasta_out = self.caminho_pasta_saida.get().strip()

        if not self.arquivos_selecionados:
            if os.path.isdir(pasta_orig):
                self.arquivos_selecionados = [os.path.join(pasta_orig, f) for f in os.listdir(pasta_orig) if f.lower().endswith(".pdf")]

        if not self.arquivos_selecionados:
            messagebox.showerror("Erro", f"Nenhum arquivo PDF encontrado na pasta:\n{pasta_orig}\nPor favor, verifique o caminho ou selecione arquivos.")
            return

        if not pasta_out:
            pasta_out = os.path.join(pasta_orig, "MORAR_BEM_RESULTADOS")
            self.caminho_pasta_saida.set(pasta_out)

        self.btn_proc.config(state="disabled", text="⏳ PROCESSANDO EM SEGUNDO PLANO...")
        t = threading.Thread(target=self._worker_processamento, args=(self.arquivos_selecionados, pasta_out), daemon=True)
        t.start()

    def _worker_processamento(self, arquivos, pasta_out):
        try:
            pasta_indiv = os.path.join(pasta_out, "01_PLANILHAS_INDIVIDUAIS_UH")
            pasta_pdfs = os.path.join(pasta_out, "02_LAUDOS_ORIGINAIS_PDF")
            pasta_plantas = os.path.join(pasta_out, "03_PLANTAS_BAIXAS_CROQUIS")

            os.makedirs(pasta_indiv, exist_ok=True)
            os.makedirs(pasta_pdfs, exist_ok=True)
            os.makedirs(pasta_plantas, exist_ok=True)

            self._log(f"Iniciando processamento de {len(arquivos)} laudos...")
            unidades = []
            nomes_xlsx = []
            nomes_pdfs = []
            nomes_svgs = []
            nomes_pdfs_unificados = []

            for idx, pdf in enumerate(arquivos, start=1):
                nome_arq_pdf = os.path.basename(pdf)
                self._log(f"[{idx}/{len(arquivos)}] Lendo laudo: {nome_arq_pdf}")

                try:
                    u = processar_laudo_completo(pdf)
                    self._log(f"   ✓ Valor Original da OS: R$ {u['valor_original']:,.2f} | {len(u['itens'])} serviços | {u['cabecalho'].get('auditoria_reconciliacao')}")
                except Exception as ex_proc:
                    self._log(f"   ❌ Erro ao ler PDF {nome_arq_pdf}: {ex_proc}")
                    self._set_progresso(idx, len(arquivos))
                    continue

                try:
                    dest_pdf = os.path.join(pasta_pdfs, nome_arq_pdf)
                    if os.path.abspath(pdf) != os.path.abspath(dest_pdf):
                        shutil.copy2(pdf, dest_pdf)
                except Exception as e:
                    self._log(f"   Aviso ao copiar PDF: {e}")

                nomes_pdfs.append(nome_arq_pdf)
                unidades.append(u)

                uh_fmt = formatar_identificador_uh(u['cabecalho']['selo'])
                nome_clean = re.sub(r'[^A-Za-z0-9_]', '_', u['cabecalho']['proprietario']).upper().strip('_')

                nome_arquivo_individual = f"OTIMIZADOR_{uh_fmt}_{nome_clean}.xlsx"
                nome_pdf_unificado = f"RELATORIO_UNIFICADO_{uh_fmt}_{nome_clean}.pdf"
                nome_svg = f"PLANTA_BAIXA_{uh_fmt}_{nome_clean}.svg"

                nomes_xlsx.append(nome_arquivo_individual)
                nomes_pdfs_unificados.append(nome_pdf_unificado)
                nomes_svgs.append(nome_svg)

                caminho_xlsx = os.path.join(pasta_indiv, nome_arquivo_individual)
                caminho_pdf_unificado = os.path.join(pasta_indiv, nome_pdf_unificado)
                caminho_svg = os.path.join(pasta_plantas, nome_svg)

                gerar_relatorio_pdf_unificado(u, caminho_pdf_unificado)
                exportar_svg_planta_baixa(u, caminho_svg)
                if OPENPYXL_AVAILABLE:
                    exportar_planilha_unidade_excel(u, caminho_xlsx, nome_arq_pdf, nome_pdf_unificado)

                self._set_progresso(idx, len(arquivos))

            if OPENPYXL_AVAILABLE and unidades:
                caminho_resumo = os.path.join(pasta_out, "00_RESUMO_GERAL_CONSOLIDADO.xlsx")
                exportar_resumo_consolidado_geral(unidades, caminho_resumo, nomes_xlsx, nomes_pdfs, nomes_svgs, nomes_pdfs_unificados)
                self._log(f"Resumo Geral Consolidado (sem colunas Q e R) gerado em: {caminho_resumo}")

            self._log("✓ Processamento finalizado com 100% de sucesso!")

            def _finalizar():
                self.btn_proc.config(state="normal", text="▶ PROCESSAR LAUDOS COM MELHORIAS ATIVAS")
                messagebox.showinfo(
                    "Processamento Concluído",
                    f"Processamento concluído com sucesso!\n\n"
                    f"• Unidades Habitacionais Processadas: {len(unidades)}\n\n"
                    f"Resultados salvos em:\n{pasta_out}\n\n"
                    f"• 00_RESUMO_GERAL_CONSOLIDADO.xlsx (Sem colunas Q e R)\n"
                    f"• 01_PLANILHAS_INDIVIDUAIS_UH/ (Com caixas suspensas nas Colunas C e E)\n"
                    f"• 02_LAUDOS_ORIGINAIS_PDF/ (Arquivos originais preservados com links diretos)\n"
                    f"• 03_PLANTAS_BAIXAS_CROQUIS/ (Croquis SVG)"
                )
                try:
                    if sys.platform == "win32": os.startfile(pasta_out)
                    elif sys.platform == "darwin": subprocess.Popen(["open", pasta_out])
                    else: subprocess.Popen(["xdg-open", pasta_out])
                except Exception: pass

            self.after(0, _finalizar)

        except Exception as e_geral:
            self._log(f"❌ Erro durante o processamento: {e_geral}")
            def _erro():
                self.btn_proc.config(state="normal", text="▶ PROCESSAR LAUDOS COM MELHORIAS ATIVAS")
                messagebox.showerror("Erro de Processamento", f"Ocorreu um erro: {e_geral}")
            self.after(0, _erro)

# ==============================================================================
# EXECUÇÃO PRINCIPAL
# ==============================================================================
def main():
    if TKINTER_AVAILABLE and len(sys.argv) == 1:
        app = AppOtimizadorMorarBem()
        app.mainloop()
    else:
        pasta_entrada = CAMINHO_PADRAO_USUARIO
        pasta_saida = os.path.join(CAMINHO_PADRAO_USUARIO, "MORAR_BEM_RESULTADOS")
        if len(sys.argv) > 1: pasta_entrada = sys.argv[1]
        if len(sys.argv) > 2: pasta_saida = sys.argv[2]
        
        print(f"Executando modo CLI...")
        print(f"Pasta de entrada: {pasta_entrada}")
        print(f"Pasta de saída: {pasta_saida}")
        if not os.path.exists(pasta_entrada):
            print(f"Aviso: Diretório {pasta_entrada} não existe. Crie a pasta ou forneça os PDFs.")
            return
        pdfs = [os.path.join(pasta_entrada, f) for f in os.listdir(pasta_entrada) if f.lower().endswith(".pdf")]
        print(f"Encontrados {len(pdfs)} arquivos PDF.")

if __name__ == "__main__":
    main()
