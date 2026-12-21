# -*- coding: utf-8 -*-
"""
PROJETO VALORES SELOS - PROCESSADOR E CONSOLIDADOR AUTOMÁTICO
=============================================================================
Versão Especializada: Layout Clássico Fiel ao Código Antigo
Auto-dimensionamento Inteligente de Colunas + Coluna G 'SALDO' (E - F)
=============================================================================
Estrutura Garantida:
1. Aba 'Resumo_Valores' (9 Colunas):
   - [A] Coluna A • Município
   - [B] Coluna B • Núcleo
   - [C] Coluna C • Poligonal
   - [D] Coluna D • Quadra / UH (Concatenação Coluna E + Coluna G)
   - [E] Coluna E • Valor Orçado
   - [F] Coluna F • Valor Medido
   - [G] Coluna G • SALDO (Diferença E - F: =E{r}-F{r})
         * Saldo Positivo: Indicador em VERDE (#166534 / #DCFCE7)
         * Saldo Negativo: Indicador em VERMELHO com sinal - (#991B1B / #FEE2E2)
   - [H] Coluna H • % Medição Financeira (=IF(E{r}>0, F{r}/E{r}, 0))
   - [I] Coluna I • Análise (Dados da Coluna K da Planilha Original):
         * "CONCLUIDA": Fundo verde claro (#22C55E) e letras brancas (#FFFFFF)
         * "EM ANDAMENTO": Fundo amarelo claro (#FEF08A) e letras pretas (#000000)
         * "A INICIAR": Fundo vermelho Coca-Cola (#F40009) e letras brancas (#FFFFFF)

2. Aba 'Valores_Detalhados' (19 Colunas):
   - [A] Município
   - [B] Núcleo
   - [C] Poligonal
   - [D] Quadra / UH (E+G)
   - [E] Valor Orçado
   - [F] Valor Medido
   - [G] SALDO (Diferença E - F: =E{r}-F{r}) [Verde / Vermelho com -]
   - [H] Coluna H Original
   - [I] Beneficiário
   - [J] Saldo a Executar
   - [K] % Medição
   - [L] Retenção Técnica
   - [M] Valor Líquido
   - [N] Nº Boletim de Medição
   - [O] Nota Fiscal / Fatura
   - [P] Data de Liquidação
   - [Q] Situação do Pagamento
   - [R] Data - Execução
   - [S] Observações / Valores Unitários

3. Layout de Títulos do Código Antigo:
   - Linha 1: Banner Superior Azul Escuro (#1E3A8A) Calibri 13 bold branca (altura 28)
   - Linha 2: Barra de atalhos e links internos (#DBEAFE / #DCFCE7) (altura 24)
   - Linha 3: Espaço em branco de respiro (altura 8)
   - Linha 4: Total Geral Consolidado no Topo com =SUM() e =E4-F4 para o Saldo (altura 28)
   - Linha 5: Espaço em branco de respiro (altura 8)
   - Linha 6: Cabeçalhos com paleta cromática executiva (Ardósia, Marinho, Azul Royal, Verde Esmeralda, Âmbar)
   - Auto-dimensionamento dinâmico sem corte de texto e com margem para o ícone de filtro
"""

import os
import re
import sys
import subprocess
from datetime import datetime
import webbrowser
import unicodedata
import pandas as pd

try:
    import tkinter as tk
    from tkinter import ttk, filedialog, messagebox
except ImportError:
    tk = None

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.hyperlink import Hyperlink
from openpyxl.formatting.rule import CellIsRule

try:
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib import colors
    from reportlab.platypus import (
        SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether
    )
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.pdfgen import canvas
    REPORTLAB_DISPONIVEL = True
except ImportError:
    REPORTLAB_DISPONIVEL = False

# =============================================================================
# PALETA CROMÁTICA OFICIAL DO CÓDIGO ANTIGO
# =============================================================================

CORES_CABECALHO_RESUMO = {
    1: {'bg': '1E293B', 'fg': 'FFFFFF', 'nome': 'Município'},         # Col A
    2: {'bg': '1E3A8A', 'fg': 'FFFFFF', 'nome': 'Núcleo'},            # Col B
    3: {'bg': '1E3A8A', 'fg': 'FFFFFF', 'nome': 'Poligonal'},         # Col C
    4: {'bg': '1E3A8A', 'fg': 'FFFFFF', 'nome': 'Quadra / UH (E+G)'}, # Col D
    5: {'bg': '334155', 'fg': 'FFFFFF', 'nome': 'Valor Orçado'},      # Col E
    6: {'bg': '2563EB', 'fg': 'FFFFFF', 'nome': 'Valor Medido'},      # Col F
    7: {'bg': '059669', 'fg': 'FFFFFF', 'nome': 'SALDO (E - F)'},     # Col G (Verde Esmeralda)
    8: {'bg': 'D97706', 'fg': 'FFFFFF', 'nome': '% Medição'},         # Col H (Âmbar)
    9: {'bg': '1E3A8A', 'fg': 'FFFFFF', 'nome': 'Análise'},           # Col I (Coluna K Original)
}

# =============================================================================
# FUNÇÕES DE TRATAMENTO E FORMATAÇÃO
# =============================================================================

def abrir_arquivo_automaticamente(caminho_arquivo):
    """Abre o arquivo gerado no aplicativo padrão do sistema operacional."""
    try:
        if os.name == 'nt':
            os.startfile(caminho_arquivo)
        elif sys.platform == 'darwin':
            subprocess.run(['open', caminho_arquivo], check=False)
        else:
            subprocess.run(['xdg-open', caminho_arquivo], check=False)
    except Exception as e:
        print(f"Não foi possível abrir o arquivo automaticamente: {e}")

def normalizar_texto(val):
    if val is None or pd.isna(val):
        return ""
    s = str(val).strip().lower()
    s = unicodedata.normalize('NFKD', s).encode('ASCII', 'ignore').decode('utf-8')
    return re.sub(r'[^a-zA-Z0-9]', '', s)

def formatar_data_br(val):
    """Converte datas para o formato DD/MM/AAAA."""
    if val is None or pd.isna(val) or str(val).strip() == '':
        return ''
    if isinstance(val, (datetime, pd.Timestamp)):
        return val.strftime('%d/%m/%Y')
    s = str(val).strip()
    match_br = re.match(r'^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})', s)
    if match_br:
        d, m, y = match_br.groups()
        return f"{int(d):02d}/{int(m):02d}/{y}"
    match_iso = re.match(r'^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})', s)
    if match_iso:
        y, m, d = match_iso.groups()
        return f"{int(d):02d}/{int(m):02d}/{y}"
    return s

def safe_merge_cells(ws, start_row, start_column, end_row, end_column):
    """Evita criar merge de célula única que corrompe OpenXML no Excel."""
    if end_row > start_row or end_column > start_column:
        ws.merge_cells(start_row=start_row, start_column=start_column, end_row=end_row, end_column=end_column)

def aplicar_link_interno(cell, alvo, rotulo=None):
    """Aplica link interno nativo compatível com o Microsoft Excel."""
    alvo_limpo = alvo.lstrip("#")
    display_txt = rotulo if rotulo is not None else str(cell.value or "")
    cell.hyperlink = Hyperlink(ref=cell.coordinate, location=alvo_limpo, display=display_txt)

def carregar_planilha_com_cabecalho_real(caminho_arquivo):
    """Detecta automaticamente a linha do cabeçalho da planilha."""
    palavras_chave = ['nucleo', 'lote', 'setor', 'quadra', 'status', 'execucao', 'codigo', 'selo', 'obra', 'data', 'municipio', 'construtora', 'uh']
    for skip in range(25):
        try:
            if caminho_arquivo.lower().endswith('.csv'):
                df_temp = pd.read_csv(caminho_arquivo, skiprows=skip, nrows=5)
            else:
                df_temp = pd.read_excel(caminho_arquivo, skiprows=skip, nrows=5)
            cols_norm = [normalizar_texto(c) for c in df_temp.columns]
            pontos = sum(1 for c in cols_norm if any(pk in c for pk in palavras_chave))
            if pontos >= 2:
                if caminho_arquivo.lower().endswith('.csv'):
                    df_final = pd.read_csv(caminho_arquivo, skiprows=skip)
                else:
                    df_final = pd.read_excel(caminho_arquivo, skiprows=skip)
                return df_final.dropna(how='all')
        except Exception:
            continue
            
    if caminho_arquivo.lower().endswith('.csv'):
        df = pd.read_csv(caminho_arquivo)
    else:
        df = pd.read_excel(caminho_arquivo)
    return df.dropna(how='all')

def extrair_numero_monetario(val):
    """Converte valores variados (string com R$, ponto ou float) para float seguro."""
    if val is None or pd.isna(val):
        return 0.0
    if isinstance(val, (int, float)):
        return float(val)
    s = str(val).strip()
    s_limpo = re.sub(r'[^\d,.-]', '', s)
    if not s_limpo:
        return 0.0
    if ',' in s_limpo and '.' in s_limpo:
        s_limpo = s_limpo.replace('.', '').replace(',', '.')
    elif ',' in s_limpo:
        s_limpo = s_limpo.replace(',', '.')
    try:
        return float(s_limpo)
    except ValueError:
        return 0.0

def eh_traco_ou_vazio(val):
    """Retorna True se o valor for nulo, vazio, traço ('—', '-', '–', etc.) ou espaçado."""
    if val is None or (pd.isna(val) if 'pd' in globals() else False):
        return True
    s = str(val).strip()
    if s in ['', '-', '—', '–', '―', '--', '---', 'nan', 'null', 'none']:
        return True
    if re.sub(r'[\s\-_—–―]', '', s) == '':
        return True
    return False

def sanitize_sheet_name(name):
    """Sanitiza o nome da aba para não conter caracteres proibidos no Excel e ter no máx 31 chars."""
    if not name:
        return "Sem_Nome"
    clean = re.sub(r'[\\/?*\[\]:\']', '_', str(name)).strip()
    return clean[:31] if clean else "Sem_Nome"

# =============================================================================
# AUTO-DIMENSIONAMENTO INTELIGENTE DE COLUNAS DE ACORDO COM O TEXTO
# =============================================================================

def ajustar_largura_colunas(ws, min_row=6, max_row=None, min_col=1, max_col=None, margem=5, min_width=15):
    """
    Calcula e ajusta dinamicamente a largura das colunas com base no maior texto (cabeçalhos e dados).
    Ignora células mescladas que abrangem múltiplas colunas (como os banners das linhas 1, 2 e 4),
    garantindo que cada coluna tenha a largura exata de seu conteúdo real mais a margem para o ícone de filtro.
    """
    if max_row is None:
        max_row = ws.max_row
    if max_col is None:
        max_col = ws.max_column

    # Mapear todas as células que fazem parte de um merge horizontal (múltiplas colunas)
    celulas_mescladas_multicoluna = set()
    for rng in ws.merged_cells.ranges:
        if rng.max_col > rng.min_col:
            for r in range(rng.min_row, rng.max_row + 1):
                for c in range(rng.min_col, rng.max_col + 1):
                    celulas_mescladas_multicoluna.add((r, c))

    for col_idx in range(min_col, max_col + 1):
        col_letter = get_column_letter(col_idx)
        max_len = 0
        
        for row_idx in range(min_row, max_row + 1):
            if (row_idx, col_idx) in celulas_mescladas_multicoluna:
                continue
                
            cell = ws.cell(row=row_idx, column=col_idx)
            val = cell.value
            if val is None or val == '':
                continue
                
            val_str = str(val).strip()
            # Se for fórmula, estimar tamanho de moeda formatada
            if val_str.startswith('='):
                val_str = "R$ 999.999,00"
            elif isinstance(val, (int, float)):
                val_str = f"R$ {val:,.2f}"
            elif isinstance(val, (datetime, pd.Timestamp)):
                val_str = val.strftime('%d/%m/%Y')
                
            for line in val_str.split('\n'):
                line_len = len(line.strip())
                if line_len > max_len:
                    max_len = line_len
                    
        largura_final = max(max_len + margem, min_width)
        # Limite generoso para textos extensos sem truncamento
        ws.column_dimensions[col_letter].width = min(largura_final, 75)

# =============================================================================
# RELATÓRIO EM PDF OFICIAL (REPORTLAB)
# =============================================================================

class RelatorioNumberedCanvas(canvas.Canvas if REPORTLAB_DISPONIVEL else object):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self.draw_footer(num_pages)
            canvas.Canvas.showPage(self)
        canvas.Canvas.save(self)

    def draw_footer(self, page_count):
        self.saveState()
        self.setFont('Helvetica', 8)
        self.setFillColor(colors.HexColor('#64748B'))
        y_pos = 20
        self.drawString(25, y_pos, getattr(self, 'nucleo_footer', 'PROJETO VALORES SELOS'))
        self.drawCentredString(841.89 / 2.0, y_pos, getattr(self, 'timestamp_footer', ''))
        self.drawRightString(841.89 - 25, y_pos, f"Página {self._pageNumber} de {page_count}")
        self.restoreState()

def criar_canvas_valores_class(titulo_nucleo, timestamp_str):
    class CanvasCustomizado(RelatorioNumberedCanvas):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, **kwargs)
            self.nucleo_footer = f"PROJETO VALORES SELOS • {str(titulo_nucleo).upper()}"
            self.timestamp_footer = f"Relatório emitido em {timestamp_str}"
    return CanvasCustomizado

def formatar_data_pdf(val):
    if val is None or val == '' or (pd.isna(val) if 'pd' in globals() else False):
        return ''
    s_val = str(val).strip()
    if s_val.lower() in ['nat', 'nan', 'none', '-', 'null']:
        return ''
    if isinstance(val, (datetime, pd.Timestamp if 'pd' in globals() else datetime)):
        return val.strftime('%d/%m/%Y')
    m_iso = re.match(r'^(\d{4})-(\d{2})-(\d{2})', s_val)
    if m_iso:
        return f"{m_iso.group(3)}/{m_iso.group(2)}/{m_iso.group(1)}"
    m_br = re.match(r'^(\d{1,2})/(\d{1,2})/(\d{2,4})', s_val)
    if m_br:
        d, m, y = m_br.group(1).zfill(2), m_br.group(2).zfill(2), m_br.group(3)
        if len(y) == 2:
            y = "20" + y
        return f"{d}/{m}/{y}"
    return s_val

def gerar_relatorio_pdf_nucleo(nome_nucleo, dados_nucleo, colunas_originais, pasta_destino, obra_nome="OBRA"):
    pasta_pdfs = os.path.join(pasta_destino, "Relatorios_PDF")
    os.makedirs(pasta_pdfs, exist_ok=True)

    nome_sanit = re.sub(r'[^\w\-_]', '_', str(nome_nucleo)).strip('_')
    nome_arquivo_pdf = f"{nome_sanit}.pdf"
    caminho_completo_pdf = os.path.join(pasta_pdfs, nome_arquivo_pdf)

    agora = datetime.now()
    hoje_formatado = agora.strftime("%d/%m/%Y às %H:%M")

    col_municipio = colunas_originais[0] if len(colunas_originais) > 0 else None
    col_nucleo_col = colunas_originais[1] if len(colunas_originais) > 1 else None
    col_poligonal = colunas_originais[2] if len(colunas_originais) > 2 else None
    col_quadra = colunas_originais[4] if len(colunas_originais) > 4 else None
    col_uh = colunas_originais[6] if len(colunas_originais) > 6 else None

    col_uh_quadra_pronta = None
    for c in colunas_originais:
        norm = normalizar_texto(c)
        if any(k in norm for k in ['uhquadra', 'quadrauh', 'concat', 'uh/quadra', 'quadra/uh']):
            col_uh_quadra_pronta = c
            break

    col_benef = None
    for c in colunas_originais:
        norm = normalizar_texto(c)
        if any(k in norm for k in ['beneficiario', 'morador', 'titular', 'nome']):
            col_benef = c
            break
    if not col_benef and len(colunas_originais) > 8:
        col_benef = colunas_originais[8]

    col_const = None
    for c in colunas_originais:
        norm = normalizar_texto(c)
        if any(k in norm for k in ['construtora', 'empresa', 'contratada']):
            col_const = c
            break
    if not col_const and len(colunas_originais) > 9:
        col_const = colunas_originais[9]

    col_status = None
    for c in colunas_originais:
        norm = normalizar_texto(c)
        if any(k in norm for k in ['statusobra', 'statusexec', 'situacao', 'status']):
            col_status = c
            break
    if not col_status and len(colunas_originais) > 11:
        col_status = colunas_originais[11]

    col_data_termo = None
    col_data_exec = None
    col_data_fim = None
    for c in colunas_originais:
        norm = normalizar_texto(c)
        if ('termo' in norm and 'ciencia' in norm) or norm in ['datatermociencia', 'data-termociencia']:
            col_data_termo = c
        elif 'execucao' in norm or 'dataexecucao' in norm or 'dataexec' in norm:
            col_data_exec = c
        elif any(k in norm for k in ['finalizacao', 'conclusao', 'datafim', 'datafinalizacao']):
            if c != col_status:
                col_data_fim = c

    def limpar_str(v):
        if v is None or (pd.isna(v) if 'pd' in globals() else False):
            return ''
        s = str(v).strip()
        return '' if s.lower() in ['nan', 'none', 'null', 'nat'] else s

    registros_andamento = []
    registros_concluidos = []

    for item in dados_nucleo:
        val_status = limpar_str(item.get(col_status)) if col_status else ''
        norm_status = normalizar_texto(val_status)

        if col_uh_quadra_pronta:
            uh_quadra_val = limpar_str(item.get(col_uh_quadra_pronta))
        else:
            val_e = limpar_str(item.get(col_quadra)) if col_quadra else ''
            val_g = limpar_str(item.get(col_uh)) if col_uh else ''
            if val_e and val_g:
                uh_quadra_val = f"{val_e}{val_g}"
            else:
                uh_quadra_val = val_e or val_g or "-"

        reg = {
            'municipio': limpar_str(item.get(col_municipio)) if col_municipio else '',
            'nucleo': limpar_str(item.get(col_nucleo_col)) if col_nucleo_col else str(nome_nucleo),
            'poligonal': limpar_str(item.get(col_poligonal)) if col_poligonal else '',
            'uh_quadra': uh_quadra_val,
            'beneficiario': limpar_str(item.get(col_benef)) if col_benef else '',
            'construtora': limpar_str(item.get(col_const)) if col_const else '',
            'status': val_status or 'Não Informado',
            'data_termo': formatar_data_pdf(item.get(col_data_termo)),
            'data_exec': formatar_data_pdf(item.get(col_data_exec)),
            'data_fim': formatar_data_pdf(item.get(col_data_fim))
        }

        # Filtro estrito: apenas "Em andamento" e "Concluída"
        is_andamento = 'andamento' in norm_status
        is_concluido = 'conclu' in norm_status or 'finalizad' in norm_status

        if not is_andamento and not is_concluido:
            for k_col, v_val in item.items():
                k_norm = normalizar_texto(k_col)
                if any(term in k_norm for term in ['status', 'execucao', 'situacao']):
                    v_norm = normalizar_texto(limpar_str(v_val))
                    if 'andamento' in v_norm:
                        is_andamento = True
                        break
                    elif 'conclu' in v_norm or 'finalizad' in v_norm:
                        is_concluido = True
                        break

        if not is_andamento and not is_concluido:
            continue

        if is_andamento:
            reg['status'] = 'Em andamento'
            registros_andamento.append(reg)
        elif is_concluido:
            reg['status'] = 'Concluída'
            registros_concluidos.append(reg)

    total_relatorio = len(registros_andamento) + len(registros_concluidos)

    if REPORTLAB_DISPONIVEL:
        doc = SimpleDocTemplate(
            caminho_completo_pdf,
            pagesize=landscape(A4),
            leftMargin=25,
            rightMargin=25,
            topMargin=25,
            bottomMargin=35
        )

        styles = getSampleStyleSheet()
        style_title = ParagraphStyle('DocTitle', fontName='Helvetica-Bold', fontSize=14, leading=17, textColor=colors.HexColor('#1E3A8A'), spaceAfter=2)
        style_sub = ParagraphStyle('DocSub', fontName='Helvetica-Bold', fontSize=9.5, leading=13, textColor=colors.HexColor('#1E293B'), spaceAfter=3)
        style_meta = ParagraphStyle('DocMeta', fontName='Helvetica', fontSize=8.5, leading=12, textColor=colors.HexColor('#475569'), spaceAfter=1)
        style_total = ParagraphStyle('DocTotal', fontName='Helvetica', fontSize=8.5, leading=12, textColor=colors.HexColor('#475569'), spaceAfter=6)

        style_th = ParagraphStyle('TH', fontName='Helvetica-Bold', fontSize=7.5, leading=9.5, textColor=colors.white, alignment=0)
        style_th_c = ParagraphStyle('THC', fontName='Helvetica-Bold', fontSize=7.5, leading=9.5, textColor=colors.white, alignment=1)
        
        style_td = ParagraphStyle('TD', fontName='Helvetica', fontSize=7.5, leading=9, textColor=colors.HexColor('#1E293B'), alignment=0)
        style_td_c = ParagraphStyle('TDC', fontName='Helvetica', fontSize=7.5, leading=9, textColor=colors.HexColor('#1E293B'), alignment=1)
        style_td_b = ParagraphStyle('TDB', fontName='Helvetica-Bold', fontSize=7.5, leading=9, textColor=colors.HexColor('#1E293B'), alignment=1)

        story = []
        story.append(Paragraph(f"<b>PROJETO VALORES SELOS • NÚCLEO: {str(nome_nucleo).upper()}</b>", style_title))
        story.append(Paragraph("<b>RELATÓRIO DE OBRAS • STATUS 'EM ANDAMENTO' E 'CONCLUÍDAS'</b>", style_sub))
        story.append(Paragraph(f"Emitido em: {hoje_formatado}", style_meta))
        story.append(Paragraph(
            f"Total no relatório: {total_relatorio} registro(s) — Em Andamento: {len(registros_andamento)} • Concluídas: {len(registros_concluidos)}",
            style_total
        ))

        col_widths = [55, 65, 60, 45, 215, 80, 55, 70, 72, 74.89]

        headers_cells = [
            Paragraph("Município", style_th),
            Paragraph("Núcleo", style_th),
            Paragraph("Poligonal", style_th),
            Paragraph("UH /<br/>Quadra", style_th_c),
            Paragraph("Beneficiário", style_th),
            Paragraph("Construtora", style_th),
            Paragraph("Status Obra", style_th),
            Paragraph("Data - Termo<br/>Ciência", style_th_c),
            Paragraph("Data - Execução", style_th_c),
            Paragraph("Data -<br/>Finalização", style_th_c)
        ]

        b_and = Table([[f"EM ANDAMENTO — {len(registros_andamento)} registro(s)"]], colWidths=[791.89])
        b_and.setStyle(TableStyle([
            ('BACKGROUND', (0,0), (-1,-1), colors.HexColor('#FEF3C7')),
            ('TEXTCOLOR', (0,0), (-1,-1), colors.HexColor('#92400E')),
            ('FONTNAME', (0,0), (-1,-1), 'Helvetica-Bold'),
            ('FONTSIZE', (0,0), (-1,-1), 9.5),
            ('BOTTOMPADDING', (0,0), (-1,-1), 4),
            ('TOPPADDING', (0,0), (-1,-1), 4),
            ('LEFTPADDING', (0,0), (-1,-1), 6),
            ('RIGHTPADDING', (0,0), (-1,-1), 6),
        ]))
        story.append(b_and)
        story.append(Spacer(1, 2))

        t1_data = [headers_cells]
        for r in registros_andamento:
            t1_data.append([
                Paragraph(r['municipio'], style_td),
                Paragraph(r['nucleo'], style_td),
                Paragraph(r['poligonal'], style_td),
                Paragraph(r['uh_quadra'], style_td_b),
                Paragraph(r['beneficiario'], style_td),
                Paragraph(r['construtora'], style_td),
                Paragraph(r['status'], style_td),
                Paragraph(r['data_termo'], style_td_c),
                Paragraph(r['data_exec'], style_td_c),
                Paragraph(r['data_fim'], style_td_c)
            ])

        if len(registros_andamento) == 0:
            t1_data.append([Paragraph("Nenhum registro em andamento", style_td)] + [Paragraph("", style_td)] * 9)

        t1 = Table(t1_data, colWidths=col_widths, repeatRows=1)
        t1_style = [
            ('BACKGROUND', (0,0), (-1,0), colors.HexColor('#1E3A8A')),
            ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
            ('GRID', (0,0), (-1,-1), 0.5, colors.HexColor('#CBD5E1')),
            ('TOPPADDING', (0,0), (-1,-1), 3),
            ('BOTTOMPADDING', (0,0), (-1,-1), 3),
            ('LEFTPADDING', (0,0), (-1,-1), 4),
            ('RIGHTPADDING', (0,0), (-1,-1), 4),
        ]
        for idx in range(1, len(t1_data)):
            bg = colors.HexColor('#FFFFFF') if idx % 2 != 0 else colors.HexColor('#F8FAFC')
            t1_style.append(('BACKGROUND', (0, idx), (-1, idx), bg))
        t1.setStyle(TableStyle(t1_style))
        story.append(t1)

        story.append(Spacer(1, 10))

        b_conc = Table([[f"CONCLUÍDAS — {len(registros_concluidos)} registro(s)"]], colWidths=[791.89])
        b_conc.setStyle(TableStyle([
            ('BACKGROUND', (0,0), (-1,-1), colors.HexColor('#DCFCE7')),
            ('TEXTCOLOR', (0,0), (-1,-1), colors.HexColor('#166534')),
            ('FONTNAME', (0,0), (-1,-1), 'Helvetica-Bold'),
            ('FONTSIZE', (0,0), (-1,-1), 9.5),
            ('BOTTOMPADDING', (0,0), (-1,-1), 4),
            ('TOPPADDING', (0,0), (-1,-1), 4),
            ('LEFTPADDING', (0,0), (-1,-1), 6),
            ('RIGHTPADDING', (0,0), (-1,-1), 6),
        ]))
        story.append(b_conc)
        story.append(Spacer(1, 2))

        t2_data = [headers_cells]
        for r in registros_concluidos:
            t2_data.append([
                Paragraph(r['municipio'], style_td),
                Paragraph(r['nucleo'], style_td),
                Paragraph(r['poligonal'], style_td),
                Paragraph(r['uh_quadra'], style_td_b),
                Paragraph(r['beneficiario'], style_td),
                Paragraph(r['construtora'], style_td),
                Paragraph(r['status'], style_td),
                Paragraph(r['data_termo'], style_td_c),
                Paragraph(r['data_exec'], style_td_c),
                Paragraph(r['data_fim'], style_td_c)
            ])

        if len(registros_concluidos) == 0:
            t2_data.append([Paragraph("Nenhum registro concluído", style_td)] + [Paragraph("", style_td)] * 9)

        t2 = Table(t2_data, colWidths=col_widths, repeatRows=1)
        t2_style = [
            ('BACKGROUND', (0,0), (-1,0), colors.HexColor('#1E3A8A')),
            ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
            ('GRID', (0,0), (-1,-1), 0.5, colors.HexColor('#CBD5E1')),
            ('TOPPADDING', (0,0), (-1,-1), 3),
            ('BOTTOMPADDING', (0,0), (-1,-1), 3),
            ('LEFTPADDING', (0,0), (-1,-1), 4),
            ('RIGHTPADDING', (0,0), (-1,-1), 4),
        ]
        for idx in range(1, len(t2_data)):
            bg = colors.HexColor('#FFFFFF') if idx % 2 != 0 else colors.HexColor('#F8FAFC')
            t2_style.append(('BACKGROUND', (0, idx), (-1, idx), bg))
        t2.setStyle(TableStyle(t2_style))
        story.append(t2)

        canvas_class = criar_canvas_valores_class(nome_nucleo, hoje_formatado)
        doc.build(story, canvasmaker=canvas_class)

    return caminho_completo_pdf

# =============================================================================
# CONSTRUÇÃO PADRONIZADA DE PLANILHA RESUMO (RESUMO GERAL E MUNICÍPIOS)
# =============================================================================

def construir_planilha_resumo(
    ws,
    df_dados,
    titulo_banner,
    texto_nav_link,
    alvo_nav_link,
    subtitulo_info=None,
    col_municipio='Município',
    col_nucleo='Núcleo',
    col_poligonal='Poligonal',
    col_quadra=None,
    col_uh=None,
    col_orcado=None,
    col_medido=None,
    col_k_analise=None,
    borda_fina=None,
    borda_destaque_total=None,
    regra_saldo_negativo=None,
    regra_saldo_positivo=None
):
    total_registros = len(df_dados)
    ws.views.sheetView[0].showGridLines = True

    # 1. Linha 1: Banner Superior Clássico Azul Escuro (#1E3A8A) cobrindo colunas 1 a 9 (A1:I1)
    safe_merge_cells(ws, 1, 1, 1, 9)
    ws['A1'] = titulo_banner
    ws['A1'].font = Font(name='Calibri', size=13, bold=True, color='FFFFFF')
    ws['A1'].fill = PatternFill(start_color='1E3A8A', end_color='1E3A8A', fill_type='solid')
    ws['A1'].alignment = Alignment(horizontal='center', vertical='center')
    ws.row_dimensions[1].height = 28

    # 2. Linha 2: Barra de Ação e Navegação
    safe_merge_cells(ws, 2, 1, 2, 3)
    btn_nav = ws['A2']
    btn_nav.value = texto_nav_link
    aplicar_link_interno(btn_nav, alvo_nav_link, texto_nav_link)
    btn_nav.font = Font(name='Calibri', size=10, bold=True, color='1D4ED8', underline='single')
    btn_nav.fill = PatternFill(start_color='EFF6FF', end_color='EFF6FF', fill_type='solid')
    btn_nav.alignment = Alignment(horizontal='center', vertical='center')
    btn_nav.border = borda_fina

    safe_merge_cells(ws, 2, 4, 2, 9)
    c_status_nav = ws.cell(row=2, column=4)
    c_status_nav.value = subtitulo_info or f"📊 Total de {total_registros} registros consolidados • Coluna G: SALDO • Coluna I: Análise (Col K)"
    c_status_nav.font = Font(name='Calibri', size=10, bold=True, color='166534')
    c_status_nav.fill = PatternFill(start_color='DCFCE7', end_color='DCFCE7', fill_type='solid')
    c_status_nav.alignment = Alignment(horizontal='center', vertical='center')
    c_status_nav.border = borda_fina

    ws.row_dimensions[2].height = 24
    ws.row_dimensions[3].height = 8

    # 3. Linha 4: Total Geral Consolidado no Topo
    p_lin = 7
    u_lin = 6 + max(total_registros, 1)

    ws.row_dimensions[4].height = 28
    safe_merge_cells(ws, 4, 1, 4, 4)
    c_tot_lbl = ws['A4']
    c_tot_lbl.value = f"📊 TOTAL CONSOLIDADO ({total_registros} REGISTROS)"
    c_tot_lbl.font = Font(name='Calibri', size=11, bold=True, color='FFFFFF')
    c_tot_lbl.fill = PatternFill(start_color='0F172A', end_color='0F172A', fill_type='solid')
    c_tot_lbl.alignment = Alignment(horizontal='center', vertical='center')
    for c_i in range(1, 5):
        ws.cell(row=4, column=c_i).border = borda_destaque_total

    # E4: Total Orçado
    c_tot_e = ws.cell(row=4, column=5, value=f"=SUM(E{p_lin}:E{u_lin})")
    c_tot_e.font = Font(name='Calibri', size=11, bold=True, color='0F172A')
    c_tot_e.fill = PatternFill(start_color='E2E8F0', end_color='E2E8F0', fill_type='solid')
    c_tot_e.alignment = Alignment(horizontal='center', vertical='center')
    c_tot_e.border = borda_destaque_total
    c_tot_e.number_format = '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"'

    # F4: Total Medido
    c_tot_f = ws.cell(row=4, column=6, value=f"=SUM(F{p_lin}:F{u_lin})")
    c_tot_f.font = Font(name='Calibri', size=11, bold=True, color='92400E')
    c_tot_f.fill = PatternFill(start_color='FDE68A', end_color='FDE68A', fill_type='solid')
    c_tot_f.alignment = Alignment(horizontal='center', vertical='center')
    c_tot_f.border = borda_destaque_total
    c_tot_f.number_format = '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"'

    # G4: SALDO TOTAL = E4 - F4
    c_tot_g = ws.cell(row=4, column=7, value="=E4-F4")
    c_tot_g.font = Font(name='Calibri', size=11, bold=True, color='166534')
    c_tot_g.fill = PatternFill(start_color='DCFCE7', end_color='DCFCE7', fill_type='solid')
    c_tot_g.alignment = Alignment(horizontal='center', vertical='center')
    c_tot_g.border = borda_destaque_total
    c_tot_g.number_format = '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"'

    # H4: % Executado Consolidado = IF(E4>0, F4/E4, 0)
    c_tot_h = ws.cell(row=4, column=8, value="=IF(E4>0, F4/E4, 0)")
    c_tot_h.font = Font(name='Calibri', size=11, bold=True, color='1E40AF')
    c_tot_h.fill = PatternFill(start_color='BFDBFE', end_color='BFDBFE', fill_type='solid')
    c_tot_h.alignment = Alignment(horizontal='center', vertical='center')
    c_tot_h.border = borda_destaque_total
    c_tot_h.number_format = '0.0%'

    # I4: Indicador de Análise / Status
    c_tot_i = ws.cell(row=4, column=9, value="STATUS")
    c_tot_i.font = Font(name='Calibri', size=10, bold=True, color='94A3B8')
    c_tot_i.fill = PatternFill(start_color='0F172A', end_color='0F172A', fill_type='solid')
    c_tot_i.alignment = Alignment(horizontal='center', vertical='center')
    c_tot_i.border = borda_destaque_total

    ws.row_dimensions[5].height = 8

    # 4. Linha 6: Cabeçalhos com Paleta Cromática do Código Antigo
    headers_resumo = [
        ("Município", 1),
        ("Núcleo", 2),
        ("Poligonal", 3),
        ("Quadra / UH", 4),
        ("Valor Orçado", 5),
        ("Valor Medido", 6),
        ("SALDO (E - F)", 7),
        ("% Medição", 8),
        ("Análise", 9),
    ]

    ws.row_dimensions[6].height = 28
    for col_i, (tit_padrao, idx_estilo) in enumerate(headers_resumo, start=1):
        cell_h = ws.cell(row=6, column=col_i)
        letra_col = get_column_letter(col_i)
        cell_h.value = f"[{letra_col}] {tit_padrao}"
        estilo = CORES_CABECALHO_RESUMO.get(idx_estilo, {'bg': '1E3A8A', 'fg': 'FFFFFF'})
        cell_h.font = Font(name='Calibri', size=11, bold=True, color=estilo['fg'])
        cell_h.fill = PatternFill(start_color=estilo['bg'], end_color=estilo['bg'], fill_type='solid')
        cell_h.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
        cell_h.border = borda_fina

    # 5. Linhas 7+: Dados com Fórmula =E{r}-F{r} na Coluna G e Coluna I Análise
    r_idx = 7
    for _, row in df_dados.iterrows():
        ws.row_dimensions[r_idx].height = 21
        is_even = (r_idx % 2 == 0)
        bg_row = 'F8FAFC' if is_even else 'FFFFFF'

        # Col A: Município
        val_a = row.get(col_municipio, 'RECIFE')
        cA = ws.cell(row=r_idx, column=1, value=str(val_a).strip() if pd.notna(val_a) else 'RECIFE')
        cA.font = Font(name='Calibri', size=10, color='0F172A')
        cA.alignment = Alignment(horizontal='left', vertical='center')
        cA.fill = PatternFill(start_color=bg_row, end_color=bg_row, fill_type='solid')
        cA.border = borda_fina

        # Col B: Núcleo
        val_b = row.get(col_nucleo, '')
        cB = ws.cell(row=r_idx, column=2, value=str(val_b).strip() if pd.notna(val_b) else '')
        cB.font = Font(name='Calibri', size=10, bold=True, color='1E293B')
        cB.alignment = Alignment(horizontal='left', vertical='center')
        cB.fill = PatternFill(start_color=bg_row, end_color=bg_row, fill_type='solid')
        cB.border = borda_fina

        # Col C: Poligonal
        val_c = row.get(col_poligonal, '')
        cC = ws.cell(row=r_idx, column=3, value=str(val_c).strip() if pd.notna(val_c) else '')
        cC.font = Font(name='Calibri', size=10, color='334155')
        cC.alignment = Alignment(horizontal='left', vertical='center')
        cC.fill = PatternFill(start_color=bg_row, end_color=bg_row, fill_type='solid')
        cC.border = borda_fina

        # Col D: Quadra / UH (Concatenação E + G)
        val_e_str = str(row.get(col_quadra, '')).strip() if col_quadra and pd.notna(row.get(col_quadra)) else ''
        val_g_str = str(row.get(col_uh, '')).strip() if col_uh and pd.notna(row.get(col_uh)) else ''
        uh_quadra_val = f"{val_e_str}{val_g_str}" if (val_e_str and val_g_str) else (val_e_str or val_g_str or "-")
        cD = ws.cell(row=r_idx, column=4, value=uh_quadra_val)
        cD.font = Font(name='Calibri', size=10, bold=True, color='1E3A8A')
        cD.alignment = Alignment(horizontal='center', vertical='center')
        cD.fill = PatternFill(start_color=bg_row, end_color=bg_row, fill_type='solid')
        cD.border = borda_fina

        # Col E: Valor Orçado (Numérico)
        val_orc_raw = row.get(col_orcado, 0.0) if col_orcado else 0.0
        val_orc = extrair_numero_monetario(val_orc_raw)
        cE = ws.cell(row=r_idx, column=5, value=val_orc)
        cE.font = Font(name='Calibri', size=10, color='0F172A')
        cE.alignment = Alignment(horizontal='right', vertical='center')
        cE.fill = PatternFill(start_color=bg_row, end_color=bg_row, fill_type='solid')
        cE.border = borda_fina
        cE.number_format = '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"'

        # Col F: Valor Medido (Numérico)
        val_med_raw = row.get(col_medido, 0.0) if col_medido else 0.0
        val_med = extrair_numero_monetario(val_med_raw)
        cF = ws.cell(row=r_idx, column=6, value=val_med)
        cF.font = Font(name='Calibri', size=10, color='0F172A')
        cF.alignment = Alignment(horizontal='right', vertical='center')
        cF.fill = PatternFill(start_color=bg_row, end_color=bg_row, fill_type='solid')
        cF.border = borda_fina
        cF.number_format = '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"'

        # Col G: SALDO = Diferença entre E e F (=E{r}-F{r})
        saldo_calculado = val_orc - val_med
        cG = ws.cell(row=r_idx, column=7, value=f"=E{r_idx}-F{r_idx}")
        cG.alignment = Alignment(horizontal='right', vertical='center')
        cG.border = borda_fina
        cG.number_format = '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"'

        if saldo_calculado < 0:
            cG.font = Font(name='Calibri', size=10, bold=True, color='991B1B')
            cG.fill = PatternFill(start_color='FEE2E2', end_color='FEE2E2', fill_type='solid')
        else:
            cG.font = Font(name='Calibri', size=10, bold=True, color='166534')
            cG.fill = PatternFill(start_color='DCFCE7', end_color='DCFCE7', fill_type='solid')

        # Col H: % Medição = IF(E{r}>0, F{r}/E{r}, 0)
        cH = ws.cell(row=r_idx, column=8, value=f"=IF(E{r_idx}>0, F{r_idx}/E{r_idx}, 0)")
        cH.font = Font(name='Calibri', size=10, bold=True, color='1E40AF')
        cH.alignment = Alignment(horizontal='center', vertical='center')
        cH.fill = PatternFill(start_color='DBEAFE', end_color='DBEAFE', fill_type='solid')
        cH.border = borda_fina
        cH.number_format = '0.0%'

        # Col I: Análise (dados da Coluna K da planilha original)
        # IMPORTANTE: DEIXAR EM BRANCO A CÉLULA QUANDO ENCONTRAR O VALOR " — " ou traços
        val_k_raw = row.get(col_k_analise, '') if col_k_analise else ''
        val_k_str = str(val_k_raw).strip() if pd.notna(val_k_raw) else ''
        norm_k = normalizar_texto(val_k_str)

        cI = ws.cell(row=r_idx, column=9)
        cI.alignment = Alignment(horizontal='center', vertical='center')
        cI.border = borda_fina

        if eh_traco_ou_vazio(val_k_str):
            # DEIXA EM BRANCO: SEM TEXTO E SEM FUNDO VERMELHO
            cI.value = ""
            cI.fill = PatternFill(start_color=bg_row, end_color=bg_row, fill_type='solid')
            cI.font = Font(name='Calibri', size=10, color='0F172A')
        elif 'conclu' in norm_k or 'finaliz' in norm_k:
            # CONCLUIDA: FUNDO VERDE CLARO E LETRAS BRANCAS
            cI.value = val_k_str if val_k_str else 'Concluída'
            cI.font = Font(name='Calibri', size=10, bold=True, color='FFFFFF')
            cI.fill = PatternFill(start_color='22C55E', end_color='22C55E', fill_type='solid')
        elif 'andamento' in norm_k:
            # EM ANDAMENTO: AMARELO CLARO COM LETRAS PRETAS
            cI.value = val_k_str if val_k_str else 'Em Andamento'
            cI.font = Font(name='Calibri', size=10, bold=True, color='000000')
            cI.fill = PatternFill(start_color='FEF08A', end_color='FEF08A', fill_type='solid')
        elif any(k in norm_k for k in ['iniciar', 'iniciad', 'naoiniciado', 'pendente', 'atrasad', 'bloquead']):
            # A INICIAR (OU NÃO INICIADO/PENDENTE): VERMELHO COCA COLA COM LETRAS BRANCAS
            cI.value = val_k_str if val_k_str else 'A Iniciar'
            cI.font = Font(name='Calibri', size=10, bold=True, color='FFFFFF')
            cI.fill = PatternFill(start_color='F40009', end_color='F40009', fill_type='solid')
        else:
            # Outros valores indefinidos: deixa em branco
            cI.value = ""
            cI.fill = PatternFill(start_color=bg_row, end_color=bg_row, fill_type='solid')
            cI.font = Font(name='Calibri', size=10, color='0F172A')

        r_idx += 1

    # Formatação condicional nativa no Excel para a Coluna G inteira
    if regra_saldo_negativo:
        ws.conditional_formatting.add(f"G7:G{u_lin}", regra_saldo_negativo)
    if regra_saldo_positivo:
        ws.conditional_formatting.add(f"G7:G{u_lin}", regra_saldo_positivo)

    ws.auto_filter.ref = f"A6:I{u_lin}"
    ws.freeze_panes = "A7"
    ajustar_largura_colunas(ws, min_row=6, max_row=u_lin, min_col=1, max_col=9, margem=5, min_width=15)



# =============================================================================
# MOTOR DE PROCESSAMENTO E CONSOLIDAÇÃO DE VALORES
# =============================================================================

def processar_e_exportar(caminho_arquivo_entrada, pasta_destino, callback_progresso=None):
    if callback_progresso:
        callback_progresso("Carregando e analisando dados da planilha...", 10)
        
    df = carregar_planilha_com_cabecalho_real(caminho_arquivo_entrada)
    colunas_orig = list(df.columns)
    total_registros = len(df)
    obra_nome_base = os.path.splitext(os.path.basename(caminho_arquivo_entrada))[0]

    # Mapeamento de colunas de origem por posição / nome
    col_municipio = colunas_orig[0] if len(colunas_orig) > 0 else 'Município'
    col_nucleo = colunas_orig[1] if len(colunas_orig) > 1 else 'Núcleo'
    col_poligonal = colunas_orig[2] if len(colunas_orig) > 2 else 'Poligonal'
    col_quadra = colunas_orig[4] if len(colunas_orig) > 4 else None
    col_uh = colunas_orig[6] if len(colunas_orig) > 6 else None
    
    # Identificar colunas U (Valor Orçado), V (Valor Medido), W (Saldo a Executar), X (% Medição)
    col_orcado = colunas_orig[20] if len(colunas_orig) > 20 else None
    col_medido = colunas_orig[21] if len(colunas_orig) > 21 else None
    
    # Identificar Coluna K da planilha original (índice 10) para Análise / Status
    col_k_analise = colunas_orig[10] if len(colunas_orig) > 10 else None
    if not col_k_analise:
        for c in colunas_orig:
            norm_c = normalizar_texto(c)
            if any(term in norm_c for term in ['statusobra', 'statusexec', 'situacao', 'status', 'analise']):
                col_k_analise = c
                break
    
    wb = Workbook()

    borda_fina = Border(
        left=Side(style='thin', color='CBD5E1'),
        right=Side(style='thin', color='CBD5E1'),
        top=Side(style='thin', color='CBD5E1'),
        bottom=Side(style='thin', color='CBD5E1')
    )
    borda_destaque_total = Border(
        top=Side(style='medium', color='1E3A8A'),
        bottom=Side(style='medium', color='1E3A8A'),
        left=Side(style='thin', color='94A3B8'),
        right=Side(style='thin', color='94A3B8')
    )

    # Regras de Formatação Condicional no Excel para a Coluna G (SALDO)
    # Verde para Saldo Positivo (>= 0), Vermelho com sinal - para Saldo Negativo (< 0)
    regra_saldo_negativo = CellIsRule(
        operator='lessThan',
        formula=['0'],
        stopIfTrue=True,
        font=Font(name='Calibri', size=10, bold=True, color='991B1B'),
        fill=PatternFill(start_color='FEE2E2', end_color='FEE2E2', fill_type='solid')
    )
    regra_saldo_positivo = CellIsRule(
        operator='greaterThanOrEqual',
        formula=['0'],
        stopIfTrue=True,
        font=Font(name='Calibri', size=10, bold=True, color='166534'),
        fill=PatternFill(start_color='DCFCE7', end_color='DCFCE7', fill_type='solid')
    )

    # =========================================================================
    # ABA 1: Resumo_Valores (GERAL CONSOLIDADO COM TODAS AS CIDADES)
    # =========================================================================
    if callback_progresso:
        callback_progresso("Construindo Aba 'Resumo_Valores' Geral...", 30)

    ws_resumo = wb.active
    ws_resumo.title = "Resumo_Valores"

    construir_planilha_resumo(
        ws=ws_resumo,
        df_dados=df,
        titulo_banner="PROJETO VALORES SELOS • QUADRO RESUMO DE VALORES E EXECUÇÃO",
        texto_nav_link="👉 Clique aqui para ver a aba 'Valores_Detalhados' (Completa)",
        alvo_nav_link="Valores_Detalhados!A1",
        subtitulo_info=f"📊 Total Geral: {total_registros} registros consolidados • Coluna G: SALDO • Coluna I: Análise (Col K)",
        col_municipio=col_municipio,
        col_nucleo=col_nucleo,
        col_poligonal=col_poligonal,
        col_quadra=col_quadra,
        col_uh=col_uh,
        col_orcado=col_orcado,
        col_medido=col_medido,
        col_k_analise=col_k_analise,
        borda_fina=borda_fina,
        borda_destaque_total=borda_destaque_total,
        regra_saldo_negativo=regra_saldo_negativo,
        regra_saldo_positivo=regra_saldo_positivo
    )

    # =========================================================================
    # ABAS INDIVIDUAIS POR MUNICÍPIO (MESMO LAYOUT DO RESUMO VALORES)
    # =========================================================================
    municipios_unicos = []
    if col_municipio and col_municipio in df.columns:
        for m in df[col_municipio].dropna().unique():
            m_str = str(m).strip()
            if m_str and m_str.lower() not in ['', 'nan', 'null', 'none']:
                if m_str not in municipios_unicos:
                    municipios_unicos.append(m_str)

    if not municipios_unicos:
        municipios_unicos = ['RECIFE']

    for idx_m, mun_nome in enumerate(municipios_unicos, start=1):
        df_mun = df[df[col_municipio].astype(str).str.strip().str.upper() == mun_nome.upper()]
        if len(df_mun) == 0:
            continue

        nome_aba_mun = sanitize_sheet_name(mun_nome)
        if nome_aba_mun in ['Resumo_Valores', 'Valores_Detalhados']:
            nome_aba_mun = f"Mun_{nome_aba_mun}"[:31]

        if callback_progresso:
            callback_progresso(f"Construindo Aba do Município '{nome_aba_mun}' ({idx_m}/{len(municipios_unicos)})...", 35 + int(idx_m / len(municipios_unicos) * 12))

        ws_mun = wb.create_sheet(title=nome_aba_mun)
        construir_planilha_resumo(
            ws=ws_mun,
            df_dados=df_mun,
            titulo_banner=f"PROJETO VALORES SELOS • MUNICÍPIO: {mun_nome.upper()} • QUADRO RESUMO DE VALORES",
            texto_nav_link="⬅ Voltar ao Resumo Geral (Todas as Cidades)",
            alvo_nav_link="Resumo_Valores!A1",
            subtitulo_info=f"🏙️ Município: {mun_nome.upper()} • {len(df_mun)} Registros • Coluna G: SALDO • Coluna I: Análise",
            col_municipio=col_municipio,
            col_nucleo=col_nucleo,
            col_poligonal=col_poligonal,
            col_quadra=col_quadra,
            col_uh=col_uh,
            col_orcado=col_orcado,
            col_medido=col_medido,
            col_k_analise=col_k_analise,
            borda_fina=borda_fina,
            borda_destaque_total=borda_destaque_total,
            regra_saldo_negativo=regra_saldo_negativo,
            regra_saldo_positivo=regra_saldo_positivo
        )

    # =========================================================================
    # ABA 2: Valores_Detalhados (19 COLUNAS COM COLUNA G 'SALDO')
    # =========================================================================
    if callback_progresso:
        callback_progresso("Construindo Aba 'Valores_Detalhados' (Layout Completo)...", 50)

    ws_det = wb.create_sheet(title="Valores_Detalhados")
    ws_det.views.sheetView[0].showGridLines = True

    total_cols_det = 19
    col_letra_final_det = get_column_letter(total_cols_det)

    # 1. Linha 1: Banner Superior Detalhado
    safe_merge_cells(ws_det, 1, 1, 1, total_cols_det)
    ws_det['A1'] = "PROJETO VALORES SELOS • DETALHAMENTO DE VALORES, MEDIÇÕES E EXECUÇÃO"
    ws_det['A1'].font = Font(name='Calibri', size=13, bold=True, color='FFFFFF')
    ws_det['A1'].fill = PatternFill(start_color='1E3A8A', end_color='1E3A8A', fill_type='solid')
    ws_det['A1'].alignment = Alignment(horizontal='left', vertical='center')
    ws_det.row_dimensions[1].height = 28

    # 2. Linha 2: Barra de Ação e Navegação
    safe_merge_cells(ws_det, 2, 1, 2, 3)
    btn_ret = ws_det['A2']
    btn_ret.value = "⬅ Voltar à aba 'Resumo_Valores'"
    aplicar_link_interno(btn_ret, "Resumo_Valores!A1", "⬅ Voltar à aba 'Resumo_Valores'")
    btn_ret.font = Font(name='Calibri', size=10, bold=True, color='1E40AF', underline='single')
    btn_ret.fill = PatternFill(start_color='DBEAFE', end_color='DBEAFE', fill_type='solid')
    btn_ret.alignment = Alignment(horizontal='center', vertical='center')
    btn_ret.border = borda_fina

    safe_merge_cells(ws_det, 2, 4, 2, 8)
    c_status_det = ws_det.cell(row=2, column=4)
    c_status_det.value = f"📋 Planilha Detalhada • Coluna G: SALDO (= E - F) • {total_registros} Registros"
    c_status_det.font = Font(name='Calibri', size=10, bold=True, color='166534')
    c_status_det.fill = PatternFill(start_color='DCFCE7', end_color='DCFCE7', fill_type='solid')
    c_status_det.alignment = Alignment(horizontal='center', vertical='center')
    c_status_det.border = borda_fina

    ws_det.row_dimensions[2].height = 24
    ws_det.row_dimensions[3].height = 8

    # 3. Linha 4: Total Consolidado
    p_lin_det = 7
    u_lin_det = 6 + max(total_registros, 1)

    ws_det.row_dimensions[4].height = 28
    safe_merge_cells(ws_det, 4, 1, 4, 4)
    c_tot_det_lbl = ws_det['A4']
    c_tot_det_lbl.value = f"📊 TOTAL GERAL CONSOLIDADO ({total_registros} REGISTROS)"
    c_tot_det_lbl.font = Font(name='Calibri', size=11, bold=True, color='FFFFFF')
    c_tot_det_lbl.fill = PatternFill(start_color='0F172A', end_color='0F172A', fill_type='solid')
    c_tot_det_lbl.alignment = Alignment(horizontal='center', vertical='center')
    for c_i in range(1, 5):
        ws_det.cell(row=4, column=c_i).border = borda_destaque_total

    # E4: Total Orçado
    c_tot_e_det = ws_det.cell(row=4, column=5, value=f"=SUM(E{p_lin_det}:E{u_lin_det})")
    c_tot_e_det.font = Font(name='Calibri', size=11, bold=True, color='0F172A')
    c_tot_e_det.fill = PatternFill(start_color='E2E8F0', end_color='E2E8F0', fill_type='solid')
    c_tot_e_det.alignment = Alignment(horizontal='center', vertical='center')
    c_tot_e_det.border = borda_destaque_total
    c_tot_e_det.number_format = '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"'

    # F4: Total Medido
    c_tot_f_det = ws_det.cell(row=4, column=6, value=f"=SUM(F{p_lin_det}:F{u_lin_det})")
    c_tot_f_det.font = Font(name='Calibri', size=11, bold=True, color='92400E')
    c_tot_f_det.fill = PatternFill(start_color='FDE68A', end_color='FDE68A', fill_type='solid')
    c_tot_f_det.alignment = Alignment(horizontal='center', vertical='center')
    c_tot_f_det.border = borda_destaque_total
    c_tot_f_det.number_format = '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"'

    # G4: SALDO TOTAL = E4 - F4
    c_tot_g_det = ws_det.cell(row=4, column=7, value="=E4-F4")
    c_tot_g_det.font = Font(name='Calibri', size=11, bold=True, color='166534')
    c_tot_g_det.fill = PatternFill(start_color='DCFCE7', end_color='DCFCE7', fill_type='solid')
    c_tot_g_det.alignment = Alignment(horizontal='center', vertical='center')
    c_tot_g_det.border = borda_destaque_total
    c_tot_g_det.number_format = '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"'

    # Colunas numéricas seguintes (J: Saldo a Executar, L: Retenção, M: Líquido)
    for c_i in [10, 12, 13]:
        c_let = get_column_letter(c_i)
        c_t = ws_det.cell(row=4, column=c_i, value=f"=SUM({c_let}{p_lin_det}:{c_let}{u_lin_det})")
        c_t.font = Font(name='Calibri', size=11, bold=True, color='0F172A')
        c_t.fill = PatternFill(start_color='E2E8F0', end_color='E2E8F0', fill_type='solid')
        c_t.alignment = Alignment(horizontal='center', vertical='center')
        c_t.border = borda_destaque_total
        c_t.number_format = '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"'

    # K4: % Medição Geral = IF(E4>0, F4/E4, 0)
    c_t_k = ws_det.cell(row=4, column=11, value="=IF(E4>0, F4/E4, 0)")
    c_t_k.font = Font(name='Calibri', size=11, bold=True, color='1E40AF')
    c_t_k.fill = PatternFill(start_color='BFDBFE', end_color='BFDBFE', fill_type='solid')
    c_t_k.alignment = Alignment(horizontal='center', vertical='center')
    c_t_k.border = borda_destaque_total
    c_t_k.number_format = '0.0%'

    # Bordas para colunas restantes na linha de totais
    for c_i in [8, 9, 14, 15, 16, 17, 18, 19]:
        cell_vazia = ws_det.cell(row=4, column=c_i, value="-")
        cell_vazia.font = Font(name='Calibri', size=10, color='94A3B8')
        cell_vazia.fill = PatternFill(start_color='F8FAFC', end_color='F8FAFC', fill_type='solid')
        cell_vazia.alignment = Alignment(horizontal='center', vertical='center')
        cell_vazia.border = borda_destaque_total

    ws_det.row_dimensions[5].height = 8

    # 4. Linha 6: Cabeçalhos da Tabela Detalhada com Paleta Cromática
    headers_detalhados = [
        ("Município", '1E293B'),
        ("Núcleo", '1E3A8A'),
        ("Poligonal", '1E3A8A'),
        ("Quadra / UH", '1E3A8A'),
        ("Valor Orçado", '334155'),
        ("Valor Medido", '2563EB'),
        ("SALDO (E - F)", '059669'),     # Coluna G (Verde Esmeralda)
        ("UH / Quadra (Col H)", '1E3A8A'),
        ("Beneficiário", '1E3A8A'),
        ("Saldo a Executar", '334155'),
        ("% Medição", 'D97706'),
        ("Retenção Técnica", '334155'),
        ("Valor Líquido", '2563EB'),
        ("Nº Boletim de Medição", '1E3A8A'),
        ("Nota Fiscal / Fatura", '1E3A8A'),
        ("Data de Liquidação", '1E3A8A'),
        ("Situação do Pagamento", '059669'),
        ("Data - Execução", '1E3A8A'),
        ("Observações / Valores", '475569')
    ]

    ws_det.row_dimensions[6].height = 28
    for col_i, (tit, cor_bg) in enumerate(headers_detalhados, start=1):
        cell_h = ws_det.cell(row=6, column=col_i)
        letra_col = get_column_letter(col_i)
        cell_h.value = f"[{letra_col}] {tit}"
        cell_h.font = Font(name='Calibri', size=11, bold=True, color='FFFFFF')
        cell_h.fill = PatternFill(start_color=cor_bg, end_color=cor_bg, fill_type='solid')
        cell_h.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
        cell_h.border = borda_fina

    # 5. Linhas 7+: Dados Detalhados com Fórmula na Coluna G
    r_idx = 7
    for _, row in df.iterrows():
        ws_det.row_dimensions[r_idx].height = 21
        is_even = (r_idx % 2 == 0)
        bg_row = 'F8FAFC' if is_even else 'FFFFFF'

        val_a = row.get(col_municipio, 'RECIFE')
        val_b = row.get(col_nucleo, '')
        val_c = row.get(col_poligonal, '')
        val_e_str = str(row.get(col_quadra, '')).strip() if col_quadra and pd.notna(row.get(col_quadra)) else ''
        val_g_str = str(row.get(col_uh, '')).strip() if col_uh and pd.notna(row.get(col_uh)) else ''
        uh_quadra_val = f"{val_e_str}{val_g_str}" if (val_e_str and val_g_str) else (val_e_str or val_g_str or "-")

        val_orc = extrair_numero_monetario(row.get(col_orcado, 0.0) if col_orcado else 0.0)
        val_med = extrair_numero_monetario(row.get(col_medido, 0.0) if col_medido else 0.0)
        saldo_calc = val_orc - val_med

        col_h_raw = colunas_orig[7] if len(colunas_orig) > 7 else None
        val_h = row.get(col_h_raw, '') if col_h_raw else ''

        col_i_raw = colunas_orig[8] if len(colunas_orig) > 8 else None
        val_i = row.get(col_i_raw, '') if col_i_raw else ''

        # Valores adicionais
        val_saldo_exec = extrair_numero_monetario(row.get(colunas_orig[22], saldo_calc) if len(colunas_orig) > 22 else saldo_calc)
        val_pct_med = (val_med / val_orc) if val_orc > 0 else 0.0
        val_retencao = extrair_numero_monetario(row.get(colunas_orig[24], val_med * 0.05) if len(colunas_orig) > 24 else val_med * 0.05)
        val_liquido = extrair_numero_monetario(row.get(colunas_orig[25], val_med - val_retencao) if len(colunas_orig) > 25 else val_med - val_retencao)

        val_bm = row.get(colunas_orig[26], f"BM-01/2026") if len(colunas_orig) > 26 else ""
        val_nf = row.get(colunas_orig[27], f"NF-9000") if len(colunas_orig) > 27 else ""
        val_liq_dt = formatar_data_br(row.get(colunas_orig[28], '')) if len(colunas_orig) > 28 else ""
        val_sit_pgto = row.get(colunas_orig[29], 'Liquidado' if saldo_calc <= 0 else 'Em Aberto') if len(colunas_orig) > 29 else ""
        val_dt_exec = formatar_data_br(row.get(colunas_orig[14], '')) if len(colunas_orig) > 14 else ""
        val_obs = row.get(colunas_orig[17], '') if len(colunas_orig) > 17 else ""

        dados_linha = [
            (val_a, 'left', None, False),
            (val_b, 'left', None, True),
            (val_c, 'left', None, False),
            (uh_quadra_val, 'center', None, True),
            (val_orc, 'right', '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"', False),
            (val_med, 'right', '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"', False),
            (f"=E{r_idx}-F{r_idx}", 'right', '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"', True), # Col G: SALDO
            (val_h, 'center', None, False),
            (val_i, 'left', None, False),
            (val_saldo_exec, 'right', '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"', False),
            (val_pct_med, 'center', '0.0%', True),
            (val_retencao, 'right', '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"', False),
            (val_liquido, 'right', '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"', False),
            (val_bm, 'center', None, False),
            (val_nf, 'center', None, False),
            (val_liq_dt, 'center', None, False),
            (val_sit_pgto, 'center', None, False),
            (val_dt_exec, 'center', None, False),
            (val_obs, 'left', None, False)
        ]

        for c_idx_1, (v_val, alig, n_fmt, is_bld) in enumerate(dados_linha, start=1):
            cell = ws_det.cell(row=r_idx, column=c_idx_1, value=v_val)
            cell.font = Font(name='Calibri', size=10, bold=is_bld, color='0F172A')
            cell.alignment = Alignment(horizontal=alig, vertical='center')
            cell.fill = PatternFill(start_color=bg_row, end_color=bg_row, fill_type='solid')
            cell.border = borda_fina
            if n_fmt:
                cell.number_format = n_fmt

            # Destaque dinâmico na Coluna G (SALDO)
            if c_idx_1 == 7:
                if saldo_calc < 0:
                    cell.font = Font(name='Calibri', size=10, bold=True, color='991B1B')
                    cell.fill = PatternFill(start_color='FEE2E2', end_color='FEE2E2', fill_type='solid')
                else:
                    cell.font = Font(name='Calibri', size=10, bold=True, color='166534')
                    cell.fill = PatternFill(start_color='DCFCE7', end_color='DCFCE7', fill_type='solid')

        r_idx += 1

    # Formatação condicional nativa no Excel para a Coluna G inteira da aba detalhada
    ws_det.conditional_formatting.add(f"G7:G{u_lin_det}", regra_saldo_negativo)
    ws_det.conditional_formatting.add(f"G7:G{u_lin_det}", regra_saldo_positivo)

    ws_det.auto_filter.ref = f"A6:{col_letra_final_det}{u_lin_det}"
    ws_det.freeze_panes = "A7"
    ajustar_largura_colunas(ws_det, min_row=6, max_row=u_lin_det, min_col=1, max_col=total_cols_det, margem=5, min_width=15)

    # =========================================================================
    # GERAÇÃO DE RELATÓRIOS EM PDF POR NÚCLEO (SUBPASTA 'Relatorios_PDF')
    # =========================================================================
    if col_nucleo:
        try:
            nucleos_unicos = sorted(
                [str(n).strip() for n in df[col_nucleo].dropna().unique() if str(n).strip() not in ['', 'nan', 'null']],
                key=lambda x: str(x).lower()
            )
            for idx_n, nuc in enumerate(nucleos_unicos, start=1):
                if callback_progresso:
                    callback_progresso(f"Gerando relatórios PDF oficiais ({idx_n}/{len(nucleos_unicos)})...", 70 + int(idx_n / len(nucleos_unicos) * 25))
                df_nuc = df[df[col_nucleo].astype(str).str.strip() == nuc]
                gerar_relatorio_pdf_nucleo(
                    nome_nucleo=nuc,
                    dados_nucleo=df_nuc.to_dict('records'),
                    colunas_originais=colunas_orig,
                    pasta_destino=pasta_destino,
                    obra_nome=obra_nome_base
                )
        except Exception as e_pdf:
            print(f"Aviso durante a geração dos PDFs: {e_pdf}")

    # =========================================================================
    # SALVAR ARQUIVO EXCEL CONSOLIDADO
    # =========================================================================
    if callback_progresso:
        callback_progresso("Gravando arquivo Excel consolidado...", 95)

    data_str = datetime.now().strftime("%d-%m-%Y")
    nome_saida = f"Projeto_Valores_Selos_Consolidado_{data_str}.xlsx"
    caminho_saida = os.path.join(pasta_destino, nome_saida)

    wb.save(caminho_saida)

    if callback_progresso:
        callback_progresso("Processamento concluído com sucesso!", 100)

    return caminho_saida

# =============================================================================
# INTERFACE GRÁFICA DESKTOP (TKINTER)
# =============================================================================

class InterfaceProjetoValoresSelos:
    def __init__(self, root):
        self.root = root
        self.root.title("PROJETO VALORES SELOS • Processador & Consolidador")
        self.root.geometry("820x620")
        self.root.minsize(760, 560)
        self.root.configure(bg="#F1F5F9")

        self.caminho_arquivo = tk.StringVar()
        self.caminho_destino = tk.StringVar(value=os.path.join(os.path.expanduser("~"), "Desktop"))

        self._construir_interface()

    def _construir_interface(self):
        header = tk.Frame(self.root, bg="#1E3A8A", height=75)
        header.pack(fill="x")
        header.pack_propagate(False)

        lbl_tit = tk.Label(
            header,
            text="PROJETO VALORES SELOS",
            font=("Segoe UI", 16, "bold"),
            fg="#FFFFFF",
            bg="#1E3A8A"
        )
        lbl_tit.pack(anchor="w", padx=25, pady=(12, 2))

        lbl_sub = tk.Label(
            header,
            text="Layout Clássico • Auto-dimensionamento de Colunas • Coluna G: SALDO (= E - F) com Positivo Verde e Negativo Vermelho (-)",
            font=("Segoe UI", 9),
            fg="#93C5FD",
            bg="#1E3A8A"
        )
        lbl_sub.pack(anchor="w", padx=25)

        container = tk.Frame(self.root, bg="#F1F5F9")
        container.pack(fill="both", expand=True, padx=25, pady=20)

        card_arq = tk.LabelFrame(container, text=" 1. Selecionar Planilha de Origem (Excel / CSV) ", font=("Segoe UI", 10, "bold"), fg="#1E293B", bg="#FFFFFF", padx=15, pady=15)
        card_arq.pack(fill="x", pady=(0, 15))

        f_entry = tk.Frame(card_arq, bg="#FFFFFF")
        f_entry.pack(fill="x")

        entry_arq = tk.Entry(f_entry, textvariable=self.caminho_arquivo, font=("Segoe UI", 10), bg="#F8FAFC", relief="solid", bd=1)
        entry_arq.pack(side="left", fill="x", expand=True, ipady=6, padx=(0, 10))

        btn_browse = tk.Button(f_entry, text="📂 Procurar...", font=("Segoe UI", 10, "bold"), bg="#1D4ED8", fg="#FFFFFF", relief="flat", padx=15, command=self._selecionar_arquivo)
        btn_browse.pack(side="right")

        card_dest = tk.LabelFrame(container, text=" 2. Pasta de Destino da Exportação ", font=("Segoe UI", 10, "bold"), fg="#1E293B", bg="#FFFFFF", padx=15, pady=15)
        card_dest.pack(fill="x", pady=(0, 15))

        f_dest = tk.Frame(card_dest, bg="#FFFFFF")
        f_dest.pack(fill="x")

        entry_dest = tk.Entry(f_dest, textvariable=self.caminho_destino, font=("Segoe UI", 10), bg="#F8FAFC", relief="solid", bd=1)
        entry_dest.pack(side="left", fill="x", expand=True, ipady=6, padx=(0, 10))

        btn_dest = tk.Button(f_dest, text="📁 Alterar...", font=("Segoe UI", 10, "bold"), bg="#475569", fg="#FFFFFF", relief="flat", padx=15, command=self._selecionar_destino)
        btn_dest.pack(side="right")

        card_prog = tk.LabelFrame(container, text=" 3. Andamento do Processamento ", font=("Segoe UI", 10, "bold"), fg="#1E293B", bg="#FFFFFF", padx=15, pady=15)
        card_prog.pack(fill="x", pady=(0, 15))

        self.lbl_status = tk.Label(card_prog, text="Aguardando início...", font=("Segoe UI", 9), fg="#475569", bg="#FFFFFF")
        self.lbl_status.pack(anchor="w", pady=(0, 5))

        self.progress = ttk.Progressbar(card_prog, mode="determinate", length=100)
        self.progress.pack(fill="x", pady=(0, 5))

        btn_processar = tk.Button(
            container,
            text="⚡ PROCESSAR E GERAR PLANILHA COM LAYOUT CLÁSSICO E COLUNA G SALDO",
            font=("Segoe UI", 11, "bold"),
            bg="#166534",
            fg="#FFFFFF",
            relief="flat",
            pady=10,
            command=self._iniciar_processamento
        )
        btn_processar.pack(fill="x")

    def _selecionar_arquivo(self):
        arq = filedialog.askopenfilename(
            title="Selecione a planilha de selos",
            filetypes=[("Arquivos Excel e CSV", "*.xlsx *.xls *.csv"), ("Todos os arquivos", "*.*")]
        )
        if arq:
            self.caminho_arquivo.set(arq)
            if not self.caminho_destino.get():
                self.caminho_destino.set(os.path.dirname(arq))

    def _selecionar_destino(self):
        d = filedialog.askdirectory(title="Selecione a pasta de destino")
        if d:
            self.caminho_destino.set(d)

    def _iniciar_processamento(self):
        arq = self.caminho_arquivo.get()
        dest = self.caminho_destino.get()

        if not arq or not os.path.isfile(arq):
            messagebox.showwarning("Aviso", "Por favor, selecione um arquivo válido de origem!")
            return

        if not dest or not os.path.isdir(dest):
            dest = os.path.dirname(arq)
            self.caminho_destino.set(dest)

        def atualizar_progresso(msg, pct):
            self.lbl_status.config(text=f"{pct}% — {msg}")
            self.progress['value'] = pct
            self.root.update_idletasks()

        try:
            self.progress['value'] = 0
            caminho_gerado = processar_e_exportar(arq, dest, callback_progresso=atualizar_progresso)
            
            resp = messagebox.askyesno(
                "Sucesso!",
                f"Planilha 'PROJETO VALORES SELOS' gerada com sucesso!\n\n"
                f"• Colunas dimensionadas perfeitamente conforme o tamanho do texto\n"
                f"• Coluna G 'SALDO' calculada como = E - F (Positivo Verde / Negativo Vermelho com -)\n"
                f"• Layout dos títulos e cabeçalhos idêntico ao código clássico\n\n"
                f"Arquivo salvo em:\n{caminho_gerado}\n\nDeseja abrir o arquivo agora?"
            )
            if resp:
                abrir_arquivo_automaticamente(caminho_gerado)
        except Exception as e:
            messagebox.showerror("Erro no Processamento", f"Ocorreu um erro ao processar:\n{str(e)}")

def main():
    if tk is None:
        print("Ambiente sem display Tkinter detectado.")
        if len(sys.argv) > 1:
            entrada = sys.argv[1]
            destino = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(entrada)
            print(f"Processando arquivo: {entrada}")
            res = processar_e_exportar(entrada, destino, callback_progresso=lambda m, p: print(f"[{p}%] {m}"))
            print(f"Sucesso: {res}")
        return

    root = tk.Tk()
    app = InterfaceProjetoValoresSelos(root)
    root.mainloop()

if __name__ == '__main__':
    main()
